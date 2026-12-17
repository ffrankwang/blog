'use strict';

const render = require('../lib/studio/render');

hexo.extend.generator.register('studio_public_data', function () {
  return [
    {
      path: 'studio/data/gallery.json',
      data: JSON.stringify(render.galleryPublicData()),
    },
    {
      path: 'studio/data/moments.html',
      data: render.momentsPageMarkup(hexo),
    },
  ];
});