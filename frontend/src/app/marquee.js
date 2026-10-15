// ---------------------------------------------------------------- uzun yazıyı kaydırma (kayan yazı)
// Satıra sığmayan adlar "…" ile kesilmek yerine yavaşça sola kayar, sonunda bekler, geri döner.
// Kullanım: listeyi çizdikten sonra Marquee.scan(kapsayıcı, 'seçici'). Yalnız sığmayan öğeler kayar; sığanlara dokunulmaz.
// Öğenin kendi stilinde white-space: nowrap ve overflow: hidden olmalı.
(function () {
  var css = document.createElement('style');
  css.textContent =
    '.mq { text-overflow: clip !important; }' +
    '.mq > .mq-in { display: inline-block; padding-right: 2px; animation: mq-slide var(--mq-t, 8s) ease-in-out infinite alternate; will-change: transform; }' +
    '@keyframes mq-slide { 0%, 18% { transform: translateX(0); } 82%, 100% { transform: translateX(var(--mq-d, 0px)); } }';
  document.head.appendChild(css);
  function one(el) {
    if (el.classList.contains('mq')) {                     // önceki kaydırmayı söküp yeniden ölç (yazı değişmiş olabilir)
      el.classList.remove('mq'); el.textContent = el.textContent;
    }
    var over = el.scrollWidth - el.clientWidth;
    if (over <= 4 || !el.clientWidth) return;
    var txt = el.textContent, span = document.createElement('span');
    span.className = 'mq-in'; span.textContent = txt;
    el.textContent = ''; el.appendChild(span);
    el.classList.add('mq');
    el.style.setProperty('--mq-d', -(over + 10) + 'px');
    el.style.setProperty('--mq-t', Math.max(5, (over + 10) / 34 + 3).toFixed(1) + 's');     // ~34 px/sn + uçlarda bekleme
  }
  window.Marquee = {
    scan: function (root, sel) {
      if (!root) return;
      requestAnimationFrame(function () { Array.prototype.forEach.call(root.querySelectorAll(sel), one); });
    },
  };
})();
