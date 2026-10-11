/* Yazılım güncellemesi (GitHub) + bildirim paneli.
   - window.UpdateUI.open(): güncelleme penceresi — sürüm notları, "Şimdi güncelle", adım adım ilerleme,
     "Önceki sürüme dön". Sistem sayfasından ve bildirim panelinden açılır.
   - Ana sayfada zil simgesi: okunmamış bildirim sayısı; dokununca bildirim paneli.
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
    '.upd-ic { width: 56px; height: 56px; border-radius: 16px; flex: none; display: flex; align-items: center; justify-content: center; background: rgba(242,166,90,.15); color: #F2A65A; }' +
    '.upd-ic.bad { background: rgba(232,93,117,.15); color: #E85D75; } .upd-ic.good { background: rgba(78,203,113,.15); color: #4ECB71; }' +
    '.upd-t { font: 600 26px "Space Grotesk", sans-serif; } .upd-s { font-size: 16px; color: rgba(255,255,255,.55); margin-top: 2px; }' +
    '.upd-body { flex: 1; min-height: 0; overflow-y: auto; padding: 0 30px 10px; font-size: 17px; line-height: 1.55; color: rgba(255,255,255,.82); }' +
    '.upd-body h4 { margin: 14px 0 6px; font-size: 18px; color: #fff; } .upd-body ul { margin: 6px 0; padding-left: 22px; } .upd-body li { margin: 4px 0; }' +
    '.upd-body p { margin: 6px 0; } .upd-body code { font-family: "IBM Plex Mono", monospace; font-size: 15px; background: rgba(255,255,255,.08); padding: 1px 6px; border-radius: 5px; }' +
    '.upd-body::-webkit-scrollbar { width: 14px; } .upd-body::-webkit-scrollbar-thumb { background: rgba(255,255,255,.3); border-radius: 999px; border: 4px solid transparent; background-clip: padding-box; }' +
    '.upd-prog { padding: 8px 30px 0; } .upd-bar { height: 12px; border-radius: 6px; background: rgba(255,255,255,.08); overflow: hidden; }' +
    '.upd-bar i { display: block; height: 100%; width: 0; background: #F2A65A; border-radius: 6px; transition: width .5s ease; }' +
    '.upd-stage { display: flex; justify-content: space-between; margin-top: 12px; font-size: 18px; } .upd-stage span:last-child { color: rgba(255,255,255,.5); font-variant-numeric: tabular-nums; }' +
    '.upd-msg { margin-top: 6px; font-size: 15px; color: rgba(255,255,255,.5); min-height: 22px; }' +
    '.upd-warn { margin-top: 14px; font-size: 15px; color: rgba(255,255,255,.55); }' +
    '.upd-foot { display: flex; gap: 12px; padding: 18px 30px 26px; }' +
    '.upd-btn { flex: 1; padding: 17px 0; border-radius: 14px; border: 1px solid rgba(255,255,255,.12); background: #202026; color: #fff; font-size: 18px; font-weight: 600; }' +
    '.upd-btn.primary { background: #F2A65A; border-color: #F2A65A; color: #1a1208; }' +
    '.upd-btn.ghost { flex: none; padding: 17px 22px; background: transparent; color: rgba(255,255,255,.7); }' +
    '.upd-btn:disabled { opacity: .45; }' +
    // zil + panel
    '#notifyBtn { position: relative; }' +
    '#notifyBtn .nb-badge { position: absolute; top: 5px; right: 4px; min-width: 20px; height: 20px; padding: 0 5px; border-radius: 10px; background: #E85D75; color: #fff;' +
    '  font: 700 12px/20px "IBM Plex Sans", sans-serif; text-align: center; display: none; }' +
    '#notifyBtn.has .nb-badge { display: block; } #notifyBtn.has { color: var(--text); }' +
    '.ntf-ov { position: absolute; inset: 0; z-index: 1200; background: rgba(0,0,0,.45); opacity: 0; pointer-events: none; transition: opacity .2s ease; }' +
    '.ntf-ov.open { opacity: 1; pointer-events: auto; }' +
    '.ntf-panel { position: absolute; top: 20px; right: 20px; width: 520px; max-height: 680px; display: flex; flex-direction: column; background: #16161A;' +
    '  border: 1px solid rgba(255,255,255,.1); border-radius: 24px; box-shadow: 0 24px 70px rgba(0,0,0,.6); transform: translateY(-12px); transition: transform .2s ease;' +
    '  font-family: "IBM Plex Sans", system-ui, sans-serif; color: #fff; overflow: hidden; }' +
    '.ntf-ov.open .ntf-panel { transform: translateY(0); }' +
    '.ntf-top { display: flex; align-items: center; justify-content: space-between; padding: 20px 22px 12px; }' +
    '.ntf-top b { font: 600 22px "Space Grotesk", sans-serif; }' +
    '.ntf-clear { border: 0; background: transparent; color: rgba(255,255,255,.55); font-size: 16px; padding: 8px 10px; border-radius: 10px; }' +
    '.ntf-list { overflow-y: auto; padding: 0 12px 14px; display: flex; flex-direction: column; gap: 8px; }' +
    '.ntf-item { display: flex; gap: 14px; padding: 14px; border-radius: 16px; background: #1D1D22; border: 1px solid rgba(255,255,255,.06); text-align: left;' +
    '  width: 100%; color: #fff; font: inherit; cursor: pointer; }' +
    '.ntf-item.unread { border-color: rgba(242,166,90,.4); }' +
    '.ntf-item .ic { width: 44px; height: 44px; flex: none; border-radius: 12px; display: flex; align-items: center; justify-content: center; background: rgba(242,166,90,.14); color: #F2A65A; }' +
    '.ntf-item.installed .ic { background: rgba(78,203,113,.14); color: #4ECB71; } .ntf-item.error .ic { background: rgba(232,93,117,.14); color: #E85D75; }' +
    '.ntf-item.warning .ic { background: rgba(245,180,60,.16); color: #F5B43C; } ' +
    '.ntf-item .tx { flex: 1; min-width: 0; } .ntf-item .t { font-size: 18px; font-weight: 600; }' +
    '.ntf-item .b { font-size: 15px; color: rgba(255,255,255,.55); margin-top: 3px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }' +
    '.ntf-item .w { font-size: 13px; color: rgba(255,255,255,.35); margin-top: 5px; }' +
    '.ntf-empty { padding: 50px 20px; text-align: center; color: rgba(255,255,255,.45); font-size: 17px; }';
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

  // ---------------------------------------------------------------- bildirim paneli + zil
  var nov = document.createElement('div');
  nov.className = 'ntf-ov';
  nov.innerHTML = '<div class="ntf-panel"><div class="ntf-top"><b>Bildirimler</b><button class="ntf-clear">Tümünü temizle</button></div><div class="ntf-list"></div></div>';
  document.body.appendChild(nov);
  nov.addEventListener('click', function (e) { if (e.target === nov) closePanel(); });
  nov.querySelector('.ntf-clear').addEventListener('click', function () {
    fetch('/api/notifications', { method: 'DELETE' }).then(function (r) { return r.json(); }).then(function (s) { N = s; renderPanel(); renderBell(); });
  });
  function openPanel() {
    nov.classList.add('open'); renderPanel();
    if (N.unread) post('/api/notifications/read').then(function (s) { N = s; renderBell(); }).catch(function () {});
  }
  // donanım sağlığı uyarıları (backend/health.py): başlık kalıbı çevrilebilir, dokununca ilgili sayfa açılır
  var GO = { storage: 'storage', system: 'systeminfo', wifi: 'wifi' }, seenWarn = null;
  function ntfTitle(n) { return n.tkey && window.T ? T(n.tkey, n.targs || {}) : n.title; }
  ICONS.warning = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5L2.5 20h19L12 3.500z"/><path d="M12 10v4.5M12 17.5v.01"/></svg>';
  function warnToast() {                              // yeni gelen uyarı ekranda bir kez kısaca görünür
    var ids = N.items.filter(function (n) { return n.kind === 'warning'; }).map(function (n) { return n.id; });
    if (seenWarn) {
      var fresh = N.items.filter(function (n) { return n.kind === 'warning' && !n.read && seenWarn.indexOf(n.id) < 0; });
      if (fresh.length && window.showToast) showToast(ntfTitle(fresh[0]), 5000);
    }
    seenWarn = ids;
  }
  function closePanel() { nov.classList.remove('open'); }
  function renderPanel() {
    var list = nov.querySelector('.ntf-list');
    list.innerHTML = N.items.length ? N.items.map(function (n) {
      return '<button class="ntf-item ' + esc(n.kind) + (n.read ? '' : ' unread') + '" data-id="' + esc(n.id) + '">' +
        '<span class="ic">' + (ICONS[n.kind] || ICONS.info) + '</span><span class="tx"><div class="t' + (n.tkey ? ' no-i18n' : '') + '">' + esc(ntfTitle(n)) + '</div>' +
        (n.body ? '<div class="b">' + esc(n.body.replace(/[#*`]/g, '')) + '</div>' : '') + '<div class="w">' + ago(n.time) + '</div></span></button>';
    }).join('') : '<div class="ntf-empty">Bildirim yok</div>';
  }
  nov.querySelector('.ntf-list').addEventListener('click', function (e) {
    var b = e.target.closest('.ntf-item'); if (!b) return;
    var n = N.items.find(function (x) { return x.id === b.dataset.id; }); if (!n) return;
    if (n.kind === 'warning') { closePanel(); if (GO[n.action] && window.showView) showView(GO[n.action]); }     // sağlık uyarısı: ilgili sayfa
    else if (n.action === 'update' || n.kind === 'error') open();
    else if (n.action === 'notes') openNotes(n);
  });
  var bell = null;
  function renderBell() {
    if (!bell) {
      var gear = document.body.querySelector('#view-home #settingsBtn');
      if (!gear) return;
      bell = document.createElement('button');
      bell.className = 'settings-icon-btn'; bell.id = 'notifyBtn'; bell.setAttribute('aria-label', 'Bildirimler');
      bell.innerHTML = ICONS.bell + '<span class="nb-badge"></span>';
      gear.before(bell);
      bell.addEventListener('click', openPanel);
    }
    bell.classList.toggle('has', N.unread > 0);
    bell.querySelector('.nb-badge').textContent = N.unread > 9 ? '9+' : N.unread;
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
    N = s || N; renderBell(); if (nov.classList.contains('open')) renderPanel();
    warnToast();
    // güncellemeden sonra ilk açılış: "neler yeni" penceresi bir kez
    var want = null; try { want = localStorage.getItem('mh_show_notes'); } catch (e) {}
    if (want) {
      var item = N.items.find(function (n) { return n.kind === 'installed' && n.version === want; });
      try { localStorage.removeItem('mh_show_notes'); } catch (e) {}      // bulunamasa da bir kez denenir, kalmaz
      if (item) setTimeout(function () { openNotes(item); }, 1200);
    }
  });
  setTimeout(renderBell, 0);

  window.UpdateUI = { open: open, openNotes: openNotes, openPanel: openPanel };
})();
