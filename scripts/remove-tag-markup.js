'use strict';

// Tags have been removed from the public site. Keep historical front matter in
// posts, but strip the tag block Fluid inserts into index cards and post pages.
hexo.extend.filter.register('after_render:html', function (html) {
  return String(html).replace(
    /<div class="post-meta">\s*<i class="iconfont icon-tags"><\/i>[\s\S]*?<\/div>/g,
    ''
  );
});