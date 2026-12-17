(function () {
  'use strict';

  var page = window.__GALLERY_PAGE__;
  var photos = page.data.photos;
  var categoryDefs = page.data.categories || [];
  var rootPrefix = page.root || '/';
  var categoryLabels = {};
  categoryDefs.forEach(function (cat) { categoryLabels[cat.id] = cat.name; });
  var photoBase = rootPrefix + 'img/gallery/';
  var activeFilter = 'all';
  var visiblePhotos = photos.slice();
  var currentIndex = -1;
  var previousFocus = null;
  var previousBodyOverflow = '';

  var timeline = document.getElementById('galleryTimeline');
  var summary = document.getElementById('gallerySummary');
  var filtersContainer = document.querySelector('.gallery-filters');
  var filters = [];
  var lightbox = document.getElementById('photoLightbox');
  var lightboxImage = document.getElementById('lightboxImage');
  var lightboxCaption = document.getElementById('lightboxCaption');
  var lightboxCount = document.getElementById('lightboxCount');
  var lightboxStatus = document.getElementById('lightboxStatus');
  var lightboxClose = document.getElementById('lightboxClose');
  var lightboxPrev = document.getElementById('lightboxPrev');
  var lightboxNext = document.getElementById('lightboxNext');
  var lightboxStage = document.getElementById('lightboxStage');

  function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function formatMonth(month) {
    var parts = month.split('-');
    return Number(parts[0]) + '年' + Number(parts[1]) + '月';
  }

  function formatDate(date) {
    var parts = String(date).slice(0, 10).split('-');
    return Number(parts[0]) + '年' + Number(parts[1]) + '月' + Number(parts[2]) + '日';
  }

  function countFor(key) {
    if (key === 'all') return photos.length;
    return photos.filter(function (photo) { return photo.cats.indexOf(key) !== -1; }).length;
  }

  function refreshFilterCounts() {
    filters.forEach(function (button) {
      button.querySelector('.gallery-filter__count').textContent = countFor(button.getAttribute('data-filter'));
    });
  }

  function setActiveFilter(key) {
    activeFilter = key;
    filters.forEach(function (button) {
      button.setAttribute('aria-pressed', button.getAttribute('data-filter') === key ? 'true' : 'false');
    });
  }

  function rebuildFilters() {
    if (!filtersContainer) return;
    var html = '<button type="button" class="gallery-filter" data-filter="all">全部<span class="gallery-filter__count"></span></button>';
    categoryDefs.forEach(function (cat) {
      html += '<button type="button" class="gallery-filter" data-filter="' + escapeHTML(cat.id) + '">' +
        escapeHTML(cat.name) + '<span class="gallery-filter__count"></span></button>';
    });
    filtersContainer.innerHTML = html;
    filters = Array.prototype.slice.call(filtersContainer.querySelectorAll('.gallery-filter'));
    filters.forEach(function (button) {
      button.addEventListener('click', function () {
        setActiveFilter(button.getAttribute('data-filter'));
        render();
      });
    });
    refreshFilterCounts();
  }

  function applyData(data) {
    if (!data) return;
    photos = Array.isArray(data.photos) ? data.photos : [];
    categoryDefs = Array.isArray(data.categories) ? data.categories : [];
    categoryLabels = {};
    categoryDefs.forEach(function (cat) { categoryLabels[cat.id] = cat.name; });
    if (activeFilter !== 'all' && !categoryDefs.some(function (cat) { return cat.id === activeFilter; })) activeFilter = 'all';
    rebuildFilters();
    setActiveFilter(activeFilter);
    render();
  }

  function render() {
    visiblePhotos = photos.filter(function (photo) {
      return activeFilter === 'all' || photo.cats.indexOf(activeFilter) !== -1;
    });

    var groups = {};
    var order = [];
    visiblePhotos.forEach(function (photo) {
      var month = photo.date.slice(0, 7);
      if (!groups[month]) { groups[month] = []; order.push(month); }
      groups[month].push(photo);
    });
    order.sort(function (a, b) { return b.localeCompare(a); });

    var html = '';
    order.forEach(function (month) {
      var group = groups[month];
      html += '<section class="gallery-month" aria-labelledby="month-' + month + '">';
      html += '<header class="gallery-month__head"><h2 id="month-' + month + '">' + formatMonth(month) + '</h2>';
      html += '<span class="gallery-month__count">' + group.length + ' 张</span></header>';
      html += '<div class="gallery-grid">';
      group.forEach(function (photo) {
        var index = visiblePhotos.indexOf(photo);
        var cats = photo.cats.map(function (cat) { return categoryLabels[cat] || cat; }).join('、');
        var label = '查看照片 ' + photo.file + '，' + formatDate(photo.date) + '，分类：' + cats;
        html += '<button type="button" class="gallery-tile" data-index="' + index + '" aria-label="' + escapeHTML(label) + '">';
        html += '<img src="' + photoBase + 'thumb/' + photo.file + '" alt="' + escapeHTML(photo.alt || ('相册照片 ' + photo.file)) + '" loading="lazy" decoding="async" width="500" height="500">';
        html += '</button>';
      });
      html += '</div></section>';
    });

    if (!html) {
      html = '<p class="gallery-empty">这个分类里还没有照片。</p>';
    }
    timeline.innerHTML = html;
    summary.textContent = visiblePhotos.length + ' 张照片 · ' + order.length + ' 个月';
  }

  function updateLightbox() {
    if (currentIndex < 0 || !visiblePhotos.length) return;
    var photo = visiblePhotos[currentIndex];
    lightboxImage.classList.remove('is-ready');
    lightboxStatus.hidden = false;
    lightboxStatus.textContent = '载入中…';
    lightboxImage.alt = '照片：' + (photo.alt || photo.file);
    lightboxImage.src = photoBase + 'display/' + photo.file;
    var cats = photo.cats.map(function (cat) { return categoryLabels[cat] || cat; }).join(' · ');
    lightboxCaption.textContent = formatDate(photo.date) + (cats ? '  ·  ' + cats : '') + (photo.caption ? '\n' + photo.caption : '');
    lightboxCount.textContent = (currentIndex + 1) + ' / ' + visiblePhotos.length;
    var multiple = visiblePhotos.length > 1;
    lightboxPrev.disabled = !multiple;
    lightboxNext.disabled = !multiple;

    [-1, 1].forEach(function (delta) {
      if (!multiple) return;
      var item = visiblePhotos[(currentIndex + delta + visiblePhotos.length) % visiblePhotos.length];
      if (item) { var preload = new Image(); preload.src = photoBase + 'display/' + item.file; }
    });
  }

  lightboxImage.addEventListener('load', function () {
    lightboxImage.classList.add('is-ready');
    lightboxStatus.hidden = true;
  });

  lightboxImage.addEventListener('error', function () {
    lightboxStatus.hidden = false;
    lightboxStatus.textContent = '图片加载失败，请检查网络后重试';
  });

  function openLightbox(index) {
    if (index < 0 || index >= visiblePhotos.length) return;
    previousFocus = document.activeElement;
    currentIndex = index;
    previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    lightbox.hidden = false;
    updateLightbox();
    lightboxClose.focus();
  }

  function closeLightbox() {
    lightbox.hidden = true;
    lightboxImage.src = '';
    lightboxImage.classList.remove('is-ready');
    lightboxStatus.hidden = true;
    currentIndex = -1;
    document.body.style.overflow = previousBodyOverflow;
    if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus();
  }

  function stepLightbox(delta) {
    if (visiblePhotos.length < 2) return;
    currentIndex = (currentIndex + delta + visiblePhotos.length) % visiblePhotos.length;
    updateLightbox();
  }

  timeline.addEventListener('click', function (event) {
    var tile = event.target.closest ? event.target.closest('.gallery-tile') : null;
    if (!tile || !timeline.contains(tile)) return;
    openLightbox(Number(tile.getAttribute('data-index')));
  });

  lightboxClose.addEventListener('click', closeLightbox);
  lightboxPrev.addEventListener('click', function () { stepLightbox(-1); });
  lightboxNext.addEventListener('click', function () { stepLightbox(1); });

  lightbox.addEventListener('click', function (event) {
    if (event.target === lightbox || event.target === lightboxStage) closeLightbox();
  });

  document.addEventListener('keydown', function (event) {
    if (lightbox.hidden) return;
    if (event.key === 'Escape') { event.preventDefault(); closeLightbox(); }
    else if (event.key === 'ArrowLeft') { event.preventDefault(); stepLightbox(-1); }
    else if (event.key === 'ArrowRight') { event.preventDefault(); stepLightbox(1); }
  });

  rebuildFilters();
  setActiveFilter('all');
  render();

  if (page.dataUrl && window.fetch) {
    window.fetch(page.dataUrl, { cache: 'no-store' }).then(function (response) {
      if (!response.ok) throw new Error('data request failed');
      return response.json();
    }).then(function (data) { applyData(data); }).catch(function () { /* keep server-rendered data */ });
  }
})();
