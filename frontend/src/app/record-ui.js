// ---------------------------------------------------------------- Genel Ayarlar > Radyo Kaydı sayfası
// Kayıt yeri (takılı USB / SSD; dahili hafıza seçilemez) ve en uzun kayıt süresi (backend/recorder.py, settings "recorder").
// Kartın iskeleti views/screen-settings.html içinde, Radyo bölümünde (data-page="playback"); kayıt düğmesi Web Radyo sayfasında.
(function () {
  var view = document.getElementById('view-screensettings');
  var page = view && view.querySelector('.page[data-page="playback"]');
  if (!page) return;
  function q(id) { return page.querySelector('#' + id); }
  function tr(s, p) { return window.T ? T(s, p) : s; }
  var cfg = { target: '', max_hours: 4 }, disks = [], HOURS = [1, 2, 4, 8];
  function gb(b) { return (b / 1e9).toFixed(1).replace('.', ',') + ' GB'; }
  function render() {
    var sel = disks.some(function (d) { return d.id === cfg.target; }) ? cfg.target : (cfg.target ? null : disks[0] && disks[0].id);
    q('recTargets').innerHTML = disks.map(function (d) {
      return '<button class="t-chip no-i18n' + (d.id === sel ? ' active' : '') + '" data-v="' + d.id.replace(/"/g, '&quot;') + '">' +
        tr(d.label) + (d.id.toUpperCase() === d.label.toUpperCase() ? '' : ' · ' + d.id) + ' · ' + tr('{a} boş', { a: gb(d.free) }) + '</button>';
    }).join('') + (cfg.target && !sel ? '<button class="t-chip no-i18n active" disabled>' + cfg.target + ' · ' + tr('takılı değil') + '</button>' : '');
    q('recNone').classList.toggle('on', !disks.length);
    q('recHours').innerHTML = HOURS.map(function (h) {
      return '<button class="t-chip no-i18n' + (h === cfg.max_hours ? ' active' : '') + '" data-v="' + h + '">' + tr('{n} saat', { n: h }) + '</button>';
    }).join('');
  }
  function put(v) {
    Object.assign(cfg, v); render();
    fetch('/api/settings/recorder', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(v) })
      .then(function (r) { return r.json(); }).then(function (s) { cfg = s; render(); }).catch(function () {});
  }
  function load() {
    fetch('/api/settings/recorder').then(function (r) { return r.json(); }).then(function (s) { cfg = s; render(); }).catch(function () {});
    fetch('/api/recorder').then(function (r) { return r.json(); }).then(function (s) { disks = s.targets || []; render(); }).catch(function () {});
  }
  q('recTargets').addEventListener('click', function (e) { var c = e.target.closest('.t-chip[data-v]'); if (c) put({ target: c.dataset.v }); });
  q('recHours').addEventListener('click', function (e) { var c = e.target.closest('.t-chip[data-v]'); if (c) put({ max_hours: +c.dataset.v }); });
  Live.on('recorder', function (s) { disks = s.targets || []; render(); });
  Live.on('storage', function () { if (page.offsetParent) load(); });               // disk takıldı / çıkarıldı
  Live.on('settings', function (s) { if (s.section === 'recorder') { cfg = s.values; render(); } });
  document.addEventListener('settings-page', function (e) { if (e.detail === 'playback') load(); });
  document.addEventListener('langchange', render);
  load();
})();
