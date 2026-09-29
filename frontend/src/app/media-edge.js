/* Ana sayfada sağ kenar: bir şey çalarken ince, şeffafa yakın, nabız gibi parlayan şerit.
   Sağ kenardan sola kaydırınca çalan medyanın sayfası açılır (telefon -> Bluetooth, MP3 -> Müzik Çalar,
   radyo -> Web Radyo). Ekranın ortasından sola kaydırmak eskisi gibi spektrumu açar (app/viz.js). */
(function () {
  var home = document.getElementById('view-home');
  if (!home) return;
  var EDGE_W = window.MEDIA_EDGE_W = 70;     // kenardan bu kadar içeride başlayan kaydırmalar
  var COLORS = { webradio: '91,155,217', music: '242,166,90', btmedia: '96,190,255' };

  var style = document.createElement('style');
  style.textContent =
    // ekranın tüm yüksekliğinde (720), şeffafa yakın tek bir parlama
    '#media-edge { position: absolute; top: 0; bottom: 0; right: 0; width: 26px; z-index: 40; pointer-events: none;' +
    '  opacity: 0; transition: opacity .6s ease; }' +
    '#media-edge.on { opacity: 1; }' +
    '#media-edge::before { content: ""; position: absolute; inset: 0;' +
    '  background: linear-gradient(to left, rgba(var(--edge-rgb), .4), rgba(var(--edge-rgb), 0));' +
    '  animation: mediaEdgePulse 2.6s ease-in-out infinite; }' +
    '#media-edge.touch::before { animation: none; opacity: .9; }' +
    '#media-edge.touch { width: 60px; transition: opacity .2s ease, width .2s ease; }' +
    '@keyframes mediaEdgePulse { 0%, 100% { opacity: .12; } 50% { opacity: .45; } }';
  document.head.appendChild(style);

  var edge = document.createElement('div');
  edge.id = 'media-edge';
  (home.querySelector('.screen') || home).appendChild(edge);

  var media = { radio: null, music: null, bt: null };
  // çalan medya hangi sayfada: telefon > müzik > radyo
  function target() {
    var b = media.bt, m = media.music, r = media.radio;
    if (b && b.streaming) return 'btmedia';
    if (m && m.active && m.state === 'play') return 'music';
    if (r && r.desired) return 'webradio';
    return null;
  }
  function render() {
    var t = target();
    edge.classList.toggle('on', !!t);
    if (t) edge.style.setProperty('--edge-rgb', COLORS[t]);
  }
  Live.on('radio', function (s) { media.radio = s; render(); });
  Live.on('music', function (s) { media.music = s; render(); });
  Live.on('bt', function (s) { media.bt = s; render(); });

  // kaydırma: sağ kenardan başla, sola çek. Dokunma olayları kullanılır (yatay kaydırmada tarayıcı
  // işaretçi olayını iptal eder, pointerup gelmez).
  var sx = null, sy = null;
  function start(x, y) {
    sx = null;
    if (!home.classList.contains('active') || !target()) return;
    if (x < window.innerWidth - EDGE_W) return;
    sx = x; sy = y;
    edge.classList.add('touch');
  }
  function end(x, y) {
    edge.classList.remove('touch');
    if (sx === null) return;
    var dx = x - sx, dy = y - sy;
    sx = null;
    var t = target();
    if (t && dx < -80 && Math.abs(dy) < Math.abs(dx)) showView(t);
  }
  document.addEventListener('touchstart', function (e) { var t = e.touches[0]; start(t.clientX, t.clientY); }, { capture: true, passive: true });
  document.addEventListener('touchend', function (e) { var t = e.changedTouches[0]; end(t.clientX, t.clientY); }, { capture: true, passive: true });
  document.addEventListener('touchcancel', function () { sx = null; edge.classList.remove('touch'); }, true);
  document.addEventListener('mousedown', function (e) { start(e.clientX, e.clientY); }, true);
  document.addEventListener('mouseup', function (e) { end(e.clientX, e.clientY); }, true);
})();
