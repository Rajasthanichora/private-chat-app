const fs = require('fs');
const path = require('path');
const {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
  CopyObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command
} = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');

const B2_KEY_ID = process.env.B2_KEY_ID || process.env.AWS_ACCESS_KEY_ID || '';
const B2_APPLICATION_KEY = process.env.B2_APPLICATION_KEY || process.env.AWS_SECRET_ACCESS_KEY || '';
const B2_BUCKET_NAME = process.env.B2_BUCKET_NAME || process.env.S3_BUCKET || '';
const B2_ENDPOINT = (process.env.B2_ENDPOINT || process.env.S3_ENDPOINT || '').replace(/\/+$/, '');
const B2_REGION = process.env.B2_REGION || process.env.AWS_REGION || inferRegionFromEndpoint(B2_ENDPOINT) || 'us-west-004';

const SIGNED_URL_EXPIRES_SEC = Number(process.env.B2_SIGNED_URL_TTL_SEC) > 60
  ? Number(process.env.B2_SIGNED_URL_TTL_SEC)
  : 2 * 60 * 60; // 2 hours
const SIGNED_URL_CACHE_MS = Math.max(30 * 1000, (SIGNED_URL_EXPIRES_SEC - 15 * 60) * 1000);
const MAX_SIGNED_CACHE_ENTRIES = 5000;

function inferRegionFromEndpoint(endpoint) {
  const m = String(endpoint || '').match(/s3\.([a-z0-9-]+)\.backblazeb2\.com/i);
  return m ? m[1] : '';
}

function isConfigured() {
  return Boolean(B2_KEY_ID && B2_APPLICATION_KEY && B2_BUCKET_NAME && B2_ENDPOINT);
}

let s3Client = null;
function getClient() {
  if (!isConfigured()) {
    throw new Error(
      'Backblaze B2 storage is not configured. Set B2_KEY_ID, B2_APPLICATION_KEY, B2_BUCKET_NAME, B2_ENDPOINT (and B2_REGION) environment variables.'
    );
  }
  if (!s3Client) {
    s3Client = new S3Client({
      region: B2_REGION,
      endpoint: B2_ENDPOINT,
      credentials: {
        accessKeyId: B2_KEY_ID,
        secretAccessKey: B2_APPLICATION_KEY
      },
      forcePathStyle: true,
      maxAttempts: 4,
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED'
    });
  }
  return s3Client;
}

function normalizeKey(key) {
  return String(key || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .split('/')
    .filter((seg) => seg && seg !== '.' && seg !== '..')
    .join('/');
}

function normalizeFolderPrefix(prefix) {
  const clean = normalizeKey(prefix);
  return clean ? `${clean}/` : '';
}

function encodeCopySource(bucket, key) {
  const encodedKey = normalizeKey(key).split('/').map(encodeURIComponent).join('/');
  return `${bucket}/${encodedKey}`;
}

async function streamToBuffer(stream) {
  const chunks = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

// Signed URL cache (key + disposition -> { url, expiresAt })
const signedUrlCache = new Map();

function invalidateSignedUrl(key) {
  const norm = normalizeKey(key);
  if (!norm) return;
  for (const cacheKey of signedUrlCache.keys()) {
    if (cacheKey === norm || cacheKey.startsWith(`${norm}|`)) {
      signedUrlCache.delete(cacheKey);
    }
  }
}

async function getSignedDownloadUrl(key, options = {}) {
  const norm = normalizeKey(key);
  if (!norm) throw new Error('Invalid storage key.');
  const { downloadFilename = null, contentType = null, expiresIn = SIGNED_URL_EXPIRES_SEC } = options;

  const safeDownloadName = downloadFilename
    ? String(downloadFilename).replace(/[\r\n"]/g, '_').slice(0, 180)
    : null;
  const safeContentType = contentType ? String(contentType).trim().toLowerCase() : null;
  const cacheKey = safeDownloadName
    ? `${norm}|dl:${safeDownloadName}|ct:${safeContentType || ''}`
    : `${norm}|inline|ct:${safeContentType || ''}`;
  const now = Date.now();
  const cached = signedUrlCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.url;
  }

  const params = {
    Bucket: B2_BUCKET_NAME,
    Key: norm
  };
  if (safeDownloadName) {
    const encodedName = encodeURIComponent(safeDownloadName);
    params.ResponseContentDisposition = `attachment; filename="${safeDownloadName.replace(/[^\x20-\x7E]/g, '_')}"; filename*=UTF-8''${encodedName}`;
  }
  if (safeContentType) {
    params.ResponseContentType = safeContentType;
  }

  const url = await getSignedUrl(getClient(), new GetObjectCommand(params), { expiresIn });

  if (signedUrlCache.size >= MAX_SIGNED_CACHE_ENTRIES) {
    // Drop oldest entries first (Map preserves insertion order)
    const dropCount = Math.floor(MAX_SIGNED_CACHE_ENTRIES / 4);
    let dropped = 0;
    for (const k of signedUrlCache.keys()) {
      signedUrlCache.delete(k);
      if (++dropped >= dropCount) break;
    }
  }
  const ttlMs = Math.min(SIGNED_URL_CACHE_MS, Math.max(30 * 1000, (expiresIn - 60) * 1000));
  signedUrlCache.set(cacheKey, { url, expiresAt: now + ttlMs });
  return url;
}

async function putBuffer(key, buffer, contentType = 'application/octet-stream', options = {}) {
  const norm = normalizeKey(key);
  const body = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const params = {
    Bucket: B2_BUCKET_NAME,
    Key: norm,
    Body: body,
    ContentLength: body.length,
    ContentType: contentType || 'application/octet-stream'
  };
  if (options.cacheControl) params.CacheControl = options.cacheControl;
  await getClient().send(new PutObjectCommand(params));
  invalidateSignedUrl(norm);
  return { key: norm, size: body.length };
}

async function putFile(key, localPath, contentType = 'application/octet-stream', options = {}) {
  const norm = normalizeKey(key);
  const stat = fs.statSync(localPath);
  const maxBufferBytes = 30 * 1024 * 1024; // 30MB: retryable buffer upload; larger files stream with retry

  if (stat.size <= maxBufferBytes) {
    const body = fs.readFileSync(localPath);
    return putBuffer(norm, body, contentType, options);
  }

  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const stream = fs.createReadStream(localPath);
    try {
      const params = {
        Bucket: B2_BUCKET_NAME,
        Key: norm,
        Body: stream,
        ContentLength: stat.size,
        ContentType: contentType || 'application/octet-stream'
      };
      if (options.cacheControl) params.CacheControl = options.cacheControl;
      await getClient().send(new PutObjectCommand(params));
      invalidateSignedUrl(norm);
      return { key: norm, size: stat.size };
    } catch (err) {
      lastErr = err;
      if (attempt < 3) await new Promise((r) => setTimeout(r, 400 * attempt));
    } finally {
      stream.destroy();
    }
  }
  throw lastErr;
}

async function getBuffer(key) {
  const norm = normalizeKey(key);
  try {
    const res = await getClient().send(new GetObjectCommand({
      Bucket: B2_BUCKET_NAME,
      Key: norm
    }));
    if (!res.Body) return null;
    return await streamToBuffer(res.Body);
  } catch (err) {
    if (isNotFoundError(err)) return null;
    throw err;
  }
}

async function getObjectStream(key, rangeHeader = null) {
  const norm = normalizeKey(key);
  const params = {
    Bucket: B2_BUCKET_NAME,
    Key: norm
  };
  if (rangeHeader) params.Range = rangeHeader;
  try {
    return await getClient().send(new GetObjectCommand(params));
  } catch (err) {
    if (isNotFoundError(err)) return null;
    throw err;
  }
}

async function downloadToFile(key, destPath) {
  const buf = await getBuffer(key);
  if (!buf) return false;
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const tmp = `${destPath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, destPath);
  return true;
}

async function headObject(key) {
  const norm = normalizeKey(key);
  try {
    const res = await getClient().send(new HeadObjectCommand({
      Bucket: B2_BUCKET_NAME,
      Key: norm
    }));
    return {
      key: norm,
      size: Number(res.ContentLength || 0),
      contentType: res.ContentType || 'application/octet-stream',
      etag: res.ETag ? String(res.ETag).replace(/"/g, '') : null,
      lastModified: res.LastModified ? res.LastModified.getTime() : Date.now()
    };
  } catch (err) {
    if (isNotFoundError(err)) return null;
    throw err;
  }
}

async function copyObject(srcKey, destKey, contentType = null) {
  const src = normalizeKey(srcKey);
  const dest = normalizeKey(destKey);
  if (src === dest) return { key: dest };
  const params = {
    Bucket: B2_BUCKET_NAME,
    Key: dest,
    CopySource: encodeCopySource(B2_BUCKET_NAME, src)
  };
  if (contentType) {
    params.ContentType = contentType;
    params.MetadataDirective = 'REPLACE';
  }
  await getClient().send(new CopyObjectCommand(params));
  invalidateSignedUrl(dest);
  return { key: dest };
}

async function deleteObject(key) {
  const norm = normalizeKey(key);
  if (!norm) return;
  try {
    await getClient().send(new DeleteObjectCommand({
      Bucket: B2_BUCKET_NAME,
      Key: norm
    }));
  } catch (err) {
    if (!isNotFoundError(err)) throw err;
  }
  invalidateSignedUrl(norm);
}

async function deleteFolderMarker(folderPrefix) {
  const markerKey = normalizeFolderPrefix(folderPrefix);
  if (!markerKey) return;
  try {
    await getClient().send(new DeleteObjectCommand({
      Bucket: B2_BUCKET_NAME,
      Key: markerKey
    }));
  } catch (err) {
    if (!isNotFoundError(err)) throw err;
  }
}

async function ensureFolderMarker(folderPrefix) {
  const markerKey = normalizeFolderPrefix(folderPrefix);
  if (!markerKey) return null;
  await getClient().send(new PutObjectCommand({
    Bucket: B2_BUCKET_NAME,
    Key: markerKey,
    Body: Buffer.alloc(0),
    ContentLength: 0,
    ContentType: 'application/x-directory'
  }));
  return markerKey;
}

async function listObjects(prefix = '') {
  const normPrefix = prefix ? normalizeFolderPrefix(prefix) : '';
  const items = [];
  let continuationToken;
  do {
    const res = await getClient().send(new ListObjectsV2Command({
      Bucket: B2_BUCKET_NAME,
      Prefix: normPrefix || undefined,
      ContinuationToken: continuationToken,
      MaxKeys: 1000
    }));
    const contents = Array.isArray(res.Contents) ? res.Contents : [];
    for (const obj of contents) {
      if (!obj || !obj.Key) continue;
      items.push({
        key: String(obj.Key),
        size: Number(obj.Size || 0),
        etag: obj.ETag ? String(obj.ETag).replace(/"/g, '') : null,
        lastModified: obj.LastModified ? obj.LastModified.getTime() : Date.now(),
        isFolderMarker: String(obj.Key).endsWith('/')
      });
    }
    continuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (continuationToken);
  return items;
}

async function deletePrefix(prefix) {
  const objects = await listObjects(prefix);
  for (const obj of objects) {
    await deleteObjectRaw(obj.key);
  }
  return objects.length;
}

async function deleteObjectRaw(rawKey) {
  if (!rawKey) return;
  try {
    await getClient().send(new DeleteObjectCommand({
      Bucket: B2_BUCKET_NAME,
      Key: rawKey
    }));
  } catch (err) {
    if (!isNotFoundError(err)) throw err;
  }
  invalidateSignedUrl(rawKey);
}

async function getJson(key, fallback = null) {
  const buf = await getBuffer(key);
  if (!buf) return fallback;
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    return fallback;
  }
}

async function putJson(key, value) {
  const body = Buffer.from(JSON.stringify(value, null, 2), 'utf8');
  return putBuffer(key, body, 'application/json; charset=utf-8', {
    cacheControl: 'no-store'
  });
}

function isNotFoundError(err) {
  if (!err) return false;
  const code = err.name || err.Code || err.code || '';
  const status = err.$metadata && err.$metadata.httpStatusCode;
  return status === 404 || code === 'NotFound' || code === 'NoSuchKey' || code === 'NoSuchBucket';
}

function getPublicConfigSummary() {
  return {
    provider: isConfigured() ? 'backblaze-b2' : 'local',
    configured: isConfigured(),
    bucket: isConfigured() ? B2_BUCKET_NAME : null,
    region: isConfigured() ? B2_REGION : null
  };
}

module.exports = {
  isConfigured,
  getPublicConfigSummary,
  normalizeKey,
  normalizeFolderPrefix,
  putBuffer,
  putFile,
  getBuffer,
  getObjectStream,
  downloadToFile,
  headObject,
  copyObject,
  deleteObject,
  deleteFolderMarker,
  deletePrefix,
  ensureFolderMarker,
  listObjects,
  getJson,
  putJson,
  getSignedDownloadUrl
};
