/* Ses göstergesi: encoder çevrilince / butona basılınca her ekranın üstünde açılır.
   Şekiller ve stiller volume-popup.html tasarımından gelir (build.py, stilleri #vol-overlay
   içinde de geçerli kılar). Ayarlar: /api/settings/volume (Ayarlar > Ses Göstergesi). */
(function () {
  var SRC = document.getElementById('view-volumepopup');
  var srcStage = SRC && SRC.querySelector('.popup-stage');
  if (!srcStage) return;

  var RING_C = 2 * Math.PI * 80;           // tasarımdaki halka çevresi (r=80)
  var ARC_LEN = RING_C * 270 / 360;        // hilal: 270° açık gösterge
  var SEG_COUNT = 12;
  var ICON_ON = '<path d="M4 9v6h4l5 5V4L8 9H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/>';
  var ICON_MUTED = '<path d="M4 9v6h4l5 5V4L8 9H4z"/><path d="M22 9l-6 6M16 9l6 6"/>';
  var SHAPES = { bar: '.popup-bar', ring: '.popup-ring', seg: '.popup-seg', pill: '.popup-pill', arc: '.popup-arc', retro: '.popup-retro' };
  var RETRO_COUNT = 20;                    // retro: 20 hücre, her biri %5

  // Ortak çizici: hem bu katman hem ayar sayfasındaki önizleme kullanır
  // volume: gösterilecek seviye (0-100); muted: sadece ikonu değiştirir (seviyeyi çağıran belirler)
  function render(root, volume, muted) {
    var pct = Math.max(0, Math.min(100, volume || 0));
    var text = String(Math.round(pct));
    var q = function (sel) { return root.querySelector(sel); };
    q('.vb-fill').style.width = pct + '%';
    q('.ring-fill').style.strokeDashoffset = RING_C - pct / 100 * RING_C;
    q('.pl-fill').style.height = pct + '%';
    var arc = pct / 100 * ARC_LEN;
    q('.arc-fill').setAttribute('stroke-dasharray', arc + ' ' + (RING_C - arc));
    // 0'da yuvarlak çizgi ucu tek nokta olarak kalmasın
    q('.ring-fill').style.opacity = pct > 0 ? '' : '0';
    q('.arc-fill').style.opacity = pct > 0 ? '' : '0';
    var stack = q('.seg-stack');
    if (!stack.children.length) {
      for (var i = 0; i < SEG_COUNT; i++) { var b = document.createElement('div'); b.className = 'seg-block'; stack.appendChild(b); }
    }
    var lit = Math.round(pct / 100 * SEG_COUNT);
    Array.prototype.forEach.call(stack.children, function (b, i) { b.classList.toggle('lit', i < lit); });
    var row = q('.rt-row');
    if (row) {
      if (!row.children.length) {
        for (var j = 0; j < RETRO_COUNT; j++) { var c = document.createElement('div'); c.className = 'rt-cell'; row.appendChild(c); }
      }
      var on = Math.round(pct / 100 * RETRO_COUNT);
      Array.prototype.forEach.call(row.children, function (c, i) { c.classList.toggle('lit', i < on); });
      q('.rt-label').textContent = muted ? 'Sessiz' : 'Ses';
    }
    root.querySelectorAll('.vb-num, .ring-num, .seg-num, .pl-num, .arc-num, .rt-num').forEach(function (el) { el.textContent = text; });
    root.querySelectorAll('.vb-icon, .ring-icon, .seg-icon, .pl-icon, .arc-icon').forEach(function (el) {
      el.innerHTML = muted ? ICON_MUTED : ICON_ON;
    });
  }
  function showShape(root, shape) {
    Object.keys(SHAPES).forEach(function (k) {
      var el = root.querySelector(SHAPES[k]);
      if (el) el.classList.toggle('show', k === shape);
    });
  }
  // Sessizden çıkış/giriş: göstergeyi sesle aynı sürede, aynı (doğrusal) eğriyle ilerletir
  function animate(root, from, to, ms, muted) {
    cancelAnimationFrame(root.__volAnim);
    var t0 = performance.now();
    (function step(now) {
      var k = Math.min(1, (now - t0) / ms);
      render(root, from + (to - from) * k, muted);
      if (k < 1) root.__volAnim = requestAnimationFrame(step);
    })(t0);
  }
  // Bir ses olayını çiz: geçiş varsa canlandır, yoksa hemen göster. Geçiş süresini döndürür.
  function draw(root, state) {
    cancelAnimationFrame(root.__volAnim);
    if (state.fade && state.fade.ms > 0) {
      animate(root, state.fade.from, state.fade.to, state.fade.ms, state.muted);
      return state.fade.ms;
    }
    render(root, state.muted ? 0 : state.volume, state.muted);
    return 0;
  }
  window.VolumeHUD = { render: render, draw: draw, showShape: showShape, SHAPES: Object.keys(SHAPES) };

  // ---- katman ----
  var style = document.createElement('style');
  style.textContent =
    // yazı rengi/tipi normalde tasarımdaki .screen'den gelir; katman onun dışında olduğu için burada verilir
    '#vol-overlay { position: absolute; inset: 0; z-index: 950; pointer-events: none; opacity: 0; transition: opacity .18s ease;' +
    '  color: #F5F4F1; font-family: \'IBM Plex Sans\', system-ui, sans-serif; }' +
    // açıkken dokunuşu gösterge yakalar: dokununca hemen kapanır, dokunuş alttaki düğmeye geçmez
    '#vol-overlay.open, #vol-overlay.closing { pointer-events: auto; }' +
    '#vol-overlay.open { opacity: 1; }' +
    '#vol-overlay .vo-blur { position: absolute; inset: 0; background: rgba(8,8,10,.35);' +
    '  backdrop-filter: blur(14px) brightness(.8); -webkit-backdrop-filter: blur(14px) brightness(.8); }' +
    // gösterge açıkken alttaki ekranın animasyonları durur: bulanıklık bir kez hesaplanır, Pi yorulmaz
    'html.vol-open .view.active * { animation-play-state: paused !important; }';
  document.head.appendChild(style);

  var overlay = document.createElement('div');
  overlay.id = 'vol-overlay';
  overlay.innerHTML = '<div class="vo-blur"></div>';
  var stage = srcStage.cloneNode(true);
  stage.querySelectorAll('[id]').forEach(function (el) { el.removeAttribute('id'); });
  overlay.appendChild(stage);
  document.body.appendChild(overlay);

  var cfg = { popup_enabled: true, popup_shape: 'bar', popup_color: '#F2A65A', popup_timeout_ms: 1800 };
  var hideTimer = null;

  function applyCfg(values) {
    Object.assign(cfg, values || {});
    overlay.style.setProperty('--accent', cfg.popup_color);
  }
  function hide() {
    overlay.classList.remove('open');
    document.documentElement.classList.remove('vol-open');
    showShape(stage, null);
  }
  overlay.addEventListener('pointerdown', function (e) {
    e.preventDefault(); e.stopPropagation();
    if (!overlay.classList.contains('open')) return;
    clearTimeout(hideTimer);
    overlay.classList.add('closing');                  // parmak kalkana kadar dokunuşu tutmaya devam et
    hide();
  });
  overlay.addEventListener('pointerup', function (e) {
    e.preventDefault(); e.stopPropagation();
    setTimeout(function () { overlay.classList.remove('closing'); }, 450);
  });
  ['click', 'touchend', 'mouseup', 'touchstart'].forEach(function (ev) {
    overlay.addEventListener(ev, function (e) { if (ev !== 'touchstart') e.preventDefault(); e.stopPropagation(); });
  });

  function show(state) {
    var fadeMs = draw(stage, state);
    showShape(stage, cfg.popup_shape);
    overlay.classList.add('open');
    document.documentElement.classList.add('vol-open');
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hide, fadeMs + cfg.popup_timeout_ms);   // geçiş bitene kadar açık kalsın
  }

  fetch('/api/settings/volume').then(function (r) { return r.json(); }).then(applyCfg).catch(function () {});
  Live.on('settings', function (s) { if (s.section === 'volume') applyCfg(s.values); });

  // Genel Ayarlar > Ses Göstergesi sayfası açıkken önizleme orada gösterilir, bu katman açılmaz
  var settingsPageVisible = false;
  document.addEventListener('settings-page', function (e) { settingsPageVisible = e.detail === 'volume'; });

  var ready = false;   // Live.on son olayı hemen tekrar çağırır; açılışta gösterge çıkmasın
  Live.on('volume', function (s) {
    if (!ready || !cfg.popup_enabled) return;
    if (s.source !== 'encoder' && s.source !== 'button' && s.source !== 'remote') return;   // fiziksel kontroller + kumanda
    if (settingsPageVisible) { hide(); return; }                       // ayar sayfası kendi önizlemesini gösterir
    show(s);
  });
  ready = true;
})();
