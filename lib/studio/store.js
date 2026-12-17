'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const yaml = require('js-yaml');
const sharp = require('sharp');

const ROOT = path.resolve(__dirname, '..', '..');
const SOURCE_DIR = path.join(ROOT, 'source');
const DATA_DIR = path.join(SOURCE_DIR, '_data');
const GALLERY_FILE = path.join(DATA_DIR, 'gallery.yml');
const MOMENTS_FILE = path.join(DATA_DIR, 'moments.yml');
const GALLERY_THUMB_DIR = path.join(SOURCE_DIR, 'img', 'gallery', 'thumb');
const GALLERY_DISPLAY_DIR = path.join(SOURCE_DIR, 'img', 'gallery', 'display');
const GALLERY_ORIGINALS_DIR = path.join(ROOT, 'gallery-photos');
const MOMENT_IMG_DIR = path.join(SOURCE_DIR, 'img', 'moments');
const MOMENT_ORIGINALS_DIR = path.join(ROOT, 'moments-photos');
const BACKUP_DIR = path.join(ROOT, '.studio-backups');

const MAX_IMAGE_BYTES = 30 * 1024 * 1024;
const MAX_MOMENT_CONTENT = 5000;
const MAX_MOMENT_IMAGES = 9;
const MAX_CAPTION = 500;
const MAX_ALT = 300;
const MAX_CATEGORY_NAME = 30;

class StoreError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'StoreError';
    this.status = status;
  }
}

function fail(message, status = 400) {
  throw new StoreError(message, status);
}

function ensureDir(dir) { fs.mkdirSync(dir, { recursive: true }); }

function ensureDataDirs() {
  [DATA_DIR, GALLERY_THUMB_DIR, GALLERY_DISPLAY_DIR, GALLERY_ORIGINALS_DIR,
    MOMENT_IMG_DIR, MOMENT_ORIGINALS_DIR].forEach(ensureDir);
}

function pad2(n, width = 2) { return String(n).padStart(width, '0'); }

function formatLocalDate(date = new Date()) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}` +
    `T${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

function cleanBackups(prefix, keep = 40) {
  try {
    const entries = fs.readdirSync(BACKUP_DIR)
      .filter(name => name.startsWith(prefix + '.'))
      .sort()
      .reverse();
    for (const name of entries.slice(keep)) fs.rmSync(path.join(BACKUP_DIR, name), { force: true });
  } catch (_) { /* backups are best-effort */ }
}

function backupFile(file) {
  if (!fs.existsSync(file)) return;
  ensureDir(BACKUP_DIR);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const target = path.join(BACKUP_DIR, path.basename(file) + '.' + stamp + '.bak');
  fs.copyFileSync(file, target);
  cleanBackups(path.basename(file));
}

function writeTextAtomic(file, content) {
  ensureDir(path.dirname(file));
  backupFile(file);
  const tmp = file + '.tmp-' + process.pid + '-' + crypto.randomBytes(3).toString('hex');
  fs.writeFileSync(tmp, content, 'utf8');
  fs.renameSync(tmp, file);
}

function writeYaml(file, value) {
  writeTextAtomic(file, yaml.dump(value, { lineWidth: -1, noRefs: true }));
}

function loadGallery() {
  if (!fs.existsSync(GALLERY_FILE)) {
    return { version: 1, categories: [], photos: [] };
  }
  let doc;
  try { doc = yaml.load(fs.readFileSync(GALLERY_FILE, 'utf8')); }
  catch (err) { throw new StoreError('相册数据文件无法解析：' + err.message, 500); }
  if (!doc || typeof doc !== 'object') throw new StoreError('相册数据文件格式不正确', 500);
  return {
    version: doc.version || 1,
    categories: Array.isArray(doc.categories) ? doc.categories : [],
    photos: Array.isArray(doc.photos) ? doc.photos : [],
  };
}

function saveGallery(doc) { writeYaml(GALLERY_FILE, doc); }

function loadMoments() {
  if (!fs.existsSync(MOMENTS_FILE)) return { version: 1, items: [] };
  let doc;
  try { doc = yaml.load(fs.readFileSync(MOMENTS_FILE, 'utf8')); }
  catch (err) { throw new StoreError('片刻数据文件无法解析：' + err.message, 500); }
  if (!doc || typeof doc !== 'object') throw new StoreError('片刻数据文件格式不正确', 500);
  return { version: doc.version || 1, items: Array.isArray(doc.items) ? doc.items : [] };
}

function saveMoments(doc) { writeYaml(MOMENTS_FILE, doc); }

function monthOf(date) { return String(date || '').slice(0, 7); }

function normalizeDate(value) {
  const raw = String(value == null ? '' : value).trim().replace(' ', 'T');
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (!m) fail('日期格式应为 YYYY-MM-DD 或 YYYY-MM-DDTHH:mm:ss');
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const hh = m[4] === undefined ? 0 : Number(m[4]);
  const mm = m[5] === undefined ? 0 : Number(m[5]);
  const ss = m[6] === undefined ? 0 : Number(m[6]);
  if (mo < 1 || mo > 12 || d < 1 || hh > 23 || mm > 59 || ss > 59) fail('日期超出有效范围');
  const check = new Date(Date.UTC(y, mo - 1, d, hh, mm, ss));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) fail('日期不存在');
  return `${y}-${pad2(mo)}-${pad2(d)}T${pad2(hh)}:${pad2(mm)}:${pad2(ss)}`;
}

function normalizeId(value) {
  const id = String(value || '');
  if (!/^[A-Za-z0-9_-]+$/.test(id)) fail('无效的标识符');
  return id;
}

function cleanText(value, max, field) {
  if (value === undefined || value === null) return '';
  const text = String(value).replace(/\r\n/g, '\n').trim();
  if (text.length > max) fail(`${field}不能超过 ${max} 个字符`);
  return text;
}

function sortPhotos(photos) {
  return photos.slice().sort((a, b) => {
    const am = monthOf(a.date);
    const bm = monthOf(b.date);
    if (am !== bm) return bm.localeCompare(am);
    const ao = Number.isFinite(Number(a.order)) ? Number(a.order) : Number.MAX_SAFE_INTEGER;
    const bo = Number.isFinite(Number(b.order)) ? Number(b.order) : Number.MAX_SAFE_INTEGER;
    if (ao !== bo) return ao - bo;
    return String(b.date).localeCompare(String(a.date)) || String(a.id).localeCompare(String(b.id));
  });
}

function sortCategories(categories) {
  return categories.slice().sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0) ||
    String(a.name).localeCompare(String(b.name), 'zh-CN'));
}

function sortMoments(items) {
  return items.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)) ||
    String(b.id).localeCompare(String(a.id)));
}

function categoryMap(doc) {
  return new Map(doc.categories.map(c => [c.id, c]));
}

function cleanCategories(doc, ids) {
  if (!Array.isArray(ids)) fail('categories 必须是数组');
  const valid = new Set(doc.categories.map(c => c.id));
  const out = [];
  for (const id of ids) {
    if (!valid.has(id)) fail('分类不存在：' + id);
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

function generateId(prefix, bytes = 2) {
  return prefix + Date.now().toString(36) + '_' + crypto.randomBytes(bytes).toString('hex');
}

function originalDateFromMtime(mtime) {
  const ms = Number(mtime);
  if (Number.isFinite(ms) && ms > 0) {
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) return formatLocalDate(d);
  }
  return formatLocalDate(new Date());
}

function exifDateFromBuffer(exif) {
  if (!exif) return '';
  try {
    const text = Buffer.from(exif).toString('binary');
    const re = /(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/g;
    const dates = [];
    let m;
    while ((m = re.exec(text)) !== null) {
      try { dates.push(normalizeDate(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`)); }
      catch (_) { /* ignore invalid EXIF date */ }
    }
    dates.sort();
    return dates[0] || '';
  } catch (_) { return ''; }
}

function imageFormat(buffer) {
  return sharp(buffer, { limitInputPixels: 268402689 }).metadata()
    .then(meta => ({
      meta,
      ext: ({ jpeg: 'jpg', png: 'png', webp: 'webp' })[meta.format] || '',
    }))
    .catch(() => fail('上传的文件不是有效图片，或图片格式不受支持'));
}

function nextTopOrder(photos, month, excludeId) {
  const values = photos
    .filter(p => !p.deletedAt && p.id !== excludeId && monthOf(p.date) === month)
    .map(p => Number(p.order))
    .filter(Number.isFinite);
  if (!values.length) return 0;
  return Math.min(...values) - 1;
}

function removeIfExists(file) { try { fs.rmSync(file, { force: true }); } catch (_) {} }

function originalFilesForId(dir, id) {
  try {
    return fs.readdirSync(dir).filter(name => name.startsWith(id + '.')).map(name => path.join(dir, name));
  } catch (_) { return []; }
}

async function uploadGalleryPhoto({ buffer, filename, mtime, categoryId }) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) fail('没有收到图片数据');
  if (buffer.length > MAX_IMAGE_BYTES) fail('单张图片不能超过 30MB', 413);

  ensureDataDirs();
  const { meta, ext } = await imageFormat(buffer);
  if (!ext) fail('仅支持 JPEG、PNG、WebP 图片');
  if (meta.width > 60000 || meta.height > 60000) fail('图片尺寸过大');

  const doc = loadGallery();
  if (categoryId) {
    if (!doc.categories.some(c => c.id === categoryId)) fail('分类不存在');
  }

  let id;
  do { id = generateId('ph_'); } while (doc.photos.some(p => p.id === id));

  const originalName = path.basename(String(filename || (id + '.' + ext))).slice(0, 200);
  const exifDate = exifDateFromBuffer(meta.exif);
  const date = exifDate || originalDateFromMtime(mtime);
  const month = monthOf(date);
  const order = nextTopOrder(doc.photos, month);
  const thumbPath = path.join(GALLERY_THUMB_DIR, id + '.jpg');
  const displayPath = path.join(GALLERY_DISPLAY_DIR, id + '.jpg');
  const originalPath = path.join(GALLERY_ORIGINALS_DIR, id + '.' + ext);

  fs.writeFileSync(originalPath, buffer);
  try {
    const thumbInfo = await sharp(buffer).rotate()
      .resize({ width: 500, withoutEnlargement: true })
      .jpeg({ quality: 80, mozjpeg: true })
      .toFile(thumbPath);
    const displayInfo = await sharp(buffer).rotate()
      .resize({ width: 1920, height: 1920, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 86, mozjpeg: true })
      .toFile(displayPath);

    const photo = {
      id,
      date,
      dateSource: exifDate ? 'exif' : 'upload-time',
      order,
      categories: categoryId ? [categoryId] : [],
      caption: '',
      alt: '',
      width: displayInfo.width || Math.round(thumbInfo.width || 0),
      height: displayInfo.height || Math.round(thumbInfo.height || 0),
      originalName,
      createdAt: formatLocalDate(new Date()),
      deletedAt: null,
      hasOriginal: true,
    };
    doc.photos.push(photo);
    saveGallery(doc);
    return photo;
  } catch (err) {
    removeIfExists(originalPath);
    removeIfExists(thumbPath);
    removeIfExists(displayPath);
    if (err instanceof StoreError) throw err;
    throw new StoreError('保存图片失败：' + (err.message || err), 500);
  }
}

function updatePhoto(id, patch = {}) {
  id = normalizeId(id);
  const doc = loadGallery();
  const photo = doc.photos.find(p => p.id === id);
  if (!photo) fail('照片不存在', 404);
  if (patch.categories !== undefined) {
    if (!Array.isArray(patch.categories)) fail('categories 必须是数组');
    photo.categories = cleanCategories(doc, patch.categories);
  }
  if (patch.caption !== undefined) photo.caption = cleanText(patch.caption, MAX_CAPTION, '照片说明');
  if (patch.alt !== undefined) photo.alt = cleanText(patch.alt, MAX_ALT, '替代文本');
  if (patch.date !== undefined) {
    const nextDate = normalizeDate(patch.date);
    if (monthOf(photo.date) !== monthOf(nextDate)) photo.order = nextTopOrder(doc.photos, monthOf(nextDate), photo.id);
    photo.date = nextDate;
    photo.dateSource = 'manual';
  }
  saveGallery(doc);
  return photo;
}

function setPhotoOrder(month, ids) {
  if (!/^\d{4}-\d{2}$/.test(String(month))) fail('无效的月份');
  if (!Array.isArray(ids)) fail('ids 必须是数组');
  const doc = loadGallery();
  const active = doc.photos.filter(p => !p.deletedAt && monthOf(p.date) === month);
  const expected = new Set(active.map(p => p.id));
  if (ids.length !== active.length || new Set(ids).size !== ids.length || ids.some(id => !expected.has(id))) {
    fail('照片列表已发生变化，请刷新后再排序');
  }
  ids.forEach((id, index) => {
    const photo = active.find(p => p.id === id);
    if (!photo) fail('照片不存在');
    photo.order = index;
  });
  saveGallery(doc);
  return sortPhotos(active);
}

function setPhotoDeleted(id, deleted) {
  id = normalizeId(id);
  const doc = loadGallery();
  const photo = doc.photos.find(p => p.id === id);
  if (!photo) fail('照片不存在', 404);
  if (deleted) {
    if (!photo.deletedAt) photo.deletedAt = formatLocalDate(new Date());
  } else {
    photo.deletedAt = null;
  }
  saveGallery(doc);
  return photo;
}

function purgePhoto(id) {
  id = normalizeId(id);
  const doc = loadGallery();
  const index = doc.photos.findIndex(p => p.id === id);
  if (index === -1) fail('照片不存在', 404);
  doc.photos.splice(index, 1);
  saveGallery(doc);
  removeIfExists(path.join(GALLERY_THUMB_DIR, id + '.jpg'));
  removeIfExists(path.join(GALLERY_DISPLAY_DIR, id + '.jpg'));
  for (const f of originalFilesForId(GALLERY_ORIGINALS_DIR, id)) removeIfExists(f);
  return photoOrId(id);
}

function photoOrId(id) { return { id }; }

function createCategory(name) {
  const cleanName = cleanText(name, MAX_CATEGORY_NAME, '分类名称');
  if (!cleanName) fail('分类名称不能为空');
  const doc = loadGallery();
  if (doc.categories.some(c => c.name === cleanName)) fail('分类名称已存在');
  const maxOrder = doc.categories.reduce((m, c) => Math.max(m, Number(c.order) || 0), 0);
  const category = { id: generateId('cat_', 3), name: cleanName, order: maxOrder + 10 };
  doc.categories.push(category);
  saveGallery(doc);
  return category;
}

function updateCategory(id, patch = {}) {
  id = normalizeId(id);
  const doc = loadGallery();
  const cat = doc.categories.find(c => c.id === id);
  if (!cat) fail('分类不存在', 404);
  if (patch.name !== undefined) {
    const name = cleanText(patch.name, MAX_CATEGORY_NAME, '分类名称');
    if (!name) fail('分类名称不能为空');
    if (doc.categories.some(c => c.id !== id && c.name === name)) fail('分类名称已存在');
    cat.name = name;
  }
  saveGallery(doc);
  return cat;
}

function deleteCategory(id) {
  id = normalizeId(id);
  const doc = loadGallery();
  const cat = doc.categories.find(c => c.id === id);
  if (!cat) fail('分类不存在', 404);
  const affected = doc.photos.filter(p => Array.isArray(p.categories) && p.categories.includes(id)).length;
  doc.categories = doc.categories.filter(c => c.id !== id);
  for (const p of doc.photos) if (Array.isArray(p.categories)) p.categories = p.categories.filter(c => c !== id);
  saveGallery(doc);
  return { affected };
}

async function uploadMomentImage({ buffer, filename }) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) fail('没有收到图片数据');
  if (buffer.length > MAX_IMAGE_BYTES) fail('单张图片不能超过 30MB', 413);
  ensureDataDirs();
  const { ext } = await imageFormat(buffer);
  if (!ext) fail('仅支持 JPEG、PNG、WebP 图片');
  const id = generateId('mi_');
  const originalPath = path.join(MOMENT_ORIGINALS_DIR, id + '.' + ext);
  const displayPath = path.join(MOMENT_IMG_DIR, id + '.jpg');
  fs.writeFileSync(originalPath, buffer);
  try {
    await sharp(buffer).rotate().resize({ width: 1920, height: 1920, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 86, mozjpeg: true }).toFile(displayPath);
    return { id, url: '/img/moments/' + id + '.jpg' };
  } catch (err) {
    removeIfExists(originalPath);
    removeIfExists(displayPath);
    throw new StoreError('保存片刻配图失败：' + (err.message || err), 500);
  }
}

const MOMENT_IMAGE_RE = /^\/img\/moments\/[A-Za-z0-9_-]+\.jpg$/;

function removeMomentImageFile(url) {
  if (!MOMENT_IMAGE_RE.test(url)) return;
  const imgId = path.basename(url, '.jpg');
  removeIfExists(path.join(MOMENT_IMG_DIR, imgId + '.jpg'));
  for (const f of originalFilesForId(MOMENT_ORIGINALS_DIR, imgId)) removeIfExists(f);
}

function cleanupMomentImages(urls) {
  if (!Array.isArray(urls)) return { removed: 0 };
  const doc = loadMoments();
  const used = new Set(doc.items.flatMap(x => x.images || []));
  let removed = 0;
  for (const raw of urls) {
    const url = String(raw || '');
    if (!MOMENT_IMAGE_RE.test(url) || used.has(url)) continue;
    removeMomentImageFile(url);
    removed++;
  }
  return { removed };
}

function normalizeMomentImages(images) {
  if (images === undefined) return [];
  if (!Array.isArray(images)) fail('images 必须是数组');
  if (images.length > MAX_MOMENT_IMAGES) fail(`每条片刻最多 ${MAX_MOMENT_IMAGES} 张配图`);
  const out = [];
  for (const url of images) {
    const value = String(url || '');
    if (!/^\/img\/moments\/[A-Za-z0-9_-]+\.jpg$/.test(value)) fail('配图地址无效');
    if (!out.includes(value)) out.push(value);
  }
  return out;
}

function createMoment({ content, date, images }) {
  const text = cleanText(content, MAX_MOMENT_CONTENT, '正文');
  if (!text) fail('片刻正文不能为空');
  const valueDate = normalizeDate(date || formatLocalDate(new Date()));
  const doc = loadMoments();
  const id = generateId('mo_');
  const item = { id, date: valueDate, content: text, images: normalizeMomentImages(images || []),
    createdAt: formatLocalDate(new Date()), deletedAt: null };
  doc.items.push(item);
  saveMoments(doc);
  return item;
}

function updateMoment(id, patch = {}) {
  id = normalizeId(id);
  const doc = loadMoments();
  const item = doc.items.find(x => x.id === id);
  if (!item) fail('片刻不存在', 404);
  const oldImages = Array.isArray(item.images) ? item.images.slice() : [];
  if (patch.content !== undefined) {
    const text = cleanText(patch.content, MAX_MOMENT_CONTENT, '正文');
    if (!text) fail('片刻正文不能为空');
    item.content = text;
  }
  if (patch.date !== undefined) item.date = normalizeDate(patch.date);
  if (patch.images !== undefined) item.images = normalizeMomentImages(patch.images);
  saveMoments(doc);
  if (patch.images !== undefined) {
    const used = new Set(doc.items.flatMap(x => x.images || []));
    for (const url of oldImages) {
      if (!used.has(url) && MOMENT_IMAGE_RE.test(url)) removeMomentImageFile(url);
    }
  }
  return item;
}

function setMomentDeleted(id, deleted) {
  id = normalizeId(id);
  const doc = loadMoments();
  const item = doc.items.find(x => x.id === id);
  if (!item) fail('片刻不存在', 404);
  item.deletedAt = deleted ? (item.deletedAt || formatLocalDate(new Date())) : null;
  saveMoments(doc);
  return item;
}

function imageFileIds(url) {
  return path.basename(url, '.jpg');
}

function purgeMoment(id) {
  id = normalizeId(id);
  const doc = loadMoments();
  const index = doc.items.findIndex(x => x.id === id);
  if (index === -1) fail('片刻不存在', 404);
  const removed = doc.items[index];
  doc.items.splice(index, 1);
  saveMoments(doc);
  const stillUsed = new Set(doc.items.flatMap(x => x.images || []));
  for (const url of removed.images || []) {
    if (stillUsed.has(url)) continue;
    const imgId = imageFileIds(url);
    removeIfExists(path.join(MOMENT_IMG_DIR, imgId + '.jpg'));
    for (const f of originalFilesForId(MOMENT_ORIGINALS_DIR, imgId)) removeIfExists(f);
  }
  return { id };
}

module.exports = {
  ROOT, GALLERY_FILE, MOMENTS_FILE, GALLERY_THUMB_DIR, GALLERY_DISPLAY_DIR,
  GALLERY_ORIGINALS_DIR, MOMENT_IMG_DIR, MOMENT_ORIGINALS_DIR, BACKUP_DIR,
  StoreError, fail, ensureDataDirs, loadGallery, saveGallery, loadMoments, saveMoments,
  normalizeDate, normalizeId, sortPhotos, sortCategories, sortMoments, categoryMap,
  monthOf, uploadGalleryPhoto, updatePhoto, setPhotoOrder, setPhotoDeleted, purgePhoto,
  createCategory, updateCategory, deleteCategory, uploadMomentImage, createMoment,
  updateMoment, setMomentDeleted, purgeMoment, cleanupMomentImages, formatLocalDate, cleanText,
};