require('dotenv').config();

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const compression = require('compression');
const storage = require('./storage');
const thumbs = require('./thumbs');

const PORT = Number(process.env.PORT) || 3000;
const ROOT_DIR = __dirname;
const DATA_DIR = path.join(ROOT_DIR, 'data');
const UPLOADS_DIR = path.join(ROOT_DIR, 'uploads');
const MEDIA_DB_PATH = path.join(DATA_DIR, 'media.json');
const TAGS_DB_PATH = path.join(DATA_DIR, 'tags.json');

const USE_CLOUD_STORAGE = storage.isConfigured();
const TEMP_UPLOAD_DIR = USE_CLOUD_STORAGE
  ? path.join(os.tmpdir(), 'private-chat-uploads')
  : UPLOADS_DIR;

const B2_MEDIA_DB_KEY = 'data/media.json';
const B2_TAGS_DB_KEY = 'data/tags.json';
const B2_THUMBS_PREFIX = 'data/thumbs';
const B2_UPLOADS_PREFIX = 'uploads';

const UPLOAD_PIN = String(process.env.UPLOAD_PIN || '').trim();

// Ensure local directories exist (for temp uploads in cloud mode, or storage in local mode)
fs.mkdirSync(TEMP_UPLOAD_DIR, { recursive: true });
if (!USE_CLOUD_STORAGE) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  if (!fs.existsSync(MEDIA_DB_PATH)) {
    fs.writeFileSync(MEDIA_DB_PATH, JSON.stringify([], null, 2), 'utf8');
  }
  if (!fs.existsSync(TAGS_DB_PATH)) {
    fs.writeFileSync(TAGS_DB_PATH, JSON.stringify([], null, 2), 'utf8');
  }
}

const BASE_MEDIA_TAGS = ['image', 'gif', 'video', 'sticker'];
const MEDIA_TYPE_FOLDERS = {
  image: 'images',
  gif: 'gifs',
  video: 'videos',
  sticker: 'stickers'
};
const FOLDER_TO_MEDIA_TYPE = {
  image: 'image',
  images: 'image',
  photo: 'image',
  photos: 'image',
  gif: 'gif',
  gifs: 'gif',
  video: 'video',
  videos: 'video',
  sticker: 'sticker',
  stickers: 'sticker'
};
const BASE_FOLDER_PATHS = new Set(
  Object.values(MEDIA_TYPE_FOLDERS).map((name) => path.resolve(UPLOADS_DIR, name))
);

if (!USE_CLOUD_STORAGE) {
  for (const folder of Object.values(MEDIA_TYPE_FOLDERS)) {
    fs.mkdirSync(path.join(UPLOADS_DIR, folder), { recursive: true });
  }
}

function cleanTagName(value) {
  return String(value || '')
    .replace(/^#+/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24);
}

function normalizeTagList(input) {
  const rawList = Array.isArray(input) ? input : String(input || '').split(',');
  const out = [];
  const seen = new Set();
  for (const raw of rawList) {
    const tag = cleanTagName(raw);
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out;
}

function parseTagPayload(value) {
  if (Array.isArray(value)) return normalizeTagList(value);
  if (typeof value !== 'string' || !value.trim()) return [];
  const trimmed = value.trim();
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return normalizeTagList(parsed);
    } catch {}
  }
  return normalizeTagList(trimmed.split(','));
}

// ==================== DB CACHE & SERIALIZED PERSISTENCE ====================
let mediaDbCache = [];
let tagsDbCache = [];
let watchSupported = false;

let cloudWriteChain = Promise.resolve();
let mediaSaveTimer = null;
let mediaDirty = false;
let tagsDirty = false;

function enqueueCloudWrite(label, taskFn) {
  cloudWriteChain = cloudWriteChain
    .then(taskFn)
    .catch((err) => {
      console.error(`[B2] Failed to persist ${label}:`, err && err.message ? err.message : err);
    });
  return cloudWriteChain;
}

function normalizeMediaItem(item) {
  const copy = { ...item };
  const tags = normalizeTagList(Array.isArray(copy.tags) ? copy.tags : (copy.tag ? [copy.tag] : []));
  if (!tags.length) tags.push(copy.type || 'image');
  copy.tags = tags;
  if (!copy.tag) copy.tag = copy.type || tags[0];
  if (copy.filename) {
    copy.filename = String(copy.filename).replace(/\\/g, '/').replace(/^\/+/, '');
  }
  if (Array.isArray(copy.files)) {
    copy.files = Array.from(new Set(
      copy.files
        .map((f) => String(f || '').replace(/\\/g, '/').replace(/^\/+/, ''))
        .filter(Boolean)
    ));
    if (!copy.files.length && copy.filename) copy.files = [copy.filename];
  } else if (copy.filename) {
    copy.files = [copy.filename];
  }
  return copy;
}

function cloneItem(item) {
  return {
    ...item,
    tags: Array.isArray(item.tags) ? item.tags.slice() : [],
    ...(Array.isArray(item.files) ? { files: item.files.slice() } : {})
  };
}

function getMediaDbCached() {
  return mediaDbCache;
}

function loadMediaDb() {
  return mediaDbCache.map(cloneItem);
}

function flushMediaDbSyncOrCloud() {
  const snapshot = mediaDbCache.map(cloneItem);
  mediaDirty = false;
  if (mediaSaveTimer) {
    clearTimeout(mediaSaveTimer);
    mediaSaveTimer = null;
  }
  if (USE_CLOUD_STORAGE) {
    return enqueueCloudWrite(B2_MEDIA_DB_KEY, () => storage.putJson(B2_MEDIA_DB_KEY, snapshot));
  }
  fs.writeFileSync(MEDIA_DB_PATH, JSON.stringify(snapshot, null, 2), 'utf8');
  return Promise.resolve();
}

function saveMediaDb(items, options = {}) {
  const { debounceMs = 0 } = options;
  const list = Array.isArray(items) ? items : [];
  mediaDbCache = list.map((item) => normalizeMediaItem(cloneItem(item)));
  mediaDirty = true;

  if (!USE_CLOUD_STORAGE) {
    fs.writeFileSync(MEDIA_DB_PATH, JSON.stringify(mediaDbCache, null, 2), 'utf8');
    mediaDirty = false;
    return;
  }

  if (debounceMs > 0) {
    if (mediaSaveTimer) clearTimeout(mediaSaveTimer);
    mediaSaveTimer = setTimeout(() => {
      mediaSaveTimer = null;
      if (mediaDirty) flushMediaDbSyncOrCloud();
    }, debounceMs);
    if (typeof mediaSaveTimer.unref === 'function') mediaSaveTimer.unref();
    return;
  }

  flushMediaDbSyncOrCloud();
}

function loadTagsDb() {
  return tagsDbCache.slice();
}

function saveTagsDb(tags) {
  const normalized = normalizeTagList(tags);
  tagsDbCache = normalized.slice();
  if (!USE_CLOUD_STORAGE) {
    fs.writeFileSync(TAGS_DB_PATH, JSON.stringify(normalized, null, 2), 'utf8');
    tagsDirty = false;
    return;
  }
  tagsDirty = true;
  const snapshot = normalized.slice();
  enqueueCloudWrite(B2_TAGS_DB_KEY, async () => {
    await storage.putJson(B2_TAGS_DB_KEY, snapshot);
    tagsDirty = false;
  });
}

function collectCustomTags() {
  const merged = [];
  const seen = new Set();
  const add = (tag) => {
    const clean = cleanTagName(tag);
    if (!clean) return;
    const key = clean.toLowerCase();
    if (BASE_MEDIA_TAGS.includes(key) || seen.has(key)) return;
    seen.add(key);
    merged.push(clean);
  };
  loadTagsDb().forEach(add);
  getMediaDbCached().forEach((item) => (item.tags || []).forEach(add));
  return merged;
}

function registerCustomTags(tags) {
  const existing = loadTagsDb();
  const known = new Set(existing.map((t) => t.toLowerCase()));
  let changed = false;
  for (const raw of tags || []) {
    const tag = cleanTagName(raw);
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (BASE_MEDIA_TAGS.includes(key) || known.has(key)) continue;
    known.add(key);
    existing.push(tag);
    changed = true;
  }
  if (changed) saveTagsDb(existing);
}

function generatePin() {
  return String(crypto.randomInt(100, 1000));
}

const VIDEO_EXTENSIONS = ['.mp4', '.webm', '.mov', '.m4v', '.3gp', '.3g2', '.mkv', '.ogv', '.ogg', '.mpeg', '.mpg', '.avi'];
const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.apng', '.avif', '.heic', '.heif', '.bmp', '.jfif', '.tif', '.tiff'];
const GIF_EXTENSIONS = ['.gif'];
const EXT_TO_MIME = {
  '.gif': 'image/gif',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.jfif': 'image/jpeg',
  '.webp': 'image/webp',
  '.apng': 'image/apng',
  '.avif': 'image/avif',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.bmp': 'image/bmp',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.3gp': 'video/3gpp',
  '.3g2': 'video/3gpp2',
  '.mkv': 'video/x-matroska',
  '.ogv': 'video/ogg',
  '.ogg': 'video/ogg',
  '.mpeg': 'video/mpeg',
  '.mpg': 'video/mpeg',
  '.avi': 'video/x-msvideo'
};

function sanitizeFolderSegment(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/^#+/, '')
    .replace(/[^a-z0-9 _-]+/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 24);
}

function toPosixRelative(absPath) {
  return path.relative(UPLOADS_DIR, absPath).split(path.sep).join('/');
}

function toB2UploadKey(relPosixPath) {
  return storage.normalizeKey(`${B2_UPLOADS_PREFIX}/${String(relPosixPath || '').replace(/\\/g, '/')}`);
}

function toUploadUrl(relPosixPath) {
  const normalized = String(relPosixPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  return '/uploads/' + normalized.split('/').filter(Boolean).map(encodeURIComponent).join('/');
}

function guessMimeFromExt(ext) {
  return EXT_TO_MIME[String(ext || '').toLowerCase()] || 'application/octet-stream';
}

function isSupportedMediaFilename(filename) {
  if (!filename || filename.startsWith('.')) return false;
  const lower = filename.toLowerCase();
  if (lower === 'thumbs.db' || lower === 'desktop.ini') return false;
  const ext = path.extname(lower);
  return IMAGE_EXTENSIONS.includes(ext) || VIDEO_EXTENSIONS.includes(ext) || GIF_EXTENSIONS.includes(ext);
}

function getUniqueFilePath(targetDir, desiredName) {
  fs.mkdirSync(targetDir, { recursive: true });
  const ext = path.extname(desiredName);
  const base = path.basename(desiredName, ext);
  let candidate = path.join(targetDir, desiredName);
  let i = 2;
  while (fs.existsSync(candidate)) {
    candidate = path.join(targetDir, `${base}-${i}${ext}`);
    i++;
  }
  return candidate;
}

function moveFileSafely(srcPath, destDir, desiredName) {
  const destPath = getUniqueFilePath(destDir, desiredName);
  try {
    fs.renameSync(srcPath, destPath);
  } catch (err) {
    if (err && err.code === 'EXDEV') {
      fs.copyFileSync(srcPath, destPath);
      fs.unlinkSync(srcPath);
    } else {
      throw err;
    }
  }
  return destPath;
}

function safeUnlink(filePath) {
  try {
    if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {}
}

function getItemFiles(item) {
  const list = [];
  const seen = new Set();
  const add = (p) => {
    const rel = String(p || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!rel || seen.has(rel)) return;
    seen.add(rel);
    list.push(rel);
  };
  if (Array.isArray(item && item.files)) item.files.forEach(add);
  if (item && item.filename) add(item.filename);
  return list;
}

function getItemCustomTags(item) {
  return normalizeTagList(
    (Array.isArray(item && item.tags) ? item.tags : [])
      .filter((t) => !BASE_MEDIA_TAGS.includes(String(t).toLowerCase()))
  );
}

async function ensureTagFolder(type, tag) {
  const typeFolder = MEDIA_TYPE_FOLDERS[type] || 'images';
  const seg = sanitizeFolderSegment(tag);
  if (!seg || BASE_MEDIA_TAGS.includes(seg)) return null;
  const rel = `${typeFolder}/${seg}`;
  if (USE_CLOUD_STORAGE) {
    await storage.ensureFolderMarker(`${B2_UPLOADS_PREFIX}/${rel}`);
    return rel;
  }
  const dir = path.join(UPLOADS_DIR, typeFolder, seg);
  fs.mkdirSync(dir, { recursive: true });
  return toPosixRelative(dir);
}

function getActiveTagFolderKeys() {
  const keys = new Set();
  for (const tag of loadTagsDb()) {
    const seg = sanitizeFolderSegment(tag);
    if (seg) keys.add(seg);
  }
  return keys;
}

function isActiveTagFolder(dirPath) {
  const uploadsResolved = path.resolve(UPLOADS_DIR);
  const resolved = path.resolve(dirPath);
  if (!resolved.startsWith(uploadsResolved + path.sep)) return false;
  const rel = path.relative(uploadsResolved, resolved).split(path.sep);
  if (rel.length !== 2) return false;
  if (!FOLDER_TO_MEDIA_TYPE[rel[0].toLowerCase()]) return false;
  const segKey = sanitizeFolderSegment(rel[1]);
  if (!segKey) return false;
  return getActiveTagFolderKeys().has(segKey);
}

function isRootTypeFolderRel(relPosixPath) {
  const parts = String(relPosixPath || '').replace(/\\/g, '/').split('/').filter(Boolean);
  return parts.length === 2 && Boolean(FOLDER_TO_MEDIA_TYPE[parts[0].toLowerCase()]);
}

function getRelDirPosix(relPosixPath) {
  const parts = String(relPosixPath || '').replace(/\\/g, '/').split('/').filter(Boolean);
  return parts.slice(0, -1).join('/').toLowerCase();
}

function itemHasFileInTagFolder(item, tagKey, tagFolderKey, targetType) {
  const files = getItemFiles(item);
  const uploadsResolved = USE_CLOUD_STORAGE ? null : path.resolve(UPLOADS_DIR);
  for (const rel of files) {
    const parts = rel.split('/').filter(Boolean);
    if (parts.length < 3) continue;
    const firstType = FOLDER_TO_MEDIA_TYPE[parts[0].toLowerCase()];
    if (!firstType) continue;
    if (targetType && targetType !== 'all' && firstType !== targetType && !(targetType === 'sticker' && isStickerItem(item))) {
      continue;
    }
    const dirTags = parts.slice(1, -1);
    const matches = dirTags.some((seg) => {
      const segLower = seg.toLowerCase();
      const segSan = sanitizeFolderSegment(seg);
      return segLower === tagKey || (tagFolderKey && segSan === tagFolderKey);
    });
    if (!matches) continue;
    if (USE_CLOUD_STORAGE) {
      return true;
    }
    const abs = path.resolve(uploadsResolved, rel);
    if (abs.startsWith(uploadsResolved + path.sep) && fs.existsSync(abs)) {
      return true;
    }
  }
  return false;
}

function dedupeMediaItems(items) {
  const out = [];
  const seenKeys = new Set();
  for (const item of items) {
    const key = item.hash ? `hash:${item.hash}` : (item.url ? `url:${item.url}` : `id:${item.id}`);
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    out.push(item);
  }
  return out;
}

const fileHashCache = new Map();
const HASH_CHUNK_SIZE = 64 * 1024;

function computeFileHashSync(absPath) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(absPath, 'r');
  try {
    const buf = Buffer.allocUnsafe(HASH_CHUNK_SIZE);
    let bytesRead = 0;
    while ((bytesRead = fs.readSync(fd, buf, 0, HASH_CHUNK_SIZE, null)) > 0) {
      hash.update(bytesRead === HASH_CHUNK_SIZE ? buf : buf.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function computeFileHashAsync(absPath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(absPath, { highWaterMark: HASH_CHUNK_SIZE });
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function getFileHashCached(absPath, statInfo = null) {
  try {
    const stat = statInfo || fs.statSync(absPath);
    const cacheKey = `${absPath}|${stat.size}|${Math.round(stat.mtimeMs || 0)}`;
    if (fileHashCache.has(cacheKey)) return fileHashCache.get(cacheKey);
    const digest = computeFileHashSync(absPath);
    if (fileHashCache.size > 5000) fileHashCache.clear();
    fileHashCache.set(cacheKey, digest);
    return digest;
  } catch {
    return null;
  }
}

function findFileWithHashInDir(dirPath, targetHash) {
  if (!targetHash || !fs.existsSync(dirPath)) return null;
  let entries = [];
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return null;
  }
  for (const entry of entries) {
    if (!entry.isFile() || !isSupportedMediaFilename(entry.name)) continue;
    const abs = path.join(dirPath, entry.name);
    if (getFileHashCached(abs) === targetHash) return abs;
  }
  return null;
}

function copyFileSafely(srcPath, destDir, desiredName, knownHash = null) {
  fs.mkdirSync(destDir, { recursive: true });
  const existingSame = findFileWithHashInDir(destDir, knownHash || getFileHashCached(srcPath));
  if (existingSame) return existingSame;
  const destPath = getUniqueFilePath(destDir, desiredName);
  fs.copyFileSync(srcPath, destPath);
  return destPath;
}

function removeFileSafe(absPath, keepActiveTagFolder = true) {
  const uploadsResolved = path.resolve(UPLOADS_DIR);
  const resolved = path.resolve(absPath);
  if (!resolved.startsWith(uploadsResolved + path.sep)) return false;
  try {
    if (fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
      if (keepActiveTagFolder) pruneEmptyParentDirs(path.dirname(resolved));
      return true;
    }
  } catch {}
  return false;
}

async function deleteTagFolder(tag) {
  const targetFolderKey = sanitizeFolderSegment(tag);
  const targetKey = cleanTagName(tag).toLowerCase();
  if (!targetFolderKey && !targetKey) return;

  if (USE_CLOUD_STORAGE) {
    for (const typeFolder of Object.values(MEDIA_TYPE_FOLDERS)) {
      const prefix = `${B2_UPLOADS_PREFIX}/${typeFolder}`;
      const objects = await storage.listObjects(prefix);
      for (const obj of objects) {
        const rel = obj.key.replace(/^uploads\//, '');
        const parts = rel.split('/').filter(Boolean);
        if (parts.length < 2) continue;
        const folderName = parts[1];
        const segLower = folderName.toLowerCase();
        const segSan = sanitizeFolderSegment(folderName);
        if (segLower === targetKey || (targetFolderKey && segSan === targetFolderKey)) {
          await storage.deleteObject(obj.key);
        }
      }
      await storage.deleteFolderMarker(`${prefix}/${targetFolderKey}`);
    }
    return;
  }

  const uploadsResolved = path.resolve(UPLOADS_DIR);
  for (const typeFolder of Object.values(MEDIA_TYPE_FOLDERS)) {
    const baseDir = path.join(UPLOADS_DIR, typeFolder);
    let entries = [];
    try {
      entries = fs.readdirSync(baseDir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const segLower = entry.name.toLowerCase();
      const segSan = sanitizeFolderSegment(entry.name);
      if (segLower === targetKey || (targetFolderKey && segSan === targetFolderKey)) {
        const dirPath = path.resolve(baseDir, entry.name);
        if (dirPath.startsWith(uploadsResolved + path.sep) && !BASE_FOLDER_PATHS.has(dirPath)) {
          try {
            fs.rmSync(dirPath, { recursive: true, force: true });
          } catch {}
        }
      }
    }
  }
}

async function syncItemFilesWithTags(item) {
  const existingRels = getItemFiles(item);
  if (!existingRels.length) return false;

  const baseName = path.posix.basename(existingRels[0]);
  const type = item.type || 'image';
  const typeFolder = MEDIA_TYPE_FOLDERS[type] || 'images';
  const customTags = getItemCustomTags(item);
  const contentType = item.mimetype || guessMimeFromExt(path.extname(baseName));

  if (USE_CLOUD_STORAGE) {
    const srcRel = existingRels[0];
    const srcKey = toB2UploadKey(srcRel);
    const desiredRels = [];
    const desiredKeySet = new Set();

    if (customTags.length > 0) {
      const seenFolderKeys = new Set();
      for (const tag of customTags) {
        const seg = sanitizeFolderSegment(tag);
        if (!seg || BASE_MEDIA_TAGS.includes(seg) || seenFolderKeys.has(seg)) continue;
        seenFolderKeys.add(seg);

        const alreadyHere = existingRels.find((rel) => {
          const parts = rel.split('/').filter(Boolean);
          return parts.length === 3 &&
            parts[0].toLowerCase() === typeFolder.toLowerCase() &&
            sanitizeFolderSegment(parts[1]) === seg;
        });

        let targetRel;
        if (alreadyHere) {
          targetRel = alreadyHere;
        } else {
          targetRel = `${typeFolder}/${seg}/${baseName}`;
          const destKey = toB2UploadKey(targetRel);
          if (destKey !== srcKey) {
            await storage.copyObject(srcKey, destKey, contentType);
          }
        }
        const normKey = toB2UploadKey(targetRel);
        if (!desiredKeySet.has(normKey)) {
          desiredKeySet.add(normKey);
          desiredRels.push(targetRel);
        }
      }
    } else {
      const alreadyRoot = existingRels.find((rel) => {
        const parts = rel.split('/').filter(Boolean);
        return parts.length === 2 && parts[0].toLowerCase() === typeFolder.toLowerCase();
      });
      const targetRel = alreadyRoot || `${typeFolder}/${baseName}`;
      const destKey = toB2UploadKey(targetRel);
      if (destKey !== srcKey) {
        await storage.copyObject(srcKey, destKey, contentType);
      }
      desiredKeySet.add(destKey);
      desiredRels.push(targetRel);
    }

    // Delete copies in B2 that are no longer part of desired folders
    for (const oldRel of existingRels) {
      const oldKey = toB2UploadKey(oldRel);
      if (!desiredKeySet.has(oldKey)) {
        await storage.deleteObject(oldKey);
      }
    }

    item.files = desiredRels;
    item.filename = desiredRels[0];
    item.url = toUploadUrl(desiredRels[0]);
    return true;
  }

  // Local disk mode
  const uploadsResolved = path.resolve(UPLOADS_DIR);
  const existingLocalRels = existingRels.filter((rel) => {
    const abs = path.resolve(uploadsResolved, rel);
    return abs.startsWith(uploadsResolved + path.sep) && fs.existsSync(abs);
  });
  if (!existingLocalRels.length) return false;

  const srcAbs = path.resolve(uploadsResolved, existingLocalRels[0]);
  const fileHash = item.hash || getFileHashCached(srcAbs);

  const desiredRelPaths = [];
  const desiredAbsSet = new Set();

  if (customTags.length > 0) {
    const seenFolderKeys = new Set();
    for (const tag of customTags) {
      const seg = sanitizeFolderSegment(tag);
      if (!seg || BASE_MEDIA_TAGS.includes(seg) || seenFolderKeys.has(seg)) continue;
      seenFolderKeys.add(seg);
      const targetDir = path.join(UPLOADS_DIR, typeFolder, seg);
      fs.mkdirSync(targetDir, { recursive: true });

      const alreadyHere = existingLocalRels.find((rel) => {
        const parts = rel.split('/').filter(Boolean);
        return parts.length === 3 &&
          parts[0].toLowerCase() === typeFolder.toLowerCase() &&
          sanitizeFolderSegment(parts[1]) === seg;
      });

      const chosenAbs = alreadyHere
        ? path.resolve(uploadsResolved, alreadyHere)
        : copyFileSafely(srcAbs, targetDir, path.basename(existingLocalRels[0]), fileHash);

      const chosenResolved = path.resolve(chosenAbs);
      if (!desiredAbsSet.has(chosenResolved)) {
        desiredAbsSet.add(chosenResolved);
        desiredRelPaths.push(toPosixRelative(chosenResolved));
      }
    }
  } else {
    const targetDir = path.join(UPLOADS_DIR, typeFolder);
    fs.mkdirSync(targetDir, { recursive: true });
    const alreadyRoot = existingLocalRels.find((rel) => {
      const parts = rel.split('/').filter(Boolean);
      return parts.length === 2 && parts[0].toLowerCase() === typeFolder.toLowerCase();
    });
    const chosenAbs = alreadyRoot
      ? path.resolve(uploadsResolved, alreadyRoot)
      : copyFileSafely(srcAbs, targetDir, path.basename(existingLocalRels[0]), fileHash);
    const chosenResolved = path.resolve(chosenAbs);
    desiredAbsSet.add(chosenResolved);
    desiredRelPaths.push(toPosixRelative(chosenResolved));
  }

  for (const oldRel of existingLocalRels) {
    const oldAbs = path.resolve(uploadsResolved, oldRel);
    if (!desiredAbsSet.has(oldAbs)) {
      removeFileSafe(oldAbs, true);
    }
  }

  item.files = desiredRelPaths;
  item.filename = desiredRelPaths[0];
  item.url = toUploadUrl(desiredRelPaths[0]);
  if (fileHash) item.hash = fileHash;
  return true;
}

function pruneEmptyParentDirs(dirPath) {
  const uploadsResolved = path.resolve(UPLOADS_DIR);
  let current = path.resolve(dirPath);
  while (
    current.startsWith(uploadsResolved + path.sep) &&
    !BASE_FOLDER_PATHS.has(current) &&
    !isActiveTagFolder(current)
  ) {
    try {
      const entries = fs.readdirSync(current);
      if (entries.length > 0) break;
      fs.rmdirSync(current);
      current = path.dirname(current);
    } catch {
      break;
    }
  }
}

function inferTypeAndTagsFromRelPath(relPosixPath) {
  const parts = String(relPosixPath || '').replace(/\\/g, '/').split('/').filter(Boolean);
  const fileName = parts[parts.length - 1] || '';
  const dirParts = parts.slice(0, -1);
  const ext = path.extname(fileName).toLowerCase();

  let type;
  let tagDirs = [];
  if (dirParts.length >= 1 && FOLDER_TO_MEDIA_TYPE[dirParts[0].toLowerCase()]) {
    type = FOLDER_TO_MEDIA_TYPE[dirParts[0].toLowerCase()];
    tagDirs = dirParts.slice(1);
  } else {
    type = detectMediaType(guessMimeFromExt(ext), fileName);
    tagDirs = dirParts;
  }

  const customTags = normalizeTagList(
    tagDirs
      .map((seg) => cleanTagName(seg))
      .filter((t) => t && !BASE_MEDIA_TAGS.includes(t.toLowerCase()))
  );
  const tags = normalizeTagList([type, ...customTags]);
  return { type, tags, customTags };
}

function walkMediaFiles(dirPath, out = []) {
  let entries = [];
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      walkMediaFiles(full, out);
    } else if (entry.isFile() && isSupportedMediaFilename(entry.name)) {
      try {
        const stat = fs.statSync(full);
        out.push({
          absPath: full,
          relPosix: toPosixRelative(full),
          name: entry.name,
          size: stat.size,
          mtimeMs: Math.round(stat.mtimeMs || Date.now())
        });
      } catch {}
    }
  }
  return out;
}

let lastSyncAt = 0;
let syncingNow = false;
let ignoreWatchUntil = 0;

function suppressWatchBriefly(ms = 900) {
  ignoreWatchUntil = Date.now() + ms;
}

async function syncCloudBucketDirectory(options = {}) {
  const { force = false, emit = true } = options;
  const now = Date.now();
  if (syncingNow) return { changed: false };
  if (!force && now - lastSyncAt < 3000) return { changed: false };
  syncingNow = true;
  lastSyncAt = now;

  try {
    const objects = await storage.listObjects(B2_UPLOADS_PREFIX);
    const db = loadMediaDb();
    let changed = false;

    const dbByRel = new Map();
    for (const item of db) {
      for (const rel of getItemFiles(item)) {
        if (!dbByRel.has(rel)) dbByRel.set(rel, item);
      }
    }

    const discoveredCustomTags = [];
    const seenFiles = new Set();
    const byKey = new Map();

    // Also inspect folder markers so empty tag folders appear cleanly as tags
    for (const obj of objects) {
      const rel = obj.key.replace(/^uploads\//, '');
      if (obj.isFolderMarker) {
        const parts = rel.split('/').filter(Boolean);
        if (parts.length >= 2 && FOLDER_TO_MEDIA_TYPE[parts[0].toLowerCase()]) {
          const tag = cleanTagName(parts[1]);
          if (tag && !BASE_MEDIA_TAGS.includes(tag.toLowerCase())) {
            discoveredCustomTags.push(tag);
          }
        }
        continue;
      }

      const fileName = path.posix.basename(rel);
      if (!isSupportedMediaFilename(fileName)) continue;
      seenFiles.add(rel);

      const dbItem = dbByRel.get(rel);
      const inferred = inferTypeAndTagsFromRelPath(rel);
      discoveredCustomTags.push(...inferred.customTags);

      const hashBasis = (dbItem && dbItem.hash)
        ? `hash:${dbItem.hash}`
        : (obj.etag ? `etag:${obj.etag}` : `rel:${rel}`);

      if (!byKey.has(hashBasis)) {
        const type = (dbItem && dbItem.type) || inferred.type;
        const customTags = dbItem
          ? normalizeTagList([...getItemCustomTags(dbItem), ...inferred.customTags])
          : inferred.customTags;
        const tags = normalizeTagList([type, ...customTags]);
        const ext = path.extname(fileName).toLowerCase();
        const entry = dbItem ? cloneItem(dbItem) : {
          id: crypto.randomUUID(),
          originalName: fileName,
          mimetype: guessMimeFromExt(ext),
          type,
          tag: type,
          tags,
          size: obj.size,
          favourite: false,
          createdAt: obj.lastModified || now,
          lastUsedAt: obj.lastModified || now,
          hash: crypto.createHash('sha256').update(`${obj.etag || ''}|${obj.size}|${rel}`).digest('hex')
        };
        entry.type = type;
        entry.tag = type;
        entry.tags = tags;
        entry.filename = rel;
        entry.url = toUploadUrl(rel);
        entry.files = [rel];
        entry.size = obj.size || entry.size;
        byKey.set(hashBasis, entry);

        if (
          !dbItem ||
          dbItem.filename !== entry.filename ||
          dbItem.url !== entry.url ||
          dbItem.size !== entry.size ||
          !Array.isArray(dbItem.files) ||
          dbItem.files.length !== 1 ||
          dbItem.files[0] !== entry.files[0] ||
          (dbItem.tags || []).join('|') !== entry.tags.join('|')
        ) {
          changed = true;
        }
      } else {
        const existing = byKey.get(hashBasis);
        if (!existing.files.includes(rel)) {
          existing.files.push(rel);
          changed = true;
        }
        const mergedCustom = normalizeTagList([
          ...getItemCustomTags(existing),
          ...inferred.customTags
        ]);
        const mergedTags = normalizeTagList([existing.type, ...mergedCustom]);
        if ((existing.tags || []).join('|') !== mergedTags.join('|')) {
          existing.tags = mergedTags;
          changed = true;
        }
        if (dbItem) {
          if (dbItem.favourite) existing.favourite = true;
          if ((dbItem.lastUsedAt || 0) > (existing.lastUsedAt || 0)) existing.lastUsedAt = dbItem.lastUsedAt;
          if ((dbItem.createdAt || Infinity) < (existing.createdAt || Infinity)) existing.createdAt = dbItem.createdAt;
        }
      }
    }

    const nextDb = Array.from(byKey.values());
    if (nextDb.length !== db.length) changed = true;

    if (discoveredCustomTags.length) {
      registerCustomTags(discoveredCustomTags);
    }
    if (changed) {
      saveMediaDb(nextDb);
      if (emit && typeof io !== 'undefined') {
        io.emit('media-library-updated');
      }
    }
    return { changed, total: nextDb.length, duplicatesRemoved: 0 };
  } finally {
    syncingNow = false;
  }
}

function syncUploadsDirectory(options = {}) {
  if (USE_CLOUD_STORAGE) {
    return syncCloudBucketDirectory(options);
  }

  const { force = false, emit = true, migrateLegacy = false } = options;
  const now = Date.now();
  if (syncingNow) return { changed: false };
  if (!force && now - lastSyncAt < 1200) return { changed: false };
  syncingNow = true;
  lastSyncAt = now;

  try {
    for (const folder of Object.values(MEDIA_TYPE_FOLDERS)) {
      fs.mkdirSync(path.join(UPLOADS_DIR, folder), { recursive: true });
    }

    const db = loadMediaDb();
    let changed = false;
    let duplicatesRemoved = 0;

    if (migrateLegacy) {
      for (const item of db) {
        if (!Array.isArray(item.files)) {
          const customTags = getItemCustomTags(item);
          if (customTags.length > 0) {
            suppressWatchBriefly();
            syncItemFilesWithTags(item);
            changed = true;
          }
        }
      }
    }

    const diskFiles = walkMediaFiles(UPLOADS_DIR);
    for (const f of diskFiles) {
      f.hash = getFileHashCached(f.absPath, f);
    }
    const diskMap = new Map(diskFiles.map((f) => [f.relPosix, f]));

    const dbByRel = new Map();
    for (const item of db) {
      for (const rel of getItemFiles(item)) {
        if (!dbByRel.has(rel)) dbByRel.set(rel, item);
      }
    }

    const seenByDirHash = new Map();
    const filesSorted = diskFiles.slice().sort((a, b) => {
      const aDb = dbByRel.get(a.relPosix);
      const bDb = dbByRel.get(b.relPosix);
      const scoreA = (aDb ? 4 : 0) + (aDb && aDb.favourite ? 2 : 0);
      const scoreB = (bDb ? 4 : 0) + (bDb && bDb.favourite ? 2 : 0);
      if (scoreA !== scoreB) return scoreB - scoreA;
      const timeA = (aDb && aDb.createdAt) || a.mtimeMs || 0;
      const timeB = (bDb && bDb.createdAt) || b.mtimeMs || 0;
      return timeA - timeB;
    });

    for (const file of filesSorted) {
      if (!file.hash) continue;
      const dirKey = `${getRelDirPosix(file.relPosix)}|${file.hash}`;
      if (seenByDirHash.has(dirKey)) {
        suppressWatchBriefly();
        if (removeFileSafe(file.absPath, true)) {
          diskMap.delete(file.relPosix);
          duplicatesRemoved++;
          changed = true;
        }
        continue;
      }
      seenByDirHash.set(dirKey, file);
    }

    const taggedTypeHashes = new Set();
    for (const file of diskMap.values()) {
      if (!file.hash) continue;
      if (!isRootTypeFolderRel(file.relPosix)) {
        const info = inferTypeAndTagsFromRelPath(file.relPosix);
        taggedTypeHashes.add(`${info.type}|${file.hash}`);
      }
    }
    for (const file of Array.from(diskMap.values())) {
      if (!file.hash) continue;
      if (isRootTypeFolderRel(file.relPosix)) {
        const info = inferTypeAndTagsFromRelPath(file.relPosix);
        if (taggedTypeHashes.has(`${info.type}|${file.hash}`)) {
          suppressWatchBriefly();
          if (removeFileSafe(file.absPath, true)) {
            diskMap.delete(file.relPosix);
            duplicatesRemoved++;
            changed = true;
          }
        }
      }
    }

    const byHash = new Map();
    const discoveredCustomTags = [];

    const validDiskFiles = Array.from(diskMap.values());
    const orderedEntries = validDiskFiles.slice().sort((a, b) => {
      const aDb = dbByRel.get(a.relPosix);
      const bDb = dbByRel.get(b.relPosix);
      const aTag = isRootTypeFolderRel(a.relPosix) ? 0 : 1;
      const bTag = isRootTypeFolderRel(b.relPosix) ? 0 : 1;
      if (Boolean(aDb) !== Boolean(bDb)) return aDb ? -1 : 1;
      if (aTag !== bTag) return bTag - aTag;
      return ((aDb && aDb.createdAt) || a.mtimeMs || 0) - ((bDb && bDb.createdAt) || b.mtimeMs || 0);
    });

    for (const file of orderedEntries) {
      const dbItem = dbByRel.get(file.relPosix);
      const inferred = inferTypeAndTagsFromRelPath(file.relPosix);
      discoveredCustomTags.push(...inferred.customTags);

      const groupKey = file.hash ? `hash:${file.hash}` : `rel:${file.relPosix}`;
      if (!byHash.has(groupKey)) {
        const type = (dbItem && dbItem.type) || inferred.type;
        const baseTags = dbItem
          ? (isRootTypeFolderRel(file.relPosix) ? getItemCustomTags(dbItem) : inferred.customTags)
          : inferred.customTags;
        const tags = normalizeTagList([type, ...baseTags]);
        const ext = path.extname(file.name).toLowerCase();
        const entry = dbItem ? cloneItem(dbItem) : {
          id: crypto.randomUUID(),
          originalName: file.name,
          mimetype: guessMimeFromExt(ext),
          type,
          tag: type,
          tags,
          size: file.size,
          favourite: false,
          createdAt: file.mtimeMs || now,
          lastUsedAt: file.mtimeMs || now
        };
        entry.type = type;
        entry.tag = type;
        entry.tags = tags;
        entry.filename = file.relPosix;
        entry.url = toUploadUrl(file.relPosix);
        entry.files = [file.relPosix];
        entry.size = file.size;
        if (file.hash) entry.hash = file.hash;
        byHash.set(groupKey, entry);

        if (
          !dbItem ||
          dbItem.filename !== entry.filename ||
          dbItem.url !== entry.url ||
          dbItem.size !== entry.size ||
          dbItem.hash !== entry.hash ||
          !Array.isArray(dbItem.files) ||
          dbItem.files.length !== 1 ||
          dbItem.files[0] !== entry.files[0] ||
          (dbItem.tags || []).join('|') !== entry.tags.join('|')
        ) {
          changed = true;
        }
      } else {
        const existing = byHash.get(groupKey);
        if (!existing.files.includes(file.relPosix)) {
          existing.files.push(file.relPosix);
        }
        const mergedCustom = normalizeTagList([
          ...getItemCustomTags(existing),
          ...inferred.customTags
        ]);
        existing.tags = normalizeTagList([existing.type, ...mergedCustom]);
        if (dbItem) {
          if (dbItem.favourite) existing.favourite = true;
          if ((dbItem.lastUsedAt || 0) > (existing.lastUsedAt || 0)) existing.lastUsedAt = dbItem.lastUsedAt;
          if ((dbItem.createdAt || Infinity) < (existing.createdAt || Infinity)) existing.createdAt = dbItem.createdAt;
        }
        changed = true;
      }
    }

    const nextDb = Array.from(byHash.values());
    if (nextDb.length !== db.length) changed = true;

    if (discoveredCustomTags.length) {
      registerCustomTags(discoveredCustomTags);
    }
    if (changed) {
      saveMediaDb(nextDb);
      setImmediate(() => {
        thumbs.warmMissingThumbs(getMediaDbCached(), UPLOADS_DIR, { storage }).catch(() => {});
      });
      if (emit && typeof io !== 'undefined') {
        io.emit('media-library-updated');
      }
    }
    return { changed, total: nextDb.length, duplicatesRemoved };
  } finally {
    syncingNow = false;
  }
}

function detectMediaType(mimetype, filename) {
  const ext = path.extname(filename || '').toLowerCase();
  const mime = String(mimetype || '').toLowerCase();
  if (mime === 'image/gif' || GIF_EXTENSIONS.includes(ext)) return 'gif';
  if (mime.startsWith('video/') || VIDEO_EXTENSIONS.includes(ext)) return 'video';
  return 'image';
}

function resolveUploadType(requestedTag, mimetype, filename) {
  const tag = String(requestedTag || '').trim().toLowerCase();
  const detected = detectMediaType(mimetype, filename);
  if (tag === 'video' || tag === 'videos') return detected === 'video' ? 'video' : detected;
  if (tag === 'gif' || tag === 'gifs') return detected === 'video' ? 'video' : 'gif';
  if (tag === 'sticker' || tag === 'stickers') return detected === 'video' ? 'video' : 'sticker';
  if (tag === 'image' || tag === 'images' || tag === 'photo' || tag === 'photos') {
    return detected === 'video' ? 'video' : 'image';
  }
  return detected;
}

function isStickerItem(item) {
  return item.type === 'sticker' || (Array.isArray(item.tags) && item.tags.some((t) => String(t).toLowerCase() === 'sticker'));
}

// ==================== EXPRESS + SOCKET.IO SETUP ====================
const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);
const io = new Server(server, {
  maxHttpBufferSize: 50 * 1024 * 1024,
  pingInterval: 25000,
  pingTimeout: 60000
});

app.use(compression({
  threshold: 1024,
  filter: (req, res) => {
    if (req.path && (req.path.startsWith('/uploads/') || req.path.startsWith('/thumbs/'))) {
      return false;
    }
    return compression.filter(req, res);
  }
}));
app.use(express.json());
app.use(express.static(path.join(ROOT_DIR, 'public'), {
  setHeaders: (res, filePath) => {
    if (/\.(html|js|css)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    }
  }
}));

// Serve thumbnails from fast ephemeral cache, falling back to B2 / on-demand generation
app.use('/thumbs', express.static(thumbs.THUMBS_DIR, {
  maxAge: '365d',
  immutable: true,
  etag: true
}));
app.get('/thumbs/:name', async (req, res) => {
  const raw = String(req.params.name || '');
  const key = raw.endsWith('.webp') ? raw.slice(0, -5) : raw;
  if (!thumbs.isValidThumbKey(key)) return res.status(404).end();

  const item = getMediaDbCached().find((m) => thumbs.getThumbKey(m) === key);
  if (!item) return res.status(404).end();

  try {
    const filePath = await thumbs.ensureThumbForItem(item, UPLOADS_DIR, { storage });
    if (filePath && fs.existsSync(filePath)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      return res.sendFile(filePath);
    }
  } catch {}
  return res.redirect(302, item.url);
});

// Serve full original high-quality media files.
// In cloud mode (Backblaze B2), redirect 302 to a cached presigned GET URL so browsers stream
// original bytes directly from B2 with native HTTP Range support & zero Render bandwidth overhead.
if (USE_CLOUD_STORAGE) {
  app.get('/uploads/*', async (req, res) => {
    try {
      const rawWildcard = String(req.params[0] || '');
      const decodedSegments = rawWildcard.split('/').filter(Boolean).map((seg) => {
        try { return decodeURIComponent(seg); } catch { return seg; }
      });
      const rel = storage.normalizeKey(decodedSegments.join('/'));
      if (!rel) return res.status(404).end();

      const b2Key = storage.normalizeKey(`${B2_UPLOADS_PREFIX}/${rel}`);
      const isDownload = String(req.query.download || '') === '1';
      const downloadName = isDownload
        ? String(req.query.name || path.posix.basename(rel))
        : null;
      const inferredMime = guessMimeFromExt(path.extname(rel));
      const contentType = inferredMime && inferredMime !== 'application/octet-stream'
        ? inferredMime
        : null;

      const signedUrl = await storage.getSignedDownloadUrl(b2Key, {
        downloadFilename: downloadName,
        contentType
      });
      res.setHeader('Cache-Control', isDownload ? 'private, no-store' : 'private, max-age=900');
      return res.redirect(302, signedUrl);
    } catch (err) {
      console.error('[B2] Signed URL error:', err && err.message ? err.message : err);
      return res.status(404).end();
    }
  });
} else {
  app.use('/uploads', express.static(UPLOADS_DIR, {
    maxAge: '7d',
    etag: true
  }));
}

// Multer temp storage (files are uploaded untouched in full original quality)
const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, TEMP_UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const safeExt = /^\.[a-z0-9]{1,10}$/.test(ext) ? ext : '';
    const unique = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${safeExt}`;
    cb(null, unique);
  }
});

const upload = multer({
  storage: uploadStorage,
  limits: { fileSize: 300 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const mime = String(file.mimetype || '').toLowerCase();
    const ext = path.extname(file.originalname || '').toLowerCase();
    const ok =
      mime.startsWith('image/') ||
      mime.startsWith('video/') ||
      IMAGE_EXTENSIONS.includes(ext) ||
      VIDEO_EXTENSIONS.includes(ext) ||
      GIF_EXTENSIONS.includes(ext);
    if (!ok) {
      return cb(new Error('Only image, GIF, sticker, and video files are supported.'));
    }
    cb(null, true);
  }
});

// ==================== REST API ====================
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    storage: storage.getPublicConfigSummary(),
    uptime: Math.round(process.uptime())
  });
});

app.get('/api/info', (_req, res) => {
  res.json({
    port: PORT,
    storage: storage.getPublicConfigSummary().provider,
    roomRetentionMs: ROOM_RETENTION_MS
  });
});

// Server-side Developer Upload PIN verification (never exposes PIN in frontend code or GitHub)
const pinFailTracker = new Map();
app.post('/api/auth/verify-upload-pin', (req, res) => {
  if (!UPLOAD_PIN) {
    return res.status(503).json({
      ok: false,
      error: 'Upload PIN is not configured on the server. Set UPLOAD_PIN in environment variables.'
    });
  }

  const clientIp = req.ip || 'unknown';
  const now = Date.now();
  const state = pinFailTracker.get(clientIp);
  if (state && state.lockUntil && state.lockUntil > now) {
    const waitSec = Math.ceil((state.lockUntil - now) / 1000);
    return res.status(429).json({
      ok: false,
      error: `Too many attempts. Try again in ${waitSec}s.`
    });
  }

  const entered = String((req.body && req.body.pin) || '').trim();
  const a = Buffer.from(entered, 'utf8');
  const b = Buffer.from(UPLOAD_PIN, 'utf8');
  const match = a.length === b.length && crypto.timingSafeEqual(a, b);

  if (match) {
    pinFailTracker.delete(clientIp);
    return res.json({ ok: true });
  }

  const fails = (state && state.fails ? state.fails : 0) + 1;
  const lockUntil = fails >= 5 ? now + 30 * 1000 : 0;
  pinFailTracker.set(clientIp, { fails: fails >= 5 ? 0 : fails, lockUntil });
  return res.status(401).json({ ok: false, error: 'Incorrect PIN. Access denied.' });
});

// REST API: Tags
app.get('/api/tags', async (_req, res) => {
  if (!USE_CLOUD_STORAGE && !watchSupported) syncUploadsDirectory({ emit: false });
  res.json({ tags: collectCustomTags() });
});

app.post('/api/tags', async (req, res) => {
  try {
    const rawTag = String((req.body && req.body.name) || '')
      .replace(/^#+/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!rawTag) return res.status(400).json({ error: 'Tag name is required.' });
    if (rawTag.length > 24) return res.status(400).json({ error: 'Tag name must be 24 characters or fewer.' });
    const tag = cleanTagName(rawTag);
    const tagKey = tag.toLowerCase();
    if (BASE_MEDIA_TAGS.includes(tagKey)) {
      return res.status(400).json({ error: 'Use the media type buttons for that.' });
    }

    const rawType = String((req.body && (req.body.type || req.body.category)) || 'image').trim().toLowerCase();
    const folderType = MEDIA_TYPE_FOLDERS[rawType] ? rawType : (FOLDER_TO_MEDIA_TYPE[rawType] || 'image');

    const existing = loadTagsDb();
    const found = existing.find((t) => t.toLowerCase() === tagKey);
    if (!found) {
      existing.push(tag);
      saveTagsDb(existing);
    }

    suppressWatchBriefly();
    const folderRel = await ensureTagFolder(folderType, found || tag);

    io.emit('media-library-updated');
    res.json({ tag: found || tag, tags: collectCustomTags(), folder: folderRel });
  } catch (err) {
    console.error('Create tag error:', err);
    res.status(500).json({ error: 'Could not create tag folder.' });
  }
});

app.post('/api/tags/reorder', (req, res) => {
  const rawOrder = req.body && req.body.order;
  if (!Array.isArray(rawOrder)) {
    return res.status(400).json({ error: 'Order array is required.' });
  }
  const existing = collectCustomTags();
  const byKey = new Map(existing.map((t) => [t.toLowerCase(), t]));
  const next = [];
  const seen = new Set();
  for (const raw of rawOrder) {
    const key = cleanTagName(raw).toLowerCase();
    if (!key || seen.has(key) || !byKey.has(key)) continue;
    seen.add(key);
    next.push(byKey.get(key));
  }
  for (const tag of existing) {
    const key = tag.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      next.push(tag);
    }
  }
  saveTagsDb(next);
  io.emit('media-library-updated');
  res.json({ tags: collectCustomTags() });
});

app.delete('/api/tags/:name', async (req, res) => {
  try {
    const rawTag = decodeURIComponent(String(req.params.name || ''));
    const target = cleanTagName(rawTag);
    if (!target) return res.status(400).json({ error: 'Tag name is required.' });
    const targetKey = target.toLowerCase();
    if (BASE_MEDIA_TAGS.includes(targetKey)) {
      return res.status(400).json({ error: 'Base media type tags cannot be deleted.' });
    }
    const targetFolderKey = sanitizeFolderSegment(target);

    // 1. Remove tag from tags DB
    const existingTags = loadTagsDb();
    const nextTagsDb = existingTags.filter((t) => t.toLowerCase() !== targetKey);
    saveTagsDb(nextTagsDb);

    // 2. Remove tag from every media item (keeping media itself intact)
    suppressWatchBriefly(1500);
    const db = loadMediaDb();
    let affectedCount = 0;

    const isInDeletedTagFolder = (rel) => {
      const parts = String(rel || '').replace(/\\/g, '/').split('/').filter(Boolean);
      if (parts.length < 2) return false;
      const dirParts = parts.slice(0, -1);
      const firstIsType = Boolean(FOLDER_TO_MEDIA_TYPE[dirParts[0].toLowerCase()]);
      const tagStartIdx = firstIsType ? 1 : 0;
      return dirParts.slice(tagStartIdx).some((seg) => {
        const segLower = seg.toLowerCase();
        const segSan = sanitizeFolderSegment(seg);
        return segLower === targetKey || (targetFolderKey && segSan === targetFolderKey);
      });
    };

    for (const item of db) {
      const prevTags = Array.isArray(item.tags) ? item.tags : [];
      const filtered = prevTags.filter((t) => String(t).toLowerCase() !== targetKey);
      const baseType = item.type || 'image';
      if (filtered.length !== prevTags.length) affectedCount++;
      item.tags = filtered.length ? normalizeTagList(filtered) : [baseType];
      item.tag = baseType;

      const uploadsResolved = USE_CLOUD_STORAGE ? null : path.resolve(UPLOADS_DIR);
      const currentFiles = USE_CLOUD_STORAGE
        ? getItemFiles(item)
        : getItemFiles(item).filter((rel) => {
            const abs = path.resolve(uploadsResolved, rel);
            return abs.startsWith(uploadsResolved + path.sep) && fs.existsSync(abs);
          });

      const keptFiles = currentFiles.filter((rel) => !isInDeletedTagFolder(rel));
      const inDeletedFiles = currentFiles.filter((rel) => isInDeletedTagFolder(rel));

      if (inDeletedFiles.length > 0) {
        if (keptFiles.length > 0) {
          for (const delRel of inDeletedFiles) {
            if (USE_CLOUD_STORAGE) await storage.deleteObject(toB2UploadKey(delRel));
            else removeFileSafe(path.resolve(uploadsResolved, delRel), false);
          }
          item.files = keptFiles;
          item.filename = keptFiles[0];
          item.url = toUploadUrl(keptFiles[0]);
        } else {
          const srcRel = inDeletedFiles[0];
          const typeFolder = MEDIA_TYPE_FOLDERS[baseType] || 'images';
          if (USE_CLOUD_STORAGE) {
            const destRel = `${typeFolder}/${path.posix.basename(srcRel)}`;
            await storage.copyObject(
              toB2UploadKey(srcRel),
              toB2UploadKey(destRel),
              item.mimetype || guessMimeFromExt(path.extname(srcRel))
            );
            for (const delRel of inDeletedFiles) {
              await storage.deleteObject(toB2UploadKey(delRel));
            }
            item.files = [destRel];
            item.filename = destRel;
            item.url = toUploadUrl(destRel);
          } else {
            const srcPath = path.resolve(uploadsResolved, srcRel);
            const destDir = path.join(UPLOADS_DIR, typeFolder);
            try {
              const movedAbs = moveFileSafely(srcPath, destDir, path.basename(srcRel));
              const nextRel = toPosixRelative(movedAbs);
              item.files = [nextRel];
              item.filename = nextRel;
              item.url = toUploadUrl(nextRel);
            } catch {}
            for (const extraRel of inDeletedFiles.slice(1)) {
              removeFileSafe(path.resolve(uploadsResolved, extraRel), false);
            }
          }
        }
      }
    }

    await deleteTagFolder(target);

    saveMediaDb(db);
    lastSyncAt = Date.now();
    io.emit('media-library-updated');
    res.json({ deleted: target, affectedCount, tags: collectCustomTags() });
  } catch (err) {
    console.error('Delete tag error:', err);
    res.status(500).json({ error: 'Could not delete tag.' });
  }
});

// REST API: Manual folder / bucket sync trigger
app.post('/api/media/sync', async (_req, res) => {
  try {
    const result = await syncUploadsDirectory({ force: true, emit: true });
    res.json({ ok: true, ...result, tags: collectCustomTags() });
  } catch (err) {
    console.error('Sync error:', err);
    res.status(500).json({ error: 'Failed to sync media storage.' });
  }
});

// REST API: Media Library
app.get('/api/media', (req, res) => {
  if (!USE_CLOUD_STORAGE && !watchSupported) syncUploadsDirectory({ emit: false });
  const filter = String(req.query.filter || 'all').toLowerCase();
  const q = String(req.query.q || '').trim().toLowerCase();
  const tagFilter = cleanTagName(req.query.tag || '').toLowerCase();
  const tagFolderKey = sanitizeFolderSegment(tagFilter);
  const requireTag = String(req.query.requireTag || '') === '1';
  const rawLimit = Number.parseInt(req.query.limit, 10);
  const hasPagination = Number.isFinite(rawLimit) && rawLimit > 0;
  const limit = hasPagination ? Math.min(rawLimit, 200) : 0;
  const rawOffset = Number.parseInt(req.query.offset, 10);
  const offset = Number.isFinite(rawOffset) && rawOffset > 0 ? rawOffset : 0;

  const allItems = dedupeMediaItems(getMediaDbCached());
  const counts = {
    all: allItems.length,
    recent: allItems.filter((item) => item.lastUsedAt).slice(0, 30).length,
    favourites: allItems.filter((item) => item.favourite).length,
    image: allItems.filter((item) => item.type === 'image').length,
    gif: allItems.filter((item) => item.type === 'gif').length,
    video: allItems.filter((item) => item.type === 'video').length,
    sticker: allItems.filter(isStickerItem).length
  };

  let items = allItems;

  if (requireTag && (!tagFilter || tagFilter === 'all')) {
    return res.json({
      items: [],
      total: 0,
      hasMore: false,
      nextOffset: 0,
      counts,
      tags: collectCustomTags()
    });
  }

  if (q) {
    items = items.filter((item) => {
      const name = (item.originalName || '').toLowerCase();
      const type = (item.type || '').toLowerCase();
      const tags = (Array.isArray(item.tags) ? item.tags.join(' ') : (item.tag || '')).toLowerCase();
      return name.includes(q) || type.includes(q) || tags.includes(q);
    });
  }

  const favouritesFirst = (a, b) =>
    (Number(Boolean(b.favourite)) - Number(Boolean(a.favourite))) || (b.createdAt - a.createdAt);

  let targetType = 'all';
  if (filter === 'recent') {
    items = items
      .filter((item) => item.lastUsedAt)
      .sort((a, b) => (Number(Boolean(b.favourite)) - Number(Boolean(a.favourite))) || (b.lastUsedAt - a.lastUsedAt))
      .slice(0, 30);
  } else if (filter === 'favourites' || filter === 'favorites') {
    items = items.filter((item) => item.favourite).sort(favouritesFirst);
  } else if (filter === 'image' || filter === 'images') {
    targetType = 'image';
    items = items.filter((item) => item.type === 'image').sort(favouritesFirst);
  } else if (filter === 'gif' || filter === 'gifs') {
    targetType = 'gif';
    items = items.filter((item) => item.type === 'gif').sort(favouritesFirst);
  } else if (filter === 'video' || filter === 'videos') {
    targetType = 'video';
    items = items.filter((item) => item.type === 'video').sort(favouritesFirst);
  } else if (filter === 'sticker' || filter === 'stickers') {
    targetType = 'sticker';
    items = items.filter(isStickerItem).sort(favouritesFirst);
  } else {
    items = items.slice().sort(favouritesFirst);
  }

  if (tagFilter && tagFilter !== 'all') {
    items = items.filter((item) =>
      itemHasFileInTagFolder(item, tagFilter, tagFolderKey, targetType)
    );
  }

  items = dedupeMediaItems(items);
  const total = items.length;
  const sliced = hasPagination ? items.slice(offset, offset + limit) : items;
  const nextOffset = offset + sliced.length;
  const hasMore = hasPagination && nextOffset < total;

  const responseItems = sliced.map((item) => ({
    ...item,
    thumbUrl: thumbs.getThumbUrl(item)
  }));

  res.json({
    items: responseItems,
    total,
    hasMore,
    nextOffset,
    counts,
    tags: collectCustomTags()
  });
});

// Upload media — preserves 100% original file bytes & high quality
app.post('/api/media/upload', upload.array('files', 20), async (req, res) => {
  const files = req.files || [];
  if (!files.length) {
    return res.status(400).json({ error: 'No files uploaded.' });
  }

  suppressWatchBriefly(1500);
  const db = loadMediaDb();
  const now = Date.now();
  const added = [];
  const duplicates = [];
  const requestedTag = req.body && (req.body.type || req.body.tag);
  const customTags = parseTagPayload(req.body && req.body.tags)
    .filter((t) => !BASE_MEDIA_TAGS.includes(t.toLowerCase()));
  if (customTags.length) registerCustomTags(customTags);

  const hashIndex = new Map();
  for (const item of db) {
    if (!item.hash && !USE_CLOUD_STORAGE) {
      const firstRel = getItemFiles(item)[0];
      if (firstRel) {
        const abs = path.resolve(UPLOADS_DIR, firstRel);
        if (fs.existsSync(abs)) item.hash = getFileHashCached(abs);
      }
    }
    if (item.hash && !hashIndex.has(item.hash)) {
      hashIndex.set(item.hash, item);
    }
  }

  try {
    for (const file of files) {
      const type = resolveUploadType(requestedTag, file.mimetype, file.originalname);
      const tags = normalizeTagList([type, ...customTags]);
      const typeFolder = MEDIA_TYPE_FOLDERS[type] || 'images';
      const extMime = guessMimeFromExt(path.extname(file.originalname || file.filename));
      const contentType = file.mimetype && file.mimetype !== 'application/octet-stream'
        ? file.mimetype
        : extMime;

      // Losslessly move MP4/MOV moov atom to front so large HD videos auto-play immediately over Range requests
      let finalSize = file.size;
      if (type === 'video') {
        const faststartRes = await thumbs.ensureVideoFaststart(file.path, file.originalname || file.filename);
        if (faststartRes && faststartRes.remuxed && faststartRes.size) {
          finalSize = faststartRes.size;
        }
      }

      const fileHash = await computeFileHashAsync(file.path);
      const existing = hashIndex.get(fileHash);

      if (existing) {
        safeUnlink(file.path);
        if (customTags.length) {
          const mergedCustom = normalizeTagList([...getItemCustomTags(existing), ...customTags]);
          existing.tags = normalizeTagList([existing.type || 'image', ...mergedCustom]);
          existing.tag = existing.type || 'image';
          await syncItemFilesWithTags(existing);
        }
        duplicates.push({ ...existing, thumbUrl: thumbs.getThumbUrl(existing) });
        continue;
      }

      const mediaMeta = await thumbs.probeMediaMetadata(file.path, type).catch(() => null);
      const metaFields = {};
      if (mediaMeta && Number(mediaMeta.width) > 0 && Number(mediaMeta.height) > 0) {
        metaFields.width = Number(mediaMeta.width);
        metaFields.height = Number(mediaMeta.height);
      }
      if (mediaMeta && Number(mediaMeta.duration) > 0) {
        metaFields.duration = Number(mediaMeta.duration);
      }
      const relPaths = [];

      if (USE_CLOUD_STORAGE) {
        const folderSegs = [];
        if (customTags.length > 0) {
          const seenSegs = new Set();
          for (const tag of customTags) {
            const seg = sanitizeFolderSegment(tag);
            if (!seg || BASE_MEDIA_TAGS.includes(seg) || seenSegs.has(seg)) continue;
            seenSegs.add(seg);
            folderSegs.push(seg);
          }
        }

        const primaryRel = folderSegs.length > 0
          ? `${typeFolder}/${folderSegs[0]}/${file.filename}`
          : `${typeFolder}/${file.filename}`;
        const primaryKey = toB2UploadKey(primaryRel);

        // Stream original uncompressed bytes straight to Backblaze B2
        await storage.putFile(primaryKey, file.path, contentType, {
          cacheControl: 'private, max-age=604800'
        });
        relPaths.push(primaryRel);

        // Server-side copy for additional tag folders (instant, zero re-upload)
        for (const extraSeg of folderSegs.slice(1)) {
          const copyRel = `${typeFolder}/${extraSeg}/${file.filename}`;
          await storage.copyObject(primaryKey, toB2UploadKey(copyRel), contentType);
          relPaths.push(copyRel);
        }

        const entry = {
          id: crypto.randomUUID(),
          filename: relPaths[0],
          url: toUploadUrl(relPaths[0]),
          files: relPaths,
          hash: fileHash,
          originalName: file.originalname || file.filename,
          mimetype: contentType,
          type,
          tag: type,
          tags,
          size: finalSize,
          ...metaFields,
          favourite: false,
          createdAt: now,
          lastUsedAt: now
        };

        // Generate thumbnail from the local temp file before cleanup (saves B2 download!)
        try {
          await thumbs.generateAndStoreThumbFromLocalFile(entry, file.path, { storage });
        } catch (thumbErr) {
          console.warn('[Thumb] Generation skipped:', thumbErr && thumbErr.message ? thumbErr.message : thumbErr);
        } finally {
          safeUnlink(file.path);
        }

        db.push(entry);
        hashIndex.set(fileHash, entry);
        added.push({ ...entry, thumbUrl: thumbs.getThumbUrl(entry) });
      } else {
        if (customTags.length > 0) {
          const seenSegs = new Set();
          let firstAbs = null;
          for (const tag of customTags) {
            const seg = sanitizeFolderSegment(tag);
            if (!seg || BASE_MEDIA_TAGS.includes(seg) || seenSegs.has(seg)) continue;
            seenSegs.add(seg);
            const targetDir = path.join(UPLOADS_DIR, typeFolder, seg);
            if (!firstAbs) {
              firstAbs = moveFileSafely(file.path, targetDir, file.filename);
              relPaths.push(toPosixRelative(firstAbs));
            } else {
              const copiedAbs = copyFileSafely(firstAbs, targetDir, path.basename(firstAbs), fileHash);
              const relCopy = toPosixRelative(copiedAbs);
              if (!relPaths.includes(relCopy)) relPaths.push(relCopy);
            }
          }
          if (!firstAbs) {
            firstAbs = moveFileSafely(file.path, path.join(UPLOADS_DIR, typeFolder), file.filename);
            relPaths.push(toPosixRelative(firstAbs));
          }
        } else {
          const targetDir = path.join(UPLOADS_DIR, typeFolder);
          const finalAbsPath = moveFileSafely(file.path, targetDir, file.filename);
          relPaths.push(toPosixRelative(finalAbsPath));
        }

        const entry = {
          id: crypto.randomUUID(),
          filename: relPaths[0],
          url: toUploadUrl(relPaths[0]),
          files: relPaths,
          hash: fileHash,
          originalName: file.originalname || file.filename,
          mimetype: contentType,
          type,
          tag: type,
          tags,
          size: finalSize,
          ...metaFields,
          favourite: false,
          createdAt: now,
          lastUsedAt: now
        };
        try {
          const localAbs = path.resolve(UPLOADS_DIR, relPaths[0]);
          await thumbs.generateAndStoreThumbFromLocalFile(entry, localAbs, { storage });
        } catch (thumbErr) {
          console.warn('[Thumb] Generation skipped:', thumbErr && thumbErr.message ? thumbErr.message : thumbErr);
        }
        db.push(entry);
        hashIndex.set(fileHash, entry);
        added.push({ ...entry, thumbUrl: thumbs.getThumbUrl(entry) });
      }
    }

    saveMediaDb(db);
    lastSyncAt = Date.now();
    io.emit('media-library-updated');
    res.json({ added, duplicates, duplicateCount: duplicates.length });
  } catch (err) {
    for (const file of files) safeUnlink(file.path);
    console.error('Upload error:', err);
    const errCode = err && (err.Code || err.code || err.name);
    if (errCode === 'InvalidAccessKeyId' || errCode === 'SignatureDoesNotMatch' || errCode === 'UnauthorizedAccess') {
      return res.status(502).json({
        error: 'Backblaze B2 authentication failed. Check B2_KEY_ID and B2_APPLICATION_KEY in .env.'
      });
    }
    res.status(500).json({ error: (err && err.message) || 'Upload failed.' });
  }
});

app.post('/api/media/:id/tags', async (req, res) => {
  try {
    suppressWatchBriefly(1200);
    const db = loadMediaDb();
    const item = db.find((m) => m.id === req.params.id);
    if (!item) return res.status(404).json({ error: 'Media not found.' });

    const body = req.body || {};
    const baseType = item.type || 'image';
    let nextTags = Array.isArray(item.tags) ? [...item.tags] : [baseType];

    if (Array.isArray(body.tags)) {
      nextTags = normalizeTagList(body.tags);
      registerCustomTags(nextTags);
    }
    if (Array.isArray(body.add)) {
      const added = parseTagPayload(body.add);
      registerCustomTags(added);
      nextTags = normalizeTagList([...nextTags, ...added]);
    }
    if (Array.isArray(body.remove)) {
      const removeSet = new Set(normalizeTagList(body.remove).map((t) => t.toLowerCase()));
      nextTags = nextTags.filter((t) => !removeSet.has(String(t).toLowerCase()));
    }
    if (typeof body.add === 'string') {
      const added = parseTagPayload(body.add);
      registerCustomTags(added);
      nextTags = normalizeTagList([...nextTags, ...added]);
    }
    if (typeof body.remove === 'string') {
      const removeSet = new Set(parseTagPayload(body.remove).map((t) => t.toLowerCase()));
      nextTags = nextTags.filter((t) => !removeSet.has(String(t).toLowerCase()));
    }

    const customTags = normalizeTagList(
      nextTags.filter((t) => !BASE_MEDIA_TAGS.includes(String(t).toLowerCase()))
    );
    item.tags = normalizeTagList([baseType, ...customTags]);
    item.tag = baseType;

    await syncItemFilesWithTags(item);

    saveMediaDb(db);
    lastSyncAt = Date.now();
    io.emit('media-library-updated');
    res.json({ item: { ...item, thumbUrl: thumbs.getThumbUrl(item) } });
  } catch (err) {
    console.error('Update tags error:', err);
    res.status(500).json({ error: 'Could not update tags.' });
  }
});

app.post('/api/media/:id/category', async (req, res) => {
  try {
    suppressWatchBriefly(1200);
    const db = loadMediaDb();
    const item = db.find((m) => m.id === req.params.id);
    if (!item) return res.status(404).json({ error: 'Media not found.' });

    const rawType = String((req.body && (req.body.type || req.body.category)) || '').trim().toLowerCase();
    const nextType = FOLDER_TO_MEDIA_TYPE[rawType] || rawType;
    if (!BASE_MEDIA_TAGS.includes(nextType)) {
      return res.status(400).json({ error: 'Invalid category. Choose image, gif, video, or sticker.' });
    }

    const refName = item.originalName || item.filename || '';
    const ext = path.extname(refName).toLowerCase();
    const mime = String(item.mimetype || '').toLowerCase();
    const isRealVideo = mime.startsWith('video/') || VIDEO_EXTENSIONS.includes(ext);

    if (isRealVideo && nextType !== 'video') {
      return res.status(400).json({ error: 'Video files can only stay in the Video category.' });
    }
    if (!isRealVideo && nextType === 'video') {
      return res.status(400).json({ error: 'Only video files can be moved to the Video category.' });
    }

    if (item.type === nextType) {
      return res.json({ item: { ...item, thumbUrl: thumbs.getThumbUrl(item) }, unchanged: true });
    }

    const customTags = getItemCustomTags(item);
    item.type = nextType;
    item.tag = nextType;
    item.tags = normalizeTagList([nextType, ...customTags]);

    await syncItemFilesWithTags(item);

    saveMediaDb(db);
    lastSyncAt = Date.now();
    io.emit('media-library-updated');
    res.json({ item: { ...item, thumbUrl: thumbs.getThumbUrl(item) } });
  } catch (err) {
    console.error('Update category error:', err);
    res.status(500).json({ error: 'Could not change category.' });
  }
});

app.post('/api/media/:id/favourite', (req, res) => {
  const db = loadMediaDb();
  const item = db.find((m) => m.id === req.params.id);
  if (!item) return res.status(404).json({ error: 'Media not found.' });
  item.favourite = !item.favourite;
  saveMediaDb(db);
  io.emit('media-library-updated');
  res.json({ item: { ...item, thumbUrl: thumbs.getThumbUrl(item) } });
});

app.post('/api/media/:id/used', (req, res) => {
  const db = loadMediaDb();
  const item = db.find((m) => m.id === req.params.id);
  if (!item) return res.status(404).json({ error: 'Media not found.' });
  item.lastUsedAt = Date.now();
  saveMediaDb(db, { debounceMs: 1500 });
  io.emit('media-library-updated');
  res.json({ item: { ...item, thumbUrl: thumbs.getThumbUrl(item) } });
});

app.delete('/api/media/:id', async (req, res) => {
  try {
    suppressWatchBriefly(1200);
    const db = loadMediaDb();
    const idx = db.findIndex((m) => m.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Media not found.' });

    const [removed] = db.splice(idx, 1);
    saveMediaDb(db);

    const removedKey = thumbs.getThumbKey(removed);
    if (removedKey && !db.some((m) => thumbs.getThumbKey(m) === removedKey)) {
      await thumbs.removeThumbForItem(removed, { storage });
    }

    if (USE_CLOUD_STORAGE) {
      for (const relPath of getItemFiles(removed)) {
        await storage.deleteObject(toB2UploadKey(relPath));
      }
    } else {
      const uploadsResolved = path.resolve(UPLOADS_DIR);
      for (const relPath of getItemFiles(removed)) {
        const filePath = path.resolve(uploadsResolved, relPath);
        if (filePath.startsWith(uploadsResolved + path.sep)) {
          try {
            if (fs.existsSync(filePath)) {
              fs.unlinkSync(filePath);
              pruneEmptyParentDirs(path.dirname(filePath));
            }
          } catch {}
        }
      }
    }

    lastSyncAt = Date.now();
    io.emit('media-library-updated');
    res.json({ deleted: removed.id });
  } catch (err) {
    console.error('Delete media error:', err);
    res.status(500).json({ error: 'Could not delete media.' });
  }
});

// Error handler for Multer / JSON parsing
app.use((err, _req, res, next) => {
  if (res.headersSent) return next(err);
  if (err && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: 'File exceeds the 300MB limit.' });
  }
  if (err && err.code === 'LIMIT_UNEXPECTED_FILE') {
    return res.status(400).json({ error: 'Too many files uploaded (maximum 20 at once).' });
  }
  res.status(400).json({ error: (err && err.message) || 'Upload error.' });
});

// ==================== IN-MEMORY ROOM STORE ====================
// Rooms live strictly in server memory (max 2 users per room).
// Kept alive for 60 minutes (default) after both users go offline so users can
// cleanly rejoin even after the 30-minute inactivity sleep prompt appears.
const ROOM_RETENTION_MS = Number(process.env.ROOM_RETENTION_MS) > 0
  ? Number(process.env.ROOM_RETENTION_MS)
  : 60 * 60 * 1000;
const rooms = new Map();

function createUniquePin() {
  if (rooms.size >= 900) return null;
  let pin = generatePin();
  while (rooms.has(pin)) {
    pin = generatePin();
  }
  return pin;
}

function getRoomPublicState(room) {
  const members = Array.from(room.members.values()).map((m) => ({
    id: m.id,
    role: m.role,
    label: m.label,
    online: m.online,
    lastSeen: m.lastSeen,
    showPresence: m.showPresence
  }));
  return {
    pin: room.pin,
    memberCount: members.filter((m) => m.online).length,
    members,
    messages: room.messages
  };
}

function hasOnlineMember(room) {
  return Array.from(room.members.values()).some((m) => m.online);
}

function cancelRoomCleanup(room) {
  if (!room || !room.cleanupTimer) return;
  clearTimeout(room.cleanupTimer);
  room.cleanupTimer = null;
  room.emptySince = null;
}

function scheduleRoomCleanup(pin, room) {
  if (!room) return;
  if (hasOnlineMember(room)) {
    cancelRoomCleanup(room);
    return;
  }
  if (room.cleanupTimer) return;

  room.emptySince = Date.now();
  room.cleanupTimer = setTimeout(() => {
    room.cleanupTimer = null;
    const current = rooms.get(pin);
    if (!current || current !== room) return;
    if (hasOnlineMember(current)) return;
    rooms.delete(pin);
  }, ROOM_RETENTION_MS);

  if (typeof room.cleanupTimer.unref === 'function') {
    room.cleanupTimer.unref();
  }
}

io.on('connection', (socket) => {
  let currentPin = null;
  let currentRole = null;

  function detachFromCurrentRoom(nextPin = null, nextRole = null) {
    if (!currentPin) return;
    if (nextPin !== null && currentPin === nextPin && currentRole === nextRole) return;
    const prevPin = currentPin;
    const prevRole = currentRole;
    currentPin = null;
    currentRole = null;
    socket.leave(prevPin);
    const prevRoom = rooms.get(prevPin);
    if (!prevRoom) return;
    const prevMember = prevRoom.members.get(prevRole);
    if (prevMember && prevMember.id === socket.id) {
      prevMember.online = false;
      prevMember.lastSeen = Date.now();
      io.to(prevPin).emit('peer-status', {
        role: prevRole,
        online: false,
        lastSeen: prevMember.lastSeen,
        showPresence: prevMember.showPresence
      });
    }
    scheduleRoomCleanup(prevPin, prevRoom);
  }

  socket.on('host-room', (_payload, callback) => {
    const pin = createUniquePin();
    if (!pin) {
      if (typeof callback === 'function') {
        callback({ ok: false, error: 'Too many active rooms. Please try again.' });
      }
      return;
    }
    detachFromCurrentRoom(pin, 'host');
    const room = {
      pin,
      createdAt: Date.now(),
      messages: [],
      members: new Map(),
      cleanupTimer: null,
      emptySince: null
    };

    const hostMember = {
      id: socket.id,
      token: crypto.randomBytes(16).toString('hex'),
      role: 'host',
      label: 'Host',
      online: true,
      lastSeen: Date.now(),
      showPresence: true
    };

    room.members.set('host', hostMember);
    rooms.set(pin, room);

    currentPin = pin;
    currentRole = 'host';
    socket.join(pin);

    const response = {
      ok: true,
      pin,
      role: 'host',
      token: hostMember.token,
      room: getRoomPublicState(room)
    };
    if (typeof callback === 'function') callback(response);
  });

  socket.on('join-room', (payload, callback) => {
    const { pin } = payload || {};
    const normalizedPin = String(pin || '').trim();
    const room = rooms.get(normalizedPin);

    if (!room) {
      if (typeof callback === 'function') {
        callback({ ok: false, error: 'Room not found. Check the 3-digit PIN.' });
      }
      return;
    }

    const existingGuest = room.members.get('guest');
    if (existingGuest && existingGuest.online && existingGuest.id !== socket.id) {
      if (typeof callback === 'function') {
        callback({ ok: false, error: 'This room is full (maximum 2 people).' });
      }
      return;
    }

    detachFromCurrentRoom(normalizedPin, 'guest');
    cancelRoomCleanup(room);

    const guestMember = {
      id: socket.id,
      token: crypto.randomBytes(16).toString('hex'),
      role: 'guest',
      label: 'Joiner',
      online: true,
      lastSeen: Date.now(),
      showPresence: true
    };
    room.members.set('guest', guestMember);

    currentPin = normalizedPin;
    currentRole = 'guest';
    socket.join(normalizedPin);

    const state = getRoomPublicState(room);
    if (typeof callback === 'function') {
      callback({
        ok: true,
        pin: normalizedPin,
        role: 'guest',
        token: guestMember.token,
        room: state
      });
    }

    socket.to(normalizedPin).emit('room-updated', { room: state });
    socket.to(normalizedPin).emit('peer-status', {
      role: 'guest',
      online: true,
      lastSeen: guestMember.lastSeen,
      showPresence: guestMember.showPresence
    });
  });

  socket.on('rejoin-room', (payload, callback) => {
    const { pin, role, token } = payload || {};
    const normalizedPin = String(pin || '').trim();
    const room = rooms.get(normalizedPin);
    if (!room || (role !== 'host' && role !== 'guest')) {
      if (typeof callback === 'function') callback({ ok: false });
      return;
    }

    const existingMember = room.members.get(role);
    if (existingMember && existingMember.online && existingMember.id !== socket.id) {
      const tokenMatches = Boolean(token && existingMember.token && token === existingMember.token);
      if (!tokenMatches) {
        if (typeof callback === 'function') {
          callback({ ok: false, error: 'This role is already connected in another session.' });
        }
        return;
      }
    }

    detachFromCurrentRoom(normalizedPin, role);
    cancelRoomCleanup(room);

    const member = existingMember || {
      id: socket.id,
      token: crypto.randomBytes(16).toString('hex'),
      role,
      label: role === 'host' ? 'Host' : 'Joiner',
      online: true,
      lastSeen: Date.now(),
      showPresence: true
    };
    if (!member.token) member.token = crypto.randomBytes(16).toString('hex');
    member.id = socket.id;
    member.online = true;
    member.lastSeen = Date.now();
    room.members.set(role, member);

    currentPin = normalizedPin;
    currentRole = role;
    socket.join(normalizedPin);

    const state = getRoomPublicState(room);
    if (typeof callback === 'function') {
      callback({ ok: true, pin: normalizedPin, role, token: member.token, room: state });
    }
    socket.to(normalizedPin).emit('peer-status', {
      role,
      online: true,
      lastSeen: member.lastSeen,
      showPresence: member.showPresence
    });
  });

  socket.on('leave-room', () => {
    detachFromCurrentRoom();
  });

  function handleUnsendMessage(messageId, callback) {
    if (!currentPin || !rooms.has(currentPin)) {
      if (typeof callback === 'function') callback({ ok: false });
      return;
    }
    const room = rooms.get(currentPin);
    const idx = room.messages.findIndex((m) => m.id === messageId);
    if (idx === -1) {
      if (typeof callback === 'function') callback({ ok: false });
      return;
    }
    room.messages.splice(idx, 1);
    io.to(currentPin).emit('message-deleted', { ids: [messageId] });
    if (typeof callback === 'function') callback({ ok: true });
  }

  socket.on('unsend-message', (payload, callback) => {
    const { messageId } = payload || {};
    handleUnsendMessage(messageId, callback);
  });

  socket.on('delete-message', (payload, callback) => {
    const { messageId } = payload || {};
    handleUnsendMessage(messageId, callback);
  });

  socket.on('edit-message', (payload, callback) => {
    const { messageId, text } = payload || {};
    if (!currentPin || !rooms.has(currentPin)) {
      if (typeof callback === 'function') callback({ ok: false, error: 'Room not found.' });
      return;
    }
    const room = rooms.get(currentPin);
    const msg = room.messages.find((m) => m.id === messageId);
    if (!msg) {
      if (typeof callback === 'function') callback({ ok: false, error: 'Message not found.' });
      return;
    }
    const nextText = String(text || '').trim();
    if (!nextText && !msg.media) {
      if (typeof callback === 'function') callback({ ok: false, error: 'Message cannot be empty.' });
      return;
    }
    msg.text = nextText;
    msg.editedAt = Date.now();
    io.to(currentPin).emit('message-edited', {
      messageId: msg.id,
      text: msg.text,
      editedAt: msg.editedAt
    });
    if (typeof callback === 'function') callback({ ok: true, message: msg });
  });

  socket.on('send-message', (rawPayload, callback) => {
    if (!currentPin || !rooms.has(currentPin)) {
      if (typeof callback === 'function') callback({ ok: false, error: 'Room not found.' });
      return;
    }
    const payload = rawPayload || {};
    const room = rooms.get(currentPin);
    const now = Date.now();

    const isMedia = Boolean(payload.media && payload.media.url);
    const text = String(payload.text || '').trim();
    if (!text && !isMedia) {
      if (typeof callback === 'function') callback({ ok: false, error: 'Message cannot be empty.' });
      return;
    }

    const enrichMedia = (rawMedia) => {
      if (!rawMedia || !rawMedia.url) return null;
      const dbMatch = rawMedia.id
        ? getMediaDbCached().find((m) => m.id === rawMedia.id)
        : null;
      const thumbUrl = rawMedia.thumbUrl || (dbMatch ? thumbs.getThumbUrl(dbMatch) : null);
      const width = Number(rawMedia.width || (dbMatch && dbMatch.width) || 0) || null;
      const height = Number(rawMedia.height || (dbMatch && dbMatch.height) || 0) || null;
      const duration = Number(rawMedia.duration || (dbMatch && dbMatch.duration) || 0) || null;
      const size = Number(rawMedia.size || (dbMatch && dbMatch.size) || 0) || null;
      const mimetype = rawMedia.mimetype || (dbMatch && dbMatch.mimetype) || null;
      return {
        id: rawMedia.id || null,
        url: rawMedia.url,
        ...(thumbUrl ? { thumbUrl } : {}),
        type: rawMedia.type || (dbMatch && dbMatch.type) || 'image',
        originalName: rawMedia.originalName || (dbMatch && dbMatch.originalName) || '',
        ...(mimetype ? { mimetype } : {}),
        ...(size ? { size } : {}),
        ...(width && height ? { width, height } : {}),
        ...(duration ? { duration } : {})
      };
    };

    const message = {
      id: crypto.randomUUID(),
      senderRole: currentRole,
      text,
      media: isMedia ? enrichMedia(payload.media) : null,
      replyTo: payload.replyTo || null,
      reactions: [],
      status: 'sent',
      createdAt: now
    };

    if (isMedia && payload.media.id) {
      const db = loadMediaDb();
      const item = db.find((m) => m.id === payload.media.id);
      if (item) {
        item.lastUsedAt = now;
        saveMediaDb(db, { debounceMs: 2500 });
      }
    }

    const peerRole = currentRole === 'host' ? 'guest' : 'host';
    const peer = room.members.get(peerRole);
    if (peer && peer.online) {
      message.status = 'delivered';
    }

    room.messages.push(message);
    io.to(currentPin).emit('new-message', { message });

    if (typeof callback === 'function') callback({ ok: true, message });
  });

  socket.on('mark-seen', () => {
    if (!currentPin || !rooms.has(currentPin)) return;
    const room = rooms.get(currentPin);
    const updatedIds = [];

    for (const msg of room.messages) {
      if (msg.senderRole !== currentRole && msg.status !== 'seen') {
        msg.status = 'seen';
        updatedIds.push(msg.id);
      }
    }

    if (updatedIds.length > 0) {
      io.to(currentPin).emit('messages-status', { ids: updatedIds, status: 'seen' });
    }
  });

  socket.on('toggle-reaction', (payload) => {
    const { messageId, emoji, media } = payload || {};
    if (!currentPin || !rooms.has(currentPin)) return;
    const room = rooms.get(currentPin);
    const msg = room.messages.find((m) => m.id === messageId);
    if (!msg) return;

    const hasMedia = Boolean(media && media.url);
    if (!hasMedia && !emoji) return;
    if (!Array.isArray(msg.reactions)) msg.reactions = [];

    const value = hasMedia ? `media:${media.id || media.url}` : emoji;
    const existingIdx = msg.reactions.findIndex(
      (r) => r.by === currentRole && r.key === value
    );

    if (existingIdx !== -1) {
      msg.reactions.splice(existingIdx, 1);
    } else {
      msg.reactions.push({
        key: value,
        by: currentRole,
        emoji: hasMedia ? null : emoji,
        media: hasMedia ? (() => {
          const dbMatch = media.id ? getMediaDbCached().find((m) => m.id === media.id) : null;
          const thumbUrl = media.thumbUrl || (dbMatch ? thumbs.getThumbUrl(dbMatch) : null);
          return {
            id: media.id || null,
            url: media.url,
            ...(thumbUrl ? { thumbUrl } : {}),
            type: media.type || (dbMatch && dbMatch.type) || 'image',
            originalName: media.originalName || (dbMatch && dbMatch.originalName) || ''
          };
        })() : null
      });
    }

    io.to(currentPin).emit('message-reactions-updated', {
      messageId,
      reactions: msg.reactions
    });
  });

  socket.on('typing', (payload) => {
    const { isTyping } = payload || {};
    if (!currentPin) return;
    socket.to(currentPin).emit('peer-typing', {
      role: currentRole,
      isTyping: Boolean(isTyping)
    });
  });

  socket.on('update-presence-setting', (payload) => {
    const { showPresence } = payload || {};
    if (!currentPin || !rooms.has(currentPin)) return;
    const room = rooms.get(currentPin);
    const member = room.members.get(currentRole);
    if (!member) return;
    member.showPresence = Boolean(showPresence);
    io.to(currentPin).emit('peer-status', {
      role: currentRole,
      online: member.online,
      lastSeen: member.lastSeen,
      showPresence: member.showPresence
    });
  });

  socket.on('clear-chat', (_payload, callback) => {
    if (!currentPin || !rooms.has(currentPin)) {
      if (typeof callback === 'function') {
        callback({ ok: false, error: 'Room not found.' });
      }
      return;
    }
    if (currentRole !== 'host') {
      if (typeof callback === 'function') {
        callback({ ok: false, error: 'Only the host can clear the chat.' });
      }
      return;
    }
    const room = rooms.get(currentPin);
    room.messages = [];
    io.to(currentPin).emit('chat-cleared', { reason: 'manual' });
    if (typeof callback === 'function') callback({ ok: true });
  });

  socket.on('disconnect', () => {
    if (!currentPin || !rooms.has(currentPin)) return;
    const pin = currentPin;
    const room = rooms.get(pin);
    const member = room.members.get(currentRole);
    if (member && member.id === socket.id) {
      member.online = false;
      member.lastSeen = Date.now();
      io.to(pin).emit('peer-status', {
        role: currentRole,
        online: false,
        lastSeen: member.lastSeen,
        showPresence: member.showPresence
      });
    }

    scheduleRoomCleanup(pin, room);
  });
});

async function clearAllRoomsAndExit() {
  for (const room of rooms.values()) {
    if (room.cleanupTimer) clearTimeout(room.cleanupTimer);
  }
  rooms.clear();
  try {
    if (mediaDirty) await flushMediaDbSyncOrCloud();
    await cloudWriteChain;
  } catch {}
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000).unref();
}
process.on('SIGINT', clearAllRoomsAndExit);
process.on('SIGTERM', clearAllRoomsAndExit);

server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    console.error(`\nPort ${PORT} is already in use.`);
    process.exit(1);
  }
  console.error('Server error:', err);
  process.exit(1);
});

async function initStorage() {
  if (USE_CLOUD_STORAGE) {
    // Ensure base folder structure exists on Backblaze B2
    const baseMarkers = [
      `${B2_UPLOADS_PREFIX}/images`,
      `${B2_UPLOADS_PREFIX}/gifs`,
      `${B2_UPLOADS_PREFIX}/videos`,
      `${B2_UPLOADS_PREFIX}/stickers`,
      B2_THUMBS_PREFIX
    ];
    for (const prefix of baseMarkers) {
      try {
        await storage.ensureFolderMarker(prefix);
      } catch (err) {
        console.warn(`[B2] Could not create marker ${prefix}:`, err && err.message ? err.message : err);
      }
    }

    // Load DB metadata from Backblaze B2 (create empty JSON files if missing)
    const remoteMedia = await storage.getJson(B2_MEDIA_DB_KEY, null);
    if (Array.isArray(remoteMedia)) {
      mediaDbCache = remoteMedia.map(normalizeMediaItem);
    } else {
      mediaDbCache = [];
      await storage.putJson(B2_MEDIA_DB_KEY, []);
    }

    const remoteTags = await storage.getJson(B2_TAGS_DB_KEY, null);
    if (Array.isArray(remoteTags)) {
      tagsDbCache = normalizeTagList(remoteTags);
    } else {
      tagsDbCache = [];
      await storage.putJson(B2_TAGS_DB_KEY, []);
    }

    // Reconcile any media uploaded directly to B2 bucket console
    try {
      await syncCloudBucketDirectory({ force: true, emit: false });
    } catch (err) {
      console.warn('[B2] Initial bucket sync warning:', err && err.message ? err.message : err);
    }
    return;
  }

  // Local disk mode
  try {
    const rawMedia = fs.readFileSync(MEDIA_DB_PATH, 'utf8');
    const parsed = JSON.parse(rawMedia);
    mediaDbCache = Array.isArray(parsed) ? parsed.map(normalizeMediaItem) : [];
  } catch {
    mediaDbCache = [];
  }
  try {
    const rawTags = fs.readFileSync(TAGS_DB_PATH, 'utf8');
    const parsed = JSON.parse(rawTags);
    tagsDbCache = Array.isArray(parsed) ? normalizeTagList(parsed) : [];
  } catch {
    tagsDbCache = [];
  }

  syncUploadsDirectory({ force: true, emit: false, migrateLegacy: true });

  let watchSyncTimer = null;
  try {
    fs.watch(UPLOADS_DIR, { recursive: true }, () => {
      if (Date.now() < ignoreWatchUntil) return;
      clearTimeout(watchSyncTimer);
      watchSyncTimer = setTimeout(() => {
        if (Date.now() < ignoreWatchUntil) return;
        syncUploadsDirectory({ force: true, emit: true });
      }, 600);
    });
    watchSupported = true;
  } catch {}
}

(async () => {
  try {
    await initStorage();
  } catch (err) {
    console.error('[Startup] Storage initialization error:', err && err.message ? err.message : err);
  }

  server.listen(PORT, '0.0.0.0', () => {
    const info = storage.getPublicConfigSummary();
    console.log('\n==================================================');
    console.log('  Private Chat Server is running!');
    console.log(`  Port: ${PORT}`);
    console.log(`  Storage: ${info.provider}${info.bucket ? ` (${info.bucket})` : ''}`);
    console.log(`  Room Retention: ${Math.round(ROOM_RETENTION_MS / 60000)} minutes`);
    console.log(`  Upload PIN configured: ${UPLOAD_PIN ? 'YES' : 'NO (set UPLOAD_PIN env var)'}`);
    console.log('==================================================\n');
    setImmediate(() => {
      thumbs.warmMissingThumbs(getMediaDbCached(), UPLOADS_DIR, { storage }).catch(() => {});
    });
  });
})();
