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
  var SHAPES = { bar: '.popup-bar', ring: '.popup-ring', seg: '.popup-seg', pill: '.popup-pill', arc: '.popup-arc', retro: '.popup-retro', card: '.popup-card',
    knob: '.popup-knob' };
  // düğme: 270°'lik yayda 31 LED (kırmızı -> sarı -> yeşil), yarıçap 136 px
  var KNOB = { leds: 31, radius: 136, sweep: 270 };
  function knobHue(t) { return 4 + t * 116; }
  var CARD_COUNT = 18;                     // kart: 18 hapçık
  var unit = 'percent';                    // gösterilen sayı: 'percent' ya da 'db' (Ayarlar > Ses Göstergesi > Birim)
  // dB gösterimi yüzdeyle birebir: %100 = 0 dB, %50 = −50 dB, %0 = −100 dB (tam sayı; yalnız gösterim)
  function dbText(pct) {
    var v = Math.round(pct) - 100;
    return v === 0 ? '0' : '−' + Math.abs(v);
  }
  function numText(pct) { return unit === 'db' ? dbText(pct) : String(Math.round(pct)); }
  var RETRO_COUNT = 20;                    // retro: 20 hücre, her biri %5

  // Ortak çizici: hem bu katman hem ayar sayfasındaki önizleme kullanır
  // volume: gösterilecek seviye (0-100); muted: sadece ikonu değiştirir (seviyeyi çağıran belirler)
  function render(root, volume, muted) {
    var pct = Math.max(0, Math.min(100, volume || 0));
    var text = numText(pct);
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
    var krow = q('.kt-row');
    if (krow) {
      if (!krow.children.length) {
        for (var k = 0; k < CARD_COUNT; k++) {          // renk sırası: yeşil -> açık yeşil -> sarı -> turuncu
          var f = k / CARD_COUNT, cell = document.createElement('div');
          cell.className = 'kt-cell ' + (f < .34 ? 'c1' : f < .56 ? 'c2' : f < .78 ? 'c3' : 'c4');
          krow.appendChild(cell);
        }
      }
      var kon = Math.round(pct / 100 * CARD_COUNT);
      Array.prototype.forEach.call(krow.children, function (c, i) { c.classList.toggle('lit', i < kon); });
      q('.kt-num').textContent = muted ? 'Sessiz' : unit === 'db' ? dbText(pct) + ' dB' : Math.round(pct) + '%';
      q('.kt-icon').innerHTML = muted ? ICON_MUTED : ICON_ON;
      var src = sourceName();
      q('.kt-label').textContent = src ? 'Çalıyor:' : '';
      q('.kt-src').textContent = src || 'Çalan bir şey yok';
    }
    var kring = q('.kn-ring');
    if (kring) {
      if (!kring.children.length) {
        for (var n = 0; n < KNOB.leds; n++) {
          var tt = n / (KNOB.leds - 1), a = -KNOB.sweep / 2 + tt * KNOB.sweep, r = a * Math.PI / 180, led = document.createElement('span');
          led.className = 'kn-led';
          led.style.left = (KNOB.radius * Math.sin(r)) + 'px';
          led.style.top = (-KNOB.radius * Math.cos(r)) + 'px';
          led.style.setProperty('--a', (a + 90) + 'deg');
          led.style.setProperty('--h', knobHue(tt));
          kring.appendChild(led);
        }
      }
      var kt = pct / 100, klit = Math.round(kt * (KNOB.leds - 1));
      Array.prototype.forEach.call(kring.children, function (el, i) { el.classList.toggle('on', pct > 0 && i <= klit); });
      var rotor = q('.kn-rotor');
      rotor.style.setProperty('--rot', (-KNOB.sweep / 2 + kt * KNOB.sweep) + 'deg');
      rotor.style.setProperty('--ih', knobHue(kt));
      q('.popup-knob').classList.toggle('muted', !!muted);
      q('.kn-value').textContent = muted ? (window.T ? T('SESSİZ') : 'SESSİZ') : unit === 'db' ? dbText(pct) + ' dB' : '%' + Math.round(pct);
    }
    root.querySelectorAll('.vb-num, .ring-num, .seg-num, .pl-num, .arc-num').forEach(function (el) { el.textContent = text; });
    var rn = q('.rt-num'); if (rn) rn.textContent = unit === 'db' ? text + ' dB' : text;
    root.querySelectorAll('.vb-icon, .ring-icon, .seg-icon, .pl-icon, .arc-icon').forEach(function (el) {
      el.innerHTML = muted ? ICON_MUTED : ICON_ON;
    });
  }
  // Kart biçimi için çalan kaynağın adı
  function sourceName() {
    var L = window.Live && Live.last || {}, b = L.bt, m = L.music, r = L.radio, a = L.app;
    if (a && a.active) return a.name || 'Uygulama';
    if (b && b.streaming) return (b.now && b.now.device) || 'Bluetooth';
    if (m && m.active && m.state === 'play') return 'Müzik Çalar';
    if (r && r.desired) return r.station ? r.station.name : 'Web Radyo';
    return null;                                   // çalan bir şey yok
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
  window.VolumeHUD = { render: render, draw: draw, showShape: showShape, SHAPES: Object.keys(SHAPES),
    setUnit: function (u) { unit = u === 'db' ? 'db' : 'percent'; } };

  // ---- katman ----
  var style = document.createElement('style');
  style.textContent =
    // yazı rengi/tipi normalde tasarımdaki .screen'den gelir; katman onun dışında olduğu için burada verilir
    '#vol-overlay { position: absolute; inset: 0; z-index: 950; pointer-events: none; opacity: 0; transition: opacity .18s ease;' +
    '  color: #F5F4F1; font-family: \'IBM Plex Sans\', system-ui, sans-serif; }' +
    // açıkken dokunuşu gösterge yakalar: dokununca hemen kapanır, dokunuş alttaki düğmeye geçmez
    '#vol-overlay.open, #vol-overlay.closing { pointer-events: auto; }' +
    '#vol-overlay.open { opacity: 1; }' +
    '#vol-overlay .popup-card.show .kt-btn { pointer-events: auto; } #vol-overlay .kt-btn:active { background: rgba(255,255,255,.2); }' +
    // düğme: parmakla çevrilebilir; bu şekilde arka plan daha koyu (opak)
    '#vol-overlay .popup-knob.show .kn-knob { pointer-events: auto; cursor: grab; }' +
    '#vol-overlay.knob .vo-blur { background: rgba(0,0,0,.62); }' +
    '#vol-overlay.noblur .vo-blur { background: rgba(0,0,0,.6) !important; backdrop-filter: none !important; -webkit-backdrop-filter: none !important; }' +
    '#vol-overlay.noblur .popup-card, #vol-overlay.noblur [class*="popup-"] { backdrop-filter: none !important; -webkit-backdrop-filter: none !important; }' +
    '#vol-overlay .vo-blur { position: absolute; inset: 0; background: rgba(8,8,10,.35);' +
    '  backdrop-filter: blur(14px) brightness(.8); -webkit-backdrop-filter: blur(14px) brightness(.8); }' +
    // açılan göstergede şekiller tasarımdakinden büyük (1280x720 ekranda küçük kalıyordu; Ayarlar'daki önizleme aynı kalır).
    // Ölçek .show ile birlikte verilir: açılış geçişi (küçükten büyüğe) korunur.
    (function () {
      var Z = { bar: 1.5, ring: 1.5, arc: 1.55, seg: 1.3, pill: 1.35, retro: 1.4, card: 1.25 }, out = '';
      Object.keys(Z).forEach(function (k) {
        out += '#vol-overlay .popup-' + k + ' { transform: translate(-50%, -50%) scale(' + (Z[k] * 0.9).toFixed(3) + '); }' +
          '#vol-overlay .popup-' + k + '.show { transform: translate(-50%, -50%) scale(' + Z[k] + '); }';
      });
      return out;
    })() +
    // yay: sayı ve simge yay içinde daha büyük
    '#vol-overlay .popup-arc .arc-num { font-size: 44px; line-height: 1; }' +
    '#vol-overlay .popup-arc .arc-icon { width: 24px; height: 24px; }' +
    '#vol-overlay .popup-arc .arc-content { gap: 8px; margin-top: 10px; }' +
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

  var cfg = { popup_enabled: true, popup_shape: 'bar', popup_color: 'var(--accent)', popup_timeout_ms: 1800 };
  var hideTimer = null;

  function applyCfg(values) {
    Object.assign(cfg, values || {});
    overlay.style.setProperty('--accent', cfg.popup_color);
    window.VolumeHUD.setUnit(cfg.popup_unit);
  }
  function hide() {
    overlay.classList.remove('open');
    document.documentElement.classList.remove('vol-open');
    showShape(stage, null);
  }
  // ---- düğmeyi çevirmek: açısal sürükleme, 2.7° = %1 (kaynak tasarımdaki gibi); değişiklik toplanıp ~12 kez/sn gönderilir
  var knobDrag = null;
  function keepOpen() { clearTimeout(hideTimer); hideTimer = setTimeout(hide, cfg.popup_timeout_ms + 600); }
  function knobAngle(e, el) {
    var r = el.getBoundingClientRect();
    return Math.atan2(e.clientX - (r.left + r.width / 2), -(e.clientY - (r.top + r.height / 2))) * 180 / Math.PI;
  }
  function knobFlush() {
    if (!knobDrag || !knobDrag.pending) return;
    var d = knobDrag.pending; knobDrag.pending = 0;
    fetch('/api/volume', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ delta: d, source: 'remote' }) }).catch(function () {});
  }
  overlay.addEventListener('pointermove', function (e) {
    if (!knobDrag || e.pointerId !== knobDrag.id) return;
    var a = knobAngle(e, knobDrag.el), d = a - knobDrag.last;
    if (d > 180) d -= 360; else if (d < -180) d += 360;
    knobDrag.last = a; knobDrag.acc += d;
    var ticks = Math.trunc(knobDrag.acc / 2.7);
    if (ticks) { knobDrag.acc -= ticks * 2.7; knobDrag.pending += ticks; }
    keepOpen();
  });
  function knobEnd(e) {
    if (!knobDrag || (e && e.pointerId !== knobDrag.id)) return;
    knobFlush(); clearInterval(knobDrag.timer); knobDrag = null;
    keepOpen();
  }

  overlay.addEventListener('pointerdown', function (e) {
    e.preventDefault(); e.stopPropagation();
    if (!overlay.classList.contains('open')) return;
    var kn = e.target.closest && e.target.closest('.popup-knob.show .kn-knob');
    if (kn) {
      knobDrag = { id: e.pointerId, el: kn, last: knobAngle(e, kn), acc: 0, pending: 0, timer: setInterval(knobFlush, 80) };
      try { overlay.setPointerCapture(e.pointerId); } catch (err) { /* yok */ }
      keepOpen();
      return;
    }
    var pm = e.target.closest && e.target.closest('.kt-minus, .kt-plus');
    if (pm) {                                          // Kart: − / + sesi değiştirir, gösterge açık kalır
      clearTimeout(hideTimer);
      hideTimer = setTimeout(hide, cfg.popup_timeout_ms);
      fetch('/api/volume', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ delta: pm.classList.contains('kt-plus') ? 2 : -2, source: 'remote' }) }).catch(function () {});
      return;
    }
    clearTimeout(hideTimer);
    overlay.classList.add('closing');                  // parmak kalkana kadar dokunuşu tutmaya devam et
    hide();
  });
  overlay.addEventListener('pointerup', function (e) {
    e.preventDefault(); e.stopPropagation();
    if (knobDrag) { knobEnd(e); return; }
    setTimeout(function () { overlay.classList.remove('closing'); }, 450);
  });
  overlay.addEventListener('pointercancel', knobEnd);
  ['click', 'touchend', 'mouseup', 'touchstart'].forEach(function (ev) {
    overlay.addEventListener(ev, function (e) { if (ev !== 'touchstart') e.preventDefault(); e.stopPropagation(); });
  });

  function show(state) {
    if (knobDrag) { render(stage, state.muted ? 0 : state.volume, state.muted); keepOpen(); return; }   // çevirirken gelen sesi doğrudan çiz
    var fadeMs = draw(stage, state);
    showShape(stage, cfg.popup_shape);
    overlay.classList.toggle('knob', cfg.popup_shape === 'knob');
    // Spektrum açıkken arkası sürekli hareket ediyor: bulanıklık her karede yeniden hesaplanır ve Pi'de spektrumu
    // kastırır. O durumda bulanıklık yerine düz koyu perde kullanılır.
    overlay.classList.toggle('noblur', !!(window.Viz && window.Viz.isOpen && window.Viz.isOpen()));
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
