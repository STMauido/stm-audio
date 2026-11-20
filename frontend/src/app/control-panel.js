/* Kontrol paneli: ekranın en üst kenarından aşağı çekince iner (her sayfada).
   Wi-Fi ve Bluetooth aç/kapa, uyku zamanlayıcısı, ekran parlaklığı.
   Kapanır: paneli yukarı itince, alttaki karartılmış alana ya da tutamağa dokununca.
   Kaydırma dokunma olaylarıyla algılanır (yatay/dikey sürüklemede tarayıcı işaretçi olayını iptal eder). */
(function () {
  var TOP_ZONE = 44;              // bu kadar üstten başlayan aşağı çekiş paneli açar
  var SLEEP_STEPS = [0, 15, 30, 60, 90];
  var ICON = {
    wifi: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 8.8a15 15 0 0 1 20 0"/><path d="M5 12.5a10 10 0 0 1 14 0"/><path d="M8.5 16.1a5 5 0 0 1 7 0"/><circle cx="12" cy="19.5" r="1.2" fill="currentColor"/></svg>',
    bt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7l10 10-5 5V2l5 5L7 17"/></svg>',
    moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
    sunS: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/></svg>',
    sunL: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  };

  var style = document.createElement('style');
  style.textContent =
    // arka plan: alttaki sayfa bulanık ve koyu görünür (panel açıkken alttaki animasyonlar durur: bulanıklık bir kez hesaplanır)
    '#cp-backdrop { position: absolute; inset: 0; z-index: 930; background: rgba(8,8,11,.5); opacity: 0; pointer-events: none;' +
    '  -webkit-backdrop-filter: blur(22px) saturate(1.2); backdrop-filter: blur(22px) saturate(1.2); transition: opacity .28s ease; }' +
    '#cp-backdrop.open { opacity: 1; pointer-events: auto; }' +
    'html.cp-open .view.active * { animation-play-state: paused !important; }' +
    // panel: tam sayfa, yukarıdan iner
    '#cp-panel { position: absolute; inset: 0; z-index: 931; transform: translateY(-104%); transition: transform .34s cubic-bezier(.22,.61,.36,1);' +
    '  display: flex; flex-direction: column; padding: 30px 70px 14px; color: #F5F4F1; font-family: "IBM Plex Sans", system-ui, sans-serif; touch-action: none; }' +
    '#cp-panel.open { transform: translateY(0); }' +
    '#cp-panel .cp-top { display: flex; align-items: flex-end; justify-content: space-between; margin-bottom: 22px; }' +
    '#cp-panel .cp-clock { font: 600 64px/1 "Space Grotesk", sans-serif; letter-spacing: .01em; }' +
    '#cp-panel .cp-date { font-size: 20px; color: #C9C9CE; margin-top: 8px; }' +
    '#cp-panel .cp-title { font: 500 17px "IBM Plex Mono", monospace; letter-spacing: .14em; text-transform: uppercase; color: #9a9aa4; padding-bottom: 6px; }' +
    '#cp-panel .cp-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; }' +
    '#cp-panel .cp-tile { display: flex; flex-direction: column; align-items: flex-start; gap: 14px; padding: 20px 22px; border-radius: 24px; min-width: 0;' +
    '  background: rgba(30,30,37,.82); box-shadow: inset 0 1px 0 rgba(255,255,255,.08), 0 10px 24px rgba(0,0,0,.3); cursor: pointer; transition: background .15s ease, transform .1s ease; }' +
    '#cp-panel .cp-tile:active { transform: scale(.97); }' +
    '#cp-panel .cp-tile .ic { width: 60px; height: 60px; border-radius: 18px; flex: none; display: flex; align-items: center; justify-content: center; background: #33333d; color: #a0a0aa; }' +
    '#cp-panel .cp-tile .ic svg { width: 30px; height: 30px; }' +
    '#cp-panel .cp-tile.on { background: color-mix(in srgb, var(--accent) 20%, rgba(30,30,37,.88)); }' +
    '#cp-panel .cp-tile.on .ic { background: var(--accent); color: #1a1208; }' +
    '#cp-panel .cp-tile.warn.on { background: rgba(60,28,32,.9); } #cp-panel .cp-tile.warn.on .ic { background: #E85D75; color: #fff; }' +
    '#cp-panel .cp-tile.busy { opacity: .6; pointer-events: none; }' +
    '#cp-panel .cp-tile > div:last-child { min-width: 0; width: 100%; }' +
    '#cp-panel .cp-name { font-size: 22px; font-weight: 500; }' +
    '#cp-panel .cp-sub { font-size: 15.5px; color: #9a9aa4; margin-top: 3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
    '#cp-panel .cp-blocks { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-top: 16px; }' +
    '#cp-panel .cp-block { padding: 20px 22px; border-radius: 24px; background: rgba(30,30,37,.82); box-shadow: inset 0 1px 0 rgba(255,255,255,.08), 0 10px 24px rgba(0,0,0,.3); }' +
    '#cp-panel .cp-head { display: flex; align-items: center; gap: 12px; font-size: 19px; color: #D8D8DC; margin-bottom: 16px; }' +
    '#cp-panel .cp-head svg { width: 24px; height: 24px; color: #9a9aa4; }' +
    '#cp-panel .cp-head .cp-val { margin-left: auto; color: var(--accent); font-family: "IBM Plex Mono", monospace; font-size: 18px; }' +
    '#cp-panel .cp-chips { display: flex; gap: 10px; }' +
    '#cp-panel .cp-chip { flex: 1; height: 58px; border-radius: 16px; border: 0; background: #33333d; color: #D8D8DC; box-shadow: inset 0 1px 0 rgba(255,255,255,.07);' +
    '  font: 500 18px "IBM Plex Sans", system-ui, sans-serif; cursor: pointer; white-space: nowrap; }' +
    '#cp-panel .cp-chip.active { background: #F5F4F1; color: #111; }' +
    // Özel süre: −/+ ile 5 dk adım (basılı tutunca hızlanır), Başlat
    '#cp-panel .cp-custom { display: none; align-items: center; gap: 10px; margin-top: 12px; }' +
    '#cp-panel .cp-custom.on { display: flex; }' +
    '#cp-panel .cp-step { width: 58px; height: 52px; border-radius: 14px; border: 0; background: #33333d; color: #F5F4F1; font: 500 26px/1 "IBM Plex Sans", sans-serif; cursor: pointer; flex: none; touch-action: none; }' +
    '#cp-panel .cp-step:active { background: #44444f; }' +
    '#cp-panel .cp-cval { flex: 1; text-align: center; font: 600 22px "IBM Plex Mono", monospace; color: #F5F4F1; }' +
    '#cp-panel .cp-go { height: 52px; padding: 0 22px; border-radius: 14px; border: 0; background: var(--accent); color: #1a1208; font: 600 17px "IBM Plex Sans", sans-serif; cursor: pointer; flex: none; }' +
    '#cp-panel .cp-bright { display: flex; align-items: center; gap: 14px; height: 58px; }' +
    // ESP32 kumanda kartı (bağlıyken): pil, Wi-Fi sinyali, sürüm, kumanda kontrolü
    '#cp-panel .cp-remote { margin-top: 16px; display: flex; align-items: center; gap: 22px; }' +
    '#cp-panel .cp-remote[hidden] { display: none; }' +
    '#cp-panel .cp-remote .cp-head { margin: 0; flex: none; min-width: 210px; }' +
    '#cp-panel .cp-rstats { flex: 1; display: flex; gap: 26px; font-size: 18px; color: #D8D8DC; min-width: 0; }' +
    '#cp-panel .cp-rstat { display: flex; align-items: center; gap: 8px; white-space: nowrap; }' +
    '#cp-panel .cp-rstat svg { width: 24px; height: 24px; color: #9a9aa4; }' +
    '#cp-panel .cp-rstat.low { color: #E85D75; } #cp-panel .cp-rstat.low svg { color: #E85D75; }' +
    '#cp-panel .cp-rstat.chg svg { color: var(--accent); }' +
    '#cp-panel .cp-remote .cp-chip { flex: none; padding: 0 22px; }' +
    '#cp-panel .cp-remote .cp-chip.off { background: rgba(232,93,117,.22); color: #ffb3bf; }' +
    '#cp-panel .cp-bright svg { width: 28px; height: 28px; color: #9a9aa4; flex: none; }' +
    '#cp-panel .cp-bright input { flex: 1; height: 44px; accent-color: var(--accent); }' +
    // kendi çizdiğimiz kaydırıcı (hazır olanın yuvarlağı büyütülemiyor): dolu kısım tema renginde, tutamaç dikeyde hafif uzun
    '#cp-panel .cp-bright input { -webkit-appearance: none; appearance: none; background: transparent; margin: 0; --p: 50%; }' +
    '#cp-panel .cp-bright input::-webkit-slider-runnable-track { height: 8px; border-radius: 4px;' +
    '  background: linear-gradient(to right, var(--accent) var(--p), rgba(255,255,255,.18) var(--p)); }' +
    '#cp-panel .cp-bright input::-webkit-slider-thumb { -webkit-appearance: none; width: 20px; height: 26px; margin-top: -9px; border-radius: 10px;' +
    '  background: var(--accent); box-shadow: 0 2px 6px rgba(0,0,0,.4); }' +
    '#cp-panel .cp-bright input:active::-webkit-slider-thumb { transform: scale(1.08); }' +
    // orta alan: kayıt çubuğu, açık Özel süre ve bildirimler birlikte sığmazsa kaydırılır (tutamak hep altta kalır)
    '#cp-panel .cp-scroll { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow-y: auto; touch-action: pan-y; margin: 0 -14px; padding: 0 14px 6px; }' +
    '#cp-panel .cp-scroll > * { flex: none; }' +
    '#cp-panel .cp-scroll > .cp-fill { flex: 1; min-height: 0; }' +
    '#cp-panel .cp-handle { width: 100%; padding: 18px 0 8px; flex: none; display: flex; flex-direction: column; align-items: center; gap: 8px; font-size: 14px; color: #8C8C93; }' +
    '#cp-panel .cp-handle::before { content: ""; width: 72px; height: 6px; border-radius: 3px; background: #6a6a74; }';
  document.head.appendChild(style);
  ICON.mute = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H3v6h3l5 4V5z"/><path d="M22 9l-6 6M16 9l6 6"/></svg>';
  ICON.vol = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H3v6h3l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg>';
  ICON.remote = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="2" width="10" height="20" rx="3"/><circle cx="12" cy="7" r="1.6"/><path d="M10 12h4M10 15.5h4"/></svg>';
  ICON.batt = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="17" height="10" rx="2"/><path d="M22 11v2"/></svg>';
  ICON.bolt = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/></svg>';
  ICON.chip = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/></svg>';
  ICON.power = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 3v9"/><path d="M6.4 6.6a8 8 0 1 0 11.2 0"/></svg>';

  var backdrop = document.createElement('div');
  backdrop.id = 'cp-backdrop';
  var panel = document.createElement('div');
  panel.id = 'cp-panel';
  panel.innerHTML =
    '<div class="cp-top"><div><div class="cp-clock no-i18n" id="cpClock">--:--</div><div class="cp-date no-i18n" id="cpDate"></div></div><div class="cp-title">Kontrol Paneli</div></div>' +
    '<div class="cp-scroll" id="cpScroll">' +
    '<div class="cp-row">' +
      '<div class="cp-tile" id="cpWifi"><div class="ic">' + ICON.wifi + '</div><div><div class="cp-name">Wi-Fi</div><div class="cp-sub">…</div></div></div>' +
      '<div class="cp-tile" id="cpBt"><div class="ic">' + ICON.bt + '</div><div><div class="cp-name">Bluetooth</div><div class="cp-sub">…</div></div></div>' +
      '<div class="cp-tile warn" id="cpMute"><div class="ic">' + ICON.vol + '</div><div><div class="cp-name">Sessiz</div><div class="cp-sub">…</div></div></div>' +
      '<div class="cp-tile" id="cpStandby"><div class="ic">' + ICON.power + '</div><div><div class="cp-name">Bekleme</div><div class="cp-sub">Ekranı kapat, çalmayı durdur</div></div></div>' +
    '</div>' +
    '<div class="cp-blocks">' +
    '<div class="cp-block"><div class="cp-head">' + ICON.moon + 'Uyku Zamanlayıcısı<span class="cp-val" id="cpSleepVal"></span></div>' +
      '<div class="cp-chips" id="cpSleep">' + SLEEP_STEPS.map(function (m) {
        return '<button class="cp-chip" data-min="' + m + '">' + (m ? m + ' dk' : 'Kapalı') + '</button>'; }).join('') +
        '<button class="cp-chip" data-min="custom">Özel</button></div>' +
      '<div class="cp-custom" id="cpCustom"><button class="cp-step" data-d="-5" aria-label="Azalt">−</button><span class="cp-cval no-i18n" id="cpCustomVal"></span>' +
        '<button class="cp-step" data-d="5" aria-label="Artır">+</button><button class="cp-go" id="cpCustomGo">Başlat</button></div></div>' +
    '<div class="cp-block"><div class="cp-head">' + ICON.sunL + 'Ekran Parlaklığı<span class="cp-val" id="cpBrightVal"></span></div>' +
      '<div class="cp-bright">' + ICON.sunS + '<input type="range" id="cpBright" min="10" max="100">' + ICON.sunL + '</div></div>' +
    '</div>' +
    '<div class="cp-block cp-remote" id="cpRemote" hidden><div class="cp-head">' + ICON.remote + '<span class="no-i18n" id="cpRName">Kumanda</span></div>' +
      '<div class="cp-rstats" id="cpRStats"></div><button class="cp-chip" id="cpRCtl">…</button></div>' +
    '<div class="cp-fill" id="cpFill"></div></div>' +
    '<div class="cp-handle" id="cpHandle">Kapatmak için yukarı kaydır ya da boş alana dokun</div>';
  document.body.appendChild(backdrop);
  document.body.appendChild(panel);
  var $p = function (id) { return panel.querySelector('#' + id); };

  // ---------------------------------------------------------------- durum
  var wifi = null, bt = null, sleep = null, screen = null, refreshTimer = null, sleepTick = null;
  function post(url, body, method) {
    return fetch(url, { method: method || 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.json(); });
  }
  function renderWifi() {
    var t = $p('cpWifi'), eth = wifi && wifi.ethernet && wifi.ethernet.connected;
    t.classList.toggle('on', !!(wifi && wifi.enabled));
    t.querySelector('.cp-sub').textContent = !wifi ? '…' : !wifi.enabled ? (eth ? 'Kapalı · kablo bağlı' : 'Kapalı')
      : wifi.connected ? wifi.ssid : 'Açık · bağlı değil';
  }
  function renderBt() {
    var t = $p('cpBt');
    var dev = bt && (bt.devices || []).find(function (d) { return d.connected; });
    t.classList.toggle('on', !!(bt && bt.powered));
    t.querySelector('.cp-sub').textContent = !bt ? '…' : !bt.available ? 'Adaptör yok' : !bt.powered ? 'Kapalı'
      : dev ? dev.name : 'Açık';
  }
  var customMin = 45, customOpen = false;
  function fmtMin(m) { return m < 60 ? m + ' dk' : Math.floor(m / 60) + ' sa' + (m % 60 ? ' ' + (m % 60) + ' dk' : ''); }
  function renderCustom() {
    $p('cpCustom').classList.toggle('on', customOpen);
    $p('cpCustomVal').textContent = (window.T ? fmtMin(customMin).replace(' sa', ' ' + T('sa')).replace(' dk', ' ' + T('dk')) : fmtMin(customMin));
  }
  function renderSleep() {
    var m = sleep && sleep.minutes || 0, custom = m > 0 && SLEEP_STEPS.indexOf(m) < 0;
    $p('cpSleep').querySelectorAll('.cp-chip').forEach(function (c) {
      c.classList.toggle('active', c.dataset.min === 'custom' ? (custom || (customOpen && !m)) : +c.dataset.min === m && !(customOpen && !m));
    });
    var left = sleep && sleep.ends_at ? Math.max(0, Math.round(sleep.ends_at - Date.now() / 1000)) : 0;
    $p('cpSleepVal').textContent = left ? Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') + ' kaldı' : '';
  }
  function renderBright() {
    if (!screen) return;
    if (document.activeElement !== $p('cpBright')) $p('cpBright').value = screen.touch_brightness;
    $p('cpBrightVal').textContent = $p('cpBright').value + '%';
    brightFill();
  }
  function brightFill() {                       // kaydırıcının dolu kısmı (tutamacın ortasına kadar)
    var b = $p('cpBright'), t = (b.value - b.min) / (b.max - b.min);
    b.style.setProperty('--p', 'calc(' + (t * 100) + '% + ' + (10 - t * 20) + 'px)');
  }
  function refresh() {
    fetch('/api/wifi/summary').then(function (r) { return r.json(); }).then(function (d) { wifi = d; renderWifi(); }).catch(function () {});
  }
  var vol = null;
  function renderMute() {
    var t = $p('cpMute'), m = !!(vol && vol.muted);
    t.classList.toggle('on', m);
    t.querySelector('.ic').innerHTML = m ? ICON.mute : ICON.vol;
    var txt = !vol ? '…' : m ? 'Ses kapalı' : 'Ses açık';
    var sub = t.querySelector('.cp-sub'); if (sub.dataset.k !== txt) { sub.dataset.k = txt; sub.textContent = txt; }
  }
  Live.on('volume', function (s) { vol = s; renderMute(); });
  Live.on('radio', function (s) { if (s && !vol) { vol = { muted: s.muted, volume: s.volume }; renderMute(); } });
  function renderClock() {
    var d = new Date(), loc = window.I18N ? I18N.locale() : 'tr-TR';
    $p('cpClock').textContent = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    $p('cpDate').textContent = d.toLocaleDateString(loc, { weekday: 'long', day: 'numeric', month: 'long' });
  }
  // ---- ESP32 kumanda kartı: yalnız bağlı kumanda varken görünür
  var handset = null;
  function renderRemote() {
    var box = $p('cpRemote'), r = handset && (handset.remotes || []).filter(function (x) { return x.connected; })[0];
    box.hidden = !r;
    if (!r) return;
    $p('cpRName').textContent = r.name;
    var st = [];
    if (r.battery >= 0) {
      var t = r.full ? T('Doldu') : r.battery + '%' + (r.charging ? ' · ' + T('şarj oluyor') : '');
      st.push('<span class="cp-rstat' + (r.charging || r.full ? ' chg' : r.battery <= 10 ? ' low' : '') + '">' + (r.charging ? ICON.bolt : ICON.batt) + '<span class="no-i18n">' + t + '</span></span>');
    }
    if (r.rssi) st.push('<span class="cp-rstat">' + ICON.wifi + '<span class="no-i18n">' + r.rssi + ' dBm</span></span>');
    if (r.fw) st.push('<span class="cp-rstat">' + ICON.chip + '<span class="no-i18n">v' + r.fw + '</span></span>');
    $p('cpRStats').innerHTML = st.join('');
    var b = $p('cpRCtl');
    b.textContent = T(handset.control ? 'Kontrol açık' : 'Kontrol kapalı');
    b.classList.toggle('off', !handset.control);
  }
  $p('cpRCtl').addEventListener('click', function (e) {
    e.stopPropagation();
    if (!handset) return;
    handset.control = !handset.control; renderRemote();
    post('/api/settings/handset', { control: handset.control }, 'PUT').catch(function () {});
  });
  Live.on('remote_status', function (s) { handset = s; renderRemote(); });
  document.addEventListener('langchange', renderRemote);
  Live.on('bt', function (s) { bt = s; renderBt(); });
  Live.on('sleep', function (s) { sleep = s; renderSleep(); });
  Live.on('settings', function (s) { if (s.section === 'screen') { screen = s.values; renderBright(); } });
  fetch('/api/settings/screen').then(function (r) { return r.json(); }).then(function (v) { screen = v; renderBright(); }).catch(function () {});

  // ---------------------------------------------------------------- işlemler
  $p('cpWifi').addEventListener('click', function () {
    if (!wifi) return;
    var t = this; t.classList.add('busy');
    post('/api/wifi/enable', { enabled: !wifi.enabled }).catch(function () {})
      .then(function () { setTimeout(function () { t.classList.remove('busy'); refresh(); }, 800); });
  });
  $p('cpBt').addEventListener('click', function () {
    if (!bt || !bt.available) return;
    var t = this; t.classList.add('busy');
    post('/api/bt/power', { on: !bt.powered }).catch(function () {})
      .then(function () { t.classList.remove('busy'); });
  });
  $p('cpMute').addEventListener('click', function () { post('/api/mute?source=panel').catch(function () {}); });
  $p('cpStandby').addEventListener('click', function () { close(); post('/api/standby', { active: true }).catch(function () {}); });
  $p('cpSleep').addEventListener('click', function (e) {
    var c = e.target.closest('.cp-chip');
    if (!c) return;
    if (c.dataset.min === 'custom') {                       // elle süre: alttaki ayarı aç / kapa
      customOpen = !customOpen;
      if (sleep && sleep.minutes && SLEEP_STEPS.indexOf(sleep.minutes) < 0) customMin = sleep.minutes;
      renderCustom(); renderSleep(); return;
    }
    customOpen = false; renderCustom();
    post('/api/sleep', { minutes: +c.dataset.min }).then(function (s) { sleep = s; renderSleep(); }).catch(function () {});
  });
  // −/+ : 5 dk adım (5 dk – 4 saat); basılı tutunca tekrar eder
  var stepRep = null;
  function stepBy(d) { customMin = Math.max(5, Math.min(240, customMin + d)); renderCustom(); }
  $p('cpCustom').querySelectorAll('.cp-step').forEach(function (b) {
    b.addEventListener('pointerdown', function (e) {
      e.preventDefault(); stepBy(+b.dataset.d); clearTimeout(stepRep);
      var t0 = Date.now();
      (function rep() { stepRep = setTimeout(function () { stepBy(+b.dataset.d); rep(); }, Date.now() - t0 < 1500 ? 160 : 70); })();
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) { b.addEventListener(ev, function () { clearTimeout(stepRep); }); });
  });
  $p('cpCustomGo').addEventListener('click', function () {
    customOpen = false; renderCustom();
    post('/api/sleep', { minutes: customMin }).then(function (s) { sleep = s; renderSleep(); }).catch(function () {});
  });
  var bright = $p('cpBright'), prevAt = 0;
  bright.addEventListener('input', function () {
    $p('cpBrightVal').textContent = bright.value + '%';
    brightFill();
    if (Date.now() - prevAt > 80) { prevAt = Date.now(); post('/api/screen/preview', { pct: +bright.value }).catch(function () {}); }
  });
  bright.addEventListener('change', function () {
    post('/api/settings/screen', { touch_brightness: +bright.value }, 'PUT').catch(function () {});
    post('/api/screen/preview', {}).catch(function () {});
  });

  // ---------------------------------------------------------------- aç / kapa
  var isOpen = false;
  function open() {
    if (isOpen) return;
    if (window.Viz && window.Viz.isOpen()) return;
    if (window.Saver && window.Saver.isOpen()) return;
    isOpen = true;
    if (window.OSK) window.OSK.close();
    scroller.scrollTop = 0;
    refresh(); renderBt(); renderCustom(); renderSleep(); renderBright(); renderMute(); renderClock();
    backdrop.classList.add('open'); panel.classList.add('open'); document.documentElement.classList.add('cp-open');
    refreshTimer = setInterval(refresh, 5000);
    document.dispatchEvent(new Event('cp-open'));         // update-ui.js: bildirimler okundu
    sleepTick = setInterval(function () { renderSleep(); renderClock(); }, 1000);
  }
  function close() {
    if (!isOpen) return;
    isOpen = false;
    backdrop.classList.remove('open'); panel.classList.remove('open'); document.documentElement.classList.remove('cp-open');
    clearInterval(refreshTimer); clearInterval(sleepTick);
  }
  window.ControlPanel = { open: open, close: close, isOpen: function () { return isOpen; } };

  // kapatma: karartılmış alana / tutamağa dokun, paneli yukarı it (dokunuş alttakine geçmesin)
  backdrop.addEventListener('pointerdown', function (e) { e.preventDefault(); e.stopPropagation(); });
  backdrop.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); close(); });
  $p('cpHandle').addEventListener('click', close);
  // tam sayfa: kutucukların dışındaki boş alana dokunmak da kapatır
  panel.addEventListener('click', function (e) { if (!e.target.closest('.cp-tile, .cp-block, #cp-ntf')) close(); });
  var py = null;
  var scroller = $p('cpScroll');
  panel.addEventListener('touchstart', function (e) {
    // kaydırılabilir orta alanda yukarı sürükleme kaydırmadır, paneli kapatmaz
    py = scroller.contains(e.target) && scroller.scrollHeight > scroller.clientHeight + 2 ? null : e.touches[0].clientY;
  }, { passive: true });
  panel.addEventListener('touchend', function (e) {
    if (py === null) return;
    var dy = e.changedTouches[0].clientY - py; py = null;
    if (dy < -60 && document.activeElement !== bright) close();
  }, { passive: true });

  // açma: ekranın en üstünden aşağı çek
  var sx = null, sy = null;
  function start(x, y) { sy = isOpen || y > TOP_ZONE ? null : y; sx = x; }
  function end(x, y) {
    if (sy === null) return;
    var dy = y - sy, dx = x - sx;
    sy = null;
    if (dy > 70 && Math.abs(dx) < dy) open();
  }
  document.addEventListener('touchstart', function (e) { var t = e.touches[0]; start(t.clientX, t.clientY); }, { capture: true, passive: true });
  document.addEventListener('touchend', function (e) { var t = e.changedTouches[0]; end(t.clientX, t.clientY); }, { capture: true, passive: true });
  document.addEventListener('mousedown', function (e) { start(e.clientX, e.clientY); }, true);
  document.addEventListener('mouseup', function (e) { end(e.clientX, e.clientY); }, true);
  Live.on('standby', function (s) { if (s.active) close(); });
})();
