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
    '#cp-backdrop { position: absolute; inset: 0; z-index: 930; background: rgba(0,0,0,.45); opacity: 0; pointer-events: none;' +
    '  transition: opacity .28s ease; }' +
    '#cp-backdrop.open { opacity: 1; pointer-events: auto; }' +
    '#cp-panel { position: absolute; left: 50%; top: 0; width: 900px; z-index: 931; transform: translate(-50%, -105%);' +
    '  transition: transform .32s cubic-bezier(.22,.61,.36,1); background: rgba(20,20,24,.97); border: 1px solid #3A3A42;' +
    '  border-top: none; border-radius: 0 0 28px 28px; box-shadow: 0 30px 70px rgba(0,0,0,.6); padding: 26px 30px 14px;' +
    '  color: #F5F4F1; font-family: "IBM Plex Sans", system-ui, sans-serif; touch-action: none; }' +
    '#cp-panel.open { transform: translate(-50%, 0); }' +
    '#cp-panel .cp-row { display: flex; gap: 16px; }' +
    '#cp-panel .cp-tile { flex: 1; display: flex; align-items: center; gap: 16px; padding: 18px 20px; border-radius: 20px;' +
    '  background: #1E1E24; border: 1px solid #3A3A42; cursor: pointer; transition: background .15s ease, border-color .15s ease; }' +
    '#cp-panel .cp-tile .ic { width: 56px; height: 56px; border-radius: 16px; flex: none; display: flex; align-items: center;' +
    '  justify-content: center; background: #2A2A31; color: #8C8C93; }' +
    '#cp-panel .cp-tile .ic svg { width: 28px; height: 28px; }' +
    '#cp-panel .cp-tile.on .ic { background: #F2A65A; color: #1a1208; }' +
    '#cp-panel .cp-tile.on { border-color: rgba(242,166,90,.5); }' +
    '#cp-panel .cp-tile.busy { opacity: .6; pointer-events: none; }' +
    '#cp-panel .cp-name { font-size: 21px; font-weight: 500; }' +
    '#cp-panel .cp-sub { font-size: 15px; color: #8C8C93; margin-top: 3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 290px; }' +
    '#cp-panel .cp-block { margin-top: 20px; padding: 16px 20px; border-radius: 20px; background: #1E1E24; border: 1px solid #3A3A42; }' +
    '#cp-panel .cp-head { display: flex; align-items: center; gap: 12px; font-size: 18px; color: #C9C9CE; margin-bottom: 12px; }' +
    '#cp-panel .cp-head svg { width: 22px; height: 22px; color: #8C8C93; }' +
    '#cp-panel .cp-head .cp-val { margin-left: auto; color: #F2A65A; font-family: "IBM Plex Mono", monospace; font-size: 17px; }' +
    '#cp-panel .cp-chips { display: flex; gap: 10px; }' +
    '#cp-panel .cp-chip { flex: 1; height: 52px; border-radius: 14px; border: 1px solid #3A3A42; background: transparent; color: #C9C9CE;' +
    '  font: 500 18px "IBM Plex Sans", system-ui, sans-serif; cursor: pointer; }' +
    '#cp-panel .cp-chip.active { background: #F5F4F1; color: #111; border-color: #F5F4F1; }' +
    '#cp-panel .cp-bright { display: flex; align-items: center; gap: 14px; }' +
    '#cp-panel .cp-bright svg { width: 26px; height: 26px; color: #8C8C93; flex: none; }' +
    '#cp-panel .cp-bright input { flex: 1; height: 40px; accent-color: #F2A65A; }' +
    '#cp-panel .cp-handle { width: 64px; height: 6px; border-radius: 3px; background: #55555C; margin: 16px auto 0; }';
  document.head.appendChild(style);

  var backdrop = document.createElement('div');
  backdrop.id = 'cp-backdrop';
  var panel = document.createElement('div');
  panel.id = 'cp-panel';
  panel.innerHTML =
    '<div class="cp-row">' +
      '<div class="cp-tile" id="cpWifi"><div class="ic">' + ICON.wifi + '</div><div><div class="cp-name">Wi-Fi</div><div class="cp-sub">…</div></div></div>' +
      '<div class="cp-tile" id="cpBt"><div class="ic">' + ICON.bt + '</div><div><div class="cp-name">Bluetooth</div><div class="cp-sub">…</div></div></div>' +
    '</div>' +
    '<div class="cp-block"><div class="cp-head">' + ICON.moon + 'Uyku Zamanlayıcısı<span class="cp-val" id="cpSleepVal"></span></div>' +
      '<div class="cp-chips" id="cpSleep">' + SLEEP_STEPS.map(function (m) {
        return '<button class="cp-chip" data-min="' + m + '">' + (m ? m + ' dk' : 'Kapalı') + '</button>'; }).join('') + '</div></div>' +
    '<div class="cp-block"><div class="cp-head">' + ICON.sunL + 'Ekran Parlaklığı<span class="cp-val" id="cpBrightVal"></span></div>' +
      '<div class="cp-bright">' + ICON.sunS + '<input type="range" id="cpBright" min="10" max="100">' + ICON.sunL + '</div></div>' +
    '<div class="cp-handle" id="cpHandle"></div>';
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
  function renderSleep() {
    var m = sleep && sleep.minutes || 0;
    $p('cpSleep').querySelectorAll('.cp-chip').forEach(function (c) { c.classList.toggle('active', +c.dataset.min === m); });
    var left = sleep && sleep.ends_at ? Math.max(0, Math.round(sleep.ends_at - Date.now() / 1000)) : 0;
    $p('cpSleepVal').textContent = left ? Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') + ' kaldı' : '';
  }
  function renderBright() {
    if (!screen) return;
    if (document.activeElement !== $p('cpBright')) $p('cpBright').value = screen.touch_brightness;
    $p('cpBrightVal').textContent = $p('cpBright').value + '%';
  }
  function refresh() {
    fetch('/api/wifi/summary').then(function (r) { return r.json(); }).then(function (d) { wifi = d; renderWifi(); }).catch(function () {});
  }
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
  $p('cpSleep').addEventListener('click', function (e) {
    var c = e.target.closest('.cp-chip');
    if (c) post('/api/sleep', { minutes: +c.dataset.min }).then(function (s) { sleep = s; renderSleep(); }).catch(function () {});
  });
  var bright = $p('cpBright'), prevAt = 0;
  bright.addEventListener('input', function () {
    $p('cpBrightVal').textContent = bright.value + '%';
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
    refresh(); renderBt(); renderSleep(); renderBright();
    backdrop.classList.add('open'); panel.classList.add('open');
    refreshTimer = setInterval(refresh, 5000);
    sleepTick = setInterval(renderSleep, 1000);
  }
  function close() {
    if (!isOpen) return;
    isOpen = false;
    backdrop.classList.remove('open'); panel.classList.remove('open');
    clearInterval(refreshTimer); clearInterval(sleepTick);
  }
  window.ControlPanel = { open: open, close: close, isOpen: function () { return isOpen; } };

  // kapatma: karartılmış alana / tutamağa dokun, paneli yukarı it (dokunuş alttakine geçmesin)
  backdrop.addEventListener('pointerdown', function (e) { e.preventDefault(); e.stopPropagation(); });
  backdrop.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); close(); });
  $p('cpHandle').addEventListener('click', close);
  var py = null;
  panel.addEventListener('touchstart', function (e) { py = e.touches[0].clientY; }, { passive: true });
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
