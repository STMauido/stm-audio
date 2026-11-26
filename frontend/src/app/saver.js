/* Ekran koruyucu (Genel Ayarlar > Bekleme): ana ekranda ayarlanan süre dokunulmazsa açılır.
   Çalan bir şey varken spektrum açıksa ekran koruyucu açılmaz (spektrum öncelikli). Dokununca kapanır.
   Stiller: "clock" büyük saat, "minimal" küçük sönük saat, "artwork" = Resim: internetten rastgele resimler
   (picsum.photos, 1280x720) yumuşak geçişle + saat. Saat boyutu, saat/tarih gösterimi ayarlanabilir.
   Ekran yanmasın diye saat birkaç dakikada bir hafifçe yer değiştirir. */
(function () {
  var cfg = { saver_enabled: false, saver: 'clock', saver_delay_s: 60, saver_clock_size: 150, saver_photo_interval_s: 60,
    saver_show_time: true, saver_show_date: true, saver_unlock: 'swipe' };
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
    '#saver-overlay:not(.photo) .sv-clock { text-align: center; }' +
    // kaydırarak aç: katman parmağı izler; dokununca "beni aç" der gibi yukarı zıplar; altta ince tutamak çizgisi
    // dokunmatik: tarayıcı yukarı hareketi sayfa kaydırması sanıp dokunuşu iptal etmesin (yoksa yalnız zıplar, kaymaz)
    '#saver-overlay, #saver-overlay * { touch-action: none; }' +
    '#saver-overlay.drag { transition: opacity .8s ease, transform 0s; }' +
    '#saver-overlay.spring { transition: opacity .8s ease, transform .32s cubic-bezier(.2,.9,.3,1.2); }' +
    '#saver-overlay.away { transition: opacity .35s ease, transform .35s cubic-bezier(.4,0,.6,1); }' +
    // kısa dokunuş: katman YERİNDEN OYNAMAZ (eskiden yukarı zıplıyordu; altta ana sayfa açılıp ikinci dokunuş menü çizgisine
    // gidiyordu). Yalnız tutamak çizgisi zıplar ve "Açmak için yukarı kaydırın" yazısı belirir.
    '#saver-overlay.hint .sv-grab { animation: sv-grab 1.1s cubic-bezier(.25,.8,.35,1) 2; }' +
    '@keyframes sv-grab { 0%, 100% { transform: translateY(0); } 35% { transform: translateY(-14px); } 60% { transform: translateY(0); } 78% { transform: translateY(-5px); } }' +
    '#saver-overlay .sv-hint { position: absolute; left: 0; right: 0; bottom: 34px; text-align: center; font: 500 18px "IBM Plex Sans", system-ui, sans-serif;' +
    '  color: rgba(255,255,255,.85); text-shadow: 0 2px 10px rgba(0,0,0,.7); opacity: 0; transform: translateY(6px); transition: opacity .3s ease, transform .3s ease; pointer-events: none; }' +
    '#saver-overlay.hint .sv-hint { opacity: 1; transform: none; }' +
    // açıldıktan hemen sonra gelen dokunuşlar alttaki sayfaya geçmesin (katman yukarı çekildiği için artık örtmüyor)
    '#saver-shield { position: absolute; inset: 0; z-index: 891; display: none; touch-action: none; }' +
    '#saver-shield.on { display: block; }' +
    '#saver-overlay .sv-grab { position: absolute; left: 50%; bottom: 14px; width: 132px; height: 5px; margin-left: -66px; border-radius: 3px; background: rgba(255,255,255,.55);' +
    '  box-shadow: 0 1px 6px rgba(0,0,0,.5); display: none; }' +
    '#saver-overlay.swipe .sv-grab { display: block; }';
  document.head.appendChild(style);

  var overlay = document.createElement('div');
  overlay.id = 'saver-overlay';
  overlay.innerHTML = '<div class="sv-photo"></div><div class="sv-photo"></div><div class="sv-shade"></div>' +
    '<div class="sv-clock"><div class="sv-time"></div><div class="sv-date"></div></div><div class="sv-hint"></div><div class="sv-grab"></div>';
  document.body.appendChild(overlay);
  var shield = document.createElement('div');
  shield.id = 'saver-shield';
  document.body.appendChild(shield);
  ['pointerdown', 'pointerup', 'pointermove', 'click', 'touchstart', 'touchmove', 'touchend', 'mousedown', 'mouseup'].forEach(function (ev) {
    shield.addEventListener(ev, function (e) { e.stopPropagation(); if (e.cancelable) e.preventDefault(); }, { passive: false });
  });
  var hintTimer = null;
  function hint() {
    overlay.querySelector('.sv-hint').textContent = window.T ? T('Açmak için yukarı kaydırın') : 'Açmak için yukarı kaydırın';
    overlay.classList.remove('hint'); void overlay.offsetWidth; overlay.classList.add('hint');
    clearTimeout(hintTimer); hintTimer = setTimeout(function () { overlay.classList.remove('hint'); }, 2600);
  }
  var photos = overlay.querySelectorAll('.sv-photo');
  var clockEl = overlay.querySelector('.sv-clock');
  var timeEl = overlay.querySelector('.sv-time');
  var dateEl = overlay.querySelector('.sv-date');

  function style_() { return cfg.saver === 'logo' ? 'logo' : cfg.saver === 'artwork' ? 'photo' : cfg.saver === 'minimal' ? 'minimal' : 'clock'; }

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
    var lt = logoEl.querySelector('.sv-logo-time');
    lt.style.display = cfg.saver_show_time !== false ? '' : 'none';
    lt.textContent = p.hh + ':' + p.mm;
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

  // ---------------------------------------------------------------- gezen logo
  // STM.audio logosu ekranda çapraz gezer, kenarlara çarpınca yön ve renk değiştirir (internet gerekmez; logo sürekli
  // yer değiştirdiği için ekran yanmaz). İstenirse altında küçük saat. Hareket transform ile: Pi'yi yormaz.
  var LOGO_COLORS = ['#4FE3FF', 'var(--accent)', '#A77BF3', '#3FC58A', '#FF5A7A', '#FFD23A', '#6FA8FF', '#F5F4F1'];
  var logoEl = document.createElement('div');
  logoEl.className = 'sv-logo';
  logoEl.innerHTML = '<div class="sv-logo-art"></div><div class="sv-logo-time"></div>';
  overlay.appendChild(logoEl);
  fetch('/icons/brand/stm-audio-logo.svg').then(function (r) { return r.ok ? r.text() : ''; }).then(function (t) {
    logoEl.querySelector('.sv-logo-art').innerHTML = t.replace(/<title>[^<]*<\/title>/, '');
  }).catch(function () {});
  var logoStyle = document.createElement('style');
  logoStyle.textContent =
    '#saver-overlay .sv-logo { position: absolute; left: 0; top: 0; width: 230px; display: none; flex-direction: column; align-items: center; gap: 10px;' +
    '  color: #4FE3FF; will-change: transform; transition: color 1.2s ease; filter: drop-shadow(0 0 18px currentColor); }' +
    '#saver-overlay.logo .sv-logo { display: flex; }' +
    '#saver-overlay.logo .sv-clock { display: none; }' +
    '#saver-overlay .sv-logo-art svg { width: 230px; height: auto; display: block; }' +
    '#saver-overlay .sv-logo-time { font: 500 34px "Space Grotesk", sans-serif; color: #F5F4F1; opacity: .8; letter-spacing: .02em; }';
  document.head.appendChild(logoStyle);
  var logo = { x: 80, y: 60, vx: 46, vy: 34, raf: 0, last: 0, color: 0 };
  function logoStep(t) {
    if (!open) return;
    var dt = Math.min(0.1, (t - (logo.last || t)) / 1000);
    logo.last = t;
    var W = overlay.clientWidth || 1280, H = overlay.clientHeight || 720, w = logoEl.offsetWidth, h = logoEl.offsetHeight, hit = false;
    logo.x += logo.vx * dt; logo.y += logo.vy * dt;
    if (logo.x <= 0) { logo.x = 0; logo.vx = Math.abs(logo.vx); hit = true; }
    else if (logo.x >= W - w) { logo.x = W - w; logo.vx = -Math.abs(logo.vx); hit = true; }
    if (logo.y <= 0) { logo.y = 0; logo.vy = Math.abs(logo.vy); hit = true; }
    else if (logo.y >= H - h) { logo.y = H - h; logo.vy = -Math.abs(logo.vy); hit = true; }
    if (hit) { logo.color = (logo.color + 1) % LOGO_COLORS.length; logoEl.style.color = LOGO_COLORS[logo.color]; }   // çarpınca renk değişir
    logoEl.style.transform = 'translate3d(' + logo.x.toFixed(1) + 'px,' + logo.y.toFixed(1) + 'px,0)';
    logo.raf = requestAnimationFrame(logoStep);
  }
  function logoStart() {
    var W = overlay.clientWidth || 1280, H = overlay.clientHeight || 720;
    logo.x = 60 + Math.random() * (W - 420); logo.y = 40 + Math.random() * (H - 400);
    logo.vx = (Math.random() < 0.5 ? -1 : 1) * 46; logo.vy = (Math.random() < 0.5 ? -1 : 1) * 34;
    logo.last = 0;
    logoEl.style.color = LOGO_COLORS[logo.color];
    cancelAnimationFrame(logo.raf);
    logo.raf = requestAnimationFrame(logoStep);
  }

  // ---------------------------------------------------------------- resimler
  // Resim gelmezse (internet yok / yavaş) gezen logo devreye girer; resim yeniden gelince logo çekilir.
  var photoFallback = false, retryTimer = null;
  function setFallback(on) {
    if (on === photoFallback) return;
    photoFallback = on;
    overlay.classList.toggle('logo', on);
    if (on) {
      photos.forEach(function (p) { p.classList.remove('show'); });
      logoStart();
      clearInterval(retryTimer);
      retryTimer = setInterval(nextPhoto, 30000);           // internet geri geldi mi: 30 sn'de bir dene
    } else {
      cancelAnimationFrame(logo.raf);
      clearInterval(retryTimer); retryTimer = null;
    }
  }
  // resim adresi: web sayfası Ayarlar > Sistem > Dış servisler (boş = varsayılan picsum)
  var PHOTO_DEFAULT = 'https://picsum.photos/1280/720', photoBase = PHOTO_DEFAULT;
  function photoCfg(v) { photoBase = (v && (v.saver_photo || '').trim()) || PHOTO_DEFAULT; }
  fetch('/api/settings/services').then(function (r) { return r.json(); }).then(photoCfg).catch(function () {});
  if (window.Live) Live.on('settings', function (s) { if (s.section === 'services') photoCfg(s.values); });
  function nextPhoto() {
    var url = photoBase + (photoBase.indexOf('?') >= 0 ? '&' : '?') + 'random=' + Date.now() + '-' + (photoSeq++);
    var img = new Image(), done = false;
    var fail = function () { if (done) return; done = true; if (open && style_() === 'photo') setFallback(true); };
    var timer = setTimeout(fail, 10000);                    // bağlantı takılı kalırsa da logoya geç
    img.onload = function () {
      clearTimeout(timer);
      if (!open || style_() !== 'photo') return;
      done = true;
      setFallback(false);
      var cur = overlay.querySelector('.sv-photo.show');
      var nxt = cur === photos[0] ? photos[1] : photos[0];
      nxt.style.backgroundImage = "url('" + img.src + "')";
      nxt.classList.add('show');
      if (cur) cur.classList.remove('show');
    };
    img.onerror = function () { clearTimeout(timer); fail(); };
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
    photoFallback = false;
    overlay.classList.toggle('logo', st === 'logo');
    if (st === 'logo') logoStart();
    photos.forEach(function (p) { p.classList.remove('show'); p.style.backgroundImage = ''; });
    drawClock();
    overlay.classList.toggle('swipe', swipeMode());
    overlay.style.transform = '';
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
    drag = null; overlay.classList.remove('hint', 'drag');
    overlay.classList.remove('open');
    [tickTimer, photoTimer, driftTimer, awakeTimer, retryTimer].forEach(clearInterval);
    cancelAnimationFrame(logo.raf);
    photoFallback = false; retryTimer = null;
    awake(false);
    idleSince = Date.now();
  }
  function awake(on) {
    fetch('/api/screen/awake', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on: on }) })
      .catch(function () {});
  }
  // Kapatma (settings screen.saver_unlock):
  //   "swipe": yukarı kaydırınca açılır — katman parmağı izler, ekranın dörtte birini geçince (ya da hızlı fiskede) yukarı
  //            çekilip kapanır, geçmezse geri iner; kısa dokunuşta yukarı zıplar ("beni aç"). Kumanda / düğme / ses düğmesi
  //            her iki kipte de doğrudan kapatır (aşağıda Live 'input').
  //   "tap":   dokununca kapanır.
  // Her iki kipte de parmak kalkana kadar ve biraz sonrasına kadar dokunuşu katman tutar, yoksa kapanır kapanmaz alttaki
  // düğmeye "tıklanmış" olur.
  function swipeMode() { return cfg.saver_unlock !== 'tap'; }
  var drag = null;
  function closeNow() {
    overlay.classList.add('closing');
    shield.classList.add('on');                       // kapanırken gelen dokunuşlar ana sayfaya düşmesin
    hide();
    setTimeout(function () { overlay.classList.remove('closing'); }, 450);
    setTimeout(function () { shield.classList.remove('on'); }, 600);
  }
  function release(ok) {
    overlay.classList.remove('drag');
    if (ok) {                                         // yukarı çekilip gider
      overlay.classList.add('away');
      overlay.style.transform = 'translateY(-100%)';
      closeNow();
      setTimeout(function () { overlay.classList.remove('away'); overlay.style.transform = ''; }, 900);
    } else {                                          // geri iner
      overlay.classList.add('spring');
      overlay.style.transform = '';
      setTimeout(function () { overlay.classList.remove('spring'); }, 400);
    }
  }
  overlay.addEventListener('pointerdown', function (e) {
    e.stopPropagation(); e.preventDefault();
    if (!open || !swipeMode()) return;
    drag = { id: e.pointerId, y0: e.clientY, t0: performance.now(), dy: 0, on: false, track: [[performance.now(), e.clientY]] };
    try { overlay.setPointerCapture(e.pointerId); } catch (err) { /* yok */ }
  });
  overlay.addEventListener('pointermove', function (e) {
    if (!drag || e.pointerId !== drag.id) return;
    e.preventDefault();
    var dy = Math.min(0, e.clientY - drag.y0);
    if (!drag.on && dy < -8) { drag.on = true; overlay.classList.add('drag'); }
    if (!drag.on) return;
    drag.dy = dy;
    drag.track.push([performance.now(), e.clientY]); if (drag.track.length > 6) drag.track.shift();
    overlay.style.transform = 'translateY(' + dy + 'px)';
  });
  overlay.addEventListener('pointerup', function (e) {
    e.stopPropagation(); e.preventDefault();
    if (!open) return;
    if (!swipeMode()) { closeNow(); return; }
    var d = drag; drag = null;
    if (!d) return;
    if (!d.on) { hint(); return; }                   // kısa dokunuş: kapanmaz, nasıl açılacağını gösterir
    // fiske hızı: yalnız bırakmadan önceki son 100 ms (parmak durup bıraktıysa hız ~0: yalnız mesafe sayılır)
    var now = performance.now(), pts = d.track.concat([[now, e.clientY]]).filter(function (p) { return now - p[0] <= 100; });
    var v = pts.length > 1 ? (pts[pts.length - 1][1] - pts[0][1]) / Math.max(16, pts[pts.length - 1][0] - pts[0][0]) : 0;   // px / ms (eksi: yukarı)
    release(d.dy < -overlay.clientHeight * 0.25 || v < -0.6);
  });
  overlay.addEventListener('pointercancel', function () { if (drag && drag.on) release(false); drag = null; });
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
    if (window.REMOTE) return;                    // uzaktan modda (tarayıcı) ekran koruyucu yok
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
    if (document.querySelector('#homeWallPick.open, .cover-pick.open')) { idleSince = Date.now(); return; }   // seçim kartı açıkken açılma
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
