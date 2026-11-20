// ---------------------------------------------------------------- Ana ekran görünümü: büyük kartlar ya da Android gibi simgeler
// settings home.tile_style: "cards" (varsayılan, app/views/home.js kart stili) | "icons" (renkli yuvarlatılmış kare simge,
// içinde beyaz ikon, altında ad; 6 sütunlu ızgara). Ayar: Genel Ayarlar > Arayüz > Ana Ekran Görünümü.
// Kart renkleri home.js'teki --c1 / --c2 değişkenlerinden gelir; sürükleyerek sıralama ve düzenleme modu iki görünümde de çalışır.
(function () {
  var screen = document.querySelector('#view-home .screen');
  if (!screen) return;
  var S = '#view-home .screen.tiles-icons ';
  var style = document.createElement('style');
  style.textContent =
    S + '.grid-wrap { margin: 0; justify-content: center; }' +
    S + '.app-grid { display: grid; grid-template-columns: repeat(6, 160px); justify-content: center; gap: 26px 30px; width: auto; max-width: none;' +
    '  overflow: visible; padding: 8px 0 0; scroll-snap-type: none; }' +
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
    '#view-home .screen.tiles-reflect.tiles-icons .app-tile .label { margin-top: 18px; }' +
    '#view-home .screen.tiles-reflect.tiles-icons .app-grid { row-gap: 18px; }' +
    '#view-home .screen.tiles-reflect #home-drag, #view-home .screen.tiles-reflect .app-tile.drag-ghost { -webkit-box-reflect: none; }';
  document.head.appendChild(style);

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
    if (g) g.scrollLeft = 0;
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
