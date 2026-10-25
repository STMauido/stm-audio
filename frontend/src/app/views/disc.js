  // CD / DVD Kopyala (backend/disc.py): sürücü durumu, diskin türü (ses CD'si / veri diski), hedef ve biçim seçimi,
  // kopyalarken dönen CD + çevresinde ilerleme halkası, işlem kaydı, Duraklat / Devam / İptal, bitince özet.
  // Canlı: Live 'disc' (disk bilgisi), 'disc_job' (iş durumu). Sürücü yokken Demo düğmeleri akışı dosya yazmadan gösterir.
  const panel = $('panel'), wrap = $('discWrap'), ringFg = $('ringFg'), hSub = $('hSub');
  const RING_C = 2 * Math.PI * 330;
  ringFg.style.strokeDasharray = RING_C;
  ringFg.style.strokeDashoffset = RING_C;

  let info = null, job = null, sel = { dest: null, format: 'flac', folder: '', path: '' }, cancelArmed = false, folderTouched = false;

  function esc(t) { const e = document.createElement('div'); e.textContent = t == null ? '' : t; return e.innerHTML; }
  function size(b) {
    if (b == null) return '—';
    if (b < 1048576) return Math.max(1, Math.round(b / 1024)) + ' KB';
    if (b < 1073741824) return (b / 1048576).toFixed(b < 10485760 ? 1 : 0).replace('.', ',') + ' MB';
    return (b / 1073741824).toFixed(1).replace('.', ',') + ' GB';
  }
  function dur(s) {
    if (s == null || !isFinite(s)) return '—';
    s = Math.round(s);
    const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), ss = s % 60;
    return h ? T('{h} sa {m} dk', { h, m }) : m ? T('{m} dk {s} sn', { m, s: ss }) : T('{s} sn', { s: ss });
  }
  function api(path, body) {
    return fetch('/api/disc/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })
      .then(r => r.json().then(d => { if (!r.ok) throw new Error(d.error || 'Hata'); return d; }));
  }
  function toast(m) { if (window.showToast) window.showToast(m); }

  // ses CD'sinde tahmini boyut: FLAC ~ %55, MP3 320 ~ 40 KB/sn, V0 ~ 31 KB/sn
  const RATE = { flac: 97000, 'mp3-320': 40000, 'mp3-v0': 31000 };
  const FMT_NOTE = { flac: 'CD kalitesi', 'mp3-320': 'Yüksek kalite', 'mp3-v0': 'En küçük' };

  // ---------------------------------------------------------------- çizim
  function render() {
    const d = info && info.disc, running = job && job.running, finished = job && !job.running;
    wrap.classList.toggle('nodrive', !info || !info.drive);
    wrap.classList.toggle('empty', !!(info && info.drive && !d));
    wrap.classList.toggle('spin', !!(running && !job.paused));
    wrap.classList.toggle('done', !!(finished && job.phase === 'done'));
    const pct = job ? (job.phase === 'done' ? 100 : job.percent || 0) : 0;
    ringFg.style.strokeDashoffset = RING_C * (1 - pct / 100);
    $('demoAudio').classList.toggle('on', !!(info && info.demo && d && d.kind === 'audio'));
    $('demoData').classList.toggle('on', !!(info && info.demo && d && d.kind === 'data'));
    // demo düğmeleri son kullanıcıya gösterilmez (geliştirme: ?dev=1; demo açıksa kapatabilmek için görünür kalır)
    const showDemo = (info && info.demo) || /[?&]dev=1\b/.test(location.search);       // demo yalnız geliştirmede (?dev=1)
    $('demoAudio').style.display = $('demoData').style.display = showDemo ? '' : 'none';
    if (running) return renderJob();
    if (finished) return renderResult();
    if (!info) { panel.innerHTML = ''; return; }
    if (!info.drive) return renderEmpty(T('CD / DVD sürücüsü bağlı değil'),
      T('Bir CD ya da DVD sürücüsü takınca burada görünecek; müzik CD\'lerini ve MP3 disklerini kopyalayabilirsin.'));
    if (!d) return renderEmpty(T('Sürücüde disk yok'), T('Bir müzik CD\'si ya da MP3 dosyaları olan bir CD / DVD tak.'));
    if (d.kind === 'blank') return renderEmpty(T('Boş disk'), T('Bu diskte kopyalanacak bir şey yok.'));
    renderReady(d);
  }

  function renderEmpty(t, desc) {
    hSub.textContent = T('Diskteki müzikleri SSD\'ye, USB\'ye ya da dahili hafızaya kopyala');
    panel.innerHTML = '<div class="card empty-state"><div class="t">' + esc(t) + '</div><div class="d">' + esc(desc) + '</div></div>';
  }

  function renderReady(d) {
    const audio = d.kind === 'audio';
    hSub.textContent = audio ? T('Ses CD\'si takılı') : T('Veri diski takılı');
    const dests = info.destinations || [];
    if (!sel.dest || !dests.some(x => x.id === sel.dest && !x.bad)) { const ok = dests.find(x => !x.bad); sel.dest = ok ? ok.id : null; sel.path = ''; }
    if (!folderTouched) sel.folder = audio && d.artist && d.album ? d.artist + ' - ' + d.album : (d.label || '');
    const need = audio ? (d.duration || 0) * RATE[sel.format] : d.size || 0;
    const dest = dests.find(x => x.id === sel.dest);
    const noRoom = dest && dest.free != null && need > dest.free;
    const missing = audio && !d.demo && info.tools
      ? ['cdparanoia', sel.format === 'flac' ? 'flac' : 'lame'].filter(k => !info.tools[k]) : [];
    const stats = audio
      ? '<span><b>' + d.tracks.length + '</b> ' + esc(T('parça')) + '</span><span><b>' + esc(dur(d.duration)) + '</b></span>' +
        (d.year ? '<span>' + esc(d.year) + '</span>' : '')
      : '<span><b>' + d.files + '</b> ' + esc(T('dosya')) + '</span><span><b>' + d.audio + '</b> ' + esc(T('müzik')) + '</span>' +
        (d.video ? '<span><b>' + d.video + '</b> ' + esc(T('video')) + '</span>' : '') + '<span><b>' + esc(size(d.size)) + '</b></span>';
    panel.innerHTML =
      '<div class="card" style="gap:8px">' +
        '<div style="display:flex;align-items:center;gap:16px"><span class="pill' + (audio ? '' : ' data') + '">' +
          esc(audio ? T('Ses CD\'si') : T('Veri diski')) + (d.demo ? ' · Demo' : '') + '</span><div class="stats">' + stats + '</div></div>' +
        '<div class="disc-title no-i18n">' + esc(audio ? (d.album || T('Bilinmeyen albüm')) : d.label) + '</div>' +
        (audio ? '<div class="disc-sub no-i18n" style="margin-top:-4px">' + esc(d.artist || T('Albüm bilgisi bulunamadı')) + '</div>' : '') +
      '</div>' +
      '<div class="card" style="flex:1;gap:10px">' +
        '<span class="row-label">' + esc(T('Hedef')) + '</span>' +
        '<div class="chips" id="dDest">' + dests.map(x => '<button class="chip' + (x.id === sel.dest ? ' on' : '') + '" data-id="' + esc(x.id) + '"' + (x.bad ? ' disabled style="opacity:.5"' : '') + '>' +
          '<span class="no-i18n">' + esc(x.kind === 'internal' ? T('Dahili Hafıza') : x.name) + '</span><small>' +
          esc(x.bad ? T('Disk hatası') : (x.kind === 'ssd' ? 'SSD · ' : x.kind === 'usb' ? 'USB · ' : '') + T('{a} boş', { a: size(x.free) })) + '</small></button>').join('') + '</div>' +
        (audio ? '<span class="row-label">' + esc(T('Biçim')) + '</span><div class="chips fmt" id="dFmt">' + info.formats.map(f =>
          '<button class="chip' + (f.id === sel.format ? ' on' : '') + '" data-id="' + f.id + '"><span>' + esc(T(f.label)) + '</span><small>' +
          esc(T(FMT_NOTE[f.id])) + ' · ≈ ' + esc(size((d.duration || 0) * RATE[f.id])) + '</small></button>').join('') + '</div>' : '') +
        '<span class="row-label">' + esc(T('Konum ve klasör adı')) + '</span>' +
        '<div class="loc-row"><button class="loc-btn" id="dLoc">' + LOC_IC + '<span class="no-i18n">' +
          esc(locText(dest)) + '</span></button>' +
        '<input class="name-input" id="dFolder" maxlength="80" autocomplete="off"></div>' +
        (missing.length ? '<div class="warn-box">' + esc(T('Ses CD\'si kopyalamak için gereken araçlar kurulu değil. Terminalde bir kez çalıştır:')) +
          ' <code>' + esc(info.apt) + '</code></div>' : '') +
        (noRoom ? '<div class="warn-box">' + esc(T('Hedefte yeterli boş yer yok (gereken ≈ {a})', { a: size(need) })) + '</div>' : '') +
        '<div class="actions">' +
          '<button class="btn" id="dEject">' + esc(T('Çıkar')) + '</button>' +
          '<button class="btn primary" id="dStart"' + (missing.length || noRoom || !sel.dest ? ' disabled' : '') + '>' +
            esc(audio ? T('Kopyalamayı Başlat') : T('Dosyaları Kopyala')) + '</button>' +
        '</div>' +
      '</div>';
    const fi = $('dFolder');
    fi.value = sel.folder;
    fi.addEventListener('input', () => { sel.folder = fi.value; folderTouched = true; });
  }

  function renderJob() {
    const j = job, audio = j.kind === 'audio';
    hSub.textContent = j.paused ? T('Duraklatıldı') : audio ? T('Ses CD\'si kopyalanıyor') : T('Dosyalar kopyalanıyor');
    const phase = j.paused ? T('Duraklatıldı') : j.phase === 'prepare' ? T('Hazırlanıyor…') : j.phase === 'encode' ? T('Kodlanıyor ({a})', { a: j.format === 'flac' ? 'FLAC' : 'MP3' })
      : audio ? T('Diskten okunuyor') : T('Kopyalanıyor');
    const log = j.log.slice().reverse().map(x => '<div class="log-row' + (x.ok ? '' : ' bad') + '"><span class="ic">' + (x.ok ? '✓' : '!') + '</span>' +
      '<span class="nm no-i18n">' + esc(x.name) + '</span><span class="sz">' + esc(x.ok ? size(x.size) : T(x.error || 'Okunamadı')) + '</span></div>').join('');
    const html =
      '<div class="card">' +
        '<div style="display:flex;align-items:flex-end;justify-content:space-between;gap:20px">' +
          '<div class="big-pct">' + Math.floor(j.percent || 0) + '<small>%</small></div>' +
          '<div style="text-align:right"><div class="phase">' + esc(phase) + '</div>' +
          '<div class="stats" style="justify-content:flex-end;margin-top:6px"><span><b>' + j.done_items + '</b> / ' + j.total_items + '</span>' +
          (j.speed && !j.paused ? '<span><b>' + esc(size(j.speed)) + '</b>/' + esc(T('sn')) + '</span>' : '') +
          (j.read_speed && j.phase === 'rip' && !j.paused ? '<span>' + esc(T('okuma hızı {n}x', { n: j.read_speed })) + '</span>' : '') +
          (j.eta != null && !j.paused ? '<span>' + esc(T('kalan {a}', { a: dur(j.eta) })) + '</span>' : '') + '</div></div>' +
        '</div>' +
        '<div class="bar"><i style="width:' + (j.percent || 0) + '%"></i></div>' +
        '<div class="current no-i18n">' + esc(j.current || '') + '</div>' +
      '</div>' +
      '<div class="card" style="flex:1">' +
        '<span class="row-label">' + esc(T('Tamamlananlar')) + ' · <span class="no-i18n">' + esc(j.dest + ' / ' + j.folder) + '</span></span>' +
        '<div class="log" id="dLog">' + (log || '<div class="current">' + esc(T('İlk dosya hazırlanıyor…')) + '</div>') + '</div>' +
        '<div class="actions">' +
          '<button class="btn danger" id="dCancel">' + esc(cancelArmed ? T('Emin misin? İptal et') : T('İptal')) + '</button>' +
          '<button class="btn primary" id="dPause">' + esc(j.paused ? '▶ ' + T('Devam Et') : '❚❚ ' + T('Duraklat')) + '</button>' +
        '</div>' +
      '</div>';
    // kayıt kaydırılmışsa (eskilere bakılıyorsa) konumu koru
    const old = $('dLog'), keep = old ? old.scrollTop : 0;
    panel.innerHTML = html;
    if (keep) $('dLog').scrollTop = keep;
  }

  function renderResult() {
    const j = job, bad = j.log.filter(x => !x.ok).length, ok = j.log.length - bad;
    const took = (j.finished || Date.now() / 1000) - j.started - (j.paused_total || 0);
    const title = j.phase === 'done' ? (bad ? T('Tamamlandı, {n} dosya okunamadı', { n: bad }) : T('Kopyalama tamamlandı'))
      : j.phase === 'cancelled' ? T('İptal edildi') : T('Kopyalama başarısız');
    const cls = j.phase === 'done' ? (bad ? 'cancel' : 'ok') : j.phase === 'cancelled' ? 'cancel' : 'bad';
    hSub.textContent = title;
    const total = j.log.reduce((a, x) => a + (x.size || 0), 0);
    panel.innerHTML =
      '<div class="card">' +
        '<div class="result-title ' + cls + '">' + esc(title) + '</div>' +
        '<div class="stats"><span><b>' + ok + '</b> ' + esc(T('dosya')) + '</span><span><b>' + esc(size(total)) + '</b></span>' +
        '<span>' + esc(dur(took)) + '</span><span class="no-i18n">' + esc(j.dest + ' / ' + j.folder) + '</span></div>' +
        (j.error ? '<div class="warn-box">' + esc(T(j.error)) + '</div>' : '') +
        (j.demo ? '<div class="current">' + esc(T('Demo: diske dosya yazılmadı.')) + '</div>' : '') +
      '</div>' +
      '<div class="card" style="flex:1">' +
        '<div class="log">' + j.log.map(x => '<div class="log-row' + (x.ok ? '' : ' bad') + '"><span class="ic">' + (x.ok ? '✓' : '!') + '</span>' +
          '<span class="nm no-i18n">' + esc(x.name) + '</span><span class="sz">' + esc(x.ok ? size(x.size) : T(x.error || 'Okunamadı')) + '</span></div>').join('') + '</div>' +
        '<div class="actions">' +
          '<button class="btn" id="dEject">' + esc(T('Diski Çıkar')) + '</button>' +
          '<button class="btn" id="dAgain">' + esc(T('Yeni Kopyalama')) + '</button>' +
          (j.phase === 'done' && !j.demo ? '<button class="btn primary" id="dOpen">' + esc(T('Müzik Çalar\'da Aç')) + '</button>' : '') +
        '</div>' +
      '</div>';
  }

  // ---------------------------------------------------------------- konum seçici
  // Hedef diskin içinde klasör seçilir (gerekirse yeni klasör açılır); kopya seçilen klasörün içine "Klasör adı" ile yazılır.
  // Dahili Hafıza'da kök ~/Music: tarama/oluşturma API'lerinde bu "internal" kökünün "Music" alt yolu.
  const LOC_IC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
  function destName(x) { return !x ? '' : x.kind === 'internal' ? T('Dahili Hafıza') : x.name; }
  function locText(x) { return destName(x) + (sel.path ? ' / ' + sel.path.split('/').join(' / ') : ''); }
  function apiRoot() { return sel.dest === 'internal' ? 'internal' : sel.dest; }
  function apiPath(p) { return sel.dest === 'internal' ? 'Music' + (p ? '/' + p : '') : p; }
  const Picker = (() => {
    const host = panel.closest('.screen') || __VIEW;
    const el = document.createElement('div');
    el.id = 'locPick';
    el.innerHTML =
      '<div class="lp-card">' +
        '<div class="lp-head"><button class="lp-btn lp-up">' + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M15 18l-6-6 6-6"/></svg></button>' +
          '<div class="lp-title"><div class="lp-t"></div><div class="lp-crumbs no-i18n"></div></div>' +
          '<button class="lp-tool lp-new">' + LOC_IC + '<span>' + esc(T('Yeni klasör')) + '</span></button></div>' +
        '<div class="lp-name"><input class="name-input" maxlength="80" autocomplete="off"><button class="btn primary lp-mk">' + esc(T('Oluştur')) + '</button></div>' +
        '<div class="lp-list"></div>' +
        '<div class="lp-foot"><button class="btn lp-cancel">' + esc(T('İptal')) + '</button><button class="btn primary lp-ok">' + esc(T('Bu klasörü seç')) + '</button></div>' +
      '</div>';
    host.appendChild(el);
    const q = c => el.querySelector(c);
    let path = '', seq = 0;
    function load(p) {
      path = p;
      const dest = (info.destinations || []).find(x => x.id === sel.dest);
      q('.lp-t').textContent = path ? path.split('/').pop() : destName(dest);
      q('.lp-crumbs').textContent = destName(dest) + (path ? ' / ' + path.split('/').join(' / ') : '');
      q('.lp-up').disabled = !path;
      const my = ++seq;
      q('.lp-list').innerHTML = '';
      fetch('/api/storage/browse?root=' + encodeURIComponent(apiRoot()) + '&path=' + encodeURIComponent(apiPath(path)))
        .then(r => r.json().then(d => { if (!r.ok) throw new Error(d.error || 'Hata'); return d; }))
        .then(d => {
          if (my !== seq) return;
          const dirs = d.entries.filter(e => e.type === 'dir');
          q('.lp-list').innerHTML = dirs.length ? dirs.map(e => '<div class="lp-row" data-name="' + esc(e.name) + '">' + LOC_IC +
            '<span class="no-i18n">' + esc(e.name) + '</span><small>' + (e.count ? esc(T('{n} öğe', { n: e.count })) : esc(T('Boş'))) + '</small></div>').join('')
            : '<div class="lp-empty">' + esc(T('Alt klasör yok — kopya bu klasöre yazılır')) + '</div>';
        })
        .catch(err => { if (my === seq) q('.lp-list').innerHTML = '<div class="lp-empty">⚠ ' + esc(err.message) + '</div>'; });
    }
    function showName(on) {
      q('.lp-name').classList.toggle('on', on);
      const i = q('.lp-name input');
      if (on) { i.value = ''; setTimeout(() => i.focus(), 50); } else { i.blur(); if (window.OSK) OSK.close(); }
    }
    function mk() {
      const name = q('.lp-name input').value.trim();
      if (!name) return;
      fetch('/api/files/mkdir', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ root: apiRoot(), path: apiPath(path), name }) })
        .then(r => r.json().then(d => { if (!r.ok) throw new Error(d.error || d.detail || 'Hata'); return d; }))
        .then(() => { showName(false); load((path ? path + '/' : '') + name); })   // yeni klasörün içine gir
        .catch(err => toast(err.message));
    }
    function close() { showName(false); el.classList.remove('open'); seq++; }
    q('.lp-up').addEventListener('click', () => load(path.split('/').slice(0, -1).join('/')));
    q('.lp-new').addEventListener('click', () => showName(!q('.lp-name').classList.contains('on')));
    q('.lp-mk').addEventListener('click', mk);
    q('.lp-name input').addEventListener('keydown', e => { if (e.key === 'Enter') mk(); });
    q('.lp-cancel').addEventListener('click', close);
    q('.lp-ok').addEventListener('click', () => { sel.path = path; close(); render(); });
    q('.lp-list').addEventListener('click', e => {
      const r = e.target.closest('.lp-row');
      if (r) load((path ? path + '/' : '') + r.dataset.name);
    });
    el.addEventListener('click', e => { if (e.target === el) close(); });
    return { open() { if (!info || !sel.dest) return; el.classList.add('open'); showName(false); load(sel.path); }, close,
             isOpen: () => el.classList.contains('open') };
  })();
  (() => {
    const st = document.createElement('style');
    st.textContent =
      '.loc-row { display: flex; gap: 12px; }' +
      '.loc-row .name-input { flex: 1; min-width: 0; }' +
      '.loc-btn { flex: none; max-width: 52%; height: 58px; display: flex; align-items: center; gap: 10px; padding: 0 16px; border-radius: 14px;' +
      '  border: 1px solid rgba(var(--accent-rgb),.45); background: rgba(var(--accent-rgb),.1); color: #F5F4F1; font: 500 17px "IBM Plex Sans", sans-serif; cursor: pointer; }' +
      '.loc-btn svg { width: 24px; height: 24px; flex: none; color: var(--accent); }' +
      '.loc-btn span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
      '#locPick { position: absolute; inset: 0; z-index: 60; display: none; align-items: flex-start; justify-content: center; padding-top: 24px; background: rgba(0,0,0,.66); }' +
      '#locPick.open { display: flex; }' +
      '#locPick .lp-card { width: 900px; height: 660px; display: flex; flex-direction: column; gap: 12px; padding: 22px 24px; border-radius: 24px;' +
      '  background: #141418; border: 1px solid rgba(255,255,255,.12); box-shadow: 0 30px 80px rgba(0,0,0,.6); }' +
      '#locPick .lp-head { display: flex; align-items: center; gap: 14px; }' +
      '#locPick .lp-btn { width: 56px; height: 56px; flex: none; border-radius: 14px; border: 1px solid rgba(255,255,255,.14); background: rgba(255,255,255,.06); color: inherit; display: grid; place-items: center; }' +
      '#locPick .lp-btn:disabled { opacity: .3; } #locPick .lp-btn svg { width: 26px; height: 26px; }' +
      '#locPick .lp-title { flex: 1; min-width: 0; } #locPick .lp-t { font: 600 24px "Space Grotesk", sans-serif; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
      '#locPick .lp-crumbs { font-size: 15px; color: #8C8C93; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
      '#locPick .lp-tool { height: 56px; flex: none; padding: 0 18px; border-radius: 14px; border: 1px solid rgba(255,255,255,.14); background: rgba(255,255,255,.06);' +
      '  color: inherit; display: flex; align-items: center; gap: 10px; font-size: 17px; }' +
      '#locPick .lp-tool svg { width: 22px; height: 22px; }' +
      '#locPick .lp-name { display: none; gap: 12px; } #locPick .lp-name.on { display: flex; } #locPick .lp-name input { flex: 1; }' +
      '#locPick .lp-list { flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; }' +
      '#locPick .lp-row { flex: none; height: 64px; display: flex; align-items: center; gap: 14px; padding: 0 18px; border-radius: 14px;' +
      '  background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.08); font-size: 19px; cursor: pointer; }' +
      '#locPick .lp-row svg { width: 26px; height: 26px; color: var(--accent); flex: none; }' +
      '#locPick .lp-row span { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
      '#locPick .lp-row small { color: #8C8C93; font-size: 15px; }' +
      '#locPick .lp-empty { text-align: center; color: #8C8C93; font-size: 17px; padding: 50px 0; }' +
      '#locPick .lp-foot { display: flex; justify-content: flex-end; gap: 12px; }';
    (panel.closest('.screen') || __VIEW).appendChild(st);
  })();

  // ---------------------------------------------------------------- dokunuşlar
  panel.addEventListener('click', e => {
    const chip = e.target.closest('.chip');
    if (chip && chip.closest('#dDest')) { if (sel.dest !== chip.dataset.id) sel.path = ''; sel.dest = chip.dataset.id; render(); return; }
    if (chip && chip.closest('#dFmt')) { sel.format = chip.dataset.id; render(); return; }
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'dLoc') { Picker.open(); return; }
    if (b.id === 'dStart') {
      b.disabled = true;
      api('start', { dest: sel.dest, folder: (sel.folder || '').trim() || null, format: sel.format, path: sel.path })
        // iş anında bittiyse (ör. hedefe yazılamadı) canlı olay yanıttan önce gelir: eski "çalışıyor" yanıtıyla ezme
        .then(j => { if (!(job && job.started === j.started && !job.running)) job = j; cancelArmed = false; render(); }).catch(err => { toast(err.message); b.disabled = false; });
    } else if (b.id === 'dPause') {
      api(job.paused ? 'resume' : 'pause').then(j => { job = j; render(); }).catch(err => toast(err.message));
    } else if (b.id === 'dCancel') {
      if (!cancelArmed) { cancelArmed = true; render(); setTimeout(() => { cancelArmed = false; if (job && job.running) render(); }, 4000); return; }
      cancelArmed = false;
      api('cancel').catch(err => toast(err.message));
    } else if (b.id === 'dEject') {
      api('eject').then(d => { job = null; folderTouched = false; setInfo(d); }).catch(err => toast(err.message));
    } else if (b.id === 'dAgain') {
      api('clear').then(d => { job = null; folderTouched = false; setInfo(d); }).catch(err => toast(err.message));
    } else if (b.id === 'dOpen') {
      showView('music');
    }
  });
  $('demoAudio').addEventListener('click', () => api('demo', { kind: info && info.demo && info.disc && info.disc.kind === 'audio' ? null : 'audio' })
    .then(d => { folderTouched = false; setInfo(d); }).catch(err => toast(err.message)));
  $('demoData').addEventListener('click', () => api('demo', { kind: info && info.demo && info.disc && info.disc.kind === 'data' ? null : 'data' })
    .then(d => { folderTouched = false; setInfo(d); }).catch(err => toast(err.message)));
  $('backBtn').addEventListener('click', () => showView('storage'));
  $('homeBtn').addEventListener('click', () => showView('home'));

  // ---------------------------------------------------------------- veri
  function setInfo(d) { info = d; if (d && 'job' in d) job = d.job; render(); }
  function load() { fetch('/api/disc').then(r => r.json()).then(setInfo).catch(() => {}); }
  Live.on('disc', setInfo);
  Live.on('disc_job', j => { job = j; if (__VIEW.classList.contains('active')) render(); });
  Live.on('storage', () => { if (!job || !job.running) load(); });          // hedef listesi (takılan USB / SSD)
  window.__viewShowCallbacks.disc = load;
  // disk takılınca haber ver
  let ready = false;                    // Live.on son olayı hemen tekrar çağırır: açılışta bildirim çıkmasın
  Live.on('disc_inserted', () => { if (ready) load(); });          // ekranda animasyonlu kart: app/disc-anim.js
  window.DiscPage = { open() { load(); showView('disc'); } };
  load();
  ready = true;
