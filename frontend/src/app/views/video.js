  // Video oynatıcı: dahili hafıza + USB / SD / SSD'deki videolar (/api/video/*), ekranda <video> ile oynar.
  // Kaldığı yerden devam eder; oynarken radyo/müzik/telefon susar (backend /api/video/start).
  const screenEl = $('screen');
  const frame = __VIEW.querySelector('.video-frame');
  const titleEl = __VIEW.querySelector('.video-title');
  const subEl = __VIEW.querySelector('.video-sub');
  const playBtn = $('playBtn');
  const playIcon = $('playIcon');
  const played = $('played');
  const buffered = __VIEW.querySelector('.scrub .buffered');
  const scrub = $('scrub');
  const timeElapsed = $('timeElapsed');
  const timeTotal = $('timeTotal');
  const queuePanel = $('queuePanel');
  const queueList = $('queueList');
  const queueEmpty = $('queueEmpty');
  const queueCount = $('queueCount');
  const searchInput = $('queueSearchInput');
  const searchWrap = $('queueSearch');
  const tabLocal = $('tabLocal'), tabDvd = $('tabDvd'), dvdEmpty = $('dvdEmpty');

  const PAUSE = '<path d="M8 5h4v14H8zM13 5h4v14h-4z"/>';
  const PLAY = '<path d="M7 5l13 7-13 7z"/>';

  // büyük yazılar (dokunmatik ekranda okunaklı)
  const style = document.createElement('style');
  style.textContent =
    '#view-video .video-frame video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; background: #000; }' +
    '#view-video .video-frame:not(.has-video) video { display: none; }' +
    // ortadaki oynat düğmesinin kabı tüm ekranı kaplar: dokunmayı sadece düğme alsın (alttaki kontroller çalışsın)
    '#view-video .screen.paused .center-play { pointer-events: none; }' +
    '#view-video .screen.paused .center-play button { pointer-events: auto; }' +
    '#view-video .video-frame.has-video .hill, #view-video .video-frame.has-video .grain { display: none; }' +
    '#view-video .video-title { font-size: 34px; }' +
    '#view-video .video-sub { font-size: 18px; }' +
    '#view-video .video-sub.warn { color: var(--accent); }' +
    '#view-video .scrub { height: 8px; }' +
    '#view-video .scrub-time-row { font-size: 20px; color: var(--text-2); margin-top: 4px; }' +
    '#view-video .icon-btn { width: 60px; height: 60px; }' +
    '#view-video .icon-btn svg { width: 30px; height: 30px; }' +
    '#view-video .play-mid { width: 68px; height: 68px; }' +
    '#view-video .play-mid svg { width: 34px; height: 34px; }' +
    '#view-video .queue-title { font-size: 26px; }' +
    '#view-video .queue-search input { font-size: 17px; }' +
    '#view-video #queueCount { font-size: 16px !important; }' +
    '#view-video .source-tab { font-size: 16px; }' +
    '#view-video .video-card .v-title { font-size: 18px; }' +
    '#view-video .video-card .v-sub { font-size: 15px; }' +
    '#view-video .video-card .thumb img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }' +
    '#view-video .video-card .thumb .dur { font-size: 14px; z-index: 1; }' +
    '#view-video .video-card .thumb .resume, #view-video .video-card .playing-badge { z-index: 1; }' +
    '#view-video .video-card .thumb .resume { height: 5px; }' +
    '#view-video .video-card .warn-badge { position: absolute; top: 8px; right: 8px; z-index: 1; padding: 3px 8px; border-radius: 6px;' +
    '  background: rgba(0,0,0,.7); color: var(--accent); font-size: 13px; }' +
    '#view-video .queue-empty { font-size: 18px; }';
  document.head.appendChild(style);

  const el = document.createElement('video');
  el.setAttribute('playsinline', '');
  el.preload = 'metadata';
  frame.appendChild(el);

  // ---------------------------------------------------------------- TV vekili ("Görüntü ve TV" > Kip: Yalnız video)
  // TV bağlı ve "Yalnız video" kipindeyken video TV'deki ayrı pencerede oynar (backend/tv_player.py, frontend/tv.html);
  // bu sayfa kumanda olur. Vekil <video>'nun buradaki kullanılan kısmını taklit eder: src, play(), pause(), currentTime,
  // duration, paused ve aynı olaylar (play, pause, timeupdate, loadedmetadata, ended, error) — düğmeler, sarma çubuğu,
  // ±10 sn, sonraki video ve kaldığı yer değişmeden çalışır.
  let disp = null;
  function tvMode() { return !!(disp && disp.tv && disp.tv.enabled && disp.settings && disp.settings.tv_mode === 'video'); }
  Live.on('display', d => { disp = d; });
  fetch('/api/display').then(r => r.json()).then(d => { disp = d; }).catch(() => {});
  function tvSend(cmd, extra) {
    return fetch('/api/tv/cmd', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ cmd: cmd }, extra || {})) })
      .then(r => r.json().then(d => { if (!r.ok) throw new Error(d.detail || d.error || 'TV'); return d; }));
  }
  const tvv = (function () {
    const t = new EventTarget();
    let src = '', dur = NaN, pos = 0, paused = true, ended = false, err = null, metaSent = false;
    const fire = (ev) => t.dispatchEvent(new Event(ev));
    Object.defineProperties(t, {
      src: { get: () => src, set: (v) => { src = v || ''; dur = NaN; pos = 0; paused = true; ended = false; err = null; metaSent = false;
        if (src) tvSend('load', { url: src, pos: 0 }).catch(e => { err = { message: e.message }; fire('error'); }); } },
      currentTime: { get: () => pos, set: (v) => { pos = Math.max(0, +v || 0); tvSend('seek', { pos: pos }).catch(() => {}); fire('timeupdate'); } },
      duration: { get: () => dur },
      paused: { get: () => paused },
      ended: { get: () => ended },
      error: { get: () => err },
      buffered: { get: () => ({ length: 0 }) },
    });
    t.play = () => { tvSend('play').catch(() => {}); return Promise.resolve(); };
    t.pause = () => { tvSend('pause').catch(() => {}); };
    t.load = () => {};
    t.removeAttribute = (a) => { if (a === 'src' && src) { src = ''; tvSend('stop').catch(() => {}); if (!paused) { paused = true; fire('pause'); } } };
    t.getAttribute = (a) => (a === 'src' ? (src || null) : null);
    Live.on('tv', s => {
      if (!src || !s) return;
      if (!s.active) {                                        // pencere kapandı (TV çıkarıldı, kip değişti...)
        if (s.closed || s.active === false) { const was = !paused; paused = true; if (was) fire('pause'); }
        return;
      }
      if (s.url && s.url !== src) return;                     // eski videonun durumu
      if (s.dur && isFinite(s.dur)) { dur = s.dur; if (!metaSent) { metaSent = true; fire('loadedmetadata'); } }
      if (typeof s.pos === 'number') { pos = s.pos; fire('timeupdate'); }
      if (typeof s.paused === 'boolean' && s.paused !== paused) { paused = s.paused; fire(paused ? 'pause' : 'play'); }
      if (s.ended && !ended) { ended = true; fire('ended'); }
      if (s.error && !err) { err = { code: s.error }; fire('error'); }
    });
    return t;
  })();
  let video = el;
  // olaylar iki oynatıcıya da bağlanır (hangisi kullanılıyorsa o tetikler)
  function on(ev, fn) { el.addEventListener(ev, fn); tvv.addEventListener(ev, fn); }
  // "TV'de oynatılıyor" göstergesi (video karesinin yerinde)
  const onTv = document.createElement('div');
  onTv.className = 'on-tv-badge';
  onTv.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="14" rx="2"/><path d="M7 21l5-3 5 3"/></svg><span></span>';
  frame.appendChild(onTv);
  const tvStyle = document.createElement('style');
  tvStyle.textContent =
    '#view-video .on-tv-badge { position: absolute; inset: 0; display: none; flex-direction: column; align-items: center; justify-content: center; gap: 14px;' +
    '  color: #9fd9e3; font: 500 22px "IBM Plex Sans", system-ui, sans-serif; background: radial-gradient(circle at 50% 45%, #10303a 0%, #06090c 70%); }' +
    '#view-video .on-tv-badge svg { width: 96px; height: 96px; }' +
    '#view-video .video-frame.on-tv .on-tv-badge { display: flex; }' +
    '#view-video .video-frame.on-tv video { visibility: hidden; }';
  document.head.appendChild(tvStyle);
  function useTarget() {
    const want = tvMode() ? tvv : el;
    if (want !== video) {
      if (video.getAttribute('src')) { video.pause(); video.removeAttribute('src'); video.load(); }
      video = want;
    }
    frame.classList.toggle('on-tv', video === tvv);
    onTv.lastChild.textContent = T('TV\'de oynatılıyor');
  }

  let items = [];              // kütüphane
  let current = null;          // oynatılan / seçili video
  let playingNow = false;
  let lastSaved = 0;

  function esc(t) { const e = document.createElement('div'); e.textContent = t == null ? '' : t; return e.innerHTML; }
  function fmt(s) {
    if (s == null || !isFinite(s)) return '--:--';
    s = Math.max(0, Math.floor(s));
    const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = s % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : String(m).padStart(2, '0')) + ':' + String(sec).padStart(2, '0');
  }
  function minutes(s) { return s ? (s >= 3600 ? Math.floor(s / 3600) + ' sa ' + Math.round(s % 3600 / 60) + ' dk' : Math.max(1, Math.round(s / 60)) + ' dk') : ''; }
  function idUrl(kind, id) { return '/api/video/' + kind + '/' + id.split('/').map(encodeURIComponent).join('/'); }
  function post(path, body, method) {
    return fetch('/api/video/' + path, { method: method || 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })
      .catch(() => {});
  }
  function subText(v) {
    return [v.source, v.folder, minutes(v.duration)].filter(Boolean).join(' · ');
  }

  // ---------------------------------------------------------------- kontrollerin gizlenmesi
  let hideTimer = null;
  function showControls() {
    screenEl.classList.remove('controls-hidden');
    clearTimeout(hideTimer);
    if (playingNow && video !== tvv) hideTimer = setTimeout(() => { if (playingNow) screenEl.classList.add('controls-hidden'); }, 3500);
  }
  ['mousedown', 'touchstart'].forEach(ev => screenEl.addEventListener(ev, showControls, { passive: true }));

  // ---------------------------------------------------------------- oynatma
  function renderPlaying() {
    screenEl.classList.toggle('paused', !playingNow);
    playIcon.innerHTML = playingNow ? PAUSE : PLAY;
    playBtn.setAttribute('aria-label', playingNow ? 'Duraklat' : 'Oynat');
    showControls();
  }
  function renderTime() {
    const dur = isFinite(video.duration) ? video.duration : current && current.duration;
    const pos = video.currentTime || (current && !video.src ? current.position : 0) || 0;
    played.style.width = dur ? Math.min(100, pos / dur * 100) + '%' : '0%';
    timeElapsed.textContent = fmt(pos);
    timeTotal.textContent = fmt(dur);
    let buf = 0;
    try { if (video.buffered.length) buf = video.buffered.end(video.buffered.length - 1); } catch (e) { /* yok */ }
    buffered.style.width = dur ? Math.min(100, buf / dur * 100) + '%' : '0%';
  }

  function select(v, autoplay) {
    if (current && video.src) savePosition(true);
    current = v;
    titleEl.textContent = v.title;
    subEl.textContent = v.problem ? '⚠ ' + v.problem : subText(v);
    subEl.classList.toggle('warn', !!v.problem);
    frame.classList.add('has-video');
    useTarget();
    video.src = idUrl('file', v.id);
    const start = v.position || 0;
    video.addEventListener('loadedmetadata', function once() {
      video.removeEventListener('loadedmetadata', once);
      if (start > 0 && start < video.duration - 5) video.currentTime = start;
      renderTime();
    });
    renderTime();
    renderList();
    if (autoplay) play();
  }
  function play() {
    if (!current) { queuePanel.classList.add('open'); return; }
    if (!video.src) { select(current, true); return; }
    video.play().catch(e => { subEl.textContent = '⚠ Oynatılamadı: ' + (e.message || e); subEl.classList.add('warn'); });
  }
  function pause() { video.pause(); }
  function unload() {
    if (!video.src) return;
    savePosition(true);
    video.pause();
    video.removeAttribute('src');
    video.load();                           // ses aygıtını bırak (radyo / müzik çalabilsin)
    if (playingNow) { playingNow = false; post('stop'); }
    renderPlaying();
  }

  on('play', () => { playingNow = true; renderPlaying(); if (current) post('start', { id: current.id }); });
  on('pause', () => { playingNow = false; renderPlaying(); savePosition(true); post('stop'); });
  on('timeupdate', () => { renderTime(); savePosition(false); });
  on('progress', renderTime);
  on('ended', () => {
    savePosition(true);
    const i = items.findIndex(x => current && x.id === current.id);
    if (i >= 0 && i + 1 < items.length) select(items[i + 1], true);
  });
  on('error', () => {
    if (!video.getAttribute('src')) return;
    playingNow = false; renderPlaying();
    subEl.textContent = '⚠ Bu video oynatılamıyor' + (current && current.problem ? ': ' + current.problem : ' (biçim desteklenmiyor olabilir)');
    subEl.classList.add('warn');
  });

  function savePosition(force) {
    if (!current || !video.src || !isFinite(video.duration)) return;
    const now = Date.now();
    if (!force && now - lastSaved < 5000) return;
    lastSaved = now;
    current.position = video.currentTime;
    current.duration = video.duration;
    current.resume = Math.round(video.currentTime / video.duration * 100);
    post('position', { id: current.id, position: video.currentTime, duration: video.duration }, 'PUT');
  }

  playBtn.addEventListener('click', () => (playingNow ? pause() : play()));
  $('centerPlayBtn').addEventListener('click', play);
  $('back10Btn').addEventListener('click', () => { if (video.src) video.currentTime = Math.max(0, video.currentTime - 10); });
  $('fwd10Btn').addEventListener('click', () => { if (video.src) video.currentTime = Math.min(video.duration || 0, video.currentTime + 10); });
  function step(dir) {
    const i = items.findIndex(x => current && x.id === current.id);
    const next = items[i + dir];
    if (next) select(next, playingNow || dir > 0);
  }
  $('prevVidBtn').addEventListener('click', () => {
    if (video.currentTime > 5) video.currentTime = 0; else step(-1);
  });
  $('nextVidBtn').addEventListener('click', () => step(1));
  scrub.addEventListener('click', e => {
    if (!video.src || !isFinite(video.duration)) return;
    const r = scrub.getBoundingClientRect();
    video.currentTime = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * video.duration;
    renderTime();
  });
  // videonun kendisine dokunmak: kontroller gizliyse göster, açıksa oynat/duraklat
  video.addEventListener('click', () => {
    if (screenEl.classList.contains('controls-hidden')) return;
    if (current) (playingNow ? pause() : play());
  });

  // ---------------------------------------------------------------- klasör filtresi
  // Listenin üstünde klasör adları: birine dokununca yalnız o klasördeki videolar görünür (videolar çoğalınca aramadan hızlı).
  // Aynı adlı klasör iki diskte varsa disk adı da yazılır. Seçim bu ekranda saklanır.
  const folderBar = document.createElement('div');
  folderBar.className = 'folder-bar';
  queueList.parentNode.insertBefore(folderBar, queueList);
  const fbStyle = document.createElement('style');
  fbStyle.textContent =
    '#view-video .folder-bar { display: flex; gap: 10px; overflow-x: auto; flex: none; padding: 2px 2px 14px; margin-top: 10px; scrollbar-width: none; touch-action: pan-x; }' +
    '#view-video .folder-bar::-webkit-scrollbar { display: none; }' +
    '#view-video .folder-bar:empty { display: none; }' +
    '#view-video .f-chip { flex: none; height: 50px; padding: 0 20px; border-radius: 999px; border: 1px solid transparent; background: #2b2b35; color: #C9C9CE;' +
    '  font: 500 17px "IBM Plex Sans", system-ui, sans-serif; white-space: nowrap; display: flex; align-items: center; gap: 10px; box-shadow: inset 0 1px 0 rgba(255,255,255,.07); }' +
    '#view-video .f-chip small { font: 14px "IBM Plex Mono", monospace; color: #8C8C93; }' +
    '#view-video .f-chip.on { background: #F5F4F1; color: #111; } #view-video .f-chip.on small { color: #555; }';
  document.head.appendChild(fbStyle);
  let folderSel = '';
  try { folderSel = localStorage.getItem('mh_video_folder') || ''; } catch (e) { /* yok say */ }
  const folderKey = v => (v.source || '') + '\u0001' + (v.folder || '');
  function renderFolders() {
    const groups = new Map();
    items.forEach(v => { const k = folderKey(v); const g = groups.get(k) || { key: k, name: v.folder || '', source: v.source || '', n: 0 }; g.n++; groups.set(k, g); });
    const list = Array.from(groups.values()).sort((a, b) => (a.name || '\uffff').localeCompare(b.name || '\uffff', 'tr'));
    if (folderSel && !groups.has(folderSel)) folderSel = '';                 // seçili klasör artık yok (disk çıkarıldı)
    if (list.length < 2) { folderBar.innerHTML = ''; folderSel = ''; return; }   // tek klasör: filtreye gerek yok
    const dup = {};
    list.forEach(g => { dup[g.name] = (dup[g.name] || 0) + 1; });
    folderBar.innerHTML = '<button class="f-chip' + (folderSel ? '' : ' on') + '" data-k="">' + esc(T('Tümü')) + '<small>' + items.length + '</small></button>' +
      list.map(g => '<button class="f-chip no-i18n' + (g.key === folderSel ? ' on' : '') + '" data-k="' + esc(g.key) + '">' +
        esc((g.name || T('Ana klasör')) + (dup[g.name] > 1 || !g.name ? ' · ' + g.source : '')) + '<small>' + g.n + '</small></button>').join('');
  }
  folderBar.addEventListener('click', e => {
    const c = e.target.closest('.f-chip');
    if (!c) return;
    folderSel = c.dataset.k;
    try { localStorage.setItem('mh_video_folder', folderSel); } catch (err) { /* yok say */ }
    renderList();
    queueList.scrollTop = 0;
  });

  // ---------------------------------------------------------------- liste
  function renderList() {
    renderFolders();
    const q = searchInput.value.trim().toLocaleLowerCase('tr');
    searchWrap.classList.toggle('has-value', q.length > 0);
    const html = [];
    let shown = 0;
    items.forEach((v, i) => {
      if (folderSel && folderKey(v) !== folderSel) return;
      if (q && !(v.title + ' ' + v.folder + ' ' + v.source).toLocaleLowerCase('tr').includes(q)) return;
      shown++;
      const isCur = current && current.id === v.id;
      html.push('<div class="video-card' + (isCur ? ' playing' : '') + '" data-i="' + i + '">' +
        '<div class="thumb"><img loading="lazy" alt="" src="' + idUrl('thumb', v.id) + '" onerror="this.remove()">' +
          '<span class="playing-badge"><span class="dot"></span>' + (isCur && playingNow ? 'OYNATILIYOR' : 'SEÇİLİ') + '</span>' +
          (v.problem ? '<span class="warn-badge">⚠ Desteklenmeyebilir</span>' : '') +
          '<span class="dur mono">' + fmt(v.duration) + '</span>' +
          (v.resume > 0 ? '<div class="resume"><div class="resume-fill" style="width:' + v.resume + '%"></div></div>' : '') +
        '</div>' +
        '<span class="v-title">' + esc(v.title) + '</span>' +
        '<span class="v-sub">' + esc(subText(v)) + '</span></div>');
    });
    queueList.innerHTML = html.join('');
    queueEmpty.textContent = items.length ? 'Eşleşen video yok' : 'Video bulunamadı — USB bellek takın ya da dahili hafızadaki Videos klasörüne video ekleyin';
    queueEmpty.style.display = shown || tabDvd.classList.contains('active') ? 'none' : 'block';
    queueCount.textContent = items.length + ' video';
  }
  queueList.addEventListener('click', e => {
    const card = e.target.closest('.video-card');
    if (!card) return;
    queuePanel.classList.remove('open');
    select(items[+card.dataset.i], true);
  });
  searchInput.addEventListener('input', renderList);
  $('queueClearBtn').addEventListener('click', () => { searchInput.value = ''; renderList(); });
  $('playlistBtn').addEventListener('click', () => { queuePanel.classList.add('open'); loadList(); });
  $('hideQueueBtn').addEventListener('click', () => queuePanel.classList.remove('open'));

  tabLocal.addEventListener('click', () => {
    tabLocal.classList.add('active'); tabDvd.classList.remove('active');
    dvdEmpty.classList.remove('show'); queueList.style.display = ''; searchWrap.style.display = ''; folderBar.style.display = '';
    renderList();
  });
  tabDvd.addEventListener('click', () => {
    tabDvd.classList.add('active'); tabLocal.classList.remove('active');
    queueList.style.display = 'none'; queueEmpty.style.display = 'none'; searchWrap.style.display = 'none'; folderBar.style.display = 'none';
    dvdEmpty.classList.add('show');
  });

  function loadList() {
    return fetch('/api/video/list').then(r => r.json()).then(d => {
      items = d.items || [];
      if (current) {
        const fresh = items.find(x => x.id === current.id);
        if (fresh) { fresh.position = current.position; current = Object.assign(current, fresh, { position: current.position }); }
      }
      if (!current && d.last) {
        const last = items.find(x => x.id === d.last);
        if (last) showIdle(last);
      }
      if (!current) {
        titleEl.textContent = items.length ? 'Video seçin' : 'Video yok';
        subEl.textContent = items.length ? 'Listeden bir video seçmek için sağ alttaki düğmeye dokunun'
          : 'USB bellek takın ya da dahili hafızaya video ekleyin';
        subEl.classList.remove('warn');
      }
      renderList();
      renderTime();
    }).catch(() => {});
  }
  // son izlenen video: oynatmadan göster (Oynat'a basınca kaldığı yerden)
  function showIdle(v) {
    current = v;
    titleEl.textContent = v.title;
    subEl.textContent = v.problem ? '⚠ ' + v.problem : subText(v) + (v.position ? ' · kaldığın yer ' + fmt(v.position) : '');
    subEl.classList.toggle('warn', !!v.problem);
  }

  // ---------------------------------------------------------------- canlı / sayfa
  Live.on('video_library', () => { if (__VIEW.classList.contains('active')) loadList(); });
  Live.on('storage', () => { if (__VIEW.classList.contains('active')) loadList(); });
  Live.on('standby', s => { if (s.active) unload(); });
  // bellek "Güvenle Çıkar" ile ayrılıyor: ondan oynayan video dursun
  Live.on('storage_eject', e => { if (current && current.id.startsWith(e.volume + '/')) unload(); });
  Live.on('bt', s => { if (s.streaming && playingNow) pause(); });   // telefondan müzik başladı

  new MutationObserver(() => {
    if (__VIEW.classList.contains('active')) {
      loadList();
      renderPlaying();
    } else {
      if (video !== tvv) unload();           // sayfadan çıkınca durdur, ses aygıtını bırak (TV'de oynuyorsa sürer)
      queuePanel.classList.remove('open');
    }
  }).observe(__VIEW, { attributes: true, attributeFilter: ['class'] });

  renderPlaying();
  $('homeBtn').addEventListener('click', () => showView('home'));
