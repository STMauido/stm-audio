// ---------------------------------------------------------------- Ana ekran görünümü: büyük kartlar ya da Android gibi simgeler
// settings home.tile_style: "cards" (varsayılan, app/views/home.js kart stili) | "icons" (renkli yuvarlatılmış kare simge,
// içinde beyaz ikon, altında ad; 5 sütunlu, dikey kaydırmalı ızgara). Ayar: Genel Ayarlar > Arayüz > Ana Ekran Görünümü.
// Kart renkleri home.js'teki --c1 / --c2 değişkenlerinden gelir; sürükleyerek sıralama ve düzenleme modu iki görünümde de çalışır.
(function () {
  var screen = document.querySelector('#view-home .screen');
  if (!screen) return;
  var S = '#view-home .screen.tiles-icons ';
  var style = document.createElement('style');
  style.textContent =
    // 5 sütun; sığmayan sıralar alt alta dizilir, ızgara dikey kaydırılır (sıra hizasına oturur). Altta solma: devamı olduğu belli olsun
    S + '.grid-wrap { margin: 0; justify-content: center; align-self: stretch; min-height: 0; }' +
    S + '.app-grid { display: grid; grid-template-columns: repeat(5, 160px); grid-auto-rows: max-content; align-content: start; justify-content: center;' +
    '  gap: 76px 74px; width: 100%; height: 100%; max-width: none; overflow-x: hidden; overflow-y: auto; padding: var(--padT, 46px) 0 var(--padB, 60px); box-sizing: border-box;' +
    '  scroll-snap-type: y mandatory; scroll-padding-top: var(--padT, 46px); scrollbar-width: none; touch-action: pan-y; overscroll-behavior-y: contain;' +
    '  -webkit-mask: linear-gradient(transparent, #000 18px, #000 calc(100% - 70px), transparent); mask: linear-gradient(transparent, #000 18px, #000 calc(100% - 70px), transparent); }' +
    S + '.app-grid::-webkit-scrollbar { display: none; }' +
    S + '.app-grid.at-end { -webkit-mask: linear-gradient(transparent, #000 18px); mask: linear-gradient(transparent, #000 18px); }' +
    S + '.app-tile { scroll-snap-align: start; translate: 0 var(--ob, 0px); }' +
    S + '.app-grid.ob-back .app-tile { transition: transform .15s ease, translate .55s cubic-bezier(.22, 1.3, .36, 1); }' +
    S + '.app-grid.ob-hit .app-tile { transition: transform .15s ease, translate .12s ease-out; }' +
    S + '.app-tile { flex: none; width: 160px; height: auto; padding: 0; gap: 12px; border-radius: 0; overflow: visible; background: none; box-shadow: none;' +
    '  flex-direction: column; align-items: center; justify-content: flex-start; transition: transform .15s ease; }' +
    S + '.app-tile::before, ' + S + '.app-tile .tile-art { display: none; }' +
    S + '.app-tile .icon-badge { order: 0; width: 128px; height: 128px; margin: 0; border-radius: 32px; scale: 1 !important; filter: none;' +
    '  background: linear-gradient(165deg, var(--c1, #555) 0%, var(--c2, #222) 100%) !important; display: flex; align-items: center; justify-content: center;' +
    '  box-shadow: inset 0 1px 0 rgba(255,255,255,.28), inset 0 -2px 0 rgba(0,0,0,.18), 0 10px 22px rgba(0,0,0,.42); }' +
    S + '.app-tile .icon-badge svg { width: 62%; height: 62%; filter: drop-shadow(0 2px 3px rgba(0,0,0,.3)); }' +
    S + '.app-tile .label { order: 1; margin: 0; max-width: 160px; font: 600 21px "IBM Plex Sans", system-ui, sans-serif; color: #fff;' +
    '  text-shadow: 0 1px 3px rgba(0,0,0,.85), 0 0 10px rgba(0,0,0,.5); white-space: nowrap; transition: color .5s ease, text-shadow .5s ease; }' +
    S + '.app-tile:active { transform: scale(.93); }' +
    S + '.aux-num { top: -6px; right: 8px; left: auto; }' +
    S + '.tile-edit { top: -8px; left: calc(50% - 74px); }' +
    S + '#home-drag { height: auto; background: none; box-shadow: none; }' +
    // yansıma (tile_reflect): öğe aynadaki gibi altına bir kez çizilir, aşağı doğru solar. Kart sırası dikeyde kırptığı için
    // altına yer açılır (ve aynı kadar geri çekilir: kartların yeri değişmez).
    '#view-home .screen.tiles-reflect:not(.tiles-icons) .app-tile { -webkit-box-reflect: below 10px linear-gradient(transparent 58%, rgba(255,255,255,.26)); }' +
    '#view-home .screen.tiles-reflect:not(.tiles-icons) .app-grid { padding-bottom: 170px; margin-bottom: -148px; }' +
    '#view-home .screen.tiles-reflect.tiles-icons .app-tile .icon-badge { -webkit-box-reflect: below 6px linear-gradient(transparent 66%, rgba(255,255,255,.30)); }' +
    '#view-home .screen.tiles-reflect.tiles-icons .app-tile .label { margin-top: 6px; }' +
    '#view-home .screen.tiles-reflect.tiles-icons .app-grid { row-gap: 76px; }' +
    '#view-home .screen.tiles-reflect #home-drag, #view-home .screen.tiles-reflect .app-tile.drag-ghost { -webkit-box-reflect: none; }';
  document.head.appendChild(style);

  // simge görünümü: en alta gelince alttaki solma kalkar; düzenleme modunda sürüklerken üst / alt kenarda ızgara kendiliğinden kayar
  var grid = screen.querySelector('.app-grid');
  if (grid) {
    var endCheck = function () { grid.classList.toggle('at-end', grid.scrollTop + grid.clientHeight >= grid.scrollHeight - 4); };
    grid.addEventListener('scroll', endCheck, { passive: true });
    // ilk sıra ekranın dikey ortasında başlar, son sıra da en fazla ortaya kadar çıkar (her sıra ortaya oturur)
    var centerRows = function () {
      var t = grid.querySelector('.app-tile:not(.hidden):not(.cat-out)'), r = grid.getBoundingClientRect();   // cat-out: başka kategoride (home-cats.js)
      if (mode !== 'icons' || !t || !r.height) { grid.style.removeProperty('--padT'); grid.style.removeProperty('--padB'); return; }
      var half = t.offsetHeight / 2, mid = window.innerHeight / 2;
      grid.style.setProperty('--padT', Math.max(20, Math.round(mid - r.top - half)) + 'px');
      grid.style.setProperty('--padB', Math.max(20, Math.round(r.bottom - mid - half)) + 'px');
    };
    new ResizeObserver(function () { centerRows(); endCheck(); }).observe(grid);
    screen.addEventListener('hc-change', function () { centerRows(); endCheck(); });     // kategori sekmesi değişti (home-cats.js)
    // telefonlardaki gibi esneme: en üstte aşağı / en altta yukarı çekince simgeler dirençle kayar, bırakınca yaylanıp yerine oturur.
    // Hızlı kaydırıp uca çarpınca da küçük bir sekme olur. (Chromium Linux'ta kendiliğinden esneme yok.)
    var obY0 = null, obBase = 0, obOff = 0, obTouch = false, obLast = 0, obLastT = 0, obVel = 0, obHitT = null;
    var OB_EDGE = 12;     // sıra hizalaması ızgarayı tam uçta değil birkaç piksel içeride bırakabiliyor
    var obMax = function () { return grid.scrollHeight - grid.clientHeight; };
    var obSet = function (v, cls) {
      obOff = v;
      grid.classList.remove('ob-back', 'ob-hit');
      if (cls) grid.classList.add(cls);
      grid.style.setProperty('--ob', v.toFixed(1) + 'px');
    };
    var obRubber = function (d) { var h = grid.clientHeight || 500; return (1 - 1 / (Math.abs(d) * 0.55 / h + 1)) * h * (d < 0 ? -1 : 1); };
    var obSkip = function () { return mode !== 'icons' || (grid.classList.contains('editing') && document.getElementById('home-drag')); };
    grid.addEventListener('touchstart', function (e) {
      if (obSkip() || e.touches.length !== 1) return;
      obTouch = true; obY0 = e.touches[0].clientY; obBase = grid.scrollTop;
      if (obOff) obSet(obOff);                // geri dönerken yakalandı: olduğu yerden devam
    }, { passive: true });
    grid.addEventListener('touchmove', function (e) {
      if (obY0 == null || obSkip()) return;
      var y = e.touches[0].clientY, st = grid.scrollTop, max = obMax();
      // uçtaysa ve parmak dışarı doğru çekiyorsa: parmağın uç noktasından sonraki yolu esnemeye çevir
      var top = y - obY0 - Math.max(0, obBase - OB_EDGE), bot = y - obY0 + Math.max(0, max - OB_EDGE - obBase);
      if (st <= OB_EDGE && top > 0) obSet(obRubber(top));
      else if (st >= max - OB_EDGE && bot < 0) obSet(obRubber(bot));
      else if (obOff) obSet(0);
    }, { passive: true });
    var obEnd = function () {
      obTouch = false; obY0 = null;
      if (obOff) obSet(0, 'ob-back');
    };
    grid.addEventListener('touchend', obEnd, { passive: true });
    grid.addEventListener('touchcancel', obEnd, { passive: true });
    // savrulma uca çarpınca küçük sekme
    grid.addEventListener('scroll', function () {
      var now = performance.now(), st = grid.scrollTop, dt = now - obLastT;
      if (dt > 0 && dt < 100) obVel = (st - obLast) / dt;
      obLast = st; obLastT = now;
      if (obTouch || obOff || obSkip() || Math.abs(obVel) < 0.6) return;
      var max = obMax();
      if ((obVel < 0 && st <= OB_EDGE) || (obVel > 0 && st >= max - OB_EDGE)) {
        var amt = Math.min(70, Math.abs(obVel) * 22) * (obVel < 0 ? 1 : -1);
        obVel = 0;
        obSet(amt, 'ob-hit');
        clearTimeout(obHitT);
        obHitT = setTimeout(function () { obSet(0, 'ob-back'); }, 120);
      }
    }, { passive: true });
    grid.addEventListener('transitionend', function (e) {
      if (e.propertyName === 'translate' && !obOff) grid.classList.remove('ob-back', 'ob-hit');
    });

    var edgeT = null, edgeDir = 0;
    grid.addEventListener('pointermove', function (e) {
      var r = grid.getBoundingClientRect();
      edgeDir = mode !== 'icons' || !grid.classList.contains('editing') || !document.getElementById('home-drag') ? 0 : e.clientY > r.bottom - 70 ? 1 : e.clientY < r.top + 50 ? -1 : 0;
      if (edgeDir && !edgeT) edgeT = setInterval(function () {
        if (!edgeDir || !document.getElementById('home-drag')) { clearInterval(edgeT); edgeT = null; return; }
        grid.scrollTop += edgeDir * 12;
      }, 30);
    });
  }

  var mode = 'cards', reflect = true;
  function applyReflect(v) {
    reflect = v !== false;
    screen.classList.toggle('tiles-reflect', reflect);
    var sw = document.querySelector('#view-screensettings #tileReflect');
    if (sw) sw.checked = reflect;
  }
  function apply(v) {
    mode = v === 'icons' ? 'icons' : 'cards';
    screen.classList.toggle('tiles-icons', mode === 'icons');
    var g = screen.querySelector('.app-grid');
    if (g) { g.scrollLeft = 0; g.scrollTop = 0; }
    if (typeof centerRows === 'function') requestAnimationFrame(centerRows);
    renderPage();
  }

  // ---- ayar: Genel Ayarlar > Arayüz
  var view = document.getElementById('view-screensettings');
  var opts = view && view.querySelector('#tileStyleOpts');
  function renderPage() {
    if (!opts) return;
    opts.querySelectorAll('.ts-opt').forEach(function (b) { b.classList.toggle('active', b.dataset.v === mode); });
  }
  if (opts) opts.addEventListener('click', function (e) {
    var b = e.target.closest('.ts-opt');
    if (!b) return;
    apply(b.dataset.v);
    fetch('/api/settings/home', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tile_style: b.dataset.v }) })
      .catch(function () {});
  });
  var sw = view && view.querySelector('#tileReflect');
  if (sw) sw.addEventListener('change', function () {
    applyReflect(sw.checked);
    fetch('/api/settings/home', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tile_reflect: sw.checked }) })
      .catch(function () {});
  });
  if (window.Live) Live.on('settings', function (s) {
    if (s.section !== 'home' || !s.values) return;
    if (s.values.tile_style) apply(s.values.tile_style);
    applyReflect(s.values.tile_reflect);
  });
  fetch('/api/settings/home').then(function (r) { return r.json(); }).then(function (s) { apply(s.tile_style); applyReflect(s.tile_reflect); }).catch(function () {});
})();
