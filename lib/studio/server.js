'use strict';

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const store = require('./store');
const renderer = require('./render');

const execFileAsync = promisify(execFile);
const STUDIO_DIR = path.join(store.ROOT, 'admin', 'studio');
const UPSTREAM_INDEX = path.join(store.ROOT, 'node_modules', 'hexo-pro', 'www', 'index.html');
const UPSTREAM_BRIDGE = '/pro/studio/bridge.js';
const MAX_JSON_BODY = 2 * 1024 * 1024;
let publishing = false;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2',
};

function securityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
}

function sendJson(res, status, payload) {
  if (res.headersSent) return;
  securityHeaders(res);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

function sendHtml(res, status, html) {
  if (res.headersSent) return;
  securityHeaders(res);
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(html);
}

function sendError(res, error) {
  if (res.headersSent) return;
  const status = error && error.status ? error.status : 500;
  if (!error || !error.status) console.error('[Studio API]', error);
  sendJson(res, status, { error: (error && error.message) || '服务器错误' });
}

function isAuthorized(req) {
  const header = String(req.headers.authorization || '');
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  if (!match || !global.jwtSecret) return false;
  try {
    const jwt = require('jsonwebtoken');
    const claims = jwt.verify(match[1], global.jwtSecret, { algorithms: ['HS256'] });
    return Boolean(claims && typeof claims.username === 'string');
  } catch (_) { return false; }
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    let settled = false;
    const finish = (fn, value) => { if (!settled) { settled = true; fn(value); } };
    req.on('data', chunk => {
      if (settled) return;
      size += chunk.length;
      if (size > limit) {
        finish(reject, Object.assign(new Error('请求内容过大'), { status: 413 }));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => finish(resolve, Buffer.concat(chunks)));
    req.on('error', err => finish(reject, err));
    req.on('aborted', () => finish(reject, Object.assign(new Error('请求已中断'), { status: 400 })));
  });
}

async function readJson(req) {
  const buf = await readBody(req, MAX_JSON_BODY);
  if (!buf.length) return {};
  let value;
  try { value = JSON.parse(buf.toString('utf8')); }
  catch (_) { throw Object.assign(new Error('JSON 请求格式不正确'), { status: 400 }); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Object.assign(new Error('JSON 请求格式不正确'), { status: 400 });
  return value;
}

function parsePath(req) {
  return new URL(req.url, 'http://studio.local').pathname;
}

function decodeSegment(value) {
  try { return decodeURIComponent(value); }
  catch (_) { throw Object.assign(new Error('URL 编码无效'), { status: 400 }); }
}

function runGit(args, options = {}) {
  return execFileAsync('git', args, {
    cwd: store.ROOT,
    maxBuffer: 10 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    timeout: options.timeout || 120000,
  });
}

function publishTimestamp() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

async function publishNow() {
  if (publishing) throw Object.assign(new Error('已有发布任务正在执行，请稍后再试'), { status: 409 });
  publishing = true;
  const result = { sourceCommitted: false, sourcePushed: false, deployed: false, commit: '', changedFiles: [], error: '' };
  try {
    const status = await runGit(['status', '--porcelain']);
    const changed = status.stdout.split(/\r?\n/).filter(Boolean);
    result.changedFiles = changed.map(line => line.slice(3));
    if (changed.length) {
      await runGit(['add', '-A']);
      const message = '博客更新：' + publishTimestamp();
      await runGit(['commit', '-m', message]);
      result.sourceCommitted = true;
      try { result.commit = (await runGit(['rev-parse', '--short', 'HEAD'])).stdout.trim(); } catch (_) {}
    }

    try {
      const branch = (await runGit(['rev-parse', '--abbrev-ref', 'HEAD'])).stdout.trim();
      if (!branch || branch === 'HEAD') throw new Error('当前不在 Git 分支上，无法发布');
      await runGit(['push', 'origin', 'HEAD'], { timeout: 180000 });
      result.sourcePushed = true;
    } catch (err) {
      result.error = '源码推送到 GitHub 失败：' + (err.stderr || err.message || err).toString().trim();
      return result;
    }

    try {
      const deploy = await execFileAsync(process.execPath, [require.resolve('hexo/bin/hexo'), 'deploy', '--generate'], {
        cwd: store.ROOT,
        maxBuffer: 20 * 1024 * 1024,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
        timeout: 300000,
      });
      result.deployed = true;
      result.deployLog = (deploy.stdout || deploy.stderr || '').trim().split(/\r?\n/).slice(-12).join('\n');
    } catch (err) {
      const text = [err.stdout, err.stderr, err.message].filter(Boolean).join('\n').trim();
      result.error = '源码已推送，但 GitHub Pages 部署失败：' + text.split(/\r?\n/).slice(-24).join('\n');
    }
    return result;
  } catch (err) {
    result.error = '发布失败：' + (err.stderr || err.message || err).toString().trim();
    return result;
  } finally {
    publishing = false;
  }
}

async function handleApi(req, res, hexo, pathname) {
  const method = req.method || 'GET';
  const url = new URL(req.url, 'http://studio.local');
  const query = url.searchParams;

  if (method === 'GET' && pathname === '/studio/api/gallery') {
    const doc = store.loadGallery();
    return sendJson(res, 200, { gallery: { version: doc.version, categories: doc.categories, photos: store.sortPhotos(doc.photos) } });
  }
  if (method === 'GET' && pathname === '/studio/api/moments') {
    const doc = store.loadMoments();
    return sendJson(res, 200, { items: store.sortMoments(doc.items) });
  }
  if (method === 'GET' && pathname === '/studio/api/status') {
    return sendJson(res, 200, {
      ready: true, project: path.basename(store.ROOT), publishing,
    });
  }

  if (method === 'POST' && pathname === '/studio/api/gallery/upload') {
    const buffer = await readBody(req, 30 * 1024 * 1024);
    const photo = await store.uploadGalleryPhoto({
      buffer,
      filename: query.get('name') || ('photo.' + (query.get('ext') || 'jpg')),
      mtime: query.get('mtime'),
      categoryId: query.get('category') || '',
    });
    return sendJson(res, 201, { photo });
  }

  if (method === 'POST' && pathname === '/studio/api/gallery/categories') {
    const body = await readJson(req);
    return sendJson(res, 201, { category: store.createCategory(body.name) });
  }

  let m = /^\/studio\/api\/gallery\/categories\/([^/]+)$/.exec(pathname);
  if (m) {
    const id = decodeSegment(m[1]);
    if (method === 'PATCH') {
      const body = await readJson(req);
      return sendJson(res, 200, { category: store.updateCategory(id, body) });
    }
    if (method === 'DELETE') return sendJson(res, 200, store.deleteCategory(id));
  }

  if (method === 'POST' && pathname === '/studio/api/gallery/reorder') {
    const body = await readJson(req);
    return sendJson(res, 200, { photos: store.setPhotoOrder(body.month, body.ids) });
  }

  m = /^\/studio\/api\/gallery\/photos\/([^/]+)$/.exec(pathname);
  if (m) {
    const id = decodeSegment(m[1]);
    if (method === 'PATCH') {
      const body = await readJson(req);
      return sendJson(res, 200, { photo: store.updatePhoto(id, body) });
    }
    if (method === 'DELETE') return sendJson(res, 200, { photo: store.setPhotoDeleted(id, true) });
  }

  m = /^\/studio\/api\/gallery\/photos\/([^/]+)\/restore$/.exec(pathname);
  if (m && method === 'POST') return sendJson(res, 200, { photo: store.setPhotoDeleted(decodeSegment(m[1]), false) });

  m = /^\/studio\/api\/gallery\/photos\/([^/]+)\/permanent$/.exec(pathname);
  if (m && method === 'DELETE') return sendJson(res, 200, store.purgePhoto(decodeSegment(m[1])));

  if (method === 'POST' && pathname === '/studio/api/moments/images') {
    const buffer = await readBody(req, 30 * 1024 * 1024);
    const image = await store.uploadMomentImage({ buffer, filename: query.get('name') || 'image.jpg' });
    return sendJson(res, 201, image);
  }

  if (method === 'POST' && pathname === '/studio/api/moments/images/cleanup') {
    const body = await readJson(req);
    return sendJson(res, 200, store.cleanupMomentImages(body.urls));
  }

  if (method === 'POST' && pathname === '/studio/api/moments') {
    const body = await readJson(req);
    return sendJson(res, 201, { item: store.createMoment(body) });
  }

  m = /^\/studio\/api\/moments\/([^/]+)$/.exec(pathname);
  if (m) {
    const id = decodeSegment(m[1]);
    if (method === 'PATCH') {
      const body = await readJson(req);
      return sendJson(res, 200, { item: store.updateMoment(id, body) });
    }
    if (method === 'DELETE') return sendJson(res, 200, { item: store.setMomentDeleted(id, true) });
  }

  m = /^\/studio\/api\/moments\/([^/]+)\/restore$/.exec(pathname);
  if (m && method === 'POST') return sendJson(res, 200, { item: store.setMomentDeleted(decodeSegment(m[1]), false) });

  m = /^\/studio\/api\/moments\/([^/]+)\/permanent$/.exec(pathname);
  if (m && method === 'DELETE') return sendJson(res, 200, store.purgeMoment(decodeSegment(m[1])));

  if (method === 'POST' && pathname === '/studio/api/publish') {
    const result = await publishNow();
    const status = result.error ? 502 : 200;
    return sendJson(res, status, result);
  }

  sendJson(res, 404, { error: '接口不存在' });
}

function serveStudioAsset(req, res, pathname) {
  let rel = decodeSegment(pathname.slice('/pro/studio'.length));
  if (!rel || rel === '/') rel = '/index.html';
  if (rel.endsWith('/')) rel += 'index.html';
  let target = path.resolve(STUDIO_DIR, '.' + rel);
  if (target !== STUDIO_DIR && !target.startsWith(STUDIO_DIR + path.sep)) {
    return sendJson(res, 403, { error: '禁止访问' });
  }
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
    if (!path.extname(rel)) target = path.join(STUDIO_DIR, 'index.html');
    else { sendJson(res, 404, { error: '文件不存在' }); return; }
  }
  securityHeaders(res);
  res.statusCode = 200;
  res.setHeader('Content-Type', MIME[path.extname(target).toLowerCase()] || 'application/octet-stream');
  res.setHeader('Cache-Control', 'no-cache');
  if (req.method === 'HEAD') { res.end(); return; }
  fs.createReadStream(target).pipe(res);
}

function servePatchedProShell(req, res) {
  try {
    const html = fs.readFileSync(UPSTREAM_INDEX, 'utf8');
    const injection = '<script defer src="' + UPSTREAM_BRIDGE + '"></script>';
    const output = html.includes('</body>') ? html.replace('</body>', injection + '</body>') : html + injection;
    securityHeaders(res);
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.end(output);
  } catch (err) {
    console.error('[Studio] inject bridge failed', err);
    res.statusCode = 500;
    res.end('Failed to load admin shell');
  }
}

function serveLocalImage(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  if (!pathname.startsWith('/img/gallery/') && !pathname.startsWith('/img/moments/')) return false;
  let rel;
  try { rel = decodeURIComponent(pathname.replace(/^\/+/, '')); }
  catch (_) { return false; }
  if (rel.includes('\0')) return false;
  const sourceRoot = path.resolve(store.ROOT, 'source');
  const target = path.resolve(sourceRoot, rel);
  if (target !== sourceRoot && !target.startsWith(sourceRoot + path.sep)) return false;
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) return false;
  securityHeaders(res);
  res.statusCode = 200;
  res.setHeader('Content-Type', MIME[path.extname(target).toLowerCase()] || 'application/octet-stream');
  res.setHeader('Cache-Control', 'no-cache');
  if (req.method === 'HEAD') { res.end(); return true; }
  fs.createReadStream(target).pipe(res);
  return true;
}

function register(hexo) {
  hexo.extend.filter.register('server_middleware', function (app) {
    app.use((req, res, next) => {
      const pathname = parsePath(req);
      if (serveLocalImage(req, res, pathname)) return;
      if ((req.method === 'GET' || req.method === 'HEAD') && pathname === '/studio/data/gallery.json') {
        return sendJson(res, 200, renderer.galleryPublicData());
      }
      if ((req.method === 'GET' || req.method === 'HEAD') && pathname === '/studio/data/moments.html') {
        return sendHtml(res, 200, renderer.momentsPageMarkup(hexo));
      }
      if (pathname === '/studio/api' || pathname.startsWith('/studio/api/')) {
        if (!isAuthorized(req)) return sendJson(res, 401, { error: '需要先登录 Hexo Pro' });
        handleApi(req, res, hexo, pathname).catch(err => sendError(res, err));
        return;
      }
      if (pathname === '/pro/studio') {
        res.statusCode = 302;
        res.setHeader('Location', '/pro/studio/');
        res.end();
        return;
      }
      if (pathname.startsWith('/pro/studio/')) {
        try { serveStudioAsset(req, res, pathname); }
        catch (err) { sendJson(res, 500, { error: err.message }); }
        return;
      }
      // The upstream SPA owns /pro/*. For HTML entry routes, inject our bridge
      // so its admin pages expose the Studio entry buttons.
      if ((req.method === 'GET' || req.method === 'HEAD') && (pathname === '/pro' || pathname.startsWith('/pro/')) &&
          !path.extname(pathname) && !pathname.startsWith('/pro/studio')) {
        servePatchedProShell(req, res);
        return;
      }
      next();
    });
  }, 1);
}

module.exports = { register, publishNow };