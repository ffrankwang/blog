(() => {
  'use strict';

  const app = document.getElementById('studioApp');
  const dialog = document.getElementById('studioDialog');
  const toastHost = document.getElementById('studioToasts');
  const publishButton = document.getElementById('publishButton');
  let dialogContext = null;
  let dragState = null;
  let dialogBusy = false;

  const state = {
    route: currentRoute(),
    gallery: null,
    moments: null,
    galleryFilter: 'all',
    galleryView: 'active',
    momentsView: 'active',
    selected: new Set(),
    uploading: false,
  };

  function currentRoute() {
    const p = location.pathname.replace(/\/+$/, '');
    return p.endsWith('/moments') ? 'moments' : 'gallery';
  }

  function escapeHTML(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[ch]));
  }

  function toast(message, type = 'info', ms = 4200) {
    const el = document.createElement('div');
    el.className = 'toast toast--' + type;
    el.textContent = message;
    toastHost.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; setTimeout(() => el.remove(), 250); }, ms);
  }

  function authHeaders(extra = {}) {
    const headers = Object.assign({}, extra);
    const token = localStorage.getItem('hexoProToken');
    if (token) headers.Authorization = 'Bearer ' + token;
    return headers;
  }

  async function api(path, options = {}) {
    const headers = authHeaders(Object.assign({}, options.headers || {}));
    let body = options.body;
    if (Object.prototype.hasOwnProperty.call(options, 'json')) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(options.json);
    }
    const res = await fetch(path, { method: options.method || 'GET', headers, body });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (_) { /* keep null */ }
    if (res.status === 401) {
      toast('登录状态已失效，请先登录 Hexo Pro。', 'error', 5000);
      setTimeout(() => { location.href = '/pro/login'; }, 1000);
      throw new Error('未登录或登录已过期');
    }
    if (!res.ok) throw new Error((data && data.error) || text || ('请求失败：' + res.status));
    return data;
  }

  async function uploadRaw(path, file) {
    const headers = authHeaders({ 'Content-Type': file.type || 'application/octet-stream' });
    const res = await fetch(path, { method: 'POST', headers, body: file });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (_) { /* keep null */ }
    if (res.status === 401) {
      toast('登录状态已失效，请先登录 Hexo Pro。', 'error', 5000);
      setTimeout(() => { location.href = '/pro/login'; }, 1000);
      throw new Error('未登录或登录已过期');
    }
    if (!res.ok) throw new Error((data && data.error) || text || ('上传失败：' + res.status));
    return data;
  }

  function formatMonth(month) {
    const [y, m] = String(month).split('-');
    return Number(y) + '年' + Number(m) + '月';
  }

  function formatDate(date) {
    const [y, m, d] = String(date).slice(0, 10).split('-');
    return Number(y) + '年' + Number(m) + '月' + Number(d) + '日';
  }

  function formatShortDateTime(date) {
    return String(date).slice(0, 16).replace('T', ' ').replace(/-/g, '.');
  }

  function nowDateTimeLocal() {
    const d = new Date();
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }

  function sortedCategories(categories) {
    return categories.slice().sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0) ||
      String(a.name).localeCompare(String(b.name), 'zh-CN'));
  }

  function categoryName(id) {
    const cat = state.gallery && state.gallery.categories.find(c => c.id === id);
    return cat ? cat.name : id;
  }

  function paragraphs(text) {
    return String(text || '').replace(/\r\n/g, '\n').split(/\n{2,}/)
      .map(block => block.trim()).filter(Boolean)
      .map(block => '<p>' + escapeHTML(block).replace(/\n/g, '<br>') + '</p>').join('');
  }

  function setActiveTab() {
    document.querySelectorAll('.studio-tab').forEach(el => {
      const active = el.getAttribute('data-tab') === state.route;
      el.classList.toggle('is-active', active);
      if (active) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current');
    });
  }

  function showLoadError(err) {
    app.innerHTML = '<div class="studio-error"><strong>内容读取失败。</strong><p>' + escapeHTML(err.message || err) +
      '</p><button type="button" class="studio-button" data-action="retry">重试</button></div>';
  }

  // ---------------------------------------------------------------------------
  // Gallery
  // ---------------------------------------------------------------------------
  async function loadGallery() {
    const data = await api('/studio/api/gallery');
    state.gallery = data.gallery;
    state.selected.clear();
    pruneGalleryState();
  }

  function pruneGalleryState() {
    if (!state.gallery) return;
    const ids = new Set(state.gallery.categories.map(c => c.id));
    if (state.galleryFilter !== 'all' && state.galleryFilter !== 'uncategorized' && !ids.has(state.galleryFilter)) {
      state.galleryFilter = 'all';
    }
    const activeIds = new Set(state.gallery.photos.filter(p => !p.deletedAt).map(p => p.id));
    for (const id of Array.from(state.selected)) if (!activeIds.has(id)) state.selected.delete(id);
  }

  function galleryCounts() {
    const photos = state.gallery.photos;
    const active = photos.filter(p => !p.deletedAt);
    const deleted = photos.filter(p => p.deletedAt);
    const counts = { all: active.length, uncategorized: active.filter(p => !(p.categories || []).length).length };
    for (const c of state.gallery.categories) counts[c.id] = active.filter(p => (p.categories || []).includes(c.id)).length;
    return { active, deleted, counts };
  }

  function photoCardHtml(photo, opts) {
    const categories = photo.categories || [];
    const chips = categories.length
      ? categories.map(id => '<span class="studio-chip">' + escapeHTML(categoryName(id)) + '</span>').join('')
      : '<span class="studio-chip studio-chip--empty">未分类</span>';
    const checked = state.selected.has(photo.id) ? ' checked' : '';
    const canDrag = opts.canReorder && !opts.trash;
    const actions = opts.trash
      ? '<button type="button" class="photo-card__action" data-action="restore-photo" data-id="' + escapeHTML(photo.id) + '">恢复</button>' +
        '<button type="button" class="photo-card__action photo-card__action--danger" data-action="purge-photo" data-id="' + escapeHTML(photo.id) + '">永久删除</button>'
      : '<button type="button" class="photo-card__action" data-action="edit-photo" data-id="' + escapeHTML(photo.id) + '">编辑</button>' +
        '<button type="button" class="photo-card__action photo-card__action--danger" data-action="delete-photo" data-id="' + escapeHTML(photo.id) + '">移入回收站</button>';
    const checkbox = opts.trash ? '' :
      '<label class="photo-card__check" title="选择照片"><input type="checkbox" class="photo-select" data-id="' + escapeHTML(photo.id) + '"' + checked + ' aria-label="选择照片 ' + escapeHTML(photo.id) + '"></label>';
    const grip = canDrag ? '<span class="photo-card__grip" title="拖动可调整本月顺序" aria-hidden="true">⋮⋮</span>' : '';
    return '<article class="photo-card' + (checked ? ' is-selected' : '') + (opts.trash ? ' photo-card--deleted' : '') + '"' +
      ' data-photo-id="' + escapeHTML(photo.id) + '" data-month="' + escapeHTML(String(photo.date).slice(0, 7)) + '" draggable="' + (canDrag ? 'true' : 'false') + '">' +
      '<div class="photo-card__thumb">' +
      '<img src="/img/gallery/thumb/' + encodeURIComponent(photo.id) + '.jpg" alt="' + escapeHTML(photo.alt || ('相册照片 ' + photo.id)) + '" loading="lazy" decoding="async">' +
      checkbox + grip + '</div>' +
      '<div class="photo-card__body">' +
      '<p class="photo-card__title" title="' + escapeHTML(photo.caption || photo.id) + '">' + escapeHTML(photo.caption || photo.id) + '</p>' +
      '<p class="photo-card__date">' + escapeHTML(formatShortDateTime(photo.date)) + '</p>' +
      '<div class="photo-card__cats">' + chips + '</div></div>' +
      '<div class="photo-card__actions">' + actions + '</div></article>';
  }

  function monthsHtml(photos, opts) {
    if (!photos.length) return '';
    const groups = new Map();
    for (const photo of photos) {
      const month = String(photo.date).slice(0, 7);
      if (!groups.has(month)) groups.set(month, []);
      groups.get(month).push(photo);
    }
    return Array.from(groups.entries()).map(([month, items]) => {
      const meta = opts.trash
        ? items.length + ' 张'
        : opts.canReorder
          ? items.length + ' 张 · 拖拽调整本月顺序'
          : items.length + ' 张 · 当前筛选下不可拖拽排序';
      return '<section class="admin-month" data-month="' + escapeHTML(month) + '">' +
        '<header class="admin-month__head"><h2>' + formatMonth(month) + '</h2><span class="admin-month__meta' + (opts.canReorder ? '' : ' admin-month__meta--muted') + '">' + meta + '</span></header>' +
        '<div class="admin-photo-grid">' + items.map(p => photoCardHtml(p, opts)).join('') + '</div></section>';
    }).join('');
  }

  function renderGallery() {
    if (!state.gallery) { app.innerHTML = '<div class="studio-loading">正在读取相册…</div>'; return; }
    pruneGalleryState();
    const { active, deleted, counts } = galleryCounts();
    const categories = sortedCategories(state.gallery.categories);
    const monthCount = new Set(active.map(p => String(p.date).slice(0, 7))).size;
    const trashView = state.galleryView === 'trash';

    const sideItems = ['<button type="button" class="side-item' + (!trashView && state.galleryFilter === 'all' ? ' is-active' : '') + '" data-action="set-filter" data-filter="all"><span class="side-item__name">全部照片</span><span class="side-item__count">' + counts.all + '</span></button>',
      '<button type="button" class="side-item' + (!trashView && state.galleryFilter === 'uncategorized' ? ' is-active' : '') + '" data-action="set-filter" data-filter="uncategorized"><span class="side-item__name">未分类</span><span class="side-item__count">' + counts.uncategorized + '</span></button>'];
    for (const cat of categories) {
      sideItems.push('<div class="side-row"><button type="button" class="side-item' + (!trashView && state.galleryFilter === cat.id ? ' is-active' : '') + '" data-action="set-filter" data-filter="' + escapeHTML(cat.id) + '" title="' + escapeHTML(cat.name) + '"><span class="side-item__name">' + escapeHTML(cat.name) + '</span><span class="side-item__count">' + (counts[cat.id] || 0) + '</span></button>' +
        '<button type="button" class="side-cat-btn" data-action="category-edit" data-id="' + escapeHTML(cat.id) + '" title="重命名分类">✎</button>' +
        '<button type="button" class="side-cat-btn" data-action="category-delete" data-id="' + escapeHTML(cat.id) + '" title="删除分类">×</button></div>');
    }

    const filterLabel = state.galleryFilter === 'all' ? '' : state.galleryFilter === 'uncategorized' ? '未分类' : categoryName(state.galleryFilter);
    const selectedCategory = state.galleryFilter.startsWith('cat_') ? state.galleryFilter : '';
    const uploadTarget = selectedCategory ? '上传后会归入「' + escapeHTML(categoryName(selectedCategory)) + '」。' : '上传后为未分类。';

    let visible = active;
    if (state.galleryFilter === 'uncategorized') visible = active.filter(p => !(p.categories || []).length);
    else if (state.galleryFilter !== 'all') visible = active.filter(p => (p.categories || []).includes(state.galleryFilter));
    if (trashView) visible = deleted;
    const canReorder = !trashView && state.galleryFilter === 'all';
    const monthText = monthsHtml(visible, { canReorder, trash: trashView });

    let emptyText;
    if (trashView) emptyText = deleted.length ? '' : '回收站是空的。';
    else if (!active.length) emptyText = '还没有照片。从上面的上传区添加第一张照片吧。';
    else if (!visible.length) emptyText = '这个筛选下没有照片。';
    else emptyText = '';
    const emptyBlock = emptyText ? '<div class="studio-empty"><strong>' + (trashView ? '回收站为空' : '没有照片') + '</strong><p>' + escapeHTML(emptyText) + '</p></div>' : '';

    const batchOptions = '<option value="">选择分类…</option>' + categories.map(c => '<option value="' + escapeHTML(c.id) + '">' + escapeHTML(c.name) + '</option>').join('');
    const selectionBar = !trashView ? '<div class="selection-bar" id="selectionBar"' + (state.selected.size ? '' : ' hidden') + '>' +
      '<span class="selection-bar__count">已选 <strong>' + state.selected.size + '</strong> 张</span>' +
      '<select class="studio-select" id="batchCategory" aria-label="选择要添加的分类">' + batchOptions + '</select>' +
      '<button type="button" class="studio-button studio-button--small" data-action="batch-add-category"' + (categories.length ? '' : ' disabled') + '>添加到分类</button>' +
      '<button type="button" class="studio-button studio-button--small studio-button--danger" data-action="batch-delete">移入回收站</button>' +
      '<span class="selection-bar__spacer"></span>' +
      '<button type="button" class="studio-button studio-button--small studio-button--ghost" data-action="clear-selection">取消选择</button></div>' : '';

    const uploadZone = !trashView ? '<div class="upload-zone" id="uploadZone">' +
      '<div class="upload-zone__copy"><p class="upload-zone__title">把照片拖到这里，或选择文件</p>' +
      '<p class="upload-zone__hint">JPEG / PNG / WebP · 单张 ≤ 30MB · 本地生成缩略图和显示图 · ' + uploadTarget + '</p>' +
      '<div class="upload-progress" id="galleryProgress" hidden><span id="galleryProgressBar"></span></div></div>' +
      '<div class="upload-zone__actions"><button type="button" class="studio-button studio-button--primary" data-action="choose-upload"' + (state.uploading ? ' disabled' : '') + '>' + (state.uploading ? '上传中…' : '选择照片') + '</button>' +
      '<input type="file" id="galleryFileInput" accept="image/jpeg,image/png,image/webp" multiple hidden></div></div>' : '';

    app.innerHTML =
      '<section class="studio-pagehead"><div><p class="studio-eyebrow">GALLERY</p><h1 class="studio-heading">相册管理</h1>' +
      '<p class="studio-lede">在这里上传照片、整理分类并调整时间线顺序。图片和相册数据都保存在本机；点击「发布到 GitHub」后才会同步到线上。</p></div>' +
      '<div class="studio-stats"><span><strong>' + active.length + '</strong>张照片</span><span><strong>' + monthCount + '</strong>个月份</span><span><strong>' + categories.length + '</strong>个分类</span></div></section>' +
      '<div class="gallery-admin-layout"><aside class="gallery-side"><div class="side-card">' +
      '<div class="side-card__title"><span>照片分类</span><button type="button" class="studio-button studio-button--small studio-button--ghost" data-action="category-new">＋ 新建</button></div>' +
      sideItems.join('') +
      '<hr class="side-divider"><button type="button" class="side-item side-item--trash' + (trashView ? ' is-active' : '') + '" data-action="gallery-trash"><span class="side-item__name">回收站</span><span class="side-item__count">' + deleted.length + '</span></button>' +
      (trashView ? '<button type="button" class="side-item" data-action="gallery-active"><span class="side-item__name">← 返回全部照片</span></button>' : '') +
      '<p class="side-hint">分类可多选；删除分类不会删除照片。</p></div></aside>' +
      '<div class="gallery-main">' + uploadZone + selectionBar +
      (trashView ? '<div class="gallery-tools"><p class="gallery-tools__hint">回收站中的照片不会出现在博客相册；恢复后可重新显示。</p><div class="gallery-tools__right"><button type="button" class="studio-button studio-button--small" data-action="gallery-active">返回照片列表</button></div></div>' : '') +
      (filterLabel && !trashView ? '<div class="gallery-tools"><p class="gallery-tools__hint">当前筛选：<strong>' + escapeHTML(filterLabel) + '</strong>。切换到“全部照片”后可拖拽调整本月顺序。</p></div>' : '') +
      monthText + emptyBlock + '</div></div>';
  }

  async function refreshGallery() {
    await loadGallery();
    renderGallery();
  }

  // ---------------------------------------------------------------------------
  // Moments
  // ---------------------------------------------------------------------------
  async function loadMoments() {
    const data = await api('/studio/api/moments');
    state.moments = data.items;
  }

  async function refreshMoments() {
    await loadMoments();
    renderMoments();
  }

  function momentCardHtml(item, trash) {
    let images = '';
    if (Array.isArray(item.images) && item.images.length) {
      images = '<div class="admin-moment__images">' + item.images.map((url, i) =>
        '<img src="' + escapeHTML(url) + '" alt="片刻配图 ' + (i + 1) + '" loading="lazy">').join('') + '</div>';
    }
    const actions = trash
      ? '<button type="button" class="studio-button studio-button--small" data-action="moment-restore" data-id="' + escapeHTML(item.id) + '">恢复</button>' +
        '<button type="button" class="studio-button studio-button--small studio-button--danger" data-action="moment-purge" data-id="' + escapeHTML(item.id) + '">永久删除</button>'
      : '<button type="button" class="studio-button studio-button--small" data-action="moment-edit" data-id="' + escapeHTML(item.id) + '">编辑</button>' +
        '<button type="button" class="studio-button studio-button--small studio-button--danger" data-action="moment-delete" data-id="' + escapeHTML(item.id) + '">移入回收站</button>';
    return '<li class="admin-moment' + (trash ? ' admin-moment--deleted' : '') + '" id="admin-' + escapeHTML(item.id) + '">' +
      '<div class="admin-moment__date"><strong>' + escapeHTML(String(item.date).slice(8, 10).replace(/^0/, '')) + ' 日</strong>' +
      escapeHTML(String(item.date).slice(0, 7).replace('-', '.')) + ' · ' + escapeHTML(String(item.date).slice(11, 16)) + '</div>' +
      '<div class="admin-moment__body"><div class="admin-moment__text">' + paragraphs(item.content) + '</div>' + images + '</div>' +
      '<div class="admin-moment__actions">' + actions + '</div></li>';
  }

  function renderMoments() {
    if (state.moments === null) { app.innerHTML = '<div class="studio-loading">正在读取片刻…</div>'; return; }
    const active = state.moments.filter(x => !x.deletedAt);
    const deleted = state.moments.filter(x => x.deletedAt);
    const trashView = state.momentsView === 'trash';
    const list = trashView ? deleted : active;
    const empty = trashView
      ? '<div class="studio-empty"><strong>回收站为空</strong><p>被移入回收站的片刻会在这里保留。</p></div>'
      : '<div class="studio-empty"><strong>还没有片刻记录</strong><p>写下一段短文、一个念头，或者今天突然想到的一句话。</p></div>';

    app.innerHTML =
      '<section class="studio-pagehead"><div><p class="studio-eyebrow">MOMENTS</p><h1 class="studio-heading">片刻管理</h1>' +
      '<p class="studio-lede">记录那些来不及成为一篇文章的念头。发布后只会出现在独立的「片刻」页面，不进入文章归档。</p></div>' +
      '<div class="studio-stats"><span><strong>' + active.length + '</strong>条记录</span>' + (deleted.length ? '<span><strong>' + deleted.length + '</strong>条在回收站</span>' : '') + '</div></section>' +
      '<div class="moments-tools"><div><span class="studio-tab' + (!trashView ? ' is-active' : '') + '" role="button" tabindex="0" data-action="moments-view" data-view="active">全部 ' + active.length + '</span>' +
      '<span class="studio-tab' + (trashView ? ' is-active' : '') + '" role="button" tabindex="0" data-action="moments-view" data-view="trash">回收站 ' + deleted.length + '</span></div>' +
      '<button type="button" class="studio-button studio-button--primary" data-action="moment-new">写一条片刻</button></div>' +
      (list.length ? '<ul class="admin-moment-list">' + list.map(item => momentCardHtml(item, trashView)).join('') + '</ul>' : empty);
  }

  // ---------------------------------------------------------------------------
  // Dialog helpers
  // ---------------------------------------------------------------------------
  function clearDialogContext() {
    dialogContext = null;
    dialogBusy = false;
    dialog.innerHTML = '';
  }

  async function closeStudioDialog() {
    const ctx = dialogContext;
    if (ctx && ctx.mode === 'moment' && ctx.newImages && ctx.newImages.size) {
      const urls = Array.from(ctx.newImages);
      ctx.newImages.clear();
      try { await api('/studio/api/moments/images/cleanup', { method: 'POST', json: { urls } }); } catch (_) { /* best effort */ }
    }
    clearDialogContext();
    if (dialog.open) dialog.close();
  }

  function openMessageDialog(title, message) {
    dialogContext = { mode: 'message' };
    dialog.innerHTML = '<div class="studio-dialog__form"><header class="studio-dialog__head"><h2 class="studio-dialog__title">' + escapeHTML(title) + '</h2>' +
      '<button type="button" class="studio-dialog__close" data-close-dialog aria-label="关闭">×</button></header>' +
      '<div class="studio-dialog__body"><p style="margin:0;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--muted);font-size:13px;line-height:1.8">' + escapeHTML(message) + '</p></div>' +
      '<footer class="studio-dialog__foot"><button type="button" class="studio-button studio-button--primary" data-close-dialog>知道了</button></footer></div>';
    dialog.showModal();
  }

  function openCategoryDialog(categoryId) {
    const cat = categoryId && state.gallery.categories.find(c => c.id === categoryId);
    dialogContext = { mode: 'category', categoryId: cat ? cat.id : null };
    dialog.innerHTML = '<form class="studio-dialog__form" data-dialog-form="category"><header class="studio-dialog__head">' +
      '<h2 class="studio-dialog__title">' + (cat ? '重命名分类' : '新建分类') + '</h2>' +
      '<button type="button" class="studio-dialog__close" data-close-dialog aria-label="关闭">×</button></header>' +
      '<div class="studio-dialog__body"><div class="studio-field"><label for="categoryName">分类名称</label>' +
      '<input class="studio-input" id="categoryName" name="name" maxlength="30" required value="' + escapeHTML(cat ? cat.name : '') + '" placeholder="例如：旅行、日常、家人" autocomplete="off"></div>' +
      '<p class="studio-field__hint">分类用于管理端整理和相册前台的筛选；一张照片可以属于多个分类。</p></div>' +
      '<footer class="studio-dialog__foot"><button type="button" class="studio-button" data-close-dialog>取消</button>' +
      '<button type="submit" class="studio-button studio-button--primary">' + (cat ? '保存' : '创建') + '</button></footer></form>';
    dialog.showModal();
    const input = dialog.querySelector('#categoryName');
    if (input) { input.focus(); input.select(); }
  }

  function openPhotoDialog(photoId) {
    const photo = state.gallery.photos.find(p => p.id === photoId);
    if (!photo) { toast('照片不存在，请刷新后重试。', 'error'); return; }
    const categories = sortedCategories(state.gallery.categories);
    const catHtml = categories.length ? categories.map(c =>
      '<label class="studio-cat-option"><input type="checkbox" name="categories" value="' + escapeHTML(c.id) + '"' +
      ((photo.categories || []).includes(c.id) ? ' checked' : '') + '>' + escapeHTML(c.name) + '</label>').join('')
      : '<span class="side-hint">还没有分类，先关闭这里新建分类。</span>';
    dialogContext = { mode: 'photo', photoId: photo.id };
    dialog.innerHTML = '<form class="studio-dialog__form" data-dialog-form="photo"><header class="studio-dialog__head">' +
      '<h2 class="studio-dialog__title">编辑照片</h2><button type="button" class="studio-dialog__close" data-close-dialog aria-label="关闭">×</button></header>' +
      '<div class="studio-dialog__body"><div class="studio-photo-editor"><div class="studio-photo-editor__preview">' +
      '<img src="/img/gallery/thumb/' + encodeURIComponent(photo.id) + '.jpg" alt="' + escapeHTML(photo.alt || photo.id) + '">' +
      '<p class="studio-photo-editor__id">' + escapeHTML(photo.id) + '</p></div><div>' +
      '<div class="studio-form-row"><div class="studio-field studio-field--grow"><label for="photoDate">拍摄日期</label>' +
      '<input class="studio-input" id="photoDate" name="date" type="datetime-local" step="1" required value="' + escapeHTML(String(photo.date).slice(0, 19)) + '"></div></div>' +
      '<div class="studio-field" style="margin-top:12px"><label for="photoCaption">照片说明（可选）</label>' +
      '<textarea class="studio-input" id="photoCaption" name="caption" maxlength="500" rows="3" placeholder="这一张的背后，有什么想说的？">' + escapeHTML(photo.caption || '') + '</textarea></div>' +
      '<div class="studio-field" style="margin-top:12px"><label for="photoAlt">替代文本（可选，便于无障碍和搜索）</label>' +
      '<input class="studio-input" id="photoAlt" name="alt" maxlength="300" value="' + escapeHTML(photo.alt || '') + '"></div>' +
      '<fieldset class="studio-cat-fieldset" style="margin-top:14px"><legend>所属分类（可多选）</legend><div class="studio-cat-options">' + catHtml + '</div></fieldset>' +
      '</div></div></div><footer class="studio-dialog__foot"><span class="studio-field__hint" style="margin-right:auto">修改后先保存到本地，再点顶部的发布按钮上线。</span>' +
      '<button type="button" class="studio-button" data-close-dialog>取消</button><button type="submit" class="studio-button studio-button--primary">保存</button></footer></form>';
    dialog.showModal();
    const dateInput = dialog.querySelector('#photoDate');
    if (dateInput) dateInput.focus();
  }

  function renderDraftImages() {
    const container = dialog.querySelector('#momentDraftImages');
    if (!container || !dialogContext || dialogContext.mode !== 'moment') return;
    container.innerHTML = dialogContext.images.map((url, index) =>
      '<div class="studio-moment-image"><img src="' + escapeHTML(url) + '" alt="片刻配图 ' + (index + 1) + '">' +
      '<button type="button" class="studio-moment-image__remove" data-remove-moment-image="' + index + '" aria-label="移除配图">×</button></div>').join('');
  }

  function openMomentDialog(momentId) {
    const item = momentId && state.moments.find(x => x.id === momentId);
    dialogContext = {
      mode: 'moment',
      momentId: item ? item.id : null,
      images: item ? (item.images || []).slice() : [],
      newImages: new Set(),
      uploading: 0,
    };
    dialog.innerHTML = '<form class="studio-dialog__form" data-dialog-form="moment"><header class="studio-dialog__head">' +
      '<h2 class="studio-dialog__title">' + (item ? '编辑片刻' : '写一条片刻') + '</h2><button type="button" class="studio-dialog__close" data-close-dialog aria-label="关闭">×</button></header>' +
      '<div class="studio-dialog__body"><div class="studio-field"><label for="momentContent">此刻想记下什么</label>' +
      '<textarea class="studio-input studio-moment-form__text" id="momentContent" name="content" maxlength="5000" required placeholder="写下一段短文、一个念头，或者今天突然想到的一句话…">' +
      escapeHTML(item ? item.content : '') + '</textarea><p class="studio-char-count" id="momentCharCount">' + (item ? item.content.length : 0) + ' / 5000</p></div>' +
      '<div class="studio-form-row" style="margin-top:8px"><div class="studio-field studio-field--grow"><label for="momentDate">记录时间</label>' +
      '<input class="studio-input" id="momentDate" name="date" type="datetime-local" step="1" required value="' + escapeHTML(item ? String(item.date).slice(0, 19) : nowDateTimeLocal()) + '"></div></div>' +
      '<div class="studio-field" style="margin-top:14px"><label>配图（可选，最多 9 张）</label>' +
      '<div class="studio-moment-images" id="momentDraftImages"></div>' +
      '<div><button type="button" class="studio-button studio-button--small" data-action="choose-moment-images">添加配图</button>' +
      '<input type="file" id="momentImageInput" accept="image/jpeg,image/png,image/webp" multiple hidden>' +
      '<span class="studio-uploading-line" id="momentUploadStatus"></span></div></div></div>' +
      '<footer class="studio-dialog__foot"><button type="button" class="studio-button" data-close-dialog>取消</button>' +
      '<button type="submit" class="studio-button studio-button--primary">' + (item ? '保存修改' : '保存片刻') + '</button></footer></form>';
    renderDraftImages();
    dialog.showModal();
    const textarea = dialog.querySelector('#momentContent');
    if (textarea) textarea.focus();
  }

  async function handleDialogSubmit(event) {
    if (!event.target.matches('form[data-dialog-form]')) return;
    event.preventDefault();
    if (dialogBusy || !dialogContext) return;
    dialogBusy = true;
    const submit = event.target.querySelector('button[type="submit"]');
    if (submit) submit.disabled = true;
    try {
      const form = new FormData(event.target);
      if (dialogContext.mode === 'category') {
        const name = String(form.get('name') || '').trim();
        if (!name) throw new Error('分类名称不能为空');
        if (dialogContext.categoryId) {
          await api('/studio/api/gallery/categories/' + encodeURIComponent(dialogContext.categoryId), { method: 'PATCH', json: { name } });
          toast('分类已重命名。', 'success');
        } else {
          await api('/studio/api/gallery/categories', { method: 'POST', json: { name } });
          toast('分类已创建。', 'success');
        }
        clearDialogContext();
        dialog.close();
        await refreshGallery();
      } else if (dialogContext.mode === 'photo') {
        const photoId = dialogContext.photoId;
        const payload = {
          date: String(form.get('date') || ''),
          caption: String(form.get('caption') || ''),
          alt: String(form.get('alt') || ''),
          categories: form.getAll('categories'),
        };
        await api('/studio/api/gallery/photos/' + encodeURIComponent(photoId), { method: 'PATCH', json: payload });
        clearDialogContext();
        dialog.close();
        await refreshGallery();
        toast('照片已更新。', 'success');
      } else if (dialogContext.mode === 'moment') {
        const ctx = dialogContext;
        const payload = {
          content: String(form.get('content') || ''),
          date: String(form.get('date') || ''),
          images: ctx.images.slice(),
        };
        if (!payload.content.trim()) throw new Error('片刻正文不能为空');
        if (ctx.momentId) {
          await api('/studio/api/moments/' + encodeURIComponent(ctx.momentId), { method: 'PATCH', json: payload });
        } else {
          await api('/studio/api/moments', { method: 'POST', json: payload });
        }
        // Images uploaded during this edit are now persisted: do not delete them on close.
        ctx.newImages.clear();
        clearDialogContext();
        dialog.close();
        await refreshMoments();
        toast(ctx.momentId ? '片刻已更新。' : '片刻已保存。', 'success');
      }
    } catch (err) {
      toast(err.message || String(err), 'error', 6500);
    } finally {
      dialogBusy = false;
      if (submit && submit.isConnected) submit.disabled = false;
    }
  }

  async function uploadGalleryFiles(files) {
    if (state.uploading) return;
    const list = Array.from(files || []).filter(Boolean);
    if (!list.length) return;
    state.uploading = true;
    renderGallery();
    const progress = document.getElementById('galleryProgress');
    const bar = document.getElementById('galleryProgressBar');
    if (progress) progress.hidden = false;
    const category = state.galleryFilter.startsWith('cat_') ? state.galleryFilter : '';
    let ok = 0;
    const failed = [];
    for (let i = 0; i < list.length; i++) {
      const file = list[i];
      try {
        const qs = new URLSearchParams({ name: file.name, mtime: String(file.lastModified || '') });
        if (category) qs.set('category', category);
        await uploadRaw('/studio/api/gallery/upload?' + qs.toString(), file);
        ok++;
      } catch (err) {
        failed.push(file.name + ': ' + (err.message || err));
      }
      if (bar) bar.style.width = Math.round(((i + 1) / list.length) * 100) + '%';
    }
    state.uploading = false;
    await refreshGallery();
    if (ok) toast('已上传 ' + ok + ' 张照片。', 'success');
    if (failed.length) toast('以下照片上传失败：\n' + failed.join('\n'), 'error', 7000);
  }

  async function uploadMomentImages(files) {
    if (!dialogContext || dialogContext.mode !== 'moment') return;
    const ctx = dialogContext;
    const list = Array.from(files || []).filter(Boolean);
    if (!list.length) return;
    if (ctx.images.length + list.length > 9) { toast('每条片刻最多 9 张配图。', 'error'); return; }
    ctx.uploading += 1;
    const status = dialog.querySelector('#momentUploadStatus');
    for (let i = 0; i < list.length; i++) {
      if (status) status.textContent = '正在上传配图 ' + (i + 1) + ' / ' + list.length + '…';
      try {
        const data = await uploadRaw('/studio/api/moments/images?name=' + encodeURIComponent(list[i].name), list[i]);
        if (dialogContext !== ctx) return;
        ctx.images.push(data.url);
        ctx.newImages.add(data.url);
        renderDraftImages();
      } catch (err) {
        toast('配图上传失败：' + (err.message || err), 'error', 6000);
      }
    }
    ctx.uploading -= 1;
    if (dialogContext === ctx && status) status.textContent = '';
  }

  // ---------------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------------
  async function softDeletePhoto(id) {
    if (!confirm('确定把这张照片移入回收站吗？')) return;
    await api('/studio/api/gallery/photos/' + encodeURIComponent(id), { method: 'DELETE' });
    state.selected.delete(id);
    await refreshGallery();
    toast('已移入回收站。', 'success');
  }

  async function restorePhoto(id) {
    await api('/studio/api/gallery/photos/' + encodeURIComponent(id) + '/restore', { method: 'POST', json: {} });
    state.galleryView = 'active';
    await refreshGallery();
    toast('照片已恢复。', 'success');
  }

  async function purgePhoto(id) {
    if (!confirm('永久删除后无法恢复，确定继续吗？')) return;
    await api('/studio/api/gallery/photos/' + encodeURIComponent(id) + '/permanent', { method: 'DELETE' });
    await refreshGallery();
    toast('照片已永久删除。', 'success');
  }

  async function softDeleteMoment(id) {
    if (!confirm('确定把这条片刻移入回收站吗？')) return;
    await api('/studio/api/moments/' + encodeURIComponent(id), { method: 'DELETE' });
    await refreshMoments();
    toast('已移入回收站。', 'success');
  }

  async function restoreMoment(id) {
    await api('/studio/api/moments/' + encodeURIComponent(id) + '/restore', { method: 'POST', json: {} });
    state.momentsView = 'active';
    await refreshMoments();
    toast('片刻已恢复。', 'success');
  }

  async function purgeMoment(id) {
    if (!confirm('永久删除后无法恢复，确定继续吗？')) return;
    await api('/studio/api/moments/' + encodeURIComponent(id) + '/permanent', { method: 'DELETE' });
    await refreshMoments();
    toast('片刻已永久删除。', 'success');
  }

  async function batchAddCategory() {
    const selectEl = document.getElementById('batchCategory');
    const id = selectEl && selectEl.value;
    if (!id) { toast('请先选择要添加的分类。', 'error'); return; }
    for (const photoId of Array.from(state.selected)) {
      const photo = state.gallery.photos.find(p => p.id === photoId);
      if (!photo) continue;
      const cats = Array.from(new Set((photo.categories || []).concat(id)));
      await api('/studio/api/gallery/photos/' + encodeURIComponent(photoId), { method: 'PATCH', json: { categories: cats } });
    }
    state.selected.clear();
    await refreshGallery();
    toast('已为所选照片添加分类。', 'success');
  }

  async function batchDelete() {
    if (!state.selected.size) return;
    if (!confirm('确定把选中的 ' + state.selected.size + ' 张照片移入回收站吗？')) return;
    for (const id of Array.from(state.selected)) {
      await api('/studio/api/gallery/photos/' + encodeURIComponent(id), { method: 'DELETE' });
      state.selected.delete(id);
    }
    await refreshGallery();
    toast('所选照片已移入回收站。', 'success');
  }

  document.addEventListener('click', async event => {
    const closeTarget = event.target.closest('[data-close-dialog]');
    if (closeTarget) { event.preventDefault(); await closeStudioDialog(); return; }
    if (event.target === dialog) { await closeStudioDialog(); return; }

    const actionEl = event.target.closest('[data-action]');
    if (!actionEl) return;
    const action = actionEl.getAttribute('data-action');
    const id = actionEl.getAttribute('data-id');
    try {
      if (action === 'retry') { location.reload(); return; }
      if (action === 'set-filter') {
        state.galleryView = 'active';
        state.galleryFilter = actionEl.getAttribute('data-filter');
        state.selected.clear();
        renderGallery();
      } else if (action === 'gallery-trash') {
        state.galleryView = 'trash'; state.selected.clear(); renderGallery();
      } else if (action === 'gallery-active') {
        state.galleryView = 'active'; state.selected.clear(); renderGallery();
      } else if (action === 'category-new') {
        openCategoryDialog(null);
      } else if (action === 'category-edit') {
        openCategoryDialog(id);
      } else if (action === 'category-delete') {
        const cat = state.gallery.categories.find(c => c.id === id);
        if (!cat) return;
        if (!confirm('删除分类「' + cat.name + '」？照片不会被删除，只是会变成未分类。')) return;
        const result = await api('/studio/api/gallery/categories/' + encodeURIComponent(id), { method: 'DELETE' });
        if (state.galleryFilter === id) state.galleryFilter = 'all';
        await refreshGallery();
        toast(result.affected ? '分类已删除，' + result.affected + ' 张照片已归入未分类。' : '分类已删除。', 'success');
      } else if (action === 'choose-upload') {
        const input = document.getElementById('galleryFileInput');
        if (input) input.click();
      } else if (action === 'clear-selection') {
        state.selected.clear(); renderGallery();
      } else if (action === 'batch-add-category') {
        await batchAddCategory();
      } else if (action === 'batch-delete') {
        await batchDelete();
      } else if (action === 'edit-photo') {
        openPhotoDialog(id);
      } else if (action === 'delete-photo') {
        await softDeletePhoto(id);
      } else if (action === 'restore-photo') {
        await restorePhoto(id);
      } else if (action === 'purge-photo') {
        await purgePhoto(id);
      } else if (action === 'moments-view') {
        state.momentsView = actionEl.getAttribute('data-view');
        renderMoments();
      } else if (action === 'moment-new') {
        openMomentDialog(null);
      } else if (action === 'moment-edit') {
        openMomentDialog(id);
      } else if (action === 'moment-delete') {
        await softDeleteMoment(id);
      } else if (action === 'moment-restore') {
        await restoreMoment(id);
      } else if (action === 'moment-purge') {
        await purgeMoment(id);
      } else if (action === 'choose-moment-images') {
        const input = document.getElementById('momentImageInput');
        if (input) input.click();
      }
    } catch (err) {
      toast(err.message || String(err), 'error', 6500);
    }
  });

  document.addEventListener('keydown', event => {
    const el = event.target.closest && event.target.closest('[data-action][role="button"]');
    if (el && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); el.click(); }
    if (event.key === 'Escape' && dialog.open) { /* native dialog cancel handles it */ }
  });

  document.addEventListener('change', async event => {
    if (event.target.id === 'galleryFileInput') {
      const files = Array.from(event.target.files || []);
      event.target.value = '';
      await uploadGalleryFiles(files);
      return;
    }
    if (event.target.id === 'momentImageInput') {
      const files = Array.from(event.target.files || []);
      event.target.value = '';
      await uploadMomentImages(files);
      return;
    }
    if (event.target.classList.contains('photo-select')) {
      const id = event.target.getAttribute('data-id');
      if (event.target.checked) state.selected.add(id); else state.selected.delete(id);
      renderGallery();
      return;
    }
  });

  document.addEventListener('input', event => {
    if (event.target.id === 'momentContent') {
      const counter = document.getElementById('momentCharCount');
      if (counter) counter.textContent = event.target.value.length + ' / 5000';
    }
    if (event.target.id === 'galleryFileInput' || event.target.id === 'momentImageInput') return;
  });

  dialog.addEventListener('submit', handleDialogSubmit);
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    if (dialogContext && dialogContext.mode === 'message') { clearDialogContext(); dialog.close(); return; }
    closeStudioDialog();
  });
  dialog.addEventListener('click', async event => {
    if (event.target === dialog) await closeStudioDialog();
    const remove = event.target.closest('[data-remove-moment-image]');
    if (remove && dialogContext && dialogContext.mode === 'moment') {
      const index = Number(remove.getAttribute('data-remove-moment-image'));
      const [url] = dialogContext.images.splice(index, 1);
      if (url && dialogContext.newImages.has(url)) {
        dialogContext.newImages.delete(url);
        try { await api('/studio/api/moments/images/cleanup', { method: 'POST', json: { urls: [url] } }); } catch (_) { /* best effort */ }
      }
      renderDraftImages();
    }
  });

  // Drag and drop: file upload target + same-month photo sorting.
  app.addEventListener('dragstart', event => {
    const card = event.target.closest && event.target.closest('.photo-card');
    if (!card || card.getAttribute('draggable') !== 'true') return;
    const month = card.getAttribute('data-month');
    const container = card.parentElement;
    dragState = { id: card.getAttribute('data-photo-id'), month, element: card,
      before: Array.from(container.querySelectorAll('.photo-card')).map(el => el.getAttribute('data-photo-id')) };
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', dragState.id);
    setTimeout(() => card.classList.add('is-dragging'), 0);
  });

  app.addEventListener('dragover', event => {
    if (dragState) {
      const target = event.target.closest && event.target.closest('.photo-card');
      if (!target || target.getAttribute('data-month') !== dragState.month || target === dragState.element) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      const rect = target.getBoundingClientRect();
      const container = target.parentElement;
      if (event.clientX < rect.left + rect.width / 2) {
        if (dragState.element.nextElementSibling !== target) container.insertBefore(dragState.element, target);
      } else {
        const next = target.nextElementSibling;
        if (dragState.element !== next) container.insertBefore(dragState.element, next);
      }
      return;
    }
    if (event.dataTransfer && event.dataTransfer.types && Array.from(event.dataTransfer.types).includes('Files')) {
      const zone = document.getElementById('uploadZone');
      if (zone) { event.preventDefault(); zone.classList.add('is-drag'); }
    }
  });

  app.addEventListener('dragleave', event => {
    const zone = document.getElementById('uploadZone');
    if (zone && !zone.contains(event.relatedTarget)) zone.classList.remove('is-drag');
  });

  app.addEventListener('drop', async event => {
    if (dragState) { event.preventDefault(); return; }
    const zone = document.getElementById('uploadZone');
    if (zone) zone.classList.remove('is-drag');
    const files = event.dataTransfer && event.dataTransfer.files;
    if (files && files.length) {
      event.preventDefault();
      await uploadGalleryFiles(files);
    }
  });

  app.addEventListener('dragend', async () => {
    if (!dragState) return;
    const { id, month, element, before } = dragState;
    if (element && element.isConnected) element.classList.remove('is-dragging');
    const container = element && element.parentElement;
    const after = container ? Array.from(container.querySelectorAll('.photo-card')).map(el => el.getAttribute('data-photo-id')) : [];
    dragState = null;
    if (JSON.stringify(before) === JSON.stringify(after) || !after.length) return;
    try {
      await api('/studio/api/gallery/reorder', { method: 'POST', json: { month, ids: after } });
      await refreshGallery();
      toast('本月顺序已更新。', 'success');
    } catch (err) {
      toast('排序保存失败：' + (err.message || err), 'error', 6000);
      await refreshGallery();
    }
  });

  publishButton.addEventListener('click', async () => {
    if (publishButton.disabled) return;
    if (!confirm('将把当前本地改动提交并推送到 GitHub，随后生成并部署站点。继续吗？')) return;
    publishButton.disabled = true;
    const label = publishButton.textContent;
    publishButton.textContent = '正在发布…';
    try {
      const result = await api('/studio/api/publish', { method: 'POST', json: {} });
      const messages = [];
      if (result.sourceCommitted) messages.push('已提交本地改动' + (result.commit ? ' ' + result.commit : ''));
      if (result.sourcePushed) messages.push('源码已推送到 GitHub');
      if (result.deployed) messages.push('站点已生成并部署');
      if (result.error) {
        openMessageDialog('发布未完成', result.error + (messages.length ? '\n\n已完成：' + messages.join('；') : ''));
      } else {
        toast('发布成功：' + messages.join('，') + '。', 'success', 6500);
        if (state.gallery) await refreshGallery();
        else if (state.moments) await refreshMoments();
      }
    } catch (err) {
      openMessageDialog('发布失败', err.message || String(err));
    } finally {
      publishButton.disabled = false;
      publishButton.textContent = label;
    }
  });

  // ---------------------------------------------------------------------------
  // Boot
  // ---------------------------------------------------------------------------
  setActiveTab();
  (async () => {
    try {
      if (state.route === 'moments') {
        await loadMoments();
        renderMoments();
      } else {
        await loadGallery();
        renderGallery();
      }
    } catch (err) {
      showLoadError(err);
    }
  })();
})();