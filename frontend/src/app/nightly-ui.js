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
    q('nightlyClear').style.display = h.length && !st.running ? '' : 'none';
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
  // ---- "Şimdi kontrol et" penceresi: kontroller önceden listelenir, biten her biri canlı işaretlenir (backend 'nightly_progress')
  var ORDER = ['tools/build.py', 'backend/*.py', 'frontend/index.html', 'frontend/m/index.html', 'okuma uç noktaları',
    'aynı değeri geri yazma', 'saf fonksiyonlar', 'bozuk dosyadan kurtarma', 'internet kontrolü', 'ses yolu', 'ses düğmesi',
    'radyo çalıyor', 'eski haline döndü'];
  var DEEP = ['ses yolu', 'ses düğmesi', 'radyo çalıyor', 'eski haline döndü'];
  var ICO = {
    ok: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="#2FB36B"/><path d="M7 12.5l3.2 3.2L17 9" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    bad: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="#E5484D"/><path d="M8.5 8.5l7 7M15.5 8.5l-7 7" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/></svg>',
    skip: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="#3a3a44"/><path d="M8 12h8" stroke="#a0a0aa" stroke-width="2.6" stroke-linecap="round"/></svg>',
    wait: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="none" stroke="#3a3a44" stroke-width="2.4"/></svg>',
    run: '<svg viewBox="0 0 24 24" class="spin"><circle cx="12" cy="12" r="10" fill="none" stroke="#3a3a44" stroke-width="2.4"/><path d="M12 2a10 10 0 0 1 10 10" fill="none" style="stroke:var(--accent)" stroke-width="2.6" stroke-linecap="round"/></svg>',
  };
  var mcss = document.createElement('style');
  mcss.textContent =
    '#nc-modal { position: absolute; inset: 0; z-index: 965; display: none; align-items: center; justify-content: center; background: rgba(6,6,9,.78); font-family: "IBM Plex Sans", system-ui, sans-serif; color: #F5F4F1; }' +
    '#nc-modal.on { display: flex; }' +
    '#nc-modal .ncm { width: 760px; max-height: 660px; display: flex; flex-direction: column; border-radius: 26px; background: #17171c; border: 1px solid rgba(255,255,255,.1); box-shadow: 0 30px 80px rgba(0,0,0,.6); overflow: hidden; }' +
    '#nc-modal .ncm-top { display: flex; align-items: center; gap: 16px; padding: 22px 26px 14px; }' +
    '#nc-modal .ncm-top .big { width: 52px; height: 52px; flex: none; } #nc-modal .ncm-top .big svg { width: 100%; height: 100%; }' +
    '#nc-modal .ncm-top h3 { margin: 0; font: 600 26px "Space Grotesk", sans-serif; } #nc-modal .ncm-top small { display: block; font-size: 16px; color: #9a9aa4; margin-top: 3px; }' +
    '#nc-modal .ncm-list { overflow-y: auto; padding: 4px 26px 10px; scrollbar-width: thin; scrollbar-color: rgba(255,255,255,.18) transparent; }' +
    '#nc-modal .ncm-row { display: flex; align-items: center; gap: 14px; padding: 9px 0; border-top: 1px solid rgba(255,255,255,.05); }' +
    '#nc-modal .ncm-row .ic { width: 28px; height: 28px; flex: none; } #nc-modal .ncm-row .ic svg { width: 100%; height: 100%; }' +
    '#nc-modal .ncm-row .tx { flex: 1; min-width: 0; } #nc-modal .ncm-row b { font-size: 18px; font-weight: 500; }' +
    '#nc-modal .ncm-row span { display: block; font-size: 14px; color: #8f8f99; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
    '#nc-modal .ncm-row.wait b { color: #8f8f99; } #nc-modal .ncm-row.bad span { color: #FF8A8D; white-space: normal; }' +
    '#nc-modal .ncm-foot { padding: 14px 26px 22px; } #nc-modal .ncm-foot button { width: 100%; height: 60px; border: 0; border-radius: 16px; background: var(--accent); color: #1a1208; font: 600 19px "IBM Plex Sans", sans-serif; cursor: pointer; }' +
    '#nc-modal .ncm-foot button:disabled { background: #2a2a31; color: #8f8f99; }' +
    '#nc-modal .spin { animation: ncSpin .9s linear infinite; transform-origin: 50% 50%; } @keyframes ncSpin { to { transform: rotate(360deg); } }';
  document.head.appendChild(mcss);
  var modal = document.createElement('div');
  modal.id = 'nc-modal';
  document.body.appendChild(modal);
  var res = null, active = false;
  function drawModal(final) {
    var done = res.filter(function (x) { return x.state !== 'wait' && x.state !== 'run'; }).length;
    var bad = res.filter(function (x) { return x.state === 'bad'; }).length, okN = res.filter(function (x) { return x.state === 'ok'; }).length;
    var counted = res.filter(function (x) { return x.state === 'ok' || x.state === 'bad'; }).length;
    var head = final ? (bad ? ICO.bad : ICO.ok) : ICO.run;
    var title = final ? tr(bad ? 'Sorun bulundu' : 'Sorun yok') : tr('Kontrol ediliyor…');
    var sub = final ? tr('{a}/{b} kontrol geçti', { a: okN, b: counted }) + (res.some(function (x) { return x.state === 'skip'; }) ? ' · ' + tr('ses testleri atlandı') : '')
      : tr('{a} / {b}', { a: done, b: res.length });
    modal.innerHTML = '<div class="ncm"><div class="ncm-top"><div class="big">' + head + '</div><div><h3>' + esc(title) + '</h3><small>' + esc(sub) + '</small></div></div>' +
      '<div class="ncm-list">' + res.map(function (x) {
        return '<div class="ncm-row ' + x.state + '"><div class="ic">' + ICO[x.state] + '</div><div class="tx"><b>' + esc(tr(NAMES[x.name] || x.name)) + '</b>' +
          (x.detail ? '<span class="no-i18n">' + esc(x.detail) + '</span>' : '') + '</div></div>';
      }).join('') + '</div><div class="ncm-foot"><button' + (final ? '' : ' disabled') + '>' + esc(tr(final ? 'Kapat' : 'Kontrol ediliyor…')) + '</button></div></div>';
    var cur = modal.querySelector('.ncm-row.run');
    if (cur) cur.scrollIntoView({ block: 'nearest' });
  }
  function nextRun() {
    var n = res.find(function (x) { return x.state === 'wait'; });
    if (n) n.state = 'run';
  }
  function openModal() {
    res = ORDER.map(function (n) { return { name: n, state: 'wait', detail: '' }; });
    active = true; nextRun(); modal.classList.add('on'); drawModal(false);
  }
  modal.addEventListener('click', function (e) { if (e.target.closest('.ncm-foot button:not([disabled])')) { modal.classList.remove('on'); active = false; } });
  if (window.Live) Live.on('nightly_progress', function (m) {
    if (!active || !res) return;
    var it = m.item;
    if (it.ok === null) {                                    // ses testleri atlandı (o sırada bir şey çalıyordu)
      res.forEach(function (x) { if (DEEP.indexOf(x.name) >= 0) { x.state = 'skip'; x.detail = it.detail; } });
    } else {
      var x = res.find(function (r) { return r.name === it.name; });
      if (!x) { x = { name: it.name }; res.push(x); }
      x.state = it.ok ? 'ok' : 'bad'; x.detail = it.detail.replace(/^OK -> .*\((.+)\)$/, '$1');
    }
    res.forEach(function (r) { if (r.state === 'run') r.state = 'wait'; });
    nextRun(); drawModal(false);
  });
  q('nightlyRun').addEventListener('click', function () {
    openModal();
    if (st) { st.running = true; render(); }
    fetch('/api/nightly/run', { method: 'POST' }).then(function (r) { return r.json(); }).then(function (v) { st = v; render(); }).catch(load);
  });
  // geçmişi temizle: ilk dokunuş sorar (kırmızı), 4 sn içinde ikinci dokunuş temizler
  var clr = q('nightlyClear'), askT = 0;
  function unask() { clearTimeout(askT); clr.classList.remove('ask'); clr.textContent = tr('Geçmişi temizle'); }
  clr.addEventListener('click', function () {
    if (!clr.classList.contains('ask')) {
      clr.classList.add('ask'); clr.textContent = tr('Emin misiniz? Silmek için tekrar dokunun');
      askT = setTimeout(unask, 4000); return;
    }
    unask();
    fetch('/api/nightly/history', { method: 'DELETE' }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (v) { if (v) { st = v; render(); } });
  });
  q('nightlyList').addEventListener('click', function (e) {
    var row = e.target.closest('.nc-row');
    if (!row) return;
    openIdx[row.dataset.t] = !openIdx[row.dataset.t];
    row.classList.toggle('open');
  });
  if (window.Live) Live.on('nightly', function (v) {
    var was = st && st.running;
    st = v; render();
    if (active && was && !v.running && res) {                 // kontrol bitti: kalan bekleyenler atlandı sayılır, özet
      res.forEach(function (r) { if (r.state === 'wait' || r.state === 'run') r.state = 'skip'; });
      drawModal(true);
    }
  });
  document.addEventListener('settings-page', function (e) { if (e.detail === 'maintenance') load(); });
  document.addEventListener('langchange', render);
  load();
})();
