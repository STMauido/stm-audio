// ---------------------------------------------------------------- Genel Ayarlar > Kumanda (backend /api/remote/handset)
// Kumanda kontrolü aç / kapa ve eşleştirilmiş kumandaların durumu (pil, Wi-Fi sinyali, sürüm).
(function () {
  function tr(s) { return window.T ? T(s) : s; }
  var view = document.getElementById('view-screensettings');
  var page = view && view.querySelector('.page[data-page="handset"]');
  if (!page) return;
  var st = null;
  var css = document.createElement('style');
  css.textContent =
    '.rd-open { margin-top: 16px; height: 54px; padding: 0 28px; border-radius: 14px; border: 1px solid rgba(var(--accent-rgb),.45); background: rgba(var(--accent-rgb),.12);' +
    '  color: var(--text); font: 600 18px "IBM Plex Sans", sans-serif; cursor: pointer; } .rd-open:active { transform: scale(.97); }' +
    '.hs-list { display: flex; flex-direction: column; gap: 10px; margin-top: 16px; }' +
    '.hs-item { display: flex; align-items: center; gap: 14px; padding: 14px 16px; border-radius: 14px; background: rgba(255,255,255,.04); }' +
    '.hs-item .dot { width: 10px; height: 10px; border-radius: 50%; background: #6b7380; flex: none; }' +
    '.hs-item.on .dot { background: #2ec4b6; }' +
    '.hs-item .nm { font-size: 18px; flex: 1; min-width: 0; }' +
    '.hs-item .meta { font: 15px "IBM Plex Mono", monospace; color: var(--text-3); white-space: nowrap; }' +
    '.hs-item .meta.low { color: #E85D75; }';
  document.head.appendChild(css);
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function render() {
    if (!st) return;
    page.querySelector('#handsetCtl').checked = !!st.control;
    var list = st.remotes || [];
    page.querySelector('#handsetList').innerHTML = !list.length
      ? '<div class="card-note">' + esc(tr('Bağlı kumanda yok')) + '</div>'
      : list.map(function (r) {
        var b = r.battery >= 0 ? (r.full ? tr('Doldu') : r.battery + '%' + (r.charging ? ' ⚡' : '')) : '';
        var meta = [r.connected ? tr('Bağlı') : tr('Bağlı değil'), b, r.rssi ? r.rssi + ' dBm' : '', r.fw ? 'v' + r.fw : ''].filter(Boolean).join(' · ');
        return '<div class="hs-item' + (r.connected ? ' on' : '') + '"><span class="dot"></span><span class="nm no-i18n">' + esc(r.name) +
          '</span><span class="meta no-i18n' + (r.battery >= 0 && r.battery <= 10 && !r.charging ? ' low' : '') + '">' + esc(meta) + '</span></div>';
      }).join('');
  }
  page.querySelector('#handsetCtl').addEventListener('change', function (e) {
    if (st) st.control = e.target.checked;
    fetch('/api/settings/handset', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ control: e.target.checked }) }).catch(function () {});
  });
  page.querySelector('#rdOpen').addEventListener('click', function () { showView('rdesign'); });      // app/views/rdesign.js
  function load() { fetch('/api/remote/handset').then(function (r) { return r.json(); }).then(function (d) { st = d; render(); }).catch(function () {}); }
  document.addEventListener('settings-page', function (e) { if (e.detail === 'handset') load(); });
  if (window.Live) Live.on('remote_status', function (d) { st = d; render(); });
  document.addEventListener('langchange', render);
})();
