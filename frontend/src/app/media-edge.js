/* Ana sayfada sağ kenar: bir şey çalarken ince, şeffafa yakın, nabız gibi parlayan şerit.
   Sağ kenardan sola kaydırınca çalan medyanın sayfası açılır (telefon -> Bluetooth, MP3 -> Müzik Çalar,
   radyo -> Web Radyo). Ekranın ortasından sola kaydırmak eskisi gibi spektrumu açar (app/viz.js). */
(function () {
  var home = document.getElementById('view-home');
  if (!home) return;
  var EDGE_W = window.MEDIA_EDGE_W = 70;     // kenardan bu kadar içeride başlayan kaydırmalar
  var COLORS = { webradio: '91,155,217', music: 'var(--accent-rgb)', btmedia: '96,190,255' };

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

  // Koruma şeridi: ana sayfadaki kartlar yana kaydığı için, sağ kenardan başlayan çekiş kart sırasını da kaydırıyordu.
  // Bir şey çalarken sağ kenarın üstünde görünmez bir şerit durur; dokunuşu o alır (touch-action: none), kart sırası kaymaz.
  // Şeride yapılan kısa dokunuş altındaki karta / düğmeye iletilir.
  var guard = document.createElement('div');
  guard.id = 'media-edge-guard';
  guard.style.cssText = 'position:absolute;top:110px;bottom:0;right:0;width:' + EDGE_W + 'px;z-index:39;touch-action:none;display:none;';
  (home.querySelector('.screen') || home).appendChild(guard);
  guard.addEventListener('click', function (e) {
    guard.style.pointerEvents = 'none';
    var under = document.elementFromPoint(e.clientX, e.clientY);
    guard.style.pointerEvents = '';
    var hit = under && under.closest && under.closest('button, .app-tile, [role=button]');
    if (hit) hit.click();
  });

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
    guard.style.display = t ? 'block' : 'none';
    if (t) edge.style.setProperty('--edge-rgb', COLORS[t]);
  }
  Live.on('radio', function (s) { media.radio = s; render(); });
  Live.on('music', function (s) { media.music = s; render(); });
  Live.on('bt', function (s) { media.bt = s; render(); });

  // kaydırma: sağ kenardan başla, sola çek. Çalan medyanın sayfası sağdan parmağı izleyerek gelir, ana sayfa
  // hafifçe sola kayar (sayfa değişiyormuş gibi). Yeterince çekilince ya da hızlı fırlatılınca sayfa açılır, yoksa geri kapanır.
  // Dokunma olayları kullanılır (yatay kaydırmada tarayıcı işaretçi olayını iptal eder, pointerup gelmez).
  var style2 = document.createElement('style');
  style2.textContent = 'html.edge-swap .view { transition: none !important; }';
  document.head.appendChild(style2);
  var W = function () { return window.innerWidth || 1280; };
  var EASE = 'transform .3s cubic-bezier(.22,.61,.36,1), opacity .3s ease';
  var sx = null, sy = null, t0 = 0, drag = null;       // drag: { page, dx }
  function start(x, y) {
    sx = null;
    // önceki kaydırma yarıda kaldıysa (bitiş sinyali kaçtı: ör. tam o sırada spektrum açıldı) ekranı toparla
    if (drag) { finish(false); return; }
    if (!home.classList.contains('active') || !target()) return;
    if (x < window.innerWidth - EDGE_W) return;
    sx = x; sy = y; t0 = Date.now();
    edge.classList.add('touch');
  }
  function place(dx, anim) {
    var w = W(), k = Math.min(1, -dx / w);
    drag.page.style.transition = home.style.transition = anim ? EASE : 'none';
    drag.page.style.transform = 'translateX(' + (w + dx) + 'px)';
    home.style.transform = 'translateX(' + (-k * w * 0.25) + 'px)';
    home.style.opacity = String(1 - k * 0.5);
  }
  function move(x, y) {
    if (sx === null) return;
    var dx = Math.min(0, x - sx), dy = y - sy;
    if (!drag) {
      if (Math.abs(dy) > 30 && Math.abs(dy) > Math.abs(dx)) { sx = null; edge.classList.remove('touch'); return; }
      if (dx > -12) return;
      var page = document.getElementById('view-' + target());
      if (!page) return;
      drag = { page: page, dx: 0 };
      page.style.display = 'block';                    // gizli sayfa kaydırma boyunca görünsün
      page.style.opacity = '1';
      page.style.zIndex = '3';
      page.style.pointerEvents = 'none';
    }
    drag.dx = dx;
    place(dx, false);
    // güvenlik: kaydırma sırasında 1,5 sn hareket / bırakma gelmezse kaydırmayı iptal et (ekran yarım kalmasın)
    clearTimeout(drag.guard);
    drag.guard = setTimeout(function () { if (drag && !drag.done) { sx = null; edge.classList.remove('touch'); finish(false); } }, 1500);
  }
  function clear(el) { ['display', 'opacity', 'zIndex', 'pointerEvents', 'transform', 'transition'].forEach(function (k) { el.style[k] = ''; }); }
  function finish(open) {
    var d = drag;
    if (!d || d.done) return;
    d.done = true;
    clearTimeout(d.guard);
    var id = d.page.id.replace('view-', '');
    place(open ? -W() : 0, true);
    setTimeout(function () {
      if (open) {
        document.documentElement.classList.add('edge-swap');   // sayfa zaten yerinde: yönlendiricinin solma geçişi olmasın
        showView(id);
      }
      clear(d.page); clear(home);
      drag = null;
      setTimeout(function () { document.documentElement.classList.remove('edge-swap'); }, 60);
    }, 310);
  }
  function end(x, y) {
    edge.classList.remove('touch');
    if (sx === null) return;
    var dx = x - sx, fast = dx < -80 && Date.now() - t0 < 300;
    sx = null;
    if (!drag) return;
    drag.dx = Math.min(0, dx);
    finish(target() && (drag.dx < -W() * 0.3 || fast));
  }
  document.addEventListener('touchstart', function (e) { var t = e.touches[0]; start(t.clientX, t.clientY); }, { capture: true, passive: true });
  document.addEventListener('touchmove', function (e) { var t = e.touches[0]; move(t.clientX, t.clientY); }, { capture: true, passive: true });
  document.addEventListener('touchend', function (e) { var t = e.changedTouches[0]; end(t.clientX, t.clientY); }, { capture: true, passive: true });
  document.addEventListener('touchcancel', function () { if (drag) finish(false); sx = null; edge.classList.remove('touch'); }, true);
  document.addEventListener('mousedown', function (e) { start(e.clientX, e.clientY); }, true);
  document.addEventListener('mousemove', function (e) { if (e.buttons) move(e.clientX, e.clientY); }, true);
  document.addEventListener('mouseup', function (e) { end(e.clientX, e.clientY); }, true);
  // spektrum (app/viz.js) kaydırma sürerken kendiliğinden açılmasın; açılırsa kaydırma iptal edilir
  window.MediaEdge = {
    busy: function () { return !!drag || sx !== null; },
    cancel: function () { sx = null; edge.classList.remove('touch'); if (drag) finish(false); },
  };
})();
