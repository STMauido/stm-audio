/* Ekran koruyucu (Genel Ayarlar > Bekleme): ana ekranda ayarlanan süre dokunulmazsa açılır.
   Çalan bir şey varken spektrum açıksa ekran koruyucu açılmaz (spektrum öncelikli). Dokununca kapanır.
   Stiller: "clock" büyük saat, "minimal" küçük sönük saat, "artwork" = Resim: internetten rastgele resimler
   (picsum.photos, 1280x720) yumuşak geçişle + saat. Saat boyutu, saat/tarih gösterimi ayarlanabilir.
   Ekran yanmasın diye saat birkaç dakikada bir hafifçe yer değiştirir. */
(function () {
  var cfg = { saver_enabled: false, saver: 'clock', saver_delay_s: 60, saver_clock_size: 150, saver_photo_interval_s: 60,
    saver_show_time: true, saver_show_date: true };
  var open = false, idleSince = Date.now(), tickTimer = null, photoTimer = null, awakeTimer = null, driftTimer = null;
  var photoSeq = 0;
  var preview = false;         // ayar sayfasından "Önizle": ana ekran dışında da açık kalır

  var style = document.createElement('style');
  style.textContent =
    '#saver-overlay { position: absolute; inset: 0; z-index: 890; background: #000; opacity: 0; pointer-events: none;' +
    '  transition: opacity .8s ease; overflow: hidden; cursor: none; }' +
    '#saver-overlay.open { opacity: 1; pointer-events: auto; }' +
    '#saver-overlay.closing { pointer-events: auto; }' +
    '#saver-overlay .sv-photo { position: absolute; inset: 0; background: #000 center/cover no-repeat; opacity: 0; transition: opacity 2.5s ease; }' +
    '#saver-overlay .sv-photo.show { opacity: 1; }' +
    '#saver-overlay .sv-shade { position: absolute; inset: 0; pointer-events: none;' +
    '  background: linear-gradient(20deg, rgba(0,0,0,.65) 0%, rgba(0,0,0,.15) 45%, transparent 70%); display: none; }' +
    '#saver-overlay.photo .sv-shade { display: block; }' +
    '#saver-overlay .sv-clock { position: absolute; color: #F5F4F1; transition: left 2s ease, top 2s ease, opacity .6s;' +
    '  text-shadow: 0 4px 24px rgba(0,0,0,.55); white-space: nowrap; }' +
    '#saver-overlay .sv-time { font-family: "Space Grotesk", sans-serif; font-weight: 500; line-height: 1; letter-spacing: -.01em; }' +
    '#saver-overlay .sv-time .ap { font-size: .35em; margin-left: .2em; opacity: .75; }' +
    '#saver-overlay .sv-date { font-family: "IBM Plex Sans", system-ui, sans-serif; font-weight: 400; opacity: .78; margin-top: .35em; }' +
    '#saver-overlay.minimal .sv-clock { opacity: .45; }' +
    '#saver-overlay:not(.photo) .sv-clock { text-align: center; }';
  document.head.appendChild(style);

  var overlay = document.createElement('div');
  overlay.id = 'saver-overlay';
  overlay.innerHTML = '<div class="sv-photo"></div><div class="sv-photo"></div><div class="sv-shade"></div>' +
    '<div class="sv-clock"><div class="sv-time"></div><div class="sv-date"></div></div>';
  document.body.appendChild(overlay);
  var photos = overlay.querySelectorAll('.sv-photo');
  var clockEl = overlay.querySelector('.sv-clock');
  var timeEl = overlay.querySelector('.sv-time');
  var dateEl = overlay.querySelector('.sv-date');

  function style_() { return cfg.saver === 'artwork' ? 'photo' : cfg.saver === 'minimal' ? 'minimal' : 'clock'; }

  // ---------------------------------------------------------------- saat
  function sizePx() {
    var s = +cfg.saver_clock_size || 150;
    return style_() === 'minimal' ? Math.round(s * 0.45) : s;
  }
  function drawClock() {
    var now = new Date(), f = window.ClockFmt;
    var p = f ? f.parts(now) : { hh: String(now.getHours()).padStart(2, '0'), mm: String(now.getMinutes()).padStart(2, '0') };
    timeEl.style.display = cfg.saver_show_time !== false ? '' : 'none';
    dateEl.style.display = cfg.saver_show_date !== false ? '' : 'none';
    timeEl.innerHTML = p.hh + ':' + p.mm + (p.ampm ? '<span class="ap">' + p.ampm + '</span>' : '');
    dateEl.textContent = f ? f.longDate(now, true) : '';
    var px = sizePx();
    timeEl.style.fontSize = px + 'px';
    dateEl.style.fontSize = Math.max(14, Math.round(px * 0.2)) + 'px';
  }
  // konum: resimde sol alt köşe, diğerlerinde ortada; birkaç dakikada bir hafifçe kayar (ekran yanmasın)
  function place(jitter) {
    var W = overlay.clientWidth || 1280, H = overlay.clientHeight || 720;
    var w = clockEl.offsetWidth, h = clockEl.offsetHeight;
    var dx = jitter ? (Math.random() - 0.5) * 120 : 0, dy = jitter ? (Math.random() - 0.5) * 80 : 0;
    var x, y;
    if (style_() === 'photo') { x = 56 + Math.abs(dx); y = H - h - 48 - Math.abs(dy); }
    else { x = (W - w) / 2 + dx; y = (H - h) / 2 + dy; }
    clockEl.style.left = Math.max(10, Math.min(W - w - 10, x)) + 'px';
    clockEl.style.top = Math.max(10, Math.min(H - h - 10, y)) + 'px';
  }

  // ---------------------------------------------------------------- resimler
  function nextPhoto() {
    var url = 'https://picsum.photos/1280/720?random=' + Date.now() + '-' + (photoSeq++);
    var img = new Image();
    img.onload = function () {
      if (!open) return;
      var cur = overlay.querySelector('.sv-photo.show');
      var nxt = cur === photos[0] ? photos[1] : photos[0];
      nxt.style.backgroundImage = "url('" + img.src + "')";
      nxt.classList.add('show');
      if (cur) cur.classList.remove('show');
    };
    img.onerror = function () { /* internet yok: saat siyah zeminde kalır */ };
    img.src = url;
  }

  // ---------------------------------------------------------------- aç / kapa
  function show(isPreview) {
    if (open) return;
    open = true;
    preview = !!isPreview;
    var st = style_();
    overlay.classList.toggle('photo', st === 'photo');
    overlay.classList.toggle('minimal', st === 'minimal');
    photos.forEach(function (p) { p.classList.remove('show'); p.style.backgroundImage = ''; });
    drawClock();
    overlay.classList.add('open');
    requestAnimationFrame(function () { place(false); });
    tickTimer = setInterval(drawClock, 1000);
    driftTimer = setInterval(function () { place(true); }, 120000);
    if (st === 'photo') { nextPhoto(); photoTimer = setInterval(nextPhoto, Math.max(15, +cfg.saver_photo_interval_s || 60) * 1000); }
    awake(true); awakeTimer = setInterval(function () { awake(true); }, 4000);
    if (window.OSK) window.OSK.close();
  }
  function hide() {
    if (!open) return;
    open = false;
    overlay.classList.remove('open');
    [tickTimer, photoTimer, driftTimer, awakeTimer].forEach(clearInterval);
    awake(false);
    idleSince = Date.now();
  }
  function awake(on) {
    fetch('/api/screen/awake', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on: on }) })
      .catch(function () {});
  }
  // dokununca kapan: parmak kalkana kadar ve biraz sonrasına kadar dokunuşu katman tutar,
  // yoksa kapanır kapanmaz alttaki düğmeye "tıklanmış" olur
  overlay.addEventListener('pointerdown', function (e) { e.stopPropagation(); e.preventDefault(); });
  overlay.addEventListener('pointerup', function (e) {
    e.stopPropagation(); e.preventDefault();
    if (!open) return;
    overlay.classList.add('closing');
    hide();
    setTimeout(function () { overlay.classList.remove('closing'); }, 450);
  });
  ['click', 'touchend', 'mouseup'].forEach(function (ev) {
    overlay.addEventListener(ev, function (e) { e.stopPropagation(); e.preventDefault(); });
  });

  // ---------------------------------------------------------------- tetikleyici
  document.addEventListener('pointerdown', function (e) { if (!overlay.contains(e.target)) idleSince = Date.now(); }, true);
  Live.on('input', function () { idleSince = Date.now(); if (open) hide(); });     // encoder / buton
  Live.on('standby', function (s) { if (s.active) hide(); idleSince = Date.now(); });   // uyanınca sayaç baştan
  // YouTube / Spotify açıkken dokunuşlar bu sayfaya gelmez: bekleme sayılmasın, çıkınca sayaç baştan başlasın
  Live.on('app', function (s) { if (s && s.active) hide(); idleSince = Date.now(); });

  function onHome() {
    var v = document.querySelector('.view.active');
    return v && v.id === 'view-home';
  }
  var lastView = null;
  setInterval(function () {
    // sayfa değişti (ör. menüden ana ekrana dönüldü): bekleme süresi bu andan itibaren sayılır
    var v = document.querySelector('.view.active');
    var vid = v ? v.id : null;
    if (vid !== lastView) { lastView = vid; idleSince = Date.now(); }
    if (Live.last.app && Live.last.app.active) { idleSince = Date.now(); return; }
    if (open) {
      if ((!preview && !onHome()) || (window.Viz && window.Viz.isOpen())) hide();      // sayfa değişti / spektrum açıldı
      return;
    }
    if (!cfg.saver_enabled || !onHome()) return;
    if (window.Viz && (window.Viz.isOpen() || window.Viz.willTakeOver())) return;
    if (document.querySelector('#osk.open')) return;
    if (Date.now() - idleSince >= (+cfg.saver_delay_s || 60) * 1000) show();
  }, 1000);

  function applyCfg(v) {
    Object.assign(cfg, v || {});
    if (open) { hide(); }
  }
  fetch('/api/settings/screen').then(function (r) { return r.json(); }).then(applyCfg).catch(function () {});
  Live.on('settings', function (s) { if (s.section === 'screen') applyCfg(s.values); });

  window.Saver = { show: show, hide: hide, isOpen: function () { return open; } };
})();
