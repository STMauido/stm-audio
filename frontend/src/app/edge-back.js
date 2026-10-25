// ---------------------------------------------------------------- Kenardan geri: sol ya da sağ kenardan içeri çekince "geri"
// Parmak ekranın kenarından (dışarıdan) içeri çekilince kenarda parmağı izleyen bir damla şişer, içinde geri oku. Yeterince
// çekilip bırakılınca sayfanın kendi geri düğmesine (yoksa ev düğmesine) basılmış gibi olur; az çekilirse damla geri çekilir.
// Ana sayfada (geri yok, sağ kenar medya hareketi: app/media-edge.js), spektrum / ekran koruyucu / kontrol paneli açıkken çalışmaz.
// Yalnız transform / opacity ve küçük bir SVG yolu güncellenir; hareket bitince hiçbir şey çalışmaz.
(function () {
  if (window.REMOTE) return;
  var EDGE = window.EDGE_BACK_W = 26;      // kenardan bu kadar içeride başlayan dokunuş (dışarıdan gelen parmak burada değer)
  var READY = 96;                           // bu kadar içeri çekilince bırakınca geri gider
  var H = 300, MAXW = 78;                   // damlanın boyu ve en geniş hali

  var style = document.createElement('style');
  style.textContent =
    '#edge-back { position: absolute; top: 0; width: 120px; height: ' + H + 'px; z-index: 980; pointer-events: none; display: none; }' +
    '#edge-back.on { display: block; }' +
    '#edge-back.right { right: 0; } #edge-back.left { left: 0; }' +
    '#edge-back svg.eb-drop { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }' +
    '#edge-back.right svg.eb-drop { transform: scaleX(-1); }' +
    '#edge-back .eb-ic { position: absolute; top: 50%; width: 34px; height: 34px; margin-top: -17px; border-radius: 50%; display: flex; align-items: center; justify-content: center;' +
    '  color: #fff; opacity: 0; transition: background .15s ease, color .15s ease, transform .15s ease; }' +
    '#edge-back .eb-ic svg { width: 22px; height: 22px; }' +
    '#edge-back.ready .eb-ic { background: var(--accent); color: #1a1208; transform: scale(1.12); }' +
    '#edge-back.out { transition: opacity .18s ease; opacity: 0; }';
  document.head.appendChild(style);

  var box = document.createElement('div');
  box.id = 'edge-back';
  box.innerHTML = '<svg class="eb-drop" viewBox="0 0 120 ' + H + '" preserveAspectRatio="none"><defs><linearGradient id="ebg" x1="0" x2="1" y1="0" y2="0">' +
    '<stop offset="0" stop-color="rgba(255,255,255,.30)"/><stop offset="1" stop-color="rgba(255,255,255,.14)"/></linearGradient></defs>' +
    '<path class="eb-path" fill="url(#ebg)" stroke="rgba(255,255,255,.35)" stroke-width="1.2"/></svg>' +
    '<div class="eb-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg></div>';
  document.body.appendChild(box);
  var path = box.querySelector('.eb-path'), ic = box.querySelector('.eb-ic');

  function activeView() { return document.querySelector('.view.active'); }
  function blocked() {
    var v = activeView();
    if (!v || v.id === 'view-home' || v.id === 'view-standby') return true;
    if (window.Viz && Viz.isOpen && Viz.isOpen()) return true;
    if (window.Saver && Saver.isOpen && Saver.isOpen()) return true;
    if (window.ControlPanel && ControlPanel.isOpen && ControlPanel.isOpen()) return true;
    return false;
  }
  function backButton() {
    var v = activeView();
    if (!v) return null;
    function pick(sel) {
      return Array.prototype.find.call(v.querySelectorAll(sel), function (b) { return !b.closest('.embed') && b.offsetParent !== null; });
    }
    return pick('#backBtn') || pick('#homeBtn');
  }

  // damla: kenardan w kadar şişen yumuşak tümsek (y: parmağın yüksekliği)
  function draw(w, y, ready) {
    var top = Math.max(0, Math.min(720 - H, y - H / 2));
    box.style.top = top + 'px';
    var c = y - top;                                       // tümseğin tepesi parmak hizasında
    path.setAttribute('d', 'M0,0 C0,' + (c * 0.5) + ' ' + w + ',' + (c - H * 0.22) + ' ' + w + ',' + c +
      ' C' + w + ',' + (c + H * 0.22) + ' 0,' + (c + (H - c) * 0.5) + ' 0,' + H + ' Z');
    ic.style.top = c + 'px'; ic.style.marginTop = '-17px';
    var x = Math.max(4, w * 0.5 - 17);
    if (box.classList.contains('right')) { ic.style.right = x + 'px'; ic.style.left = ''; } else { ic.style.left = x + 'px'; ic.style.right = ''; }
    ic.style.opacity = Math.min(1, w / 40);
    box.classList.toggle('ready', !!ready);
  }

  var g = null;
  document.addEventListener('touchstart', function (e) {
    g = null;
    if (e.touches.length !== 1) return;
    var t = e.touches[0], W = window.innerWidth;
    var side = t.clientX <= EDGE ? 'left' : t.clientX >= W - EDGE ? 'right' : null;
    if (!side || t.clientY < 50 || blocked()) return;       // en üst: kontrol paneli
    g = { side: side, x0: t.clientX, y0: t.clientY, on: false, ready: false };
  }, { capture: true, passive: true });

  document.addEventListener('touchmove', function (e) {
    if (!g) return;
    var t = e.touches[0], dx = (g.side === 'left' ? 1 : -1) * (t.clientX - g.x0), dy = t.clientY - g.y0;
    if (!g.on) {
      if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) { g = null; return; }     // dikey: normal kaydırma
      if (dx < 10) return;
      g.on = true;
      box.className = 'on ' + g.side;
    }
    e.preventDefault();                                     // sayfa / liste kaymasın, altındaki düğme sayılmasın
    var w = Math.min(MAXW, Math.max(0, dx) * 0.62);
    g.ready = dx >= READY;
    draw(w, t.clientY, g.ready);
  }, { capture: true, passive: false });

  function end(e) {
    if (!g) return;
    var cur = g; g = null;
    if (!cur.on) return;
    box.classList.add('out');
    setTimeout(function () { box.className = ''; }, 200);
    if (e.type === 'touchend' && cur.ready) {
      var b = backButton();
      if (b) b.click();
    }
  }
  document.addEventListener('touchend', end, { capture: true });
  document.addEventListener('touchcancel', end, { capture: true });
})();
