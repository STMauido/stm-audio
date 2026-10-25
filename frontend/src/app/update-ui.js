/* Yazılım güncellemesi (GitHub) + bildirim paneli.
   - window.UpdateUI.open(): güncelleme penceresi — sürüm notları, "Şimdi güncelle", adım adım ilerleme,
     "Önceki sürüme dön". Sistem sayfasından ve bildirim panelinden açılır.
   - Bildirimler kontrol panelinde; yeni bildirim ekranın üstünde renkli balon olarak şişer (her sayfada),
     okunana kadar üst kenarda renkli ince iz kalır.
   - Güncelleme bitip arka uç yeni sürümle açılınca sayfa kendiliğinden yenilenir ve "neler yeni" gösterilir.
   Backend: updater.py, notifications.py (Live 'update', 'notifications'). */
(function () {
  var U = null, N = { items: [], unread: 0 };
  var loadedVersion = null;                        // bu sayfanın açıldığı sürüm (değişince yenile)

  // ---------------------------------------------------------------- stil
  var css = document.createElement('style');
  css.textContent =
    '.upd-ov { position: absolute; inset: 0; z-index: 1250; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,.66);' +
    '  opacity: 0; pointer-events: none; transition: opacity .22s ease; }' +
    '.upd-ov.open { opacity: 1; pointer-events: auto; }' +
    '.upd-card { width: 760px; max-height: 620px; display: flex; flex-direction: column; background: #16161A; border: 1px solid rgba(255,255,255,.1);' +
    '  border-radius: 26px; box-shadow: 0 30px 80px rgba(0,0,0,.6); font-family: "IBM Plex Sans", system-ui, sans-serif; color: #fff; overflow: hidden; }' +
    '.upd-head { display: flex; align-items: center; gap: 16px; padding: 26px 30px 18px; }' +
    '.upd-ic { width: 56px; height: 56px; border-radius: 16px; flex: none; display: flex; align-items: center; justify-content: center; background: rgba(var(--accent-rgb),.15); color: var(--accent); }' +
    '.upd-ic.bad { background: rgba(232,93,117,.15); color: #E85D75; } .upd-ic.good { background: rgba(78,203,113,.15); color: #4ECB71; }' +
    '.upd-t { font: 600 26px "Space Grotesk", sans-serif; } .upd-s { font-size: 16px; color: rgba(255,255,255,.55); margin-top: 2px; }' +
    '.upd-body { flex: 1; min-height: 0; overflow-y: auto; padding: 0 30px 10px; font-size: 17px; line-height: 1.55; color: rgba(255,255,255,.82); }' +
    '.upd-body h4 { margin: 14px 0 6px; font-size: 18px; color: #fff; } .upd-body ul { margin: 6px 0; padding-left: 22px; } .upd-body li { margin: 4px 0; }' +
    '.upd-body p { margin: 6px 0; } .upd-body code { font-family: "IBM Plex Mono", monospace; font-size: 15px; background: rgba(255,255,255,.08); padding: 1px 6px; border-radius: 5px; }' +
    '.upd-body::-webkit-scrollbar { width: 14px; } .upd-body::-webkit-scrollbar-thumb { background: rgba(255,255,255,.3); border-radius: 999px; border: 4px solid transparent; background-clip: padding-box; }' +
    '.upd-prog { padding: 8px 30px 0; } .upd-bar { height: 12px; border-radius: 6px; background: rgba(255,255,255,.08); overflow: hidden; }' +
    '.upd-bar i { display: block; height: 100%; width: 0; background: var(--accent); border-radius: 6px; transition: width .5s ease; }' +
    '.upd-stage { display: flex; justify-content: space-between; margin-top: 12px; font-size: 18px; } .upd-stage span:last-child { color: rgba(255,255,255,.5); font-variant-numeric: tabular-nums; }' +
    '.upd-msg { margin-top: 6px; font-size: 15px; color: rgba(255,255,255,.5); min-height: 22px; }' +
    '.upd-warn { margin-top: 14px; font-size: 15px; color: rgba(255,255,255,.55); }' +
    '.upd-foot { display: flex; gap: 12px; padding: 18px 30px 26px; }' +
    '.upd-btn { flex: 1; padding: 17px 0; border-radius: 14px; border: 1px solid rgba(255,255,255,.12); background: #202026; color: #fff; font-size: 18px; font-weight: 600; }' +
    '.upd-btn.primary { background: var(--accent); border-color: var(--accent); color: #1a1208; }' +
    '.upd-btn.ghost { flex: none; padding: 17px 22px; background: transparent; color: rgba(255,255,255,.7); }' +
    '.upd-btn:disabled { opacity: .45; }' +
    // bildirimler: kontrol panelinde bölüm (cp-ntf) + ekranın üstünde balon (ntf-isl) + okunmamış izi (ntf-line)
    '#cp-ntf { display: none; flex-direction: column; min-height: 0; margin-top: 16px; padding: 16px 22px 18px; border-radius: 24px; background: rgba(30,30,37,.82);' +
    '  box-shadow: inset 0 1px 0 rgba(255,255,255,.08), 0 10px 24px rgba(0,0,0,.3); }' +
    '#cp-ntf.on { display: flex; }' +
    '#cp-ntf .cn-head { display: flex; align-items: center; gap: 12px; font-size: 19px; color: #D8D8DC; margin-bottom: 12px; }' +
    '#cp-ntf .cn-head svg { width: 24px; height: 24px; color: #9a9aa4; }' +
    '#cp-ntf .cn-clear { margin-left: auto; height: 44px; padding: 0 18px; border-radius: 14px; border: 0; background: #33333d; color: #D8D8DC; font: 500 16px "IBM Plex Sans", sans-serif; }' +
    '#cp-ntf .cn-list { display: flex; gap: 12px; overflow-x: auto; overflow-y: hidden; touch-action: pan-x; scrollbar-width: none; }' +
    '#cp-ntf .cn-list::-webkit-scrollbar { display: none; }' +
    '#cp-ntf .ntf-item { flex: none; width: 360px; display: flex; gap: 14px; padding: 14px; border-radius: 18px; background: #26262d; border: 1px solid rgba(255,255,255,.06);' +
    '  text-align: left; color: #fff; font: inherit; cursor: pointer; }' +
    '#cp-ntf .ntf-item.unread { border-color: rgba(var(--accent-rgb),.45); }' +
    '.ntf-item .ic { width: 44px; height: 44px; flex: none; border-radius: 12px; display: flex; align-items: center; justify-content: center; background: rgba(var(--accent-rgb),.14); color: var(--accent); }' +
    '.ntf-item.installed .ic { background: rgba(78,203,113,.14); color: #4ECB71; } .ntf-item.error .ic { background: rgba(232,93,117,.14); color: #E85D75; }' +
    '.ntf-item.warning .ic { background: rgba(245,180,60,.16); color: #F5B43C; } .ntf-item.info .ic { background: rgba(91,156,245,.16); color: #5B9CF5; }' +
    '.ntf-item .tx { flex: 1; min-width: 0; } .ntf-item .t { font-size: 17px; font-weight: 600; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }' +
    '.ntf-item .w { font-size: 13px; color: rgba(255,255,255,.4); margin-top: 4px; }' +
    // balon: küçük renkli noktadan şişerek açılır, birkaç saniye sonra yine küçülüp kaybolur (her şeyin üstünde)
    '#ntf-isl { position: absolute; top: 12px; left: 50%; z-index: 5000; height: 64px; max-width: 760px; display: flex; align-items: center; gap: 14px; padding: 0 26px 0 10px;' +
    '  border-radius: 32px; background: var(--nc); color: #16110a; font-family: "IBM Plex Sans", system-ui, sans-serif; box-shadow: 0 14px 40px rgba(0,0,0,.5), 0 0 0 1px rgba(255,255,255,.12) inset;' +
    '  transform: translateX(-50%) scale(.12); opacity: 0; pointer-events: none; overflow: hidden; white-space: nowrap;' +
    '  transition: transform .5s cubic-bezier(.34,1.56,.64,1), opacity .25s ease; }' +
    '#ntf-isl.show { transform: translateX(-50%) scale(1); opacity: 1; pointer-events: auto; }' +
    '#ntf-isl.hide { transition: transform .35s cubic-bezier(.5,0,.75,0), opacity .3s ease .1s; }' +
    '#ntf-isl .ni-ic { width: 46px; height: 46px; flex: none; border-radius: 50%; background: rgba(0,0,0,.18); display: flex; align-items: center; justify-content: center; }' +
    '#ntf-isl .ni-ic svg { width: 26px; height: 26px; }' +
    '#ntf-isl .ni-t { font-size: 20px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; min-width: 0; }' +
    '#ntf-isl .ni-n { flex: none; font: 600 15px "IBM Plex Mono", monospace; padding: 4px 10px; border-radius: 12px; background: rgba(0,0,0,.18); }' +
    // okunmamış izi: telefonda sayfayı sonuna kadar çekince çıkan esneme parıltısı gibi — ekran genişliğinde, ortası derin yay
    '#ntf-line { position: absolute; top: 0; left: 0; right: 0; z-index: 5000; height: 36px; pointer-events: none; opacity: 0; transform-origin: 50% 0;' +
    '  background: radial-gradient(ellipse 72% 100% at 50% 0, var(--nc) 0%, color-mix(in srgb, var(--nc) 55%, transparent) 50%, color-mix(in srgb, var(--nc) 18%, transparent) 68%, transparent 72%); transition: opacity .5s ease; }' +
    '#ntf-line.on { opacity: .8; animation: ntfPull 2.8s ease-in-out infinite; }' +
    'html.cp-open #ntf-line, #ntf-isl.show ~ #ntf-line { opacity: 0; animation: none; }' +
    '@keyframes ntfPull { 50% { transform: scaleY(.75); opacity: .55; } }';
  document.head.appendChild(css);

  var ICONS = {
    update: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M5 21h14"/></svg>',
    installed: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>',
    error: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5h.01"/></svg>',
    info: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5h.01"/></svg>',
    bell: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>',
  };
  function esc(t) { var d = document.createElement('div'); d.textContent = t == null ? '' : t; return d.innerHTML; }
  function post(url, body) {
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || d.detail || 'Hata'); return d; }); });
  }
  // sürüm notları: GitHub'da yazılan basit Markdown (başlık, madde, kalın, kod)
  function md(text) {
    var out = [], inList = false;
    (text || '').replace(/\r/g, '').split('\n').forEach(function (line) {
      var l = esc(line).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`(.+?)`/g, '<code>$1</code>');
      var m;
      if ((m = l.match(/^\s*[-*]\s+(.*)/))) { if (!inList) { out.push('<ul>'); inList = true; } out.push('<li>' + m[1] + '</li>'); return; }
      if (inList) { out.push('</ul>'); inList = false; }
      if ((m = l.match(/^#{1,6}\s+(.*)/))) out.push('<h4>' + m[1] + '</h4>');
      else if (l.trim()) out.push('<p>' + l + '</p>');
    });
    if (inList) out.push('</ul>');
    return out.join('') || '<p>Sürüm notu yok.</p>';
  }
  function vnum(v) { return (String(v || '').match(/\d+/g) || []).slice(0, 3).map(Number); }
  function isNewer(a, b) {                          // a, b'den yeni mi (1.2.10 > 1.2.9)
    var x = vnum(a), y = vnum(b);
    for (var i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); }
    return false;
  }
  function ago(t) {
    if (!t) return '';
    var s = Math.max(0, Date.now() / 1000 - t);
    if (s < 90) return 'az önce';
    if (s < 3600) return Math.round(s / 60) + ' dk önce';
    if (s < 86400) return Math.round(s / 3600) + ' saat önce';
    return new Date(t * 1000).toLocaleDateString(window.I18N ? I18N.locale() : 'tr-TR', { day: 'numeric', month: 'long' });
  }

  // ---------------------------------------------------------------- güncelleme penceresi
  var ov = document.createElement('div');
  ov.className = 'upd-ov';
  ov.innerHTML = '<div class="upd-card"><div class="upd-head"><div class="upd-ic">' + ICONS.update + '</div>' +
    '<div><div class="upd-t"></div><div class="upd-s"></div></div></div>' +
    '<div class="upd-body"></div><div class="upd-prog" style="display:none"><div class="upd-bar"><i></i></div>' +
    '<div class="upd-stage"><span></span><span></span></div><div class="upd-msg"></div>' +
    '<div class="upd-warn">Güncelleme sırasında cihazı kapatma. Ses birkaç saniye kesilebilir.</div></div>' +
    '<div class="upd-foot"></div></div>';
  document.body.appendChild(ov);
  var q = function (s) { return ov.querySelector(s); };
  var mode = null, notesItem = null;               // 'update' | 'notes'
  ov.addEventListener('click', function (e) {
    if (e.target === ov && !(U && U.status && U.status.running)) close();
  });

  function close() { ov.classList.remove('open'); mode = null; }
  function foot(buttons) {
    q('.upd-foot').innerHTML = buttons.map(function (b) {
      return '<button class="upd-btn ' + (b.cls || '') + '" data-a="' + b.a + '"' + (b.disabled ? ' disabled' : '') + '>' + b.label + '</button>';
    }).join('');
  }
  q('.upd-foot').addEventListener('click', function (e) {
    var b = e.target.closest('[data-a]'); if (!b || b.disabled) return;
    var a = b.dataset.a;
    if (a === 'close') return close();
    if (a === 'check') { b.disabled = true; b.textContent = 'Denetleniyor…'; post('/api/update/check').then(function (s) { U = s; render(); }).catch(function () { render(); }); return; }
    if (a === 'install') { b.disabled = true; b.textContent = 'Başlıyor…'; post('/api/update/install').then(function (s) { U = s; render(); }).catch(function (err) { toast(err.message); render(); }); return; }
    if (a === 'rollback') {
      if (!b.classList.contains('confirm')) { b.classList.add('confirm'); b.textContent = 'Emin misin? Tekrar dokun'; return; }
      b.disabled = true; post('/api/update/rollback').then(function (s) { U = s; render(); }).catch(function (err) { toast(err.message); render(); });
    }
  });
  function toast(t) { if (window.showToast) window.showToast(t); }

  function render() {
    if (!ov.classList.contains('open')) return;
    if (mode === 'notes') return renderNotes();
    var u = U || {}, st = u.status || {}, latest = u.latest;
    var ic = q('.upd-ic');
    ic.className = 'upd-ic'; ic.innerHTML = ICONS.update;
    q('.upd-prog').style.display = 'none';
    q('.upd-body').style.display = '';
    if (st.running) {
      // kurulum sürüyor: ilerleme
      q('.upd-t').textContent = st.mode === 'rollback' ? 'Önceki sürüme dönülüyor' : 'Güncelleniyor';
      q('.upd-s').textContent = st.frm && st.to ? 'v' + st.frm + ' → v' + st.to : (latest ? 'v' + u.current + ' → v' + latest.version : '');
      q('.upd-body').style.display = 'none';
      q('.upd-prog').style.display = '';
      q('.upd-bar i').style.width = (st.percent || 1) + '%';
      q('.upd-stage span').textContent = st.stage || '';
      q('.upd-stage span:last-child').textContent = (st.percent || 0) + '%';
      q('.upd-msg').textContent = st.message || '';
      foot([]);
      return;
    }
    if (st.ok === false && st.time && Date.now() / 1000 - st.time < 600 && !st.seen) {
      ic.className = 'upd-ic bad'; ic.innerHTML = ICONS.error;
      q('.upd-t').textContent = 'Güncelleme başarısız';
      q('.upd-s').textContent = 'Şu anki sürüm: v' + u.current;
      q('.upd-body').innerHTML = '<p>' + esc(st.message || '') + '</p>';
      foot([{ a: 'close', label: 'Kapat' }, { a: 'check', label: 'Tekrar denetle' }]);
      return;
    }
    if (u.available) {
      q('.upd-t').textContent = 'Yeni sürüm: v' + latest.version;
      q('.upd-s').textContent = 'Şu anki sürüm: v' + u.current + (latest.published ? ' · ' + new Date(latest.published).toLocaleDateString(window.I18N ? I18N.locale() : 'tr-TR', { day: 'numeric', month: 'long', year: 'numeric' }) : '');
      q('.upd-body').innerHTML = md(latest.notes);
      foot([{ a: 'close', label: 'Sonra', cls: 'ghost' }, { a: 'install', label: 'Şimdi güncelle', cls: 'primary' }]);
      return;
    }
    ic.className = 'upd-ic good'; ic.innerHTML = ICONS.installed;
    q('.upd-t').textContent = u.error ? 'Güncelleme denetlenemedi' : 'Yazılım güncel';
    if (u.error) { ic.className = 'upd-ic bad'; ic.innerHTML = ICONS.error; }
    q('.upd-s').textContent = 'Sürüm v' + u.current + (u.last_check ? ' · son denetim ' + ago(u.last_check) : '');
    var back = (u.backups || [])[0];
    q('.upd-body').innerHTML = (u.error ? '<p>' + esc(u.error) + '</p>' : '<p>En son sürümü kullanıyorsun.</p>') +
      (back ? '<p style="color:rgba(255,255,255,.5);font-size:15px">Önceki sürüm yedeği: v' + esc(back.version) + ' (' + ago(back.time) + ')</p>' : '');
    var btns = [{ a: 'close', label: 'Kapat', cls: 'ghost' }];
    if (back) btns.push({ a: 'rollback', label: 'v' + back.version + ' sürümüne dön' });
    btns.push({ a: 'check', label: 'Güncellemeleri denetle', cls: 'primary', disabled: u.checking });
    foot(btns);
  }
  function renderNotes() {
    var n = notesItem || {};
    var ic = q('.upd-ic'); ic.className = 'upd-ic good'; ic.innerHTML = ICONS.installed;
    q('.upd-t').textContent = n.title || 'Neler yeni';
    q('.upd-s').textContent = 'Neler yeni · ' + ago(n.time);
    q('.upd-prog').style.display = 'none'; q('.upd-body').style.display = '';
    q('.upd-body').innerHTML = md(n.body);
    foot([{ a: 'close', label: 'Tamam', cls: 'primary' }]);
  }
  function open() {
    closePanel();
    mode = 'update';
    ov.classList.add('open');
    fetch('/api/update').then(function (r) { return r.json(); }).then(function (s) { U = s; render(); }).catch(render);
    render();
  }
  function openNotes(item) { closePanel(); mode = 'notes'; notesItem = item; ov.classList.add('open'); renderNotes(); }

  // ---------------------------------------------------------------- bildirimler: kontrol paneli bölümü
  // (eskiden ana sayfadaki zil + açılır panel; artık kontrol panelinde. Liste boşken bölüm görünmez.)
  ICONS.warning = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5L2.5 20h19L12 3.500z"/><path d="M12 10v4.5M12 17.5v.01"/></svg>';
  var COLOR = { update: 'var(--accent)', installed: '#4ECB71', error: '#E85D75', warning: '#F5B43C', info: '#5B9CF5' };
  var sec = document.createElement('div');
  sec.id = 'cp-ntf';
  sec.innerHTML = '<div class="cn-head">' + ICONS.bell + '<span>Bildirimler</span><button class="cn-clear">Tümünü temizle</button></div><div class="cn-list"></div>';
  var fill = document.getElementById('cpFill');
  if (fill) fill.before(sec);
  function closePanel() { if (window.ControlPanel) ControlPanel.close(); }
  function openPanel() {
    if (window.Saver && Saver.isOpen()) Saver.hide();
    if (window.Viz && Viz.isOpen()) Viz.hide();
    if (window.ControlPanel) ControlPanel.open();
  }
  document.addEventListener('cp-open', function () {     // panel açıldı: bildirimler görüldü sayılır
    queue = []; if (isl.classList.contains('show')) hideIsland();
    renderPanel();
    if (N.unread) post('/api/notifications/read').then(function (s) { N = s; renderAll(); }).catch(function () {});
  });
  sec.querySelector('.cn-clear').addEventListener('click', function () {
    fetch('/api/notifications', { method: 'DELETE' }).then(function (r) { return r.json(); }).then(function (s) { N = s; renderAll(); });
  });
  // donanım sağlığı uyarıları (backend/health.py): başlık kalıbı çevrilebilir, dokununca ilgili sayfa açılır
  var GO = { storage: 'storage', system: 'systeminfo', wifi: 'wifi' };
  function ntfTitle(n) { return n.tkey && window.T ? T(n.tkey, n.targs || {}) : n.title; }
  function renderPanel() {
    sec.classList.toggle('on', N.items.length > 0);
    sec.querySelector('.cn-list').innerHTML = N.items.map(function (n) {
      return '<button class="ntf-item ' + esc(n.kind) + (n.read ? '' : ' unread') + '" data-id="' + esc(n.id) + '">' +
        '<span class="ic">' + (ICONS[n.kind] || ICONS.info) + '</span><span class="tx"><div class="t' + (n.tkey ? ' no-i18n' : '') + '">' + esc(ntfTitle(n)) + '</div>' +
        '<div class="w">' + ago(n.time) + '</div></span></button>';
    }).join('');
  }
  sec.querySelector('.cn-list').addEventListener('click', function (e) {
    var b = e.target.closest('.ntf-item'); if (!b) return;
    var n = N.items.find(function (x) { return x.id === b.dataset.id; }); if (!n) return;
    if (n.kind === 'warning') { closePanel(); if (GO[n.action] && window.showView) showView(GO[n.action]); }     // sağlık uyarısı: ilgili sayfa
    else if (n.action === 'update' || n.kind === 'error') open();
    else if (n.action === 'notes') openNotes(n);
  });

  // ---------------------------------------------------------------- balon + okunmamış izi (her sayfanın üstünde)
  var isl = document.createElement('div'); isl.id = 'ntf-isl';
  var line = document.createElement('div'); line.id = 'ntf-line';
  document.body.appendChild(isl); document.body.appendChild(line);
  var seen = null, queue = [], islTimer = null, islBusy = false;
  function color(n) { return COLOR[n && n.kind] || COLOR.info; }
  function showNext() {
    if (islBusy || !queue.length) return;
    var items = queue.splice(0), n = items[0];
    islBusy = true;
    isl.style.setProperty('--nc', color(n));
    isl.innerHTML = '<span class="ni-ic">' + (ICONS[n.kind] || ICONS.info) + '</span><span class="ni-t' + (n.tkey ? ' no-i18n' : '') + '">' + esc(ntfTitle(n)) + '</span>' +
      (items.length > 1 ? '<span class="ni-n">+' + (items.length - 1) + '</span>' : '');
    isl.classList.remove('hide'); void isl.offsetWidth; isl.classList.add('show');
    clearTimeout(islTimer); islTimer = setTimeout(hideIsland, 5500);
  }
  function hideIsland() {
    clearTimeout(islTimer);
    isl.classList.add('hide'); isl.classList.remove('show');
    setTimeout(function () { islBusy = false; showNext(); }, 450);
  }
  isl.addEventListener('click', function () { hideIsland(); openPanel(); });
  function renderLine() {
    var u = N.items.find(function (n) { return !n.read; });
    line.classList.toggle('on', !!u);
    if (u) line.style.setProperty('--nc', color(u));
  }
  function renderAll() { renderPanel(); renderLine(); }
  function checkNew() {                                // yeni gelen okunmamış bildirim: balon (ilk yüklemede eskiler için değil)
    var ids = N.items.map(function (n) { return n.id; });
    if (seen) {
      var fresh = N.items.filter(function (n) { return !n.read && seen.indexOf(n.id) < 0; });
      if (fresh.length && !(window.ControlPanel && ControlPanel.isOpen())) { queue = queue.concat(fresh); showNext(); }
    }
    seen = ids;
  }

  // ---------------------------------------------------------------- canlı durum
  Live.on('update', function (s) {
    U = s;
    if (loadedVersion === null) loadedVersion = s.current;
    else if (s.current !== loadedVersion && !(s.status && s.status.running)) {
      // arka uç yeni sürümle açıldı: arayüzü de yenile; sürüm YÜKSELDİYSE bir sonraki açılışta "neler yeni" gösterilir
      try { if (isNewer(s.current, loadedVersion)) localStorage.setItem('mh_show_notes', s.current); } catch (e) {}
      setTimeout(function () { location.reload(); }, 800);
      return;
    }
    if (s.status && s.status.running && !ov.classList.contains('open')) open();   // telefondan başlatıldıysa da görünsün
    render();
  });
  Live.on('notifications', function (s) {
    N = s || N; renderAll(); checkNew();
    // güncellemeden sonra ilk açılış: "neler yeni" penceresi bir kez
    var want = null; try { want = localStorage.getItem('mh_show_notes'); } catch (e) {}
    if (want) {
      var item = N.items.find(function (n) { return n.kind === 'installed' && n.version === want; });
      try { localStorage.removeItem('mh_show_notes'); } catch (e) {}      // bulunamasa da bir kez denenir, kalmaz
      if (item) setTimeout(function () { openNotes(item); }, 1200);
    }
  });

  window.UpdateUI = { open: open, openNotes: openNotes, openPanel: openPanel };
})();
