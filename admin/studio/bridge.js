(() => {
  'use strict';
  if (document.getElementById('studio-pro-entry')) return;

  const host = document.createElement('div');
  host.id = 'studio-pro-entry';
  host.setAttribute('data-studio-extension', 'true');
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = [
    '<style>',
    ':host{all:initial;position:fixed;left:18px;bottom:18px;z-index:2147483000;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;color-scheme:light;}',
    '.dock{display:flex;align-items:center;gap:2px;padding:5px 6px;border:1px solid rgba(30,46,60,.14);border-radius:999px;background:rgba(255,255,255,.96);box-shadow:0 8px 28px rgba(20,35,50,.17);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);}',
    '.tag{display:inline-flex;align-items:center;justify-content:center;min-width:39px;height:29px;padding:0 9px;border-radius:999px;background:#28799b;color:#fff;font-size:9px;font-weight:800;letter-spacing:.11em;}',
    '.link{display:inline-flex;align-items:center;height:29px;padding:0 11px;border-radius:999px;color:#596c7d;font-size:12px;line-height:1;text-decoration:none;white-space:nowrap;transition:background .16s ease,color .16s ease;}',
    '.link:hover{background:#edf3f7;color:#1e2c39;text-decoration:none;}',
    '.link:focus-visible{outline:2px solid #28799b;outline-offset:2px;}',
    '.sep{width:1px;height:15px;margin:0 2px;background:rgba(30,46,60,.13);}',
    '@media(prefers-color-scheme:dark){:host{color-scheme:dark;}.dock{border-color:rgba(255,255,255,.12);background:rgba(28,39,52,.96);box-shadow:0 10px 30px rgba(0,0,0,.35);}.tag{background:#82c8e2;color:#11212d;}.link{color:#a9bac8;}.link:hover{background:#2a3b4d;color:#edf3f9;}.sep{background:rgba(255,255,255,.12);}}',
    '@media(max-width:700px){:host{left:10px;right:10px;bottom:10px;}.dock{justify-content:center;flex-wrap:wrap;border-radius:16px}.link{flex:1;justify-content:center}}',
    '@media print{:host{display:none}}',
    '</style>',
    '<nav class="dock" aria-label="Studio 内容管理扩展">',
    '<span class="tag">STUDIO</span>',
    '<a class="link" href="/pro/studio/gallery">相册</a>',
    '<a class="link" href="/pro/studio/moments">片刻</a>',
    '<span class="sep" aria-hidden="true"></span>',
    '<a class="link" href="/pro/studio/gallery" aria-label="打开 Studio 内容管理">管理面板</a>',
    '</nav>'
  ].join('');

  // Do not cover the first-use/login screen; show again after login.
  function syncVisibility() {
    const hide = /\/pro\/login\/?$/.test(location.pathname);
    host.style.display = hide ? 'none' : '';
  }
  function attach() {
    if (!document.body) { setTimeout(attach, 50); return; }
    document.body.appendChild(host);
    syncVisibility();
    setInterval(syncVisibility, 1200);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', attach);
  else attach();
})();