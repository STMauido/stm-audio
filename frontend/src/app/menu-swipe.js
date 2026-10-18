// ---------------------------------------------------------------- Ayarlar menüsüne giriş: dişliye dokunarak ya da alttan kaydırarak
// settings home.menu_access: "button" (sağ üstteki dişli) | "swipe" (ana ekranın altında bir çizgi; yukarı kaydırınca menü
// alttan yukarı açılır, dişli gizlenir). Açılış / kapanış geçişi app/tile-zoom.js'te.
// Ayar: Genel Ayarlar > Arayüz (views/screen-settings.html, data-page="homescreen"); aynı yerde "Kaydırınca Spektrum".
(function () {
  function tr(s, p) { return window.T ? T(s, p) : s; }
  var screen = document.querySelector('#view-home .screen');
  if (!screen) return;
  var mode = 'button';

  var style = document.createElement('style');
  style.textContent =
    '#view-home .screen.menu-swipe #settingsBtn { display: none; }' +
    // dokunma şeridi: ekranın en altı (medya paneli açıkken panelin altında kalan kısım, kapalıyken daha geniş)
    '#view-home .menu-zone { display: none; position: absolute; left: 0; right: 0; bottom: 0; height: 30px; z-index: 8; touch-action: none; }' +
    '#view-home .screen.no-media .menu-zone { height: 76px; }' +
    '#view-home .screen.menu-swipe .menu-zone { display: block; }' +
    '#view-home .menu-grab { position: absolute; left: 50%; bottom: 9px; width: 132px; height: 5px; margin-left: -66px; border-radius: 3px;' +
    '  background: rgba(255,255,255,.5); box-shadow: 0 1px 4px rgba(0,0,0,.35); transition: transform .25s cubic-bezier(.22,.61,.36,1), opacity .25s ease; }' +
    '#view-home .menu-zone.drag .menu-grab { transition: none; }';
  document.head.appendChild(style);

  var zone = document.createElement('div');
  zone.className = 'menu-zone';
  zone.innerHTML = '<div class="menu-grab"></div>';
  screen.appendChild(zone);
  var grab = zone.firstChild;

  function apply(v) {
    mode = v === 'swipe' ? 'swipe' : 'button';
    screen.classList.toggle('menu-swipe', mode === 'swipe');
    renderPage();
  }

  // ---- kaydırma: yeterince yukarı çekilince ya da hızlı fiskede menü açılır; çizgi parmağı biraz izler
  var start = null;
  function reset() { zone.classList.remove('drag'); grab.style.transform = ''; grab.style.opacity = ''; start = null; }
  zone.addEventListener('pointerdown', function (e) {
    start = { y: e.clientY, t: performance.now(), id: e.pointerId, fired: false, ly: e.clientY, lt: performance.now(), v: 0 };
    zone.classList.add('drag');
    try { zone.setPointerCapture(e.pointerId); } catch (err) {}
  });
  zone.addEventListener('pointermove', function (e) {
    if (!start || e.pointerId !== start.id || start.fired) return;
    var dy = Math.max(0, start.y - e.clientY), now = performance.now();
    if (now - start.lt > 0) start.v = (start.ly - e.clientY) / (now - start.lt);       // px / ms (son hareket)
    start.ly = e.clientY; start.lt = now;
    grab.style.transform = 'translateY(' + (-Math.min(dy, 120) * 0.45) + 'px) scaleX(' + (1 + Math.min(dy, 120) / 400) + ')';
    if (dy > 70) { start.fired = true; open(); }
  });
  function end(e) {
    if (!start || e.pointerId !== start.id) return;
    var dy = start.y - e.clientY;
    if (!start.fired && dy > 24 && start.v > 0.45) open();      // kısa ama hızlı fiske
    reset();
  }
  zone.addEventListener('pointerup', end);
  zone.addEventListener('pointercancel', function () { reset(); });
  function open() {
    grab.style.opacity = '0';
    if (window.showView) showView('settingsmenu');
  }

  // ---- ayar sayfası: Genel Ayarlar > Ana Ekran
  var view = document.getElementById('view-screensettings');
  var page = view && view.querySelector('.page[data-page="homescreen"]');
  function renderPage() {
    if (!page) return;
    page.querySelectorAll('#menuAccessChips .ma-opt').forEach(function (c) { c.classList.toggle('active', c.dataset.v === mode); });
    var pv = page.querySelector('#maPrev');
    pv.classList.toggle('swipe', mode === 'swipe');
    pv.classList.toggle('button', mode !== 'swipe');
    var steps = mode === 'swipe' ? ['Çizgiye dokun', 'Yukarı kaydır', 'Menü açılır'] : ['Dişliye dokun', 'Menü açılır'];
    page.querySelector('#maSteps').innerHTML = steps.map(function (t, i) { return '<b>' + (i + 1) + '</b><span>' + tr(t) + '</span>'; }).join('<i>›</i>');
    pv.classList.remove('play'); void pv.offsetWidth;            // seçim değişince önizleme baştan oynasın
    pv.classList.toggle('play', shown);
  }
  var shown = false;
  document.addEventListener('settings-page', function (e) {    // önizleme yalnız bu sayfa görünürken oynar
    shown = e.detail === 'homescreen';
    if (page) page.querySelector('#maPrev').classList.toggle('play', shown);
  });
  if (page) page.querySelector('#menuAccessChips').addEventListener('click', function (e) {
    var c = e.target.closest('.ma-opt');
    if (!c) return;
    apply(c.dataset.v);
    fetch('/api/settings/home', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ menu_access: c.dataset.v }) })
      .catch(function () {});
  });
  // Kaydırınca Spektrum (settings home.swipe_spectrum; kullanan: app/viz.js)
  var swSpec = page && page.querySelector('#swipeSpectrum');
  if (swSpec) swSpec.addEventListener('change', function () {
    fetch('/api/settings/home', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ swipe_spectrum: swSpec.checked }) })
      .catch(function () {});
  });
  function applySwipeSpec(v) { if (swSpec) swSpec.checked = v !== false; }
  // Yüzen Düğme (settings apps.float_btn; uygulama penceresinde backend/webapps.py çizer)
  var flBtn = page && page.querySelector('#floatBtn');
  if (flBtn) {
    flBtn.addEventListener('change', function () {
      fetch('/api/settings/apps', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ float_btn: flBtn.checked }) })
        .catch(function () {});
    });
    var fbPrev = page.querySelector('#fbPrev');
    var fbSize = function () {                                   // sürükleme mesafesi önizlemenin genişliğine göre
      var w = fbPrev.clientWidth || 600;
      fbPrev.style.setProperty('--fpx', (w - 120) + 'px'); fbPrev.style.setProperty('--fbx', (w - 68) + 'px');
    };
    var fbRender = function (on) {
      flBtn.checked = on;
      fbPrev.classList.toggle('on', on); fbPrev.classList.toggle('off', !on);
      var steps = on ? ['Düğmeye dokun', 'Düğmeler açılır', 'Sürükle, kenara bırak'] : ['Düğmeler sağ üstte durur'];
      page.querySelector('#fbSteps').innerHTML = steps.map(function (t, i) { return '<b>' + (i + 1) + '</b><span>' + tr(t) + '</span>'; }).join('<i>›</i>');
      fbSize(); fbPrev.classList.remove('play'); void fbPrev.offsetWidth; fbPrev.classList.toggle('play', shown);
    };
    flBtn.addEventListener('change', function () { fbRender(flBtn.checked); });
    document.addEventListener('settings-page', function (e) { fbSize(); fbPrev.classList.toggle('play', e.detail === 'homescreen'); });
    fetch('/api/settings/apps').then(function (r) { return r.json(); }).then(function (s) { fbRender(!!s.float_btn); }).catch(function () {});
    if (window.Live) Live.on('settings', function (s) { if (s.section === 'apps' && s.values) fbRender(!!s.values.float_btn); });
  }
  document.addEventListener('langchange', renderPage);
  if (window.Live) Live.on('settings', function (s) { if (s.section === 'home' && s.values) { apply(s.values.menu_access); applySwipeSpec(s.values.swipe_spectrum); } });
  fetch('/api/settings/home').then(function (r) { return r.json(); }).then(function (s) { apply(s.menu_access); applySwipeSpec(s.swipe_spectrum); }).catch(function () {});
})();
