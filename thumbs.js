const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { execFile } = require('child_process');
const sharp = require('sharp');
const ffmpegPath = require('ffmpeg-static');

// Avoid holding libvips file cache/locks on Windows when source files are moved or deleted
sharp.cache(false);

// Ephemeral local cache directory for fast thumbnail serving.
// In cloud mode (Backblaze B2), canonical thumbnails live at `data/thumbs/<key>.webp` in B2.
const THUMBS_DIR = process.env.THUMBS_CACHE_DIR
  ? path.resolve(process.env.THUMBS_CACHE_DIR)
  : (process.env.B2_BUCKET_NAME
      ? path.join(os.tmpdir(), 'private-chat-thumbs')
      : path.join(__dirname, 'data', 'thumbs'));

fs.mkdirSync(THUMBS_DIR, { recursive: true });

// Upgraded resolution & quality so gallery grid previews look crisp on high-DPI phones/monitors
// while still staying lightweight (~12-28 KB WebP). Full chat/preview/lightbox ALWAYS use original files.
const THUMB_MAX_DIM = 480;
const THUMB_QUALITY = 86;
const MAX_CONCURRENCY = 3;

const inFlight = new Map();
let activeJobs = 0;
const waitQueue = [];

function runWithLimit(fn) {
  return new Promise((resolve, reject) => {
    const start = () => {
      activeJobs++;
      Promise.resolve()
        .then(fn)
        .then(resolve, reject)
        .finally(() => {
          activeJobs--;
          const next = waitQueue.shift();
          if (next) next();
        });
    };
    if (activeJobs < MAX_CONCURRENCY) start();
    else waitQueue.push(start);
  });
}

function getThumbKey(item) {
  if (!item) return null;
  if (typeof item.hash === 'string' && /^[a-f0-9]{24,64}$/i.test(item.hash)) {
    return item.hash.slice(0, 24).toLowerCase();
  }
  const basis = `${item.filename || item.id || ''}|${item.size || 0}`;
  if (!basis) return null;
  return crypto.createHash('sha1').update(basis).digest('hex').slice(0, 24);
}

function isValidThumbKey(key) {
  return typeof key === 'string' && /^[a-f0-9]{16,40}$/.test(key);
}

function getThumbFilePath(key) {
  if (!isValidThumbKey(key)) return null;
  const resolved = path.resolve(THUMBS_DIR, `${key}.webp`);
  const base = path.resolve(THUMBS_DIR);
  if (!resolved.startsWith(base + path.sep)) return null;
  return resolved;
}

function getThumbB2Key(key) {
  if (!isValidThumbKey(key)) return null;
  return `data/thumbs/${key}.webp`;
}

function getThumbUrl(item) {
  const key = getThumbKey(item);
  return key ? `/thumbs/${key}.webp` : null;
}

function thumbExists(key) {
  const filePath = getThumbFilePath(key);
  if (!filePath) return false;
  try {
    const stat = fs.statSync(filePath);
    return stat.isFile() && stat.size > 0;
  } catch {
    return false;
  }
}

function writeAtomic(destPath, buf) {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const tmpPath = `${destPath}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  try {
    fs.writeFileSync(tmpPath, buf);
    fs.renameSync(tmpPath, destPath);
  } catch (err) {
    try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}
    throw err;
  }
}

function extractVideoFrameBuffer(inputSrc, seekSec) {
  return new Promise((resolve, reject) => {
    if (!ffmpegPath || !fs.existsSync(ffmpegPath)) {
      return reject(new Error('ffmpeg binary not available'));
    }
    const args = [
      '-hide_banner',
      '-loglevel', 'error',
      '-ss', String(seekSec),
      '-i', inputSrc,
      '-frames:v', '1',
      '-vf', `scale='min(${THUMB_MAX_DIM},iw)':-2`,
      '-f', 'image2pipe',
      '-vcodec', 'mjpeg',
      '-q:v', '3',
      'pipe:1'
    ];
    execFile(
      ffmpegPath,
      args,
      { encoding: 'buffer', maxBuffer: 12 * 1024 * 1024, windowsHide: true, timeout: 30000 },
      (err, stdout) => {
        if (err) return reject(err);
        if (!stdout || !stdout.length) return reject(new Error('Empty video frame'));
        resolve(stdout);
      }
    );
  });
}

async function generateThumbBufferFromInput(input, type) {
  if (type === 'video') {
    let frameBuf;
    try {
      frameBuf = await extractVideoFrameBuffer(input, 0.5);
    } catch {
      frameBuf = await extractVideoFrameBuffer(input, 0);
    }
    return sharp(frameBuf)
      .resize(THUMB_MAX_DIM, THUMB_MAX_DIM, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: THUMB_QUALITY, effort: 3 })
      .toBuffer();
  }
  return sharp(input, { pages: 1 })
    .rotate()
    .resize(THUMB_MAX_DIM, THUMB_MAX_DIM, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: THUMB_QUALITY, effort: 3 })
    .toBuffer();
}

function ensureThumbForItem(item, uploadsDir, options = {}) {
  const storage = options && options.storage ? options.storage : null;
  const useCloud = Boolean(storage && storage.isConfigured());
  const key = getThumbKey(item);
  const destPath = getThumbFilePath(key);
  if (!destPath) return Promise.resolve(null);
  if (thumbExists(key)) return Promise.resolve(destPath);
  if (inFlight.has(key)) return inFlight.get(key);

  const rel = String(item.filename || (Array.isArray(item.files) && item.files[0]) || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '');
  if (!rel) return Promise.resolve(null);

  const job = runWithLimit(async () => {
    if (thumbExists(key)) return destPath;

    if (useCloud) {
      const b2ThumbKey = getThumbB2Key(key);
      // 1. Check if thumbnail already exists in B2
      try {
        const cachedBuf = await storage.getBuffer(b2ThumbKey);
        if (cachedBuf && cachedBuf.length > 0) {
          writeAtomic(destPath, cachedBuf);
          return destPath;
        }
      } catch {}

      // 2. Generate from B2 source object
      const b2SourceKey = storage.normalizeKey(`uploads/${rel}`);
      let thumbBuf = null;
      if (item.type === 'video') {
        // Use a short-lived signed URL so ffmpeg reads only needed bytes via HTTP Range
        const signedUrl = await storage.getSignedDownloadUrl(b2SourceKey, { expiresIn: 600 });
        thumbBuf = await generateThumbBufferFromInput(signedUrl, 'video');
      } else {
        const srcBuf = await storage.getBuffer(b2SourceKey);
        if (!srcBuf || !srcBuf.length) return null;
        thumbBuf = await generateThumbBufferFromInput(srcBuf, item.type);
      }

      if (thumbBuf && thumbBuf.length > 0) {
        writeAtomic(destPath, thumbBuf);
        try {
          await storage.putBuffer(b2ThumbKey, thumbBuf, 'image/webp', {
            cacheControl: 'public, max-age=31536000, immutable'
          });
        } catch {}
        return destPath;
      }
      return null;
    }

    // Local disk fallback mode
    const uploadsResolved = path.resolve(uploadsDir);
    const srcPath = path.resolve(uploadsResolved, rel);
    if (!srcPath.startsWith(uploadsResolved + path.sep) || !fs.existsSync(srcPath)) {
      return null;
    }
    const buf = await generateThumbBufferFromInput(srcPath, item.type);
    writeAtomic(destPath, buf);
    return destPath;
  }).finally(() => {
    inFlight.delete(key);
  });

  inFlight.set(key, job);
  return job;
}

async function generateAndStoreThumbFromLocalFile(item, localSrcPath, options = {}) {
  const storage = options && options.storage ? options.storage : null;
  const useCloud = Boolean(storage && storage.isConfigured());
  const key = getThumbKey(item);
  const destPath = getThumbFilePath(key);
  if (!key || !destPath || !localSrcPath || !fs.existsSync(localSrcPath)) return null;

  const buf = await generateThumbBufferFromInput(localSrcPath, item.type);
  if (!buf || !buf.length) return null;
  writeAtomic(destPath, buf);
  if (useCloud) {
    await storage.putBuffer(getThumbB2Key(key), buf, 'image/webp', {
      cacheControl: 'public, max-age=31536000, immutable'
    });
  }
  return destPath;
}

async function removeThumbForItem(item, options = {}) {
  const storage = options && options.storage ? options.storage : null;
  const useCloud = Boolean(storage && storage.isConfigured());
  const key = getThumbKey(item);
  const filePath = getThumbFilePath(key);
  if (filePath) {
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {}
  }
  if (useCloud && key) {
    try {
      await storage.deleteObject(getThumbB2Key(key));
    } catch {}
  }
}

let warming = false;
async function warmMissingThumbs(items, uploadsDir, options = {}) {
  if (warming) return { skipped: true };
  warming = true;
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
  const storage = options && options.storage ? options.storage : null;
  let generated = 0;
  let existing = 0;
  let failed = 0;
  try {
    const list = Array.isArray(items) ? items : [];
    const total = list.length;
    let index = 0;
    const workerCount = 2;

    const worker = async () => {
      while (index < total) {
        const currentIdx = index++;
        const item = list[currentIdx];
        const key = getThumbKey(item);
        if (!key) {
          failed++;
          continue;
        }
        if (thumbExists(key)) {
          existing++;
          if (onProgress) onProgress({ done: generated + existing + failed, total, generated, existing, failed });
          continue;
        }
        try {
          const out = await ensureThumbForItem(item, uploadsDir, { storage });
          if (out) generated++;
          else failed++;
        } catch {
          failed++;
        }
        if (onProgress) onProgress({ done: generated + existing + failed, total, generated, existing, failed });
      }
    };

    const workers = [];
    for (let i = 0; i < workerCount; i++) workers.push(worker());
    await Promise.all(workers);
    return { total, generated, existing, failed };
  } finally {
    warming = false;
  }
}

module.exports = {
  THUMBS_DIR,
  getThumbKey,
  isValidThumbKey,
  getThumbFilePath,
  getThumbB2Key,
  getThumbUrl,
  thumbExists,
  ensureThumbForItem,
  generateAndStoreThumbFromLocalFile,
  removeThumbForItem,
  warmMissingThumbs
};
