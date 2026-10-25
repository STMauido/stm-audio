// ---------------------------------------------------------------- ana ekran arka planı
// Ayarlar (settings "home"): wallpaper ("" = varsayılan renkler, yoksa frontend/wallpapers/<ad>.jpg),
// wall_mode (fixed: seçili resim | order: sırayla değişir | shuffle: rastgele değişir), wall_interval_s, wall_blur (px).
// Seçici: ana ekranda boş bir yere basılı tutunca açılır (kutucuğa basılı tutmak sıralamayı düzenler).
(function () {
  var view = document.getElementById('view-home');
  var screen = view && view.querySelector('.screen');
  if (!screen) return;
  var MODES = [['fixed', 'Sabit'], ['order', 'Sırayla'], ['shuffle', 'Karışık']];
  var TIMES = [[60, '1 dk'], [300, '5 dk'], [900, '15 dk'], [3600, '1 saat']];
  var BLURS = [[0, 'Yok'], [4, 'Az'], [9, 'Orta'], [16, 'Çok']];
  var holder = document.createElement('div'), pick = document.createElement('div');
  var items = [], cfg = { wallpaper: '', wall_mode: 'fixed', wall_interval_s: 300, wall_blur: 4 };
  var shown = null, changedAt = Date.now();     // shown: ekrandaki resmin kimliği (otomatik modda ayardakinden farklı olabilir)
  holder.id = 'homeWall';
  var ambient = screen.querySelector('.bg-ambient');
  screen.insertBefore(holder, ambient ? ambient.nextSibling : screen.firstChild);
  pick.id = 'homeWallPick';
  view.appendChild(pick);
  var css = document.createElement('style');
  css.textContent =
    '#homeWall { position: absolute; inset: 0; z-index: 0; overflow: hidden; }' +
    // resim katmanı: bulanıkken kenarlar saydamlaşmasın diye ekrandan biraz taşar; yeni resim eskisinin üstünde belirerek gelir
    '#homeWall > canvas { position: absolute; left: 0; top: 0; width: 100%; height: 100%; opacity: 0; transition: opacity .9s ease; }' +
    '#homeWall > canvas.on { opacity: 1; }' +
    '#view-home .screen.has-wall .bg-ambient { display: none; }' +
    // resmin üstünde yazılar okunaklı kalsın: üstte ve altta koyu, ortada açık perde
    '#view-home .screen.has-wall .bg-scrim { background: linear-gradient(180deg, rgba(8,9,12,.62) 0%, rgba(8,9,12,.22) 26%, rgba(8,9,12,.22) 72%, rgba(8,9,12,.55) 100%); }' +
    '#homeWallPick { position: absolute; inset: 0; z-index: 60; display: none; align-items: center; justify-content: center; background: rgba(5,6,10,.78); }' +
    '#homeWallPick.open { display: flex; }' +
    '#homeWallPick .hw-grid { max-height: 470px; overflow-y: auto; scrollbar-width: none; padding-right: 2px; }' +
    '#homeWallPick .hw-grid::-webkit-scrollbar { display: none; }' +
    '#homeWallPick .hw-add { font-size: 15px; line-height: 1.45; color: #8C8C93; }' +
    '#homeWallPick .hw-opt.mine::after { content: ""; position: absolute; top: 8px; right: 8px; width: 10px; height: 10px; border-radius: 50%; background: var(--accent); box-shadow: 0 0 0 2px rgba(0,0,0,.4); }' +
    '#homeWallPick .hw-card { width: 1200px; color: #fff; padding: 22px 28px 26px; border-radius: 24px; background: #101014; border: 1px solid rgba(255,255,255,.12); box-shadow: 0 30px 90px rgba(0,0,0,.7); }' +
    '#homeWallPick .hw-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 16px; }' +
    '#homeWallPick .hw-title { font: 600 28px "Space Grotesk", sans-serif; }' +
    '#homeWallPick .hw-close { width: 56px; height: 56px; border-radius: 16px; border: 1px solid rgba(255,255,255,.12); background: #1b1b21; color: #fff; display: flex; align-items: center; justify-content: center; }' +
    '#homeWallPick .hw-body { display: flex; gap: 26px; }' +
    '#homeWallPick .hw-grid { display: grid; grid-template-columns: repeat(3, 250px); grid-auto-rows: 141px; gap: 14px; flex: none; }' +
    '#homeWallPick .hw-opt { position: relative; padding: 0; border-radius: 14px; overflow: hidden; border: 3px solid rgba(255,255,255,.10); background: #18181d center / cover no-repeat; color: #fff; }' +
    '#homeWallPick .hw-opt.on { border-color: #6FB1EC; }' +
    '#homeWallPick .hw-opt.def { background: radial-gradient(circle at 24% 20%, rgba(90,170,255,.32), transparent 46%), radial-gradient(circle at 75% 30%, rgba(90,230,180,.22), transparent 48%),' +
    '  radial-gradient(circle at 55% 80%, rgba(160,90,230,.32), transparent 50%), #101116; }' +
    '#homeWallPick .hw-opt span { position: absolute; left: 0; right: 0; bottom: 0; padding: 20px 12px 8px; font: 600 17px "IBM Plex Sans", sans-serif; text-align: left;' +
    '  background: linear-gradient(180deg, transparent, rgba(0,0,0,.7)); }' +
    '#homeWallPick .hw-side { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 16px; }' +
    '#homeWallPick .hw-sec { padding: 14px 16px 16px; border-radius: 16px; background: #17171c; border: 1px solid rgba(255,255,255,.07); }' +
    '#homeWallPick .hw-sec.off { opacity: .38; pointer-events: none; }' +
    '#homeWallPick .hw-lab { font: 500 14px "IBM Plex Mono", ui-monospace, monospace; letter-spacing: .08em; text-transform: uppercase; color: #9a9aa3; margin-bottom: 10px; }' +
    '#homeWallPick .hw-note { font-size: 15px; line-height: 1.3; color: #8C8C93; margin-top: 10px; }' +
    '#homeWallPick .hw-chips { display: flex; gap: 10px; }' +
    '#homeWallPick .hw-chip { flex: 1; height: 54px; border-radius: 13px; border: 1px solid rgba(255,255,255,.12); background: #22222a; color: #fff; font: 600 18px "IBM Plex Sans", sans-serif; white-space: nowrap; }' +
    '#homeWallPick .hw-chip.on { background: #6FB1EC; border-color: #6FB1EC; color: #0b1118; }';
  document.head.appendChild(css);

  function esc(t) { var e = document.createElement('div'); e.textContent = t == null ? '' : t; return e.innerHTML; }
  function tr(s, p) { return window.T ? window.T(s, p) : s; }
  function byId(id) { return items.filter(function (x) { return x.id === id; })[0]; }
  function auto() { return cfg.wall_mode !== 'fixed' && items.length > 1; }

  function show(id) {
    var it = byId(id);
    changedAt = Date.now();
    if (!it) {                                  // varsayılan renkler ya da silinmiş resim
      shown = null;
      screen.classList.remove('has-wall');
      Array.prototype.forEach.call(holder.children, function (c) { c.classList.remove('on'); });
      return;
    }
    if (shown === it.id) return;
    shown = it.id;
    var img = new Image();
    img.onload = function () {
      if (shown !== it.id) return;
      var layer = document.createElement('canvas'), old = Array.prototype.slice.call(holder.children);
      layer.width = 1280; layer.height = 720;
      layer.__img = img;
      paint(layer);
      holder.appendChild(layer);
      screen.classList.add('has-wall');
      requestAnimationFrame(function () { requestAnimationFrame(function () { layer.classList.add('on'); }); });
      setTimeout(function () { old.forEach(function (c) { c.remove(); }); }, 1100);
    };
    img.src = it.url;
  }
  // Bulanıklık resme bir kez işlenir (tuvale çizilir). CSS filter ile bırakılınca tarayıcı tam ekran bulanıklığı üstünde bir şey
  // her kıpırdadığında (kart kaydırma, spektrum) yeniden hesaplıyor, ana sayfada kare hızı düşüyordu.
  function paint(cv) {
    var img = cv.__img, g = cv.getContext('2d'), b = +cfg.wall_blur || 0, W = cv.width, H = cv.height, m = b * 3;
    var k = Math.max((W + 2 * m) / img.naturalWidth, (H + 2 * m) / img.naturalHeight), w = img.naturalWidth * k, h = img.naturalHeight * k;
    g.filter = b ? 'blur(' + b + 'px)' : 'none';
    g.fillStyle = '#0b0b0d'; g.fillRect(0, 0, W, H);
    g.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);          // kenarlar saydamlaşmasın diye resim tuvalden biraz taşar
    g.filter = 'none';
  }
  function next() {
    if (!items.length) return;
    var i = items.indexOf(byId(shown)), n;
    if (cfg.wall_mode === 'shuffle') { do { n = Math.floor(Math.random() * items.length); } while (n === i && items.length > 1); }
    else n = (i + 1) % items.length;
    show(items[n].id);
    if (pick.classList.contains('open')) draw();
  }
  function applyCfg(v) {
    var prev = cfg;
    cfg = { wallpaper: v.wallpaper || '', wall_mode: v.wall_mode || 'fixed', wall_interval_s: +v.wall_interval_s || 300, wall_blur: +v.wall_blur || 0 };
    Array.prototype.forEach.call(holder.children, function (c) { if (c.__img) paint(c); });
    // sabit modda ya da seçim değiştiyse ayardaki resmi göster; otomatik modda ekrandaki resim kalır
    if (!auto() || cfg.wallpaper !== prev.wallpaper || shown === null) show(cfg.wallpaper || (auto() ? items[0].id : ''));
    if (pick.classList.contains('open')) draw();
  }
  function save(part) {
    var v = {}; for (var k in cfg) v[k] = cfg[k];
    for (var p in part) v[p] = part[p];
    applyCfg(v);
    fetch('/api/settings/home', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(part) }).catch(function () {});
  }
  setInterval(function () {        // otomatik değişim: yalnız ana ekran görünürken (seçici açıkken bekler)
    if (!auto() || !view.classList.contains('active') || pick.classList.contains('open')) return;
    if (Date.now() - changedAt >= cfg.wall_interval_s * 1000) next();
  }, 5000);

  function chips(kind, list, cur) {
    return '<div class="hw-chips">' + list.map(function (c) {
      return '<button class="hw-chip' + (c[0] === cur ? ' on' : '') + '" data-' + kind + '="' + c[0] + '">' + esc(tr(c[1])) + '</button>';
    }).join('') + '</div>';
  }
  function draw() {
    var a = auto(), cur = a ? shown : cfg.wallpaper;
    pick.innerHTML = '<div class="hw-card"><div class="hw-head"><div class="hw-title">' + esc(tr('Ana ekran arka planı')) + '</div>' +
      '<button class="hw-close" aria-label="Kapat"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg></button></div>' +
      '<div class="hw-body"><div class="hw-grid">' +
      '<button class="hw-opt def' + (!a && !cfg.wallpaper ? ' on' : '') + '" data-id=""><span>' + esc(tr('Varsayılan')) + '</span></button>' +
      items.map(function (x, i) {
        return '<button class="hw-opt' + (x.id === cur ? ' on' : '') + (x.user ? ' mine' : '') + '" data-id="' + esc(x.id) + '" style="background-image:url(\'' + esc(x.thumb) + '\')">' +
          '<span' + (x.user ? ' class="no-i18n"' : '') + '>' + esc(x.user ? x.name : tr('Resim {n}', { n: i + 1 })) + '</span></button>';
      }).join('') + '</div><div class="hw-side">' +
      '<div class="hw-sec"><div class="hw-lab">' + esc(tr('Mod')) + '</div>' + chips('mode', MODES, cfg.wall_mode) +
      '<div class="hw-note">' + esc(tr(cfg.wall_mode === 'fixed' ? 'Seçtiğin resim kalır.' : cfg.wall_mode === 'order' ? 'Resimler sırayla değişir.' : 'Resimler rastgele değişir.')) + '</div></div>' +
      '<div class="hw-sec' + (cfg.wall_mode === 'fixed' ? ' off' : '') + '"><div class="hw-lab">' + esc(tr('Değişim süresi')) + '</div>' + chips('time', TIMES, cfg.wall_interval_s) + '</div>' +
      '<div class="hw-sec"><div class="hw-lab">' + esc(tr('Bulanıklık')) + '</div>' + chips('blur', BLURS, cfg.wall_blur) + '</div>' +
      '<div class="hw-sec"><div class="hw-lab">' + esc(tr('Kendi resimlerin')) + '</div><div class="hw-add">' +
      esc(tr('Kendi resimlerini eklemek için: USB\'deki resimleri Depolama › Göz at ile Dahili Hafıza › Resimler › Arka Planlar klasörüne kopyala ya da web kumandadan yükle.')) + '</div></div>' +
      '</div></div></div>';
  }
  function load() {                 // kullanıcı klasöre yeni resim kopyalamış / yüklemiş olabilir: her açılışta tazele
    return fetch('/api/wallpapers').then(function (r) { return r.json(); }).then(function (d) { items = d.items || []; }).catch(function () {});
  }
  function open() { draw(); pick.classList.add('open'); load().then(function () { if (pick.classList.contains('open')) draw(); }); }
  Live.on('wallpapers', function () { load().then(function () { if (pick.classList.contains('open')) draw(); }); });
  pick.addEventListener('click', function (e) {
    var b = e.target.closest('.hw-opt'), c = e.target.closest('.hw-chip');
    if (b) {
      if (!b.dataset.id) save({ wallpaper: '', wall_mode: 'fixed' });       // varsayılan renkler: otomatik değişim de biter
      else { save({ wallpaper: b.dataset.id }); show(b.dataset.id); draw(); }
    } else if (c) {
      if (c.dataset.mode) {
        // otomatik moda geçerken resim seçili değilse ilk resimden başla
        var part = { wall_mode: c.dataset.mode };
        if (c.dataset.mode !== 'fixed' && !cfg.wallpaper && items.length) part.wallpaper = items[0].id;
        if (c.dataset.mode === 'fixed' && shown) part.wallpaper = shown;    // sabite dönünce ekrandaki resim kalır
        save(part);
      } else if (c.dataset.time) save({ wall_interval_s: +c.dataset.time });
      else if (c.dataset.blur != null) save({ wall_blur: +c.dataset.blur });
    } else if (e.target.closest('.hw-close') || !e.target.closest('.hw-card')) pick.classList.remove('open');
  });

  // boş alana basılı tut -> seçici (kutucuk, düğme ve üst çubuk hariç; sıralama düzenlenirken de açılmaz)
  var timer = null, xy = null;
  function end() { clearTimeout(timer); timer = null; }
  screen.addEventListener('pointerdown', function (e) {
    end();
    if (e.target.closest('.app-tile, button, a, input, .topbar, #aux-dlg') || screen.querySelector('.app-grid.editing')) return;
    xy = [e.clientX, e.clientY];
    timer = setTimeout(function () { timer = null; open(); }, 650);
  });
  screen.addEventListener('pointermove', function (e) { if (timer && Math.hypot(e.clientX - xy[0], e.clientY - xy[1]) > 14) end(); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (n) { screen.addEventListener(n, end); });

  fetch('/api/wallpapers').then(function (r) { return r.json(); }).then(function (d) {
    items = d.items || [];
    return fetch('/api/settings/home').then(function (r) { return r.json(); });
  }).then(applyCfg).catch(function () {});
  Live.on('settings', function (s) {
    if (s.section !== 'home') return;
    var v = s.values;
    if ((v.wallpaper || '') !== cfg.wallpaper || v.wall_mode !== cfg.wall_mode || +v.wall_interval_s !== cfg.wall_interval_s || (+v.wall_blur || 0) !== cfg.wall_blur) applyCfg(v);
  });
  window.HomeWall = { open: open };
})();
