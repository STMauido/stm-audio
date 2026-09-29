  // Müzik çalar (MP3/FLAC…): klasör seçimi, şimdi çalıyor, kuyruk (Sıradakiler), favoriler (/api/music/*).
  // Kütüphane: dahili hafıza + takılan USB/SD/SSD (backend storage.py). Canlı durum: Live 'music'.
  const screenEl = __VIEW.querySelector('.screen');
  const artEl = __VIEW.querySelector('.art');
  const ambient = __VIEW.querySelector('.bg-ambient');
  const titleEl = __VIEW.querySelector('.info .title');
  const albumEl = __VIEW.querySelector('.info .album');
  const artistEl = __VIEW.querySelector('.info .artist');
  const eyebrowEl = __VIEW.querySelector('.info .eyebrow');
  const fmtRow = __VIEW.querySelector('.info .fmt-row');
  const pcmEl = __VIEW.querySelector('.progress-top span');
  const fill = $('progressFill');
  const track = $('progressTrack');
  const timeElapsed = $('timeElapsed');
  const timeTotal = $('timeTotal');
  const playBtn = $('playBtn');
  const playIcon = $('playIcon');
  const repeatBtn = $('repeatBtn');
  const shuffleBtn = $('waveBtn');          // tasarımdaki dalga formu düğmesi: karışık çalma
  const favBtn = $('favBtn');
  const folderNameEl = $('folderName');
  const folderCountEl = $('folderCount');
  const queuePanel = $('queuePanel');
  const queueList = $('queueList');
  const queueEmpty = $('queueEmpty');
  const queueCountEl = $('queueCount');
  const searchWrap = $('queueSearch');
  const searchInput = $('queueSearchInput');
  const folderModal = $('folderModal');
  const folderListEl = $('folderList');

  const PAUSE = '<path d="M8 5h4v14H8zM13 5h4v14h-4z"/>';
  const PLAY = '<path d="M7 5l13 7-13 7z"/>';
  const FOLDER_ICON = '<svg class="fr-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/></svg>';
  const HEART = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z"/></svg>';

  // kapak varsa tasarımdaki yer tutucu çizim gizlenir; uzun başlık tek satırda kayar (Marquee)
  const style = document.createElement('style');
  style.textContent =
    '#view-music .art.has-cover .window, #view-music .art.has-cover .figure { display: none; }' +
    '#view-music .info { min-width: 0; flex: 1; }' +
    '#view-music .info .title { white-space: nowrap; overflow: hidden; }' +
    '#view-music .info .album, #view-music .info .artist { white-space: nowrap; overflow: hidden; }' +
    '#view-music .queue-item .q-info { flex: 1; }' +
    '#view-music .queue-item .q-thumb { overflow: hidden; }' +
    '#view-music .queue-item .q-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }' +
    // yazılar büyük: süreler, bilgi etiketleri, klasör düğmesi, sıradakiler listesi
    '#view-music .time-row { font-size: 20px; color: var(--text-2); margin-top: 4px; }' +
    '#view-music .progress-top span { font-size: 16px !important; color: var(--text-3) !important; }' +
    '#view-music .track { height: 8px; }' +
    '#view-music .album { font-size: 24px; }' +
    '#view-music .artist { font-size: 20px; }' +
    '#view-music .eyebrow { font-size: 15px; }' +
    '#view-music .chip { font-size: 15px; padding: 8px 16px; }' +
    '#view-music .folder-select { padding-top: 10px; padding-bottom: 10px; }' +
    '#view-music .folder-select .fs-name { font-size: 17px; }' +
    '#view-music .folder-select .fs-count { font-size: 14px; color: var(--text-3); }' +
    '#view-music .queue-title { font-size: 26px; }' +
    '#view-music .tab-btn { font-size: 16px; }' +
    '#view-music .queue-search input { font-size: 17px; }' +
    '#view-music #queueCount { font-size: 16px !important; }' +
    '#view-music .queue-item { padding: 12px 8px; }' +
    '#view-music .queue-item .q-index { width: 30px; font-size: 16px; }' +
    '#view-music .queue-item .q-thumb { width: 56px; height: 56px; }' +
    '#view-music .queue-item .q-title { font-size: 19px; }' +
    '#view-music .queue-item .q-artist { font-size: 16px; }' +
    '#view-music .queue-item .q-dur { font-size: 18px; color: var(--text-2); }' +
    '#view-music .queue-empty { font-size: 18px; }' +
    '#view-music .q-fav-btn { width: 48px; height: 48px; }' +
    '#view-music .q-fav-btn svg { width: 24px; height: 24px; }' +
    // tekrar / karışık / favori: kapalıyken sönük gri, açıkken turuncu zemin + altında yazı
    '#view-music .toggle-btn { position: relative; width: 60px; height: 60px; border-radius: 16px; color: var(--text-3); }' +
    '#view-music .side-controls { gap: 44px; }' +
    '#view-music #queueBtn { position: relative; width: 60px; height: 60px; border-radius: 16px; }' +
    '#view-music .toggle-btn::after, #view-music #queueBtn::after { content: attr(data-label); position: absolute; top: 100%; left: 50%;' +
    '  transform: translateX(-50%); margin-top: 5px; white-space: nowrap; font: 500 16px "IBM Plex Sans", system-ui, sans-serif;' +
    '  color: var(--text-3); letter-spacing: .02em; }' +
    '#view-music .toggle-btn.active { color: var(--accent); background: color-mix(in srgb, var(--accent) 20%, transparent);' +
    '  box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--accent) 55%, transparent); }' +
    '#view-music .toggle-btn.active::after { color: var(--accent); font-weight: 600; }' +
    '#view-music #favBtn.active svg { fill: currentColor; }' +
    // klasör penceresi: dokunmatik için büyük
    '#view-music .modal-card { width: 720px; max-height: 620px; padding: 26px 28px; gap: 16px; }' +
    '#view-music .modal-title { font-size: 24px; }' +
    '#view-music .modal-close { width: 48px; height: 48px; border-radius: 12px; }' +
    '#view-music .modal-close svg { width: 24px; height: 24px; }' +
    '#view-music .folder-list { gap: 8px; }' +
    '#view-music .folder-source-label { font-size: 14px; padding: 12px 4px 6px; }' +
    '#view-music .folder-row { padding: 0 18px; min-height: 64px; gap: 16px; border-radius: 14px; }' +
    '#view-music .folder-row .fr-icon { width: 22px; height: 22px; }' +
    '#view-music .folder-row .fr-name { font-size: 19px; }' +
    '#view-music .folder-row .fr-count { font-size: 15px; }' +
    '#view-music .queue-item .q-title, #view-music .queue-item .q-artist { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }';
  document.head.appendChild(style);

  // karışık çalma simgesi
  shuffleBtn.innerHTML = '<svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 3h5v5"/><path d="M4 20L21 3"/><path d="M21 16v5h-5"/><path d="M15 15l6 6"/><path d="M4 4l5 5"/></svg>';
  shuffleBtn.setAttribute('aria-label', 'Karışık çal');
  shuffleBtn.title = 'Karışık çal';

  [[repeatBtn, 'Tekrar'], [shuffleBtn, 'Karışık'], [favBtn, 'Favori']].forEach(([b, label]) => {
    b.classList.add('toggle-btn');
    b.dataset.label = label;
  });
  $('queueBtn').dataset.label = 'Liste';

  let st = null;             // son müzik durumu
  let queue = [];            // kuyruk (şarkılar)
  let queueVersion = null;
  let currentTab = 'all';
  let folders = null;        // son klasör listesi

  function esc(t) { const e = document.createElement('div'); e.textContent = t == null ? '' : t; return e.innerHTML; }
  function fmt(s) {
    if (s == null || isNaN(s)) return '--:--';
    s = Math.max(0, Math.floor(s));
    return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  }
  function api(path, body, method) {
    return fetch('/api/music/' + path, {
      method: method || 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}),
    }).then(r => r.json().then(d => { if (!r.ok) throw new Error(d.error || d.detail || 'Hata'); return d; }));
  }
  function coverUrl(file) { return '/api/music/cover?file=' + encodeURIComponent(file); }

  // ---------------------------------------------------------------- şimdi çalıyor
  function position() {
    if (!st || st.elapsed == null) return null;
    let pos = st.elapsed;
    if (st.active && st.state === 'play') pos += (Date.now() / 1000 - st.at);
    return st.song && st.song.duration ? Math.min(pos, st.song.duration) : pos;
  }
  function tickProgress() {
    const pos = position();
    const dur = st && st.song && st.song.duration;
    fill.style.width = dur && pos != null ? (pos / dur * 100) + '%' : '0%';
    timeElapsed.textContent = fmt(pos);
    timeTotal.textContent = fmt(dur);
  }
  setInterval(() => { if (__VIEW.classList.contains('active')) tickProgress(); }, 500);

  let shownCover;
  function setCover(file) {
    if (shownCover === file) return;
    shownCover = file;
    const reset = () => {
      artEl.style.background = ''; artEl.classList.remove('has-cover');
      ambient.style.background = '';
    };
    if (!file) return reset();
    const url = coverUrl(file);
    const img = new Image();
    img.onload = () => {
      if (shownCover !== file) return;
      artEl.style.background = "#111 url('" + url.replace(/'/g, "\\'") + "') center/cover no-repeat";
      artEl.classList.add('has-cover');
      ambient.style.background = "url('" + url.replace(/'/g, "\\'") + "') center/cover no-repeat";
    };
    img.onerror = () => { if (shownCover === file) reset(); };
    img.src = url;
  }

  function render() {
    const song = st && st.song;
    const playing = !!(st && st.active && st.state === 'play');
    screenEl.classList.toggle('no-song', !song);
    if (!song) {
      eyebrowEl.textContent = 'Müzik';
      setTitle(folders && !folders.groups.length ? 'Müzik bulunamadı' : 'Klasör seçin');
      setLine(albumEl, folders && !folders.groups.length
        ? 'USB bellek takın ya da dahili hafızaya müzik ekleyin' : 'Çalmak için sağ üstteki klasör düğmesine dokunun');
      setLine(artistEl, '');
      fmtRow.innerHTML = '';
      pcmEl.textContent = '';
    } else {
      eyebrowEl.textContent = playing ? 'Şimdi Çalıyor' : st.active && st.state === 'pause' ? 'Duraklatıldı' : 'Kaldığı Yer';
      setTitle(song.title);
      setLine(albumEl, song.album || '');
      setLine(artistEl, song.artist || '');
      const chips = [];
      if (song.format) chips.push(song.format);
      if (st.channels) chips.push(st.channels === 2 ? 'STEREO' : st.channels === 1 ? 'MONO' : st.channels + ' CH');
      if (st.bitrate) chips.push(st.bitrate + ' kbps');
      if (st.bits && /^\d+$/.test(st.bits)) chips.push(st.bits + ' bit');
      fmtRow.innerHTML = chips.map(c => '<span class="chip">' + esc(c) + '</span>').join('');
      pcmEl.textContent = st.samplerate ? (song.format === 'DSF' || song.format === 'DFF' ? 'DSD' : 'PCM') + ' · ' +
        (st.samplerate / 1000).toLocaleString(window.I18N ? I18N.locale() : 'tr-TR', { maximumFractionDigits: 1 }) + ' kHz' : '';
    }
    playIcon.innerHTML = playing ? PAUSE : PLAY;
    playBtn.setAttribute('aria-label', playing ? 'Duraklat' : 'Oynat');
    repeatBtn.classList.toggle('active', !!(st && st.repeat));
    repeatBtn.dataset.label = st && st.repeat ? 'Tekrar açık' : 'Tekrar';
    shuffleBtn.dataset.label = st && st.random ? 'Karışık açık' : 'Karışık';
    repeatBtn.setAttribute('aria-pressed', String(!!(st && st.repeat)));
    shuffleBtn.classList.toggle('active', !!(st && st.random));
    shuffleBtn.setAttribute('aria-pressed', String(!!(st && st.random)));
    favBtn.classList.toggle('active', !!(st && st.favorite));
    favBtn.setAttribute('aria-pressed', String(!!(st && st.favorite)));
    folderNameEl.textContent = st && st.folder_name ? st.folder_name : 'Klasör seç';
    const n = st && st.active ? st.queue_length : null;
    folderCountEl.textContent = n != null && n ? n + ' şarkı' : folderCountFromList();
    setCover(song ? song.file : null);
    tickProgress();
    renderQueueState();
  }
  function setTitle(text) { setLine(titleEl, text); }
  // uzun yazı tek satırda kayar (Bluetooth sayfasındaki gibi); aynı yazıyı yeniden kurma
  function setLine(el, text) {
    if (el.__text === text) return;
    el.__text = text;
    if (window.Marquee) Marquee.set(el, text); else el.textContent = text;
  }
  function folderCountFromList() {
    if (!folders || !st || st.folder == null) return '';
    for (const g of folders.groups) for (const f of g.folders) if (f.path === st.folder) return f.count + ' şarkı';
    return '';
  }

  // ---------------------------------------------------------------- kontroller
  function run(p) { return p.then(s => { if (s && 'active' in s) { st = s; render(); } return s; }).catch(e => toast(e.message)); }
  playBtn.addEventListener('click', () => {
    if (!st || (!st.song && st.folder == null)) { openFolders(); return; }
    run(api('toggle'));
  });
  $('prevBtn').addEventListener('click', () => run(api('prev')));
  $('nextBtn').addEventListener('click', () => run(api('next')));
  repeatBtn.addEventListener('click', () => run(api('repeat', { on: !(st && st.repeat) })));
  shuffleBtn.addEventListener('click', () => run(api('random', { on: !(st && st.random) })));
  favBtn.addEventListener('click', () => {
    if (!st || !st.song) return;
    setFavorite(st.song.file, !st.favorite);
  });
  track.addEventListener('click', e => {
    const dur = st && st.active && st.song && st.song.duration;
    if (!dur) return;
    const r = track.getBoundingClientRect();
    const pct = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    st.elapsed = pct * dur; st.at = Date.now() / 1000;
    tickProgress();
    run(api('seek', { seconds: pct * dur }));
  });
  function setFavorite(file, on) {
    fetch('/api/music/favorite', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ file, on }) })
      .catch(() => {});
    queue.forEach(q => { if (q.file === file) q.favorite = on; });
    if (st && st.song && st.song.file === file) { st.favorite = on; render(); }
    renderQueue();
  }

  // kısa bilgi (hata vb.): başlığın altında birkaç saniye
  let toastTimer = null;
  function toast(msg) {
    setLine(albumEl, '⚠ ' + msg);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(render, 3500);
  }

  // ---------------------------------------------------------------- kuyruk
  function loadQueue() {
    return fetch('/api/music/queue').then(r => r.json()).then(q => {
      queue = q.items || [];
      queueVersion = q.version;
      renderQueue();
    }).catch(() => {});
  }
  function renderQueue() {
    const q = searchInput.value.trim().toLocaleLowerCase('tr');
    searchWrap.classList.toggle('has-value', q.length > 0);
    const cur = st && st.active && st.song ? st.song.pos : null;
    const html = [];
    let shown = 0;
    queue.forEach(s => {
      if (currentTab === 'favorites' && !s.favorite) return;
      if (q && !(s.title + ' ' + s.artist + ' ' + s.album).toLocaleLowerCase('tr').includes(q)) return;
      shown++;
      if (shown > 600) return;             // çok büyük klasörde listeyi sınırla (arama ile daralt)
      const playing = s.pos === cur;
      html.push('<div class="queue-item' + (playing ? ' playing' : '') + (s.favorite ? ' favorited' : '') + '" data-pos="' + s.pos + '">' +
        '<span class="q-index">' + (s.pos + 1) + '</span>' +
        '<div class="q-thumb"><img loading="lazy" alt="" src="/api/music/thumb?file=' + encodeURIComponent(s.file) + '" onerror="this.remove()"></div>' +
        '<div class="q-info"><span class="q-title">' + esc(s.title) + '</span><span class="q-artist">' + esc(s.artist || s.album) + '</span></div>' +
        (playing ? '<div class="eq-bars' + (st.state === 'play' ? '' : ' eq-paused') + '"><span></span><span></span><span></span><span></span><span></span></div>' : '') +
        '<span class="q-dur">' + fmt(s.duration) + '</span>' +
        '<button class="q-fav-btn' + (s.favorite ? ' favorited' : '') + '" aria-label="Favori" aria-pressed="' + !!s.favorite + '" data-file="' + esc(s.file) + '">' + HEART + '</button>' +
        '</div>');
    });
    queueList.querySelectorAll('.queue-item').forEach(el => el.remove());
    queueList.insertAdjacentHTML('afterbegin', html.join(''));
    queueEmpty.textContent = !queue.length ? 'Kuyruk boş — bir klasör seçin' : currentTab === 'favorites' ? 'Henüz favori yok' : 'Eşleşen şarkı yok';
    queueEmpty.style.display = shown ? 'none' : 'block';
    queueCountEl.textContent = (shown > 600 ? '600+ / ' : '') + (currentTab === 'all' && !q ? queue.length : shown) + ' şarkı';
  }
  function renderQueueState() {
    if (st && st.active && st.queue_version !== queueVersion) loadQueue();
    else if (st && !st.active && queue.length && queueVersion !== null) { queue = []; queueVersion = null; renderQueue(); }
    else renderQueue();
  }
  queueList.addEventListener('click', e => {
    const fav = e.target.closest('.q-fav-btn');
    if (fav) { e.stopPropagation(); setFavorite(fav.dataset.file, !fav.classList.contains('favorited')); return; }
    const item = e.target.closest('.queue-item');
    if (item) run(api('play', { pos: +item.dataset.pos }));
  });
  searchInput.addEventListener('input', renderQueue);
  $('queueClearBtn').addEventListener('click', () => { searchInput.value = ''; renderQueue(); });
  const tabAll = $('tabAll'), tabFav = $('tabFavorites');
  tabAll.addEventListener('click', () => { currentTab = 'all'; tabAll.classList.add('active'); tabFav.classList.remove('active'); renderQueue(); });
  tabFav.addEventListener('click', () => { currentTab = 'favorites'; tabFav.classList.add('active'); tabAll.classList.remove('active'); renderQueue(); });
  $('queueBtn').addEventListener('click', () => {
    if (!queue.length && st && !st.active && st.folder != null) { openFolders(); return; }
    queuePanel.classList.add('open');
  });
  $('hideQueueBtn').addEventListener('click', () => queuePanel.classList.remove('open'));

  // ---------------------------------------------------------------- klasörler
  function loadFolders() {
    return fetch('/api/music/folders').then(r => r.json()).then(f => { folders = f; renderFolders(); render(); return f; })
      .catch(() => {});
  }
  function renderFolders() {
    if (!folders) { folderListEl.innerHTML = '<div class="folder-source-label">Yükleniyor…</div>'; return; }
    const html = [];
    if (folders.updating) html.push('<div class="folder-source-label">Kütüphane taranıyor… (yeni takılan birim)</div>');
    folders.groups.forEach(g => {
      html.push('<div class="folder-source-label">' + esc(g.source) + '</div>');
      g.folders.forEach(f => {
        const active = st && st.folder === f.path;
        html.push('<div class="folder-row' + (active ? ' active' : '') + '" data-path="' + esc(f.path) + '">' + FOLDER_ICON +
          '<span class="fr-name">' + esc(f.name) + '</span><span class="fr-count">' + f.count + ' şarkı</span></div>');
      });
    });
    if (!folders.groups.length && !folders.updating) {
      html.push('<div class="folder-row disc-empty"><span class="fr-name">Müzik bulunamadı. USB bellek takın; ' +
        'takılıysa birkaç saniye içinde burada görünür.</span></div>');
    }
    folderListEl.innerHTML = html.join('');
  }
  folderListEl.addEventListener('click', e => {
    const row = e.target.closest('.folder-row[data-path]');
    if (!row) return;
    folderModal.classList.remove('open');
    run(api('folder', { path: row.dataset.path })).then(() => loadQueue());
  });
  function openFolders() {
    renderFolders();
    folderModal.classList.add('open');
    loadFolders();
  }
  $('folderSelectBtn').addEventListener('click', openFolders);
  $('folderModalClose').addEventListener('click', () => folderModal.classList.remove('open'));
  folderModal.addEventListener('click', e => { if (e.target === folderModal) folderModal.classList.remove('open'); });

  // ---------------------------------------------------------------- canlı
  Live.on('music', s => { st = s; render(); });
  Live.on('music_library', () => { loadFolders(); });
  Live.on('storage', () => { loadFolders(); });
  Live.on('music_favorites', f => {
    queue.forEach(q => { if (q.file === f.file) q.favorite = f.favorite; });
    renderQueue();
  });

  // sayfa açılınca: klasörleri ve kuyruğu tazele (çalmaya kendiliğinden başlamaz)
  new MutationObserver(() => {
    if (__VIEW.classList.contains('active')) {
      loadFolders();
      if (st && st.active) loadQueue();
      if (window.Marquee) setTimeout(() => [titleEl, albumEl, artistEl].forEach(el => Marquee.refresh(el)), 350);
    } else {
      queuePanel.classList.remove('open');
      folderModal.classList.remove('open');
    }
  }).observe(__VIEW, { attributes: true, attributeFilter: ['class'] });

  $('homeBtn').addEventListener('click', () => showView('home'));
