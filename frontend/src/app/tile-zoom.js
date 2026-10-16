// ---------------------------------------------------------------- Ana sayfa kartından açılma efekti (Mac'teki gibi)
// Ana sayfada bir karta dokununca açılan sayfa o kartın yerinden ve boyutundan büyüyerek tam ekrana yayılır; kartın
// rengi bu sırada sayfaya dönüşür. Ana sayfaya dönerken sayfa geldiği karta doğru küçülür.
// Yalnız transform + opacity (ekran kartı yapar, sayfa yeniden çizilmez). Diğer geçişler shell/router.js'teki gibi kalır.
// Kaldırmak için: bu dosyayı sil (showView'i sarmalar; başka hiçbir yere dokunmaz).
(function () {
  if (window.REMOTE || !window.showView) return;
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var OPEN_MS = 440, CLOSE_MS = 320, W = 1280, H = 720;
  var EASE_OPEN = 'cubic-bezier(.2,.8,.2,1)', EASE_CLOSE = 'cubic-bezier(.4,0,.6,1)';
  var lastTile = null, lastAt = 0, origin = {};          // origin: sayfa kimliği -> açıldığı kartın id'si

  document.addEventListener('pointerdown', function (e) {
    var t = e.target.closest && e.target.closest('#view-home .app-tile');
    if (t) { lastTile = t; lastAt = performance.now(); }
  }, true);

  function current() { var v = document.querySelector('.view.active'); return v ? v.id.slice(5) : null; }
  function tf(r) { return 'translate(' + r.left + 'px,' + r.top + 'px) scale(' + (r.width / W) + ',' + (r.height / H) + ')'; }
  function hold(el, z) {                                   // geçiş süresince CSS geçişleri karışmasın
    el.getAnimations().forEach(function (a) { a.cancel(); });
    el.style.transition = 'none'; el.style.transformOrigin = '0 0'; if (z) el.style.zIndex = z;
  }
  function release(el) { el.style.transition = ''; el.style.transformOrigin = ''; el.style.zIndex = ''; el.style.willChange = ''; }
  function look(tile) {                                   // kartın görünüşü: sayfa açılmadan önce okunur (sonra okumak yeni sayfanın
    var cs = getComputedStyle(tile);                       // tamamını hemen hesaplatıyor, açılışın ilk karelerini kaçırıyordu)
    return { img: cs.backgroundImage, col: cs.backgroundColor, rad: parseFloat(cs.borderTopLeftRadius) || 24 };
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
  function whenSmooth(cb) {                                // yeni sayfa ilk kez çizilip kareler düzene girince başla (en çok ~260 ms)
    var t0 = performance.now(), last = t0;
    requestAnimationFrame(function f(t) {
      if ((t - last < 24 && t - t0 > 30) || t - t0 > 260) cb();
      else { last = t; requestAnimationFrame(f); }
    });
  }

  function open(view, lk, r) {                            // sayfa hazır: kart yerinden büyüyerek açılır
    hold(view, 5);
    var g = ghost(lk, r);
    g.style.opacity = '0';
    view.animate([{ transform: tf(r), opacity: 0 }, { opacity: 0, offset: 0.2 }, { opacity: 1, offset: 0.62 }, { transform: 'none', opacity: 1 }],
      { duration: OPEN_MS, easing: EASE_OPEN });
    // renkli yüzey kartın üstünde yavaşça belirir (kart bir anda boş renge dönüşüp "patlamasın"), sonra sayfaya dönüşür
    var a = g.animate([{ transform: tf(r), opacity: 0 }, { opacity: 1, offset: 0.16 }, { opacity: 1, offset: 0.3 }, { opacity: 0, offset: 0.64 }, { transform: 'none', opacity: 0 }],
      { duration: OPEN_MS, easing: EASE_OPEN });
    var done = function () { g.remove(); release(view); };
    a.onfinish = done; a.oncancel = done;
  }

  function close(view, tile, home) {
    var lk = look(tile);
    home.style.transition = 'opacity .26s cubic-bezier(.22,.61,.36,1)';    // ana sayfa yalnız belirsin: kart yeri sabit kalsın
    home.style.transform = 'none';
    var r = tile.getBoundingClientRect();
    if (!r.width || r.right < 0 || r.left > W) { home.style.transition = ''; home.style.transform = ''; return; }   // kart ekran dışında
    hold(view, 5);
    var g = ghost(lk, r);
    g.style.transform = 'none'; g.style.opacity = '0';
    view.animate([{ transform: 'none', opacity: 1 }, { opacity: 1, offset: 0.45 }, { transform: tf(r), opacity: 0 }],
      { duration: CLOSE_MS, easing: EASE_CLOSE, fill: 'forwards' });
    var a = g.animate([{ transform: 'none', opacity: 0 }, { opacity: 0, offset: 0.4 }, { transform: tf(r), opacity: 1 }],
      { duration: CLOSE_MS, easing: EASE_CLOSE });
    var done = function () {
      g.remove();
      view.getAnimations().forEach(function (x) { x.cancel(); });
      release(view); home.style.transition = ''; home.style.transform = '';
    };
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
        try { origin[id] = tile.id; open(view, lk, r); } catch (e) { console.warn('tile-zoom:', e); release(view); }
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
