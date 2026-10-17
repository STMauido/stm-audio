// ---------------------------------------------------------------- Kaydırıcılar (input range) yanlışlıkla değişmesin — tüm sayfalar
// Parmak bir kaydırıcının üstünden başlayınca tarayıcı değeri hemen parmağın yerine atlatıyordu: sayfa / liste kayarken
// parlaklık, saat boyutu, LED parlaklığı vb. değişiyordu. Burada dokunuşun niyeti okunur:
//   yatay hareket -> kaydırıcı ayarlanır, dikey hareket -> bölüm kayar (değer değişmez), yalnız dokunup bırakma -> o noktaya gelir.
// Kaydırıcının kendi 'input' / 'change' olayları gönderilir: önizleme ve kaydetme eskisi gibi çalışır.
(function () {
  var SCOPE = 'input[type=range]';
  // kaydırıcının içinde bulunduğu, dikey kayabilen en yakın alan (yoksa dikey hareket yalnız yok sayılır: ör. kontrol paneli)
  function scroller(el) {
    for (var n = el.parentElement; n && n !== document.body; n = n.parentElement) {
      var oy = getComputedStyle(n).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && n.scrollHeight > n.clientHeight + 1) return n;
    }
    return null;
  }
  var SLOP = 8;                       // niyet belli olana kadar yok sayılan hareket (px)
  var g = null, glide = null;

  function setFromX(el, x) {
    var r = el.getBoundingClientRect(), min = +el.min || 0, max = el.max === '' ? 100 : +el.max, step = +el.step || 1;
    var ratio = Math.max(0, Math.min(1, (x - r.left) / r.width));
    var v = Math.round((min + ratio * (max - min)) / step) * step;
    v = Math.max(min, Math.min(max, +v.toFixed(6)));
    if (String(v) !== el.value) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); return true; }
    return false;
  }
  function stopGlide() { if (glide) { cancelAnimationFrame(glide); glide = null; } }

  document.addEventListener('touchstart', function (e) {
    var el = e.target.closest && e.target.closest(SCOPE);
    if (!el || e.touches.length !== 1 || el.disabled) return;
    e.preventDefault();                                        // tarayıcının kendi atlatması ve kaydırması durur; ikisini burada yaparız
    stopGlide();
    var t = e.touches[0], sc = scroller(el);
    g = { el: el, sc: sc, x0: t.clientX, y0: t.clientY, st0: sc ? sc.scrollTop : 0, mode: null, moved: false, ly: t.clientY, lt: performance.now(), v: 0 };
  }, { capture: true, passive: false });

  document.addEventListener('touchmove', function (e) {
    if (!g) return;
    e.preventDefault();
    var t = e.touches[0], dx = t.clientX - g.x0, dy = t.clientY - g.y0;
    if (!g.mode && Math.max(Math.abs(dx), Math.abs(dy)) > SLOP) g.mode = Math.abs(dx) > Math.abs(dy) ? 'slide' : 'scroll';
    if (g.mode === 'slide') { if (setFromX(g.el, t.clientX)) g.moved = true; }
    else if (g.mode === 'scroll' && g.sc) {
      g.sc.scrollTop = g.st0 - dy;
      var now = performance.now();
      if (now > g.lt) g.v = (g.ly - t.clientY) / (now - g.lt);     // px / ms (yukarı = pozitif)
      g.ly = t.clientY; g.lt = now;
    }
  }, { capture: true, passive: false });

  function end(e) {
    if (!g) return;
    var cur = g; g = null;
    if (e.type === 'touchcancel') return;
    if (!cur.mode) cur.moved = setFromX(cur.el, cur.x0) || cur.moved;    // dokunup bırakma: o noktaya gelir
    if (cur.mode !== 'scroll') { if (cur.moved || !cur.mode) cur.el.dispatchEvent(new Event('change', { bubbles: true })); return; }
    // bırakınca kısa bir süzülme (parmağın hızıyla, giderek yavaşlar)
    var v = cur.v * 16, sc = cur.sc;
    if (!sc || Math.abs(v) < 1) return;
    (function step() {
      sc.scrollTop += v; v *= 0.94;
      glide = Math.abs(v) > 0.5 ? requestAnimationFrame(step) : null;
    })();
  }
  document.addEventListener('touchend', end, { capture: true });
  document.addEventListener('touchcancel', end, { capture: true });
  document.addEventListener('touchstart', function (e) { if (glide && !(e.target.closest && e.target.closest(SCOPE))) stopGlide(); }, { capture: true, passive: true });
})();
