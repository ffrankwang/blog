'use strict';

const store = require('./store');

function escapeHTML(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));
}

function siteRoot(hexo) {
  const root = (hexo && hexo.config && hexo.config.root) || '/';
  return root.endsWith('/') ? root : root + '/';
}

function rootUrl(root, path) {
  return root + String(path || '').replace(/^\/+/, '');
}

function formatMonth(month) {
  const [y, m] = String(month).split('-');
  return Number(y) + '年' + Number(m) + '月';
}

function formatDate(date) {
  const [y, m, d] = String(date).slice(0, 10).split('-');
  return Number(y) + '年' + Number(m) + '月' + Number(d) + '日';
}

function galleryPhotoUrl(root, kind, id) {
  return rootUrl(root, 'img/gallery/' + kind + '/' + id + '.jpg');
}

function galleryData(active, categories) {
  return {
    photos: active.map(p => ({
      id: p.id, file: p.id + '.jpg', date: p.date, caption: p.caption || '', alt: p.alt || '', cats: p.categories || [],
    })),
    categories: categories.map(c => ({ id: c.id, name: c.name })),
  };
}

function galleryPublicData() {
  const doc = store.loadGallery();
  const categories = store.sortCategories(doc.categories);
  const active = store.sortPhotos(doc.photos.filter(p => !p.deletedAt));
  return galleryData(active, categories);
}

function jsonForScript(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

function galleryTimelineHtml(hexo) {
  const root = siteRoot(hexo);
  const doc = store.loadGallery();
  const categories = store.sortCategories(doc.categories);
  const active = store.sortPhotos(doc.photos.filter(p => !p.deletedAt));
  const catById = new Map(categories.map(c => [c.id, c]));
  const months = [];
  const groups = new Map();
  for (const photo of active) {
    const month = store.monthOf(photo.date);
    if (!groups.has(month)) { groups.set(month, []); months.push(month); }
    groups.get(month).push(photo);
  }
  months.sort((a, b) => b.localeCompare(a));

  const filters = [
    `<button type="button" class="gallery-filter" data-filter="all" aria-pressed="true">全部<span class="gallery-filter__count">${active.length}</span></button>`,
  ];
  for (const cat of categories) {
    const count = active.filter(p => (p.categories || []).includes(cat.id)).length;
    filters.push(`<button type="button" class="gallery-filter" data-filter="${escapeHTML(cat.id)}" aria-pressed="false">${escapeHTML(cat.name)}<span class="gallery-filter__count">${count}</span></button>`);
  }

  let sections = '';
  for (const month of months) {
    const items = groups.get(month);
    sections += `<section class="gallery-month" aria-labelledby="gallery-month-${escapeHTML(month)}">`;
    sections += `<header class="gallery-month__head"><h2 id="gallery-month-${escapeHTML(month)}">${formatMonth(month)}</h2>`;
    sections += `<span class="gallery-month__count">${items.length} 张</span></header><div class="gallery-grid">`;
    items.forEach(photo => {
      const index = active.indexOf(photo);
      const cats = (photo.categories || []).map(id => catById.get(id)).filter(Boolean).map(c => c.name).join('、');
      const alt = photo.alt || ('相册照片 ' + photo.id);
      const label = '查看照片 ' + photo.id + '，' + formatDate(photo.date) + (cats ? '，分类：' + cats : '');
      sections += `<button type="button" class="gallery-tile" data-index="${index}" aria-label="${escapeHTML(label)}">`;
      sections += `<img src="${galleryPhotoUrl(root, 'thumb', encodeURIComponent(photo.id))}" alt="${escapeHTML(alt)}" loading="lazy" decoding="async" width="500" height="500">`;
      sections += '</button>';
    });
    sections += '</div></section>';
  }
  if (!sections) sections = '<p class="gallery-empty">这里还没有照片。</p>';

  const data = galleryData(active, categories);
  return [
    `<link rel="stylesheet" href="${rootUrl(root, 'css/gallery.css')}">`,
    '<div class="gallery-page" id="galleryPage">',
    '<header class="gallery-hero"><p class="gallery-kicker">GALLERY · TIMELINE</p>',
    '<div class="gallery-hero__row"><p class="gallery-count" id="gallerySummary" aria-live="polite">',
    `${active.length} 张照片 · ${months.length} 个月</p></div></header>`,
    '<div class="gallery-toolbar"><div class="gallery-filters" role="group" aria-label="按分类筛选">',
    filters.join(''),
    '</div><span class="gallery-sort"><span class="gallery-sort__arrow" aria-hidden="true">↓</span>最新在前</span></div>',
    `<div id="galleryTimeline">${sections}</div>`,
    '<div class="photo-lightbox" id="photoLightbox" role="dialog" aria-modal="true" aria-label="照片查看器" hidden>',
    '<button type="button" class="pl-close" id="lightboxClose" aria-label="关闭照片查看器">×</button>',
    '<button type="button" class="pl-arrow pl-arrow--prev" id="lightboxPrev" aria-label="上一张">‹</button>',
    '<div class="pl-stage" id="lightboxStage"><span class="pl-status" id="lightboxStatus" role="status">载入中…</span>',
    '<img class="pl-image" id="lightboxImage" alt=""></div>',
    '<button type="button" class="pl-arrow pl-arrow--next" id="lightboxNext" aria-label="下一张">›</button>',
    '<div class="pl-caption"><span class="pl-caption__text" id="lightboxCaption"></span>',
    '<span class="pl-count" id="lightboxCount"></span></div></div>',
    `<script>window.__GALLERY_PAGE__ = ${jsonForScript({ data, root, dataUrl: rootUrl(root, 'studio/data/gallery.json') })};</script>`,
    `<script src="${rootUrl(root, 'js/gallery.js')}" defer></script>`,
    '</div>',
  ].join('');
}

function momentsParagraphs(text) {
  return String(text || '').replace(/\r\n/g, '\n').split(/\n{2,}/)
    .map(block => block.trim()).filter(Boolean)
    .map(block => '<p>' + escapeHTML(block).replace(/\n/g, '<br>') + '</p>')
    .join('');
}

function momentDateParts(date) {
  const [d, t = '00:00:00'] = String(date).split('T');
  const [y, m, day] = d.split('-');
  return { year: Number(y), month: Number(m), day: Number(day), time: t.slice(0, 5), hour: t.slice(0, 2), minute: t.slice(3, 5) };
}

function momentsPageMarkup(hexo) {
  const root = siteRoot(hexo);
  const doc = store.loadMoments();
  const items = store.sortMoments(doc.items.filter(item => !item.deletedAt));

  const header = [
    '<div class="moments-page" id="momentsPageRoot" data-source="' + rootUrl(root, 'studio/data/moments.html') + '"><div class="moments-wrap">',
    '<header class="moments-intro"><p class="moments-kicker">MOMENTS · 片刻</p>',
    '<p class="moments-lede">文字很短，时间会替它们排队。记下此刻，回头看时，也许能看见自己走过的路。</p>',
  ];
  if (items.length) {
    const newest = items[0].date.slice(0, 7).replace('-', '.');
    const oldest = items[items.length - 1].date.slice(0, 7).replace('-', '.');
    header.push('<div class="moments-meta"><span>' + items.length + ' 条记录</span><span>' +
      escapeHTML(oldest === newest ? newest : oldest + ' — ' + newest) + '</span></div>');
  }
  header.push('</header>');

  if (!items.length) {
    return header.join('') + '<p class="moments-empty">这里还没有记录。</p></div></div>';
  }

  const list = items.map(item => {
    const dt = momentDateParts(item.date);
    const paragraphs = momentsParagraphs(item.content);
    let images = '';
    const imgList = Array.isArray(item.images) ? item.images : [];
    if (imgList.length) {
      const cls = imgList.length === 1 ? 'moment-images moment-images--single' : 'moment-images moment-images--pair';
      images = '<div class="' + cls + '">';
      imgList.forEach((url, index) => {
        const src = rootUrl(root, String(url).replace(/^\/+/, ''));
        images += '<a class="moment-image-link" href="' + escapeHTML(src) +
          '" target="_blank" rel="noopener" aria-label="打开配图 ' + (index + 1) + '">' +
          '<img src="' + escapeHTML(src) + '" alt="片刻配图 ' + (index + 1) +
          '" loading="lazy" decoding="async"></a>';
      });
      images += '</div>';
    }
    return '<li class="moment-item" id="moment-' + escapeHTML(item.id) + '">' +
      '<time class="moment-date" datetime="' + escapeHTML(item.date) + '">' +
      '<span class="moment-day">' + dt.day + '</span>' +
      '<span class="moment-month">' + dt.year + '.' + String(dt.month).padStart(2, '0') + '</span>' +
      '<span class="moment-time">' + dt.time + '</span></time>' +
      '<span class="moment-dot" aria-hidden="true"></span>' +
      '<article class="moment-card"><div class="moment-text">' + paragraphs + '</div>' +
      images + '</article></li>';
  }).join('');

  return header.join('') + '<ol class="moments-feed" aria-label="片刻记录">' + list + '</ol>' +
    '<p class="moments-end" aria-hidden="true">— 暂时写到这里 —</p></div></div>';
}

function momentsTimelineHtml(hexo) {
  const root = siteRoot(hexo);
  return '<link rel="stylesheet" href="' + rootUrl(root, 'css/moments.css') + '">' +
    momentsPageMarkup(hexo) +
    '<script src="' + rootUrl(root, 'js/moments.js') + '" defer></script>';
}

module.exports = { escapeHTML, galleryTimelineHtml, momentsTimelineHtml, momentsPageMarkup,
  galleryPublicData, siteRoot };