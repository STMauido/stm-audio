// ---------------------------------------------------------------- Müzik Çalar > CD parçası "indir": tek parçayı kopyala
// Depolama > CD / DVD Kopyala'ya gitmeden: parça satırındaki indir düğmesi bu pencereyi açar. Dosya adı düzenlenir,
// hedef disk ve biçim seçilir, klasörler arasında gezilir / yeni klasör açılır; kopya DOĞRUDAN seçilen klasöre yazılır
// (backend/disc.py start(flat, names)). Sürerken altta ilerleme şeridi; bitince nereye yazıldığı.
// Not: sürücü aynı anda tek iş yapar — CD'den çalarken kopyalama başlarsa çalma durur.
(function () {
  function tr(s, p) { return window.T ? T(s, p) : s; }
  function esc(t) { var d = document.createElement('div'); d.textContent = t == null ? '' : t; return d.innerHTML; }
  function gb(b) { return b == null ? '' : b >= 1e9 ? (b / 1e9).toFixed(1).replace('.', ',') + ' GB' : Math.round(b / 1e6) + ' MB'; }
  var FOLDER = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
  var st = document.createElement('style');
  st.textContent =
    '#cdcopy { position: absolute; inset: 0; z-index: 945; display: none; align-items: flex-start; justify-content: center; padding-top: 16px;' +
    '  background: rgba(6,6,9,.66); font-family: "IBM Plex Sans", system-ui, sans-serif; color: #F5F4F1; }' +
    '#cdcopy.on { display: flex; }' +
    '#cdcopy .cc-card { width: 1080px; height: 640px; display: flex; flex-direction: column; gap: 12px; padding: 18px 24px 18px; border-radius: 22px;' +
    '  background: #16161b; border: 1px solid rgba(255,255,255,.12); box-shadow: 0 30px 80px rgba(0,0,0,.6); }' +
    '#cdcopy .cc-head { display: flex; align-items: center; gap: 12px; }' +
    '#cdcopy .cc-title { margin-right: auto; } #cdcopy .cc-title b { display: block; font: 600 24px "Space Grotesk", sans-serif; }' +
    '#cdcopy .cc-title small { font-size: 15px; color: #9a9aa4; }' +
    '#cdcopy .btn { height: 52px; min-width: 130px; padding: 0 20px; border-radius: 14px; border: 1px solid #3A3A42; background: #24242a; color: #F5F4F1; font: 500 17px "IBM Plex Sans", sans-serif; cursor: pointer; }' +
    '#cdcopy .btn.primary { background: var(--accent); border-color: var(--accent); color: #1a1208; font-weight: 600; }' +
    '#cdcopy .btn:disabled { opacity: .4; pointer-events: none; }' +
    '#cdcopy .cc-lbl { font-size: 13px; color: #8C8C93; letter-spacing: .06em; text-transform: uppercase; margin: 2px 0 -4px 4px; }' +
    '#cdcopy .cc-field { display: flex; align-items: center; gap: 10px; height: 56px; padding: 0 14px 0 18px; border-radius: 14px; background: #0f0f12; border: 1.5px solid #3A3A42; }' +
    '#cdcopy .cc-field:focus-within { border-color: var(--accent); }' +
    '#cdcopy .cc-field input { flex: 1; min-width: 0; height: 100%; border: 0; outline: 0; background: transparent; color: #F5F4F1; font: 500 20px "IBM Plex Sans", sans-serif; }' +
    '#cdcopy .cc-field span { font: 16px "IBM Plex Mono", monospace; color: #8C8C93; }' +
    '#cdcopy .cc-row { display: flex; gap: 18px; }' +
    '#cdcopy .cc-chips { display: flex; gap: 8px; flex-wrap: wrap; }' +
    '#cdcopy .chip { height: 46px; padding: 0 16px; border-radius: 999px; border: 1px solid #3A3A42; background: #1f1f25; color: #C9C9CE; font: 500 16px "IBM Plex Sans", sans-serif; cursor: pointer; }' +
    '#cdcopy .chip small { color: #8C8C93; margin-left: 6px; font-size: 13px; }' +
    '#cdcopy .chip.on { background: #F5F4F1; color: #111; border-color: #F5F4F1; } #cdcopy .chip.on small { color: #555; }' +
    '#cdcopy .chip:disabled { opacity: .35; }' +
    '#cdcopy .cc-loc { flex: 1; min-height: 0; display: flex; flex-direction: column; border-radius: 16px; background: #0f0f12; border: 1px solid rgba(255,255,255,.08); overflow: hidden; }' +
    '#cdcopy .cc-bar { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-bottom: 1px solid rgba(255,255,255,.06); }' +
    '#cdcopy .cc-up { width: 46px; height: 46px; border-radius: 12px; border: 1px solid #3A3A42; background: #1f1f25; color: #F5F4F1; flex: none; cursor: pointer; }' +
    '#cdcopy .cc-up:disabled { opacity: .3; }' +
    '#cdcopy .cc-crumb { flex: 1; min-width: 0; font-size: 17px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--accent); }' +
    '#cdcopy .cc-new { height: 46px; padding: 0 14px; border-radius: 12px; border: 1px solid rgba(var(--accent-rgb),.45); background: rgba(var(--accent-rgb),.1); color: #F5F4F1; font: 500 15px "IBM Plex Sans", sans-serif; display: flex; align-items: center; gap: 8px; cursor: pointer; flex: none; }' +
    '#cdcopy .cc-new svg, #cdcopy .cc-dir svg { width: 22px; height: 22px; color: var(--accent); flex: none; }' +
    '#cdcopy .cc-mk { display: none; gap: 10px; padding: 10px 12px; border-bottom: 1px solid rgba(255,255,255,.06); } #cdcopy .cc-mk.on { display: flex; }' +
    '#cdcopy .cc-mk .cc-field { flex: 1; height: 50px; }' +
    '#cdcopy .cc-list { flex: 1; overflow-y: auto; padding: 6px 8px; }' +
    '#cdcopy .cc-dir { display: flex; align-items: center; gap: 12px; padding: 12px; border-radius: 12px; font-size: 17px; cursor: pointer; }' +
    '#cdcopy .cc-dir:active { background: rgba(255,255,255,.06); } #cdcopy .cc-dir small { margin-left: auto; color: #8C8C93; font-size: 14px; }' +
    '#cdcopy .cc-empty { padding: 16px; color: #8C8C93; font-size: 16px; }' +
    '#cdcopy .cc-err { color: #ff8a8d; font-size: 15px; min-height: 0; } #cdcopy .cc-err:empty { display: none; }' +
    // ilerleme şeridi (pencere kapalıyken altta)
    '#cdprog { position: absolute; left: 50%; bottom: 96px; transform: translateX(-50%); z-index: 944; display: none; align-items: center; gap: 12px; min-width: 420px; max-width: 860px;' +
    '  padding: 12px 18px; border-radius: 16px; background: rgba(20,20,26,.94); border: 1px solid rgba(255,255,255,.1); color: #F5F4F1; font: 500 16px "IBM Plex Sans", sans-serif; box-shadow: 0 14px 40px rgba(0,0,0,.5); }' +
    '#cdprog.on { display: flex; } #cdprog .cp-t { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
    '#cdprog .cp-bar { width: 140px; height: 6px; border-radius: 3px; background: #2a2a31; overflow: hidden; flex: none; } #cdprog .cp-bar i { display: block; height: 100%; background: var(--accent); width: 0; transition: width .4s; }';
  document.head.appendChild(st);

  var el = document.createElement('div');
  el.id = 'cdcopy';
  el.innerHTML = '<div class="cc-card">' +
    '<div class="cc-head"><div class="cc-title"><b></b><small class="no-i18n"></small></div><button class="btn cc-cancel"></button><button class="btn primary cc-go"></button></div>' +
    '<div class="cc-lbl cc-l-name"></div><div class="cc-field"><input class="cc-name" maxlength="80" autocomplete="off" spellcheck="false"><span class="cc-ext no-i18n"></span></div>' +
    '<div class="cc-row"><div style="flex:1;min-width:0"><div class="cc-lbl cc-l-dest"></div><div class="cc-chips cc-dests" style="margin-top:8px"></div></div>' +
      '<div style="flex:none"><div class="cc-lbl cc-l-fmt"></div><div class="cc-chips cc-fmts" style="margin-top:8px"></div></div></div>' +
    '<div class="cc-loc"><div class="cc-bar"><button class="cc-up" aria-label="Üst klasör">‹</button><div class="cc-crumb no-i18n"></div>' +
      '<button class="cc-new">' + FOLDER + '<span></span></button></div>' +
      '<div class="cc-mk"><div class="cc-field"><input class="cc-mkname" maxlength="80" autocomplete="off" spellcheck="false"></div><button class="btn primary cc-mkgo"></button></div>' +
      '<div class="cc-list"></div></div>' +
    '<div class="cc-err no-i18n"></div></div>';
  document.body.appendChild(el);
  var prog = document.createElement('div');
  prog.id = 'cdprog';
  prog.innerHTML = '<span class="cp-t no-i18n"></span><span class="cp-bar"><i></i></span>';
  document.body.appendChild(prog);
  function q(c) { return el.querySelector(c); }

  var info = null, sel = { dest: null, path: '', format: 'flac' }, track = null, seq = 0, mine = false;
  try { var saved = JSON.parse(localStorage.getItem('mh_cdcopy') || 'null'); if (saved) sel = Object.assign(sel, saved); } catch (e) { /* yok */ }
  function remember() { try { localStorage.setItem('mh_cdcopy', JSON.stringify(sel)); } catch (e) { /* yok */ } }
  function dests() { return (info && info.destinations || []).filter(function (d) { return !d.bad; }); }
  function destOf(id) { return dests().find(function (d) { return d.id === id; }); }
  function dname(d) { return !d ? '' : d.kind === 'internal' ? tr('Dahili Hafıza') : d.name; }
  function apiRoot() { return sel.dest === 'internal' ? 'internal' : sel.dest; }
  function apiPath(p) { return sel.dest === 'internal' ? 'Music' + (p ? '/' + p : '') : p; }

  function texts() {
    q('.cc-title b').textContent = tr('CD\'den kopyala');
    q('.cc-cancel').textContent = tr('İptal'); q('.cc-go').textContent = tr('Kopyala');
    q('.cc-l-name').textContent = tr('Dosya adı'); q('.cc-l-dest').textContent = tr('Hedef'); q('.cc-l-fmt').textContent = tr('Biçim');
    q('.cc-new span').textContent = tr('Yeni klasör'); q('.cc-mkgo').textContent = tr('Oluştur');
  }
  function renderChips() {
    q('.cc-dests').innerHTML = dests().map(function (d) {
      return '<button class="chip' + (d.id === sel.dest ? ' on' : '') + '" data-d="' + esc(d.id) + '"><span class="no-i18n">' + esc(dname(d)) + '</span>' +
        (d.free != null ? '<small class="no-i18n">' + esc(gb(d.free)) + '</small>' : '') + '</button>';
    }).join('');
    q('.cc-fmts').innerHTML = (info && info.formats || []).map(function (f) {
      return '<button class="chip' + (f.id === sel.format ? ' on' : '') + '" data-f="' + esc(f.id) + '">' + esc(f.label) + '</button>';
    }).join('');
    q('.cc-ext').textContent = '.' + (/^mp3/.test(sel.format) ? 'mp3' : 'flac');
  }
  function load(p) {
    sel.path = p || '';
    var d = destOf(sel.dest);
    q('.cc-crumb').textContent = dname(d) + (sel.path ? ' / ' + sel.path.split('/').join(' / ') : '');
    q('.cc-up').disabled = !sel.path;
    var my = ++seq;
    q('.cc-list').innerHTML = '';
    if (!d) return;
    fetch('/api/storage/browse?root=' + encodeURIComponent(apiRoot()) + '&path=' + encodeURIComponent(apiPath(sel.path)))
      .then(function (r) { return r.json().then(function (x) { if (!r.ok) throw new Error(x.error || 'Hata'); return x; }); })
      .then(function (x) {
        if (my !== seq) return;
        var dirs = x.entries.filter(function (e) { return e.type === 'dir'; });
        q('.cc-list').innerHTML = dirs.length ? dirs.map(function (e) {
          return '<div class="cc-dir" data-n="' + esc(e.name) + '">' + FOLDER + '<span class="no-i18n">' + esc(e.name) + '</span><small>' +
            esc(e.count ? tr('{n} öğe', { n: e.count }) : tr('Boş')) + '</small></div>';
        }).join('') : '<div class="cc-empty">' + esc(tr('Alt klasör yok — kopya bu klasöre yazılır')) + '</div>';
      })
      .catch(function (err) {
        if (my !== seq) return;
        if (sel.path) { load(''); return; }                  // hatırlanan klasör artık yok: diskin köküne
        q('.cc-list').innerHTML = '<div class="cc-empty">⚠ ' + esc(err.message) + '</div>';
      });
  }
  function close() { el.classList.remove('on'); seq++; if (window.OSK && OSK.isOpen()) OSK.close(); }
  function open(t) {
    track = t; texts(); q('.cc-err').textContent = ''; q('.cc-mk').classList.remove('on');
    q('.cc-title small').textContent = (t.album ? t.album + ' · ' : '') + tr('Parça {n}', { n: t.n });
    q('.cc-name').value = (t.n < 10 ? '0' : '') + t.n + ' - ' + (t.title || tr('Parça {n}', { n: t.n }));
    el.classList.add('on');
    fetch('/api/disc').then(function (r) { return r.json(); }).then(function (d) {
      info = d;
      if (!destOf(sel.dest)) { var f = dests()[0]; sel.dest = f ? f.id : null; sel.path = ''; }
      renderChips(); load(sel.path);
      var busy = d.job && d.job.running;
      q('.cc-go').disabled = !!busy;
      q('.cc-err').textContent = busy ? tr('Bir kopyalama zaten sürüyor') : '';
    }).catch(function () { q('.cc-err').textContent = tr('Disk bilgisi alınamadı'); });
  }
  q('.cc-dests').addEventListener('click', function (e) {
    var b = e.target.closest('[data-d]'); if (!b) return;
    sel.dest = b.dataset.d; renderChips(); load('');
  });
  q('.cc-fmts').addEventListener('click', function (e) {
    var b = e.target.closest('[data-f]'); if (!b) return;
    sel.format = b.dataset.f; renderChips();
  });
  q('.cc-list').addEventListener('click', function (e) {
    var r = e.target.closest('.cc-dir'); if (r) load((sel.path ? sel.path + '/' : '') + r.dataset.n);
  });
  q('.cc-up').addEventListener('click', function () { load(sel.path.split('/').slice(0, -1).join('/')); });
  q('.cc-new').addEventListener('click', function () {
    var m = q('.cc-mk'); m.classList.toggle('on');
    if (m.classList.contains('on')) { q('.cc-mkname').value = ''; setTimeout(function () { q('.cc-mkname').focus(); }, 50); }
  });
  function mkdir() {
    var name = q('.cc-mkname').value.trim(); if (!name) return;
    fetch('/api/files/mkdir', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ root: apiRoot(), path: apiPath(sel.path), name: name }) })
      .then(function (r) { return r.json().then(function (x) { if (!r.ok) throw new Error(x.error || x.detail || 'Hata'); return x; }); })
      .then(function () { q('.cc-mk').classList.remove('on'); load((sel.path ? sel.path + '/' : '') + name); })     // yeni klasörün içine gir
      .catch(function (err) { q('.cc-err').textContent = err.message; });
  }
  q('.cc-mkgo').addEventListener('click', mkdir);
  q('.cc-mkname').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); mkdir(); } });
  q('.cc-cancel').addEventListener('click', close);
  el.addEventListener('pointerdown', function (e) { if (e.target === el) close(); });
  q('.cc-go').addEventListener('click', function () {
    if (!track || !sel.dest) return;
    var names = {}; names[track.n] = q('.cc-name').value.trim();
    q('.cc-go').disabled = true;
    fetch('/api/disc/start', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dest: sel.dest, format: sel.format, tracks: [track.n], path: sel.path, flat: true, names: names }) })
      .then(function (r) { return r.json().then(function (x) { if (!r.ok || x.error) throw new Error(x.error || x.detail || 'Hata'); return x; }); })
      .then(function () { remember(); mine = true; close(); })
      .catch(function (err) { q('.cc-err').textContent = err.message; q('.cc-go').disabled = false; });
  });

  // ilerleme: yalnız buradan başlatılan kopya için
  var hideT = 0;
  if (window.Live) Live.on('disc_job', function (j) {
    if (!mine || !j) return;
    clearTimeout(hideT);
    var t = prog.querySelector('.cp-t'), bar = prog.querySelector('i');
    prog.classList.add('on');
    if (j.running) {
      t.textContent = tr('Kopyalanıyor') + ' · ' + (j.current || '') ;
      bar.style.width = (j.percent || 0) + '%';
      return;
    }
    mine = false;
    var where = (j.dest || '') + (j.folder ? ' / ' + j.folder : '');
    var bad = j.phase === 'error' || (j.log || []).some(function (x) { return !x.ok; });
    t.textContent = j.phase === 'cancelled' ? tr('Kopyalama iptal edildi') : bad ? '⚠ ' + (j.error || tr('Kopyalanamadı')) : tr('Kopyalandı') + ' → ' + where;
    bar.style.width = '100%';
    hideT = setTimeout(function () { prog.classList.remove('on'); }, 6000);
  });
  prog.addEventListener('click', function () { prog.classList.remove('on'); });
  window.CdCopy = { open: open };
})();
