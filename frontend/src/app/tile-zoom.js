// ---------------------------------------------------------------- Ana sayfa kartından açılma efekti (iPhone / Mac'teki gibi)
// Ana sayfada bir karta dokununca: açılacak sayfa arkada görünmez hazırlanır (~0,1 sn, ana sayfa olduğu gibi kalır), sonra
// kart yerinden büyüyerek tam ekrana yayılır; kartın ikonu ekranın ortasına doğru büyüyüp sayfanın içinde erir, ana sayfa
// hafifçe yakınlaşarak söner (içinden geçiliyormuş gibi). Ana sayfaya dönerken sayfa karta doğru küçülür, ikon kartına
// döner, ana sayfa geri gelerek yerine oturur.
// Yalnız transform + opacity (ekran kartı yapar, sayfa yeniden çizilmez). Diğer geçişler shell/router.js'teki gibi kalır.
// Kaldırmak için: bu dosyayı sil (showView'i sarmalar; başka hiçbir yere dokunmaz).
(function () {
  if (window.REMOTE || !window.showView) return;
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var OPEN_MS = 560, CLOSE_MS = 340, W = 1280, H = 720;
  // büyüme eğrisi (iOS benzeri: hızlı kalkar, yumuşak oturur); saydamlıklar ayrı ve zamana eşit yayılır, yoksa hepsi ilk anda biterdi
  var EASE_OPEN = 'cubic-bezier(.32,.72,0,1)', EASE_CLOSE = 'cubic-bezier(.4,0,.6,1)';
  var HOME_ZOOM = 1.07, ICON_ZOOM = 2;                   // ana sayfanın yakınlaşması, ikonun ortada büyüyeceği kat
  var lastTile = null, lastAt = 0, origin = {};          // origin: sayfa kimliği -> açıldığı kartın id'si

  document.addEventListener('pointerdown', function (e) {
    var t = e.target.closest && e.target.closest('#view-home .app-tile');
    if (t) { lastTile = t; lastAt = performance.now(); }
  }, true);

  function current() { var v = document.querySelector('.view.active'); return v ? v.id.slice(5) : null; }
  function tf(r) { return 'translate(' + r.left + 'px,' + r.top + 'px) scale(' + (r.width / W) + ',' + (r.height / H) + ')'; }
  function hold(el, z, org) {                              // geçiş süresince CSS geçişleri karışmasın
    el.getAnimations().forEach(function (a) { a.cancel(); });
    el.style.transition = 'none'; el.style.transformOrigin = org || '0 0'; if (z) el.style.zIndex = z;
  }
  function release(el) { el.style.transition = ''; el.style.transformOrigin = ''; el.style.zIndex = ''; el.style.willChange = ''; }
  function look(tile) {                                   // kartın görünüşü: sayfa açılmadan önce okunur (sonra okumak yeni sayfanın
    var cs = getComputedStyle(tile);                       // tamamını hemen hesaplatıyor, açılışın ilk karelerini kaçırıyordu)
    var badge = tile.querySelector('.icon-badge');
    return { img: cs.backgroundImage, col: cs.backgroundColor, rad: parseFloat(cs.borderTopLeftRadius) || 24,
             badge: badge, ir: badge && badge.getBoundingClientRect(), filter: badge ? getComputedStyle(badge).filter : 'none',
             color: badge ? getComputedStyle(badge).color : cs.color };
  }
  function ghost(lk, r) {                                  // kartın renginde düz bir yüzey (çizimi ucuz)
    var g = document.createElement('div');
    g.style.cssText = 'position:absolute;left:0;top:0;width:' + W + 'px;height:' + H + 'px;transform-origin:0 0;pointer-events:none;z-index:6;' +
      'border-radius:' + (lk.rad * W / r.width) + 'px/' + (lk.rad * H / r.height) + 'px;will-change:transform,opacity;transform:' + tf(r) + ';';
    g.style.backgroundImage = lk.img;
    g.style.backgroundColor = lk.col;
    document.body.appendChild(g);
    return g;
  }
  // Kartın ikonunun kopyası: ekranın ortasında, büyümüş boyutunda çizilir (büyürken bulanıklaşmasın); kartın yerine
  // küçültülüp kaydırılarak başlar. Döndürür: {el, from (kart yerindeki dönüşüm)}
  function icon(lk) {
    var ir = lk.ir;
    if (!lk.badge || !ir || !ir.width) return null;
    var s = ir.width * ICON_ZOOM, el = document.createElement('div');
    el.style.cssText = 'position:absolute;pointer-events:none;z-index:7;will-change:transform,opacity;display:flex;align-items:center;justify-content:center;' +
      'left:' + (W / 2 - s / 2) + 'px;top:' + (H / 2 - s / 2) + 'px;width:' + s + 'px;height:' + s + 'px;';
    el.style.filter = lk.filter;
    el.style.color = lk.color;                                // ikon rengi (currentColor) kartınki gibi beyaz kalsın
    var c = lk.badge.cloneNode(true);
    c.removeAttribute('id'); c.className = '';
    c.style.cssText = 'width:100%;height:100%;display:flex;align-items:center;justify-content:center;';
    c.querySelectorAll('svg, img').forEach(function (x) { x.style.width = '100%'; x.style.height = '100%'; });
    el.appendChild(c);
    document.body.appendChild(el);
    var dx = ir.left + ir.width / 2 - W / 2, dy = ir.top + ir.height / 2 - H / 2;
    return { el: el, from: 'translate(' + dx + 'px,' + dy + 'px) scale(' + (1 / ICON_ZOOM) + ')' };
  }
  function once(fn, ms) {                                  // bitiş işi bir kez çalışsın; animasyon bir sebeple bitmezse süre dolunca yine çalışsın
    var did = false, f = function () { if (!did) { did = true; fn(); } };
    setTimeout(f, ms + 400);
    return f;
  }
  function whenSmooth(cb) {                                // yeni sayfa ilk kez çizilip kareler düzene girince başla (en çok ~260 ms)
    var t0 = performance.now(), last = t0;
    requestAnimationFrame(function f(t) {
      if ((t - last < 24 && t - t0 > 30) || t - t0 > 260) cb();
      else { last = t; requestAnimationFrame(f); }
    });
  }

  function open(view, home, lk, r) {                      // sayfa hazır: kart yerinden büyüyerek açılır
    hold(view, 5);
    var g = ghost(lk, r), ic = icon(lk), T = { duration: OPEN_MS, easing: EASE_OPEN }, L = { duration: OPEN_MS, easing: 'linear' };
    g.style.opacity = '0';
    // hareket (eğrili) ve saydamlık (zamana eşit) ayrı animasyonlar
    view.animate([{ transform: tf(r) }, { transform: 'none' }], T);
    view.animate([{ opacity: 0 }, { opacity: 0, offset: 0.28 }, { opacity: 1, offset: 0.62 }, { opacity: 1 }], L);
    g.animate([{ transform: tf(r) }, { transform: 'none' }], T);
    // renkli yüzey kartın üstünde hemen belirir (ikon kopyası üstünde durduğu için kart "patlamaz"), sayfayı kaplar, sonra sayfaya dönüşür
    var a = g.animate([{ opacity: 0 }, { opacity: 1, offset: 0.05 }, { opacity: 1, offset: 0.36 }, { opacity: 0, offset: 0.66 }, { opacity: 0 }], L);
    if (ic) {
      ic.el.animate([{ transform: ic.from }, { transform: 'none' }], Object.assign({ fill: 'forwards' }, T));
      ic.el.animate([{ opacity: 1 }, { opacity: 1, offset: 0.42 }, { opacity: 0, offset: 0.66 }, { opacity: 0 }], Object.assign({ fill: 'forwards' }, L));
    }
    // ana sayfa: yakınlaşarak söner (router 340 ms sonra gizler)
    hold(home, 0, '50% 50%');
    home.animate([{ transform: 'none', opacity: 1 }, { transform: 'scale(' + HOME_ZOOM + ')', opacity: 0 }],
      { duration: 300, easing: 'cubic-bezier(.3,0,.5,1)', fill: 'forwards' });
    var done = once(function () {
      g.remove(); if (ic) ic.el.remove(); release(view);
      home.getAnimations().forEach(function (x) { x.cancel(); }); release(home);
    }, OPEN_MS);
    a.onfinish = done; a.oncancel = done;
  }

  function close(view, tile, home) {
    home.getAnimations().forEach(function (x) { x.cancel(); });
    home.style.transition = 'opacity .26s cubic-bezier(.22,.61,.36,1)';    // ana sayfa yalnız belirsin: kart yeri sabit kalsın
    home.style.transform = 'none';
    var r = tile.getBoundingClientRect();
    if (!r.width || r.right < 0 || r.left > W) { home.style.transition = ''; home.style.transform = ''; return; }   // kart ekran dışında
    var lk = look(tile);
    hold(view, 5);
    var g = ghost(lk, r), ic = icon(lk);
    g.style.transform = 'none'; g.style.opacity = '0';
    view.animate([{ transform: 'none', opacity: 1 }, { opacity: 1, offset: 0.45 }, { transform: tf(r), opacity: 0 }],
      { duration: CLOSE_MS, easing: EASE_CLOSE, fill: 'forwards' });
    var a = g.animate([{ transform: 'none', opacity: 0 }, { opacity: 0, offset: 0.4 }, { transform: tf(r), opacity: 1 }],
      { duration: CLOSE_MS, easing: EASE_CLOSE });
    if (ic) ic.el.animate([{ transform: 'none', opacity: 0 }, { opacity: 0, offset: 0.35 }, { opacity: 1, offset: 0.7 }, { transform: ic.from, opacity: 1 }],
      { duration: CLOSE_MS, easing: EASE_CLOSE, fill: 'forwards' });
    // ana sayfa: biraz yakından geri gelerek yerine oturur
    home.style.transformOrigin = '50% 50%';
    home.animate([{ transform: 'scale(' + HOME_ZOOM + ')' }, { transform: 'none' }], { duration: CLOSE_MS, easing: 'cubic-bezier(.2,.7,.3,1)' });
    var done = once(function () {
      g.remove(); if (ic) ic.el.remove();
      view.getAnimations().forEach(function (x) { x.cancel(); });
      release(view); home.style.transition = ''; home.style.transform = ''; home.style.transformOrigin = '';
    }, CLOSE_MS);
    a.onfinish = done; a.oncancel = done;
  }

  var orig = window.showView, pending = null;
  window.showView = function (id) {
    var from = current(), home = document.getElementById('view-home');
    if (pending) {                                          // hazırlanan açılış varken başka bir istek: hazırlığı bırak
      if (pending.id === id) return;
      pending.cancel();
    }
    var tile = from === 'home' && id !== 'home' && lastTile && performance.now() - lastAt < 1500 && home.contains(lastTile) ? lastTile : null;
    var view = document.getElementById('view-' + id);
    lastTile = null;
    if (tile && view && !window.EMBED) {
      // Önce sayfa ana sayfanın arkasında görünmez hazırlanır (ilk çizimi ağır: büyüme sırasında kare kaçırıyordu);
      // bu sırada ana sayfa ve kart olduğu gibi kalır. Kareler düzene girince geçiş başlar.
      var r = tile.getBoundingClientRect(), lk = look(tile), self = this, args = arguments;
      view.classList.add('entering');
      view.style.transition = 'none'; view.style.opacity = '0.002'; view.style.zIndex = '1';
      view.style.willChange = 'transform, opacity';          // baştan kendi katmanında çizilsin (geçişte yeniden çizilmesin)
      var p = pending = { id: id, cancel: function () {
        pending = null; p.dead = true;
        view.classList.remove('entering'); view.style.transition = view.style.opacity = view.style.zIndex = view.style.willChange = '';
      } };
      whenSmooth(function () {
        if (p.dead) return;
        pending = null;
        view.style.opacity = ''; view.style.zIndex = '';
        orig.apply(self, args);
        if (current() !== id) { view.style.transition = ''; return; }
        try { origin[id] = tile.id; open(view, home, lk, r); } catch (e) { console.warn('tile-zoom:', e); release(view); release(home); }
      });
      return;
    }
    var back = id === 'home' && from && origin[from] ? document.getElementById(origin[from]) : null;
    var fromView = from && document.getElementById('view-' + from);
    var res = orig.apply(this, arguments);
    if (current() !== id) return res;                       // geçiş olmadı (aynı sayfa, gömülü sayfa vb.)
    try {
      if (back && fromView) close(fromView, back, home);
      if (id !== 'home') delete origin[id];
    } catch (e) { console.warn('tile-zoom:', e); }
    return res;
  };
})();
