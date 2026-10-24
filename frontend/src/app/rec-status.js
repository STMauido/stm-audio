// ---------------------------------------------------------------- Radyo kaydı göstergesi (backend/recorder.py)
// Kayıt sürerken: spektrum açıkken sağ üst köşede, ana sayfada üst sağdaki simgelerin solunda "● KAYIT 03:21" etiketi;
// kontrol panelinde süre ve "Kaydı Durdur" düğmesi olan satır. Kayıt yokken hepsi gizli.
// (Web Radyo sayfasının kendi KAYIT etiketi ve ● düğmesi var: app/views/webradio.js)
(function () {
  function tr(s, p) { return window.T ? T(s, p) : s; }
  var DOT = '<span class="rs-dot"></span>';
  var style = document.createElement('style');
  style.textContent =
    '#rec-pill { position: absolute; z-index: 905; display: none; align-items: center; gap: 9px; padding: 8px 16px; border-radius: 999px;' +
    '  background: rgba(40,12,14,.72); border: 1px solid rgba(255,77,77,.35); color: #FF6B6B; pointer-events: none;' +
    '  font: 500 17px "IBM Plex Mono", ui-monospace, monospace; letter-spacing: .08em; }' +
    '#rec-pill.on { display: inline-flex; }' +
    '#rec-pill.viz { top: 20px; right: 28px; }' +                                    // spektrum: sağ üst köşe
    '#rec-pill.home { top: 30px; right: 194px; pointer-events: auto; cursor: pointer; }' +   // ana sayfa: simgelerin solu
    '.rs-dot { width: 10px; height: 10px; border-radius: 50%; background: #FF4D4D; flex: none; animation: rsPulse 1.6s ease-in-out infinite; }' +
    '@keyframes rsPulse { 0%, 100% { opacity: 1; } 50% { opacity: .25; } }' +
    '#cp-panel .cp-rec { display: none; align-items: center; gap: 16px; margin-top: 16px; padding: 16px 22px; border-radius: 24px;' +
    '  background: rgba(60,22,26,.88); box-shadow: inset 0 1px 0 rgba(255,255,255,.08), 0 10px 24px rgba(0,0,0,.3); }' +
    '#cp-panel .cp-rec.on { display: flex; }' +
    '#cp-panel .cp-rec .rs-dot { width: 14px; height: 14px; }' +
    '#cp-panel .cp-rec-txt { flex: 1; min-width: 0; }' +
    '#cp-panel .cp-rec-name { font-size: 21px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
    '#cp-panel .cp-rec-sub { font-size: 15.5px; color: #C9A3A8; margin-top: 3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
    '#cp-panel .cp-rec-time { font: 500 26px "IBM Plex Mono", monospace; color: #FF6B6B; flex: none; }' +
    '#cp-panel .cp-rec-stop { flex: none; height: 58px; padding: 0 26px; border: 0; border-radius: 16px; background: #E5484D; color: #fff;' +
    '  font: 600 18px "IBM Plex Sans", system-ui, sans-serif; cursor: pointer; display: flex; align-items: center; gap: 10px; }' +
    '#cp-panel .cp-rec-stop:active { transform: scale(.96); }' +
    '#cp-panel .cp-rec-stop.busy { opacity: .5; pointer-events: none; }' +
    '#cp-panel .cp-rec-stop i { width: 14px; height: 14px; border-radius: 3px; background: currentColor; }';
  document.head.appendChild(style);

  var pill = document.createElement('div');
  pill.id = 'rec-pill';
  pill.innerHTML = DOT + '<span class="rs-lbl no-i18n">' + tr('KAYIT') + '</span><span class="rs-time no-i18n">00:00</span>';
  document.body.appendChild(pill);
  pill.addEventListener('click', function () { if (pill.classList.contains('home') && window.showView) showView('webradio'); });

  var panel = document.getElementById('cp-panel'), row = null;
  if (panel) {
    row = document.createElement('div');
    row.className = 'cp-rec';
    row.innerHTML = DOT + '<div class="cp-rec-txt"><div class="cp-rec-name no-i18n"></div><div class="cp-rec-sub no-i18n"></div></div>' +
      '<div class="cp-rec-time no-i18n">00:00</div><button class="cp-rec-stop"><i></i><span>Kaydı Durdur</span></button>';
    var fill = panel.querySelector('#cpFill');
    if (fill) fill.before(row); else panel.appendChild(row);
    row.querySelector('.cp-rec-stop').addEventListener('click', function (e) {
      var b = e.currentTarget; b.classList.add('busy');
      fetch('/api/recorder/stop', { method: 'POST' }).then(function (r) { return r.json(); })
        .then(function (s) { rec = s; render(); }).catch(function () {})
        .then(function () { b.classList.remove('busy'); });
    });
  }

  var rec = null;
  function fmt(s) {
    s = Math.max(0, Math.floor(s));
    var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = s % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : String(m).padStart(2, '0')) + ':' + String(sec).padStart(2, '0');
  }
  function size(b) { return b >= 1e9 ? (b / 1e9).toFixed(1).replace('.', ',') + ' GB' : Math.round(b / 1e6) + ' MB'; }
  function isOn(id) { var v = document.getElementById('view-' + id); return !!(v && v.classList.contains('active')); }
  function render() {
    var on = !!(rec && rec.active && rec.current), c = on && rec.current;
    var t = on ? fmt(Date.now() / 1000 - c.started_at) : '';
    var viz = on && window.Viz && Viz.isOpen(), saver = window.Saver && Saver.isOpen();
    var where = viz ? 'viz' : (on && !saver && isOn('home') ? 'home' : '');
    pill.className = where ? 'on ' + where : '';
    if (where) pill.querySelector('.rs-time').textContent = t;
    if (row) {
      row.classList.toggle('on', on);
      if (on) {
        row.querySelector('.cp-rec-name').textContent = tr('Radyo Kaydı') + ' · ' + c.station;
        row.querySelector('.cp-rec-sub').textContent = c.disk + ' › Radyo Kayıtları' + (c.size ? ' · ' + size(c.size) : '');
        row.querySelector('.cp-rec-time').textContent = t;
      }
    }
  }
  if (window.Live) Live.on('recorder', function (s) { rec = s; render(); });
  fetch('/api/recorder').then(function (r) { return r.json(); }).then(function (s) { rec = s; render(); }).catch(function () {});
  setInterval(function () { if (rec && rec.active) render(); else if (pill.className) render(); }, 1000);
  document.addEventListener('langchange', function () { pill.querySelector('.rs-lbl').textContent = tr('KAYIT'); render(); });
})();
