  // CD / DVD Kopyala (backend/disc.py): sürücü durumu, diskin türü (ses CD'si / veri diski), hedef ve biçim seçimi,
  // kopyalarken dönen CD + çevresinde ilerleme halkası, işlem kaydı, Duraklat / Devam / İptal, bitince özet.
  // Canlı: Live 'disc' (disk bilgisi), 'disc_job' (iş durumu). Sürücü yokken Demo düğmeleri akışı dosya yazmadan gösterir.
  const panel = $('panel'), wrap = $('discWrap'), ringFg = $('ringFg'), hSub = $('hSub');
  const RING_C = 2 * Math.PI * 330;
  ringFg.style.strokeDasharray = RING_C;
  ringFg.style.strokeDashoffset = RING_C;

  let info = null, job = null, sel = { dest: null, format: 'flac', folder: '' }, cancelArmed = false, folderTouched = false;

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
    // gerçek sürücü varsa demo düğmeleri gizlenir (demo açıksa kapatabilmek için görünür kalır)
    const showDemo = !info || !info.drive || info.demo;
    $('demoAudio').style.display = $('demoData').style.display = showDemo ? '' : 'none';
    if (running) return renderJob();
    if (finished) return renderResult();
    if (!info) { panel.innerHTML = ''; return; }
    if (!info.drive) return renderEmpty(T('DVD sürücüsü bağlı değil'),
      T('M.2 → SATA dönüştürücüyle DVD-RW sürücüsü takılınca burada görünecek. O zamana kadar sayfayı Demo düğmeleriyle deneyebilirsin.'));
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
    if (!sel.dest || !dests.some(x => x.id === sel.dest)) sel.dest = dests.length ? dests[0].id : null;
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
        '<div class="chips" id="dDest">' + dests.map(x => '<button class="chip' + (x.id === sel.dest ? ' on' : '') + '" data-id="' + esc(x.id) + '">' +
          '<span class="no-i18n">' + esc(x.kind === 'internal' ? T('Dahili Hafıza') : x.name) + '</span><small>' +
          esc((x.kind === 'ssd' ? 'M.2 SSD · ' : x.kind === 'usb' ? 'USB · ' : '') + T('{a} boş', { a: size(x.free) })) + '</small></button>').join('') + '</div>' +
        (audio ? '<span class="row-label">' + esc(T('Biçim')) + '</span><div class="chips fmt" id="dFmt">' + info.formats.map(f =>
          '<button class="chip' + (f.id === sel.format ? ' on' : '') + '" data-id="' + f.id + '"><span>' + esc(T(f.label)) + '</span><small>' +
          esc(T(FMT_NOTE[f.id])) + ' · ≈ ' + esc(size((d.duration || 0) * RATE[f.id])) + '</small></button>').join('') + '</div>' : '') +
        '<span class="row-label">' + esc(T('Klasör adı')) + '</span>' +
        '<input class="name-input" id="dFolder" maxlength="80" autocomplete="off">' +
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

  // ---------------------------------------------------------------- dokunuşlar
  panel.addEventListener('click', e => {
    const chip = e.target.closest('.chip');
    if (chip && chip.closest('#dDest')) { sel.dest = chip.dataset.id; render(); return; }
    if (chip && chip.closest('#dFmt')) { sel.format = chip.dataset.id; render(); return; }
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'dStart') {
      b.disabled = true;
      api('start', { dest: sel.dest, folder: (sel.folder || '').trim() || null, format: sel.format })
        .then(j => { job = j; cancelArmed = false; render(); }).catch(err => { toast(err.message); b.disabled = false; });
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
  Live.on('disc_inserted', () => { if (!ready) return; toast(T('CD / DVD takıldı · Depolama > CD / DVD Kopyala')); load(); });
  window.DiscPage = { open() { load(); showView('disc'); } };
  load();
  ready = true;
