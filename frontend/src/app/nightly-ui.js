// ---------------------------------------------------------------- Genel Ayarlar > Bakım > Gece Kontrolü (backend/nightly_check.py)
// Aç / kapa, "Şimdi kontrol et", geçmiş (son 30; satıra dokununca hangi kontrol geçti / başarısız / atlandı).
(function () {
  var view = document.getElementById('view-screensettings');
  var page = view && view.querySelector('.page[data-page="maintenance"]');
  if (!page) return;
  function q(id) { return page.querySelector('#' + id); }
  function tr(s, p) { return window.T ? T(s, p) : s; }
  function esc(t) { var e = document.createElement('div'); e.textContent = t == null ? '' : t; return e.innerHTML; }
  var st = null, openIdx = {};
  // kontrol adları: kontrol setinin teknik adları yerine anlaşılır adlar (ayrıntı satırı teknik kalır)
  var NAMES = { 'tools/build.py': 'Arayüz derlemesi', 'backend/*.py': 'Arka uç dosyaları', 'frontend/index.html': 'Cihaz arayüzü',
    'frontend/m/index.html': 'Web kumanda', 'okuma uç noktaları': 'Arka uç yanıtları', 'aynı değeri geri yazma': 'Ayar kaydı',
    'saf fonksiyonlar': 'Hesaplamalar', 'bozuk dosyadan kurtarma': 'Bozuk dosyadan kurtarma', 'internet kontrolü': 'İnternet denetimi',
    'ses yolu': 'Ses yolu', 'ses düğmesi': 'Ses düğmesi', 'radyo çalıyor': 'Radyo çalma', 'eski haline döndü': 'Eski haline dönme',
    'derin kontroller (gerçek çalma, sessizde)': 'Ses testleri' };
  function when(ts) {
    var d = new Date(ts * 1000), now = new Date(), y = new Date(now); y.setDate(now.getDate() - 1);
    var hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    if (d.toDateString() === now.toDateString()) return tr('Bugün {a}', { a: hm });
    if (d.toDateString() === y.toDateString()) return tr('Dün {a}', { a: hm });
    var tm = new Date(now); tm.setDate(now.getDate() + 1);
    if (d.toDateString() === tm.toDateString()) return tr('Yarın {a}', { a: hm });
    return d.toLocaleDateString(document.documentElement.lang === 'en' ? 'en-GB' : 'tr-TR', { day: 'numeric', month: 'long' }) + ' ' + hm;
  }
  function render() {
    if (!st) return;
    q('nightlyOn').checked = st.enabled;
    q('nightlyNext').textContent = st.enabled ? tr('Sonraki: {a}', { a: when(st.next) }) : tr('Kapalı');
    if (!timeHeld) q('nightlyTime').textContent = st.time || '04:30';
    q('nightlyTimeRow').classList.toggle('off', !st.enabled);
    var run = q('nightlyRun');
    run.disabled = st.running;
    run.textContent = tr(st.running ? 'Kontrol ediliyor…' : 'Şimdi kontrol et');
    var h = st.history || [];
    if (!h.length) { q('nightlyList').innerHTML = '<div class="nc-empty">' + esc(tr('Henüz kontrol yapılmadı.')) + '</div>'; return; }
    q('nightlyList').innerHTML = h.map(function (r, i) {
      var bad = !r.ok;
      var pill = bad ? tr('Sorun bulundu') : tr('Sorun yok');
      var sub = tr('{a}/{b} kontrol geçti', { a: r.passed, b: r.total }) + (r.skipped ? ' · ' + tr('ses testleri atlandı') : '') +
        (r.manual ? ' · ' + tr('elle') : '') + ' · ' + r.seconds + ' ' + tr('sn');
      var items = (r.items || []).map(function (it) {
        var cls = it.ok === null ? 'skip' : it.ok ? 'ok' : 'bad', ic = it.ok === null ? '–' : it.ok ? '✓' : '✗';
        return '<div class="nc-item ' + cls + '"><i>' + ic + '</i><div><b>' + esc(tr(NAMES[it.name] || it.name)) + '</b>' +
          (it.detail ? ' <span class="no-i18n">' + esc(it.detail) + '</span>' : '') + '</div></div>';
      }).join('');
      return '<div class="nc-row' + (openIdx[r.time] ? ' open' : '') + '" data-t="' + r.time + '"><div class="nc-head"><div class="when">' +
        esc(when(r.time)) + '<small class="no-i18n">' + esc(sub) + '</small></div><span class="nc-pill ' + (bad ? 'bad' : 'ok') + '">' +
        (bad ? '✗ ' : '✓ ') + esc(pill) + '</span></div><div class="nc-items">' + items + '</div></div>';
    }).join('');
  }
  function load() { fetch('/api/nightly').then(function (r) { return r.json(); }).then(function (v) { st = v; render(); }).catch(function () {}); }
  q('nightlyOn').addEventListener('change', function (e) {
    fetch('/api/settings/nightly', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: e.target.checked }) })
      .then(load).catch(function () {});
  });
  // kontrol saati: 15 dk adım; basılı tutunca hızlı ilerler, bırakınca kaydedilir
  var timeHeld = false, rep = null, start = 0;
  function shift(d) {
    var p = q('nightlyTime').textContent.split(':'), t = ((+p[0] * 60 + +p[1] + d) % 1440 + 1440) % 1440;
    q('nightlyTime').textContent = String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0');
  }
  function saveTime() {
    timeHeld = false;
    fetch('/api/settings/nightly', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ time: q('nightlyTime').textContent }) })
      .then(load).catch(function () {});
  }
  page.querySelectorAll('.nc-step').forEach(function (b) {
    b.addEventListener('pointerdown', function () {
      timeHeld = true; shift(+b.dataset.d); clearInterval(rep); start = Date.now();
      rep = setInterval(function () { if (Date.now() - start > 450) shift(+b.dataset.d); }, 110);
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) {
      b.addEventListener(ev, function () { if (rep) { clearInterval(rep); rep = null; saveTime(); } });
    });
  });
  q('nightlyRun').addEventListener('click', function () {
    if (st) { st.running = true; render(); }
    fetch('/api/nightly/run', { method: 'POST' }).then(function (r) { return r.json(); }).then(function (v) { st = v; render(); }).catch(load);
  });
  q('nightlyList').addEventListener('click', function (e) {
    var row = e.target.closest('.nc-row');
    if (!row) return;
    openIdx[row.dataset.t] = !openIdx[row.dataset.t];
    row.classList.toggle('open');
  });
  if (window.Live) Live.on('nightly', function (v) { st = v; render(); });
  document.addEventListener('settings-page', function (e) { if (e.detail === 'maintenance') load(); });
  document.addEventListener('langchange', render);
  load();
})();
