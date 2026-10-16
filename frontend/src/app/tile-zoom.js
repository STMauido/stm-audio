// ---------------------------------------------------------------- Ana sayfadan açılan sayfaların geçişi
// Ana sayfada bir karta dokununca: açılacak sayfa arkada görünmez hazırlanır (~0,1 sn, ana sayfa olduğu gibi kalır), sonra
// ekranın sol alt köşesinden küçük başlayıp büyüyerek tam ekrana yayılır; ana sayfa hafifçe geriye çekilerek kararır.
// Ana sayfaya dönerken sayfa sol alt köşeye doğru küçülerek kapanır, ana sayfa geri gelir.
// Ayarlar menüsü (ana sayfadaki dişli) ise ekranın altından yukarı kayarak açılır, ana sayfaya dönerken aşağı kayarak kapanır.
// Yalnız transform + opacity (ekran kartı yapar, sayfa yeniden çizilmez). Diğer geçişler shell/router.js'teki gibi kalır.
(function () {
  if (window.REMOTE || !window.showView) return;
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var OPEN_MS = 560, CLOSE_MS = 330;                     // kapanış router'ın 340 ms gizleme süresinden kısa olmalı
  var EASE_OPEN = 'cubic-bezier(.22,1,.36,1)', EASE_CLOSE = 'cubic-bezier(.55,0,.75,.4)';
  var CORNER = '0% 100%', START = 0.1, HOME_BACK = 0.93;  // açılış köşesi, sayfanın başlangıç boyutu, ana sayfanın geri çekilmesi
  var lastTile = null, lastAt = 0, origin = {};          // origin: bu geçişle açılan sayfalar -> 'corner' | 'up' (dönüşte tersi)
  var SLIDE_UP = { settingsmenu: true };                  // ana sayfadan alttan yukarı kayarak açılan sayfalar

  document.addEventListener('pointerdown', function (e) {
    var t = e.target.closest && e.target.closest('#view-home .app-tile');
    if (t) { lastTile = t; lastAt = performance.now(); }
  }, true);

  function current() { var v = document.querySelector('.view.active'); return v ? v.id.slice(5) : null; }
  function hold(el, z, org) {                              // geçiş süresince CSS geçişleri karışmasın
    el.getAnimations().forEach(function (a) { a.cancel(); });
    el.style.transition = 'none'; el.style.transformOrigin = org; if (z) el.style.zIndex = z;
  }
  function release(el) { el.style.transition = ''; el.style.transformOrigin = ''; el.style.zIndex = ''; el.style.willChange = ''; el.style.transform = ''; }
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

  function open(view, home, kind) {
    hold(view, 5, CORNER);
    var a;
    if (kind === 'up') {                                    // alttan yukarı kayar; başta hafif saydam
      a = view.animate([{ transform: 'translateY(100%)' }, { transform: 'none' }], { duration: OPEN_MS, easing: EASE_OPEN });
      view.animate([{ opacity: 0.35 }, { opacity: 1, offset: 0.4 }, { opacity: 1 }], { duration: OPEN_MS, easing: 'linear' });
    } else {
      // büyüme eğrili; belirme zamana eşit ve kısa (sayfa küçükken görünür olsun ki köşeden çıktığı anlaşılsın)
      a = view.animate([{ transform: 'scale(' + START + ')' }, { transform: 'none' }], { duration: OPEN_MS, easing: EASE_OPEN });
      view.animate([{ opacity: 0 }, { opacity: 1, offset: 0.3 }, { opacity: 1 }], { duration: OPEN_MS, easing: 'linear' });
    }
    hold(home, 0, '50% 50%');                               // ana sayfa geriye çekilip kararır (router 340 ms sonra gizler)
    home.animate([{ transform: 'none', opacity: 1 }, { transform: 'scale(' + HOME_BACK + ')', opacity: 0 }],
      { duration: 320, easing: 'cubic-bezier(.3,0,.4,1)', fill: 'forwards' });
    var done = once(function () {
      release(view);
      home.getAnimations().forEach(function (x) { x.cancel(); }); release(home);
    }, OPEN_MS);
    a.onfinish = done; a.oncancel = done;
  }

  function close(view, home, kind) {
    home.getAnimations().forEach(function (x) { x.cancel(); });
    hold(view, 5, CORNER);
    var a = kind === 'up'                                   // aşağı kayarak kapanır
      ? view.animate([{ transform: 'none', opacity: 1 }, { opacity: 1, offset: 0.6 }, { transform: 'translateY(100%)', opacity: 0.35 }],
        { duration: CLOSE_MS, easing: EASE_CLOSE, fill: 'forwards' })
      : view.animate([{ transform: 'none', opacity: 1 }, { opacity: 1, offset: 0.55 }, { transform: 'scale(' + START + ')', opacity: 0 }],
        { duration: CLOSE_MS, easing: EASE_CLOSE, fill: 'forwards' });
    // ana sayfa geri gelir: geriden öne, kararmışken aydınlanarak (saydamlık CSS geçişinden, büyüklük burada)
    home.style.transition = 'opacity .3s cubic-bezier(.22,.61,.36,1)';
    home.style.transformOrigin = '50% 50%';
    home.animate([{ transform: 'scale(' + HOME_BACK + ')' }, { transform: 'none' }], { duration: CLOSE_MS + 60, easing: 'cubic-bezier(.2,.7,.3,1)' });
    var done = once(function () {
      view.getAnimations().forEach(function (x) { x.cancel(); });
      release(view); home.style.transition = ''; home.style.transformOrigin = '';
    }, CLOSE_MS + 60);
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
    var kind = from === 'home' && SLIDE_UP[id] ? 'up' : tile ? 'corner' : null;
    var view = document.getElementById('view-' + id);
    lastTile = null;
    if (kind && view && !window.EMBED) {
      // Önce sayfa ana sayfanın arkasında görünmez hazırlanır (ilk çizimi ağır: büyüme sırasında kare kaçırıyordu);
      // bu sırada ana sayfa ve kart olduğu gibi kalır. Kareler düzene girince geçiş başlar.
      var self = this, args = arguments;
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
        try { origin[id] = kind; open(view, home, kind); } catch (e) { console.warn('tile-zoom:', e); release(view); release(home); }
      });
      return;
    }
    var back = id === 'home' && from && origin[from];
    var fromView = from && document.getElementById('view-' + from);
    var res = orig.apply(this, arguments);
    if (current() !== id) return res;                       // geçiş olmadı (aynı sayfa, gömülü sayfa vb.)
    try {
      if (back && fromView) close(fromView, home, back);
      if (id !== 'home') delete origin[id];
    } catch (e) { console.warn('tile-zoom:', e); }
    return res;
  };
})();
