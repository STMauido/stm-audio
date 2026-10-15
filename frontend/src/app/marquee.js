/* Kayan yazı: metin kutuya sığmıyorsa önce başı sabit görünür, sonra sonuna kadar kayar,
   kısa durur, başa döner ve tekrar sabit bekler (sürekli kaymaz). Sığıyorsa hiç kaymaz.
   Kullanım: Marquee.set(element, 'metin')   — element tek satır, overflow: hidden olmalı.
             Marquee.scan(kapsayıcı, 'seçici') — listeyi çizdikten sonra: içindeki öğelerin kendi yazısını kaydırılabilir yapar
             (Depolama > Göz at, müzik çalar Klasör Seç penceresi). */
(function () {
  var HOLD_START = 3000;     // başta sabit bekleme (ms)
  var HOLD_END = 1500;       // sonda bekleme (ms)
  var BACK = 700;            // başa dönüş (ms)
  var SPEED = 70;            // kayma hızı (piksel/sn)

  function inner(el) {
    var span = el.querySelector(':scope > .mq-text');
    if (!span) {
      span = document.createElement('span');
      span.className = 'mq-text';
      span.style.display = 'inline-block';
      span.style.whiteSpace = 'nowrap';
      span.style.willChange = 'transform';
      el.textContent = '';
      el.appendChild(span);
    }
    return span;
  }

  function start(el) {
    var span = inner(el);
    if (span.__anim) { span.__anim.cancel(); span.__anim = null; }
    var overflow = span.scrollWidth - el.clientWidth;
    el.classList.toggle('mq-overflow', overflow > 2);
    if (overflow <= 2 || !el.clientWidth) return;       // sığıyor ya da ekran görünmüyor
    var scroll = overflow / SPEED * 1000;
    var total = HOLD_START + scroll + HOLD_END + BACK;
    var at = function (ms) { return ms / total; };
    span.__anim = span.animate([
      { transform: 'translateX(0)', offset: 0 },
      { transform: 'translateX(0)', offset: at(HOLD_START), easing: 'ease-in-out' },
      { transform: 'translateX(' + (-overflow) + 'px)', offset: at(HOLD_START + scroll) },
      { transform: 'translateX(' + (-overflow) + 'px)', offset: at(HOLD_START + scroll + HOLD_END), easing: 'ease-in-out' },
      { transform: 'translateX(0)', offset: 1 },
    ], { duration: total, iterations: Infinity });
  }

  window.Marquee = {
    set: function (el, text) {
      var span = inner(el);
      if (span.textContent === text && span.__anim) return;    // aynı metin: animasyonu bozma
      span.textContent = text;
      start(el);
    },
    refresh: start,   // ekran görünür olunca (ölçüler değişince) yeniden hesapla
    scan: function (root, sel) {
      if (!root) return;
      requestAnimationFrame(function () {
        Array.prototype.forEach.call(root.querySelectorAll(sel), function (el) { window.Marquee.set(el, el.textContent); });
      });
    },
  };
})();
