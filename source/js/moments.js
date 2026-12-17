(function () {
  'use strict';
  var root = document.getElementById('momentsPageRoot');
  if (!root || !window.fetch) return;
  var url = root.getAttribute('data-source');
  if (!url) return;
  window.fetch(url, { cache: 'no-store' }).then(function (response) {
    if (!response.ok) throw new Error('moments request failed');
    return response.text();
  }).then(function (html) {
    var current = document.getElementById('momentsPageRoot');
    if (current && html) current.outerHTML = html;
  }).catch(function () { /* keep the server-rendered content */ });
})();