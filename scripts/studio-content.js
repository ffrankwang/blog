'use strict';

const render = require('../lib/studio/render');

hexo.extend.tag.register('gallery_timeline', function () {
  return render.galleryTimelineHtml(hexo);
});

hexo.extend.tag.register('moments_timeline', function () {
  return render.momentsTimelineHtml(hexo);
});