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
  // ---- ses kalitesi plakası (Osmium benzeri): Hi-Res / PCM / DSD, BitPerfect ve ReplayGain lambaları, örnekleme · bit.
  // BitPerfect yalnız ses DAC'a hiç değiştirilmeden gidiyorsa yanar (backend/music.py _audio_path); dokununca nedeni söyler.
  const aq = document.createElement('div');
  aq.className = 'aq';
  aq.innerHTML = '<div class="aq-kind"><b data-k="hires">Hi-Res</b><b data-k="pcm">PCM</b><b data-k="dsd">DSD</b></div>' +
    '<button class="aq-lamp" data-l="bp"><i><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 12h2M7 8v8M11 5v14M15 8v8M19 10v4M21 12h0"/></svg></i><span>BitPerfect</span></button>' +
    '<button class="aq-lamp" data-l="rg"><i><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 18v-3M10 18v-6M14 18v-9M18 18v-12"/></svg></i><span>ReplayGain</span></button>' +
    '<span class="aq-rate mono no-i18n"></span>';
  pcmEl.parentNode.classList.add('has-aq');
  pcmEl.parentNode.appendChild(aq);
  (function () {
    const css = document.createElement('style');
    css.textContent =
      '#view-music .progress-top.has-aq::before, #view-music .progress-top.has-aq > span { display: none !important; }' +
      '#view-music .aq { min-width: max-content; width: var(--aq-w, auto); justify-content: space-between; display: flex; align-items: center; gap: 18px; padding: 8px 16px; border-radius: 16px; background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.08); }' +
      '#view-music .aq-kind { display: flex; flex-direction: column; align-items: center; line-height: 1.05; font: 700 15px "IBM Plex Sans", sans-serif; letter-spacing: .02em; }' +
      '#view-music .aq-kind b { color: rgba(255,255,255,.18); font-weight: 700; } #view-music .aq-kind b.on { color: var(--accent); text-shadow: 0 0 12px rgba(var(--accent-rgb),.65); }' +
      '#view-music .aq-lamp { display: flex; align-items: center; gap: 8px; border: 0; background: none; padding: 0; color: rgba(255,255,255,.35); font: 500 16px "IBM Plex Sans", sans-serif; cursor: pointer; }' +
      '#view-music .aq-lamp i { width: 36px; height: 36px; border-radius: 10px; display: grid; place-items: center; background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.08); }' +
      '#view-music .aq-lamp svg { width: 22px; height: 22px; }' +
      '#view-music .aq-lamp.on { color: var(--text); } #view-music .aq-lamp.on i { color: var(--accent); background: rgba(var(--accent-rgb),.14); border-color: rgba(var(--accent-rgb),.5); box-shadow: 0 0 14px rgba(var(--accent-rgb),.35); }' +
      '#view-music .aq-rate { font-size: 17px; color: var(--text-2); white-space: nowrap; }' +
      // çalar düzeni (app/player-layout.js) .progress-top içindeki yazıları büyütüyor: plakanın kendi boyutları geçerli olsun
      '#view-music .progress-top .aq span, #view-music .progress-top .aq b { font-family: "IBM Plex Sans", sans-serif !important; }' +
      '#view-music .progress-top .aq-lamp span { font-size: 16px !important; font-weight: 500 !important; color: inherit !important; }' +
      '#view-music .progress-top .aq-rate { font: 500 17px "IBM Plex Mono", monospace !important; color: var(--text-2) !important; }' +
      '#view-music .aq-kind b { white-space: nowrap; }';
    document.head.appendChild(css);
  })();
  // plaka genişliği: alttaki düğme satırının son düğmesine (liste) kadar
  function aqFit() {
    const qb = $('queueBtn');                         // liste düğmesi (satırın görünen en sağ ucu)
    if (!qb || !qb.offsetParent || !aq.offsetParent) return;
    const w = qb.getBoundingClientRect().right - aq.getBoundingClientRect().left;
    if (w > 200) aq.style.setProperty('--aq-w', Math.round(w) + 'px');
  }
  if (window.ResizeObserver) new ResizeObserver(aqFit).observe(__VIEW);
  new MutationObserver(aqFit).observe(__VIEW, { attributes: true, attributeFilter: ['class'] });
  function aqRender(song) {
    requestAnimationFrame(aqFit);                 // genişlik: içerik ve düğme satırı çizildikten sonra ölç
    const dsd = song && (song.format === 'DSF' || song.format === 'DFF');
    const hires = !dsd && st && ((st.samplerate || 0) > 48000 || /^(24|32|f)/.test(String(st.bits || '')));
    aq.querySelector('[data-k="hires"]').classList.toggle('on', !!hires);
    aq.querySelector('[data-k="pcm"]').classList.toggle('on', !dsd && !!(st && st.samplerate));
    aq.querySelector('[data-k="dsd"]').classList.toggle('on', !!dsd);
    aq.querySelector('[data-l="bp"]').classList.toggle('on', !!(st && st.bitperfect));
    aq.querySelector('[data-l="rg"]').classList.toggle('on', !!(st && st.replaygain));
    const rate = st && st.samplerate ? (st.samplerate / 1000).toLocaleString(window.I18N ? I18N.locale() : 'tr-TR', { maximumFractionDigits: 1 }) + ' kHz' : '';
    aq.querySelector('.aq-rate').textContent = [rate, st && /^\d+$/.test(String(st.bits || '')) ? st.bits + ' bit' : ''].filter(Boolean).join(' · ');
  }
  aq.addEventListener('click', e => {
    const l = e.target.closest('.aq-lamp'); if (!l || !st) return;
    const msg = l.dataset.l === 'bp'
      ? (st.bitperfect ? T('BitPerfect: ses DAC\'a hiç değiştirilmeden gidiyor') : T('BitPerfect değil') + (st.bitperfect_reason ? ': ' + T(st.bitperfect_reason) : ''))
      : T(st.replaygain ? 'ReplayGain açık: şarkılar arası ses düzeyi eşitleniyor (Ayarlar > Müzik Çalma)' : 'ReplayGain kapalı (Ayarlar > Müzik Çalma > Ses düzeyi eşitleme)');
    if (window.showToast) showToast(msg, 3500);
  });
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
  const TRASH = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>';
  // CD parçası: favori yerine "kopyala" (app/cd-copy.js)
  const DOWNLOAD = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11"/><path d="M7 10l5 5 5-5"/><path d="M5 20h14"/></svg>';
  const HEART = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z"/></svg>';

  // kapak varsa tasarımdaki yer tutucu çizim gizlenir; uzun başlık tek satırda kayar (Marquee)
  const style = document.createElement('style');
  style.textContent =
    '#view-music .art .window, #view-music .art .figure { display: none; }' +
    // kapak yoksa STM.audio logosu (tasarımdaki yer tutucu çizim yerine)
    '#view-music .art:not(.has-cover) { background: #030616; }' +
    '#view-music .art:not(.has-cover)::after { display: none; }' +
    '#view-music .art .art-logo { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }' +
    '#view-music .art.has-cover .art-logo { display: none; }' +
    '#view-music .info { min-width: 0; flex: 1; }' +
    '#view-music .info .title { white-space: nowrap; overflow: hidden; }' +
    '#view-music .info .album, #view-music .info .artist { white-space: nowrap; overflow: hidden; }' +
    // durum satırı ve biçim rozetleri de tek satır: uzunsa alta inip düğmeleri ekrandan itiyordu; sığmayan rozetler kayar
    '#view-music .info .eyebrow { white-space: nowrap; overflow: hidden; }' +
    '#view-music .page-title { position: absolute; top: 24px; left: 82px; height: 44px; z-index: 20; display: flex; align-items: center;' +
    '  font: 500 22px "Space Grotesk", sans-serif; color: var(--text-2); white-space: nowrap; pointer-events: none; }' +
    '#view-music .info .fmt-row { flex-wrap: nowrap; overflow: hidden; }' +
    '#view-music .info .fmt-row > .mq-text { display: inline-flex; gap: inherit; white-space: nowrap; flex: none; }' +
    '#view-music .queue-item .q-info { flex: 1; }' +
    '#view-music .queue-item .q-thumb { overflow: hidden; }' +
    // sola kaydırınca Sil
    '#view-music .q-swipe { position: relative; flex: none; border-radius: 10px; overflow: hidden; transition: height .22s ease; }' +
    '#view-music .q-swipe .queue-item { position: relative; z-index: 1; touch-action: pan-y; }' +
    '#view-music .q-del { position: absolute; top: 0; bottom: 0; right: 0; width: var(--del-w, 0px); border: none; border-radius: 10px;' +
    '  background: #E5484D; color: #fff; font-size: 17px; font-weight: 600; font-family: inherit; display: none; flex-direction: column;' +
    '  align-items: center; justify-content: center; gap: 4px; cursor: pointer; overflow: hidden; white-space: nowrap; }' +
    '#view-music .q-swipe.swiping .q-del { display: flex; }' +
    '#view-music .q-del:active { background: #C73A3F; }' +
    '#view-music .queue-item .q-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }' +
    // yazılar büyük: süreler, bilgi etiketleri, klasör düğmesi, sıradakiler listesi
    '#view-music .time-row { font-size: 20px; color: var(--text-2); margin-top: 4px; }' +
    '#view-music .progress-top > span { font-size: 20px !important; color: var(--text-2) !important; }' +
    '#view-music .track { height: 8px; }' +
    '#view-music .album { font-size: 24px; }' +
    '#view-music .artist { font-size: 20px; }' +
    '#view-music .eyebrow { font-size: 15px; }' +
    '#view-music .chip { font-size: 18px; padding: 10px 20px; }' +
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
    '#view-music .folder-row .fr-name { font-size: 19px; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
    '#view-music .folder-row .fr-count { font-size: 15px; }' +
    '#view-music .queue-item .q-title, #view-music .queue-item .q-artist { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }';
  document.head.appendChild(style);
  artEl.insertAdjacentHTML('afterbegin', '<img class="art-logo" alt="" src="icons/brand/stm-audio-cover.svg">');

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
  let queueVirtual = null;          // çalma listesi boşken gösterilen son klasör (backend _folder_list): dokununca klasörden çalar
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
    // pikap görünümü: iğne şarkı ilerledikçe plağın dış kenarından (10°) etiketin kenarına (23°) kayar
    if (dur && pos != null) __VIEW.style.setProperty('--arm', (10 + 13 * Math.min(1, Math.max(0, pos / dur))).toFixed(2) + 'deg');
    else __VIEW.style.removeProperty('--arm');
  }
  setInterval(() => { if (__VIEW.classList.contains('active')) tickProgress(); }, 500);

  const LOGO_BG = "url('icons/brand/stm-audio-cover.svg') center/cover no-repeat";
  let shownCover;
  function setCover(file) {
    if (shownCover === file) return;
    shownCover = file;
    const reset = () => {
      artEl.style.background = ''; artEl.classList.remove('has-cover');
      ambient.style.background = LOGO_BG;           // kapak yok: arka plan logonun renklerini alır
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
      setLine(eyebrowEl, 'Müzik');
      setTitle(folders && !folders.groups.length ? 'Müzik bulunamadı' : 'Klasör seçin');
      setLine(albumEl, folders && !folders.groups.length
        ? 'USB bellek takın ya da dahili hafızaya müzik ekleyin' : 'Çalmak için sağ üstteki klasör düğmesine dokunun');
      setLine(artistEl, '');
      setChips('');
      pcmEl.textContent = '';
    } else {
      setLine(eyebrowEl, playing ? 'Şimdi Çalıyor' : st.active && st.state === 'pause' ? 'Duraklatıldı' : 'Kaldığı Yer');
      setTitle(song.title);
      setLine(albumEl, song.album || '');
      setLine(artistEl, song.artist || '');
      const chips = [];
      if (song.format && st.active) chips.push(song.format);       // kaldığı yer (çalmıyor): etiket gösterilmez
      if (st.channels) chips.push(st.channels === 2 ? 'STEREO' : st.channels === 1 ? 'MONO' : st.channels + ' CH');
      if (st.bitrate) chips.push(st.bitrate + ' kbps');
      if (st.bits && /^\d+$/.test(st.bits)) chips.push(st.bits + ' bit');
      setChips(chips.map(c => '<span class="chip">' + esc(c) + '</span>').join(''));
      pcmEl.textContent = st.samplerate ? (song.format === 'DSF' || song.format === 'DFF' ? 'DSD' : 'PCM') + ' · ' +
        (st.samplerate / 1000).toLocaleString(window.I18N ? I18N.locale() : 'tr-TR', { maximumFractionDigits: 1 }) + ' kHz' : '';
      aqRender(song);
    }
    playIcon.innerHTML = playing ? PAUSE : PLAY;
    playBtn.setAttribute('aria-label', playing ? 'Duraklat' : 'Oynat');
    playBtn.classList.toggle('spinning', !!playing);           // çalarken çemberde dönen buzlu yay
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
  // sayfa adı ana sayfa düğmesinin yanında (Web Radyo'daki gibi)
  const pageTitle = document.createElement('div');
  pageTitle.className = 'page-title';
  pageTitle.textContent = 'Müzik Çalar';
  $('homeBtn').after(pageTitle);
  function setTitle(text) { setLine(titleEl, text); }
  // biçim rozetleri tek satırda; sığmazsa başlık gibi kayar. Aynı rozetler yeniden kurulmaz (kayma her durum bildiriminde başa sarmasın)
  function setChips(html) {
    if (fmtRow.__html === html) return;
    fmtRow.__html = html;
    fmtRow.innerHTML = html ? '<span class="mq-text">' + html + '</span>' : '';
    if (html && window.Marquee) Marquee.refresh(fmtRow);
  }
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

  // ---------------------------------------------------------------- klasörleri karışık çal (sağ üstte, klasör seçimin solunda)
  // Açıkken çalan klasör bitince rastgele başka bir klasöre geçilir (backend/music.py _next_folder); kapalıyken eskisi gibi.
  const fsBtn = document.createElement('button');
  fsBtn.className = 'folder-shuffle';
  fsBtn.id = 'folderShuffleBtn';
  fsBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v2"/><path d="M3 7v10a2 2 0 0 0 2 2h6"/>' +
    '<path d="M15 14h2.5c1 0 1.7.5 2.3 1.3l1.2 1.7"/><path d="M15 20h2.5c1 0 1.7-.5 2.3-1.3l1.2-1.7"/><path d="M20 12l2 2-2 2M20 18l2 2-2 2"/></svg>';
  $('folderSelectBtn').parentNode.insertBefore(fsBtn, $('folderSelectBtn'));
  const fsStyle = document.createElement('style');
  fsStyle.textContent =
    '#view-music .folder-shuffle { position: absolute; top: 24px; z-index: 20; height: 50px; width: 50px; border-radius: 999px; display: grid; place-items: center;' +
    '  border: 1px solid rgba(255,255,255,.12); background: rgba(255,255,255,.06); backdrop-filter: blur(6px); color: var(--text-2); cursor: pointer;' +
    '  transition: background .15s ease, border-color .15s ease, color .15s ease; }' +
    '#view-music .folder-shuffle svg { width: 24px; height: 24px; }' +
    '#view-music .folder-shuffle.active { background: rgba(var(--accent-rgb),.18); border-color: rgba(var(--accent-rgb),.7); color: var(--accent); }';
  document.head.appendChild(fsStyle);
  function placeFs() {                                   // klasör seçim düğmesinin hemen soluna, aynı yükseklikte
    const pill = $('folderSelectBtn');
    if (!pill.offsetWidth) return;
    fsBtn.style.height = fsBtn.style.width = pill.offsetHeight + 'px';
    fsBtn.style.top = pill.offsetTop + 'px';
    fsBtn.style.right = (pill.offsetParent.clientWidth - pill.offsetLeft + 10) + 'px';
  }
  let fsOn = null;                                       // son bilinen durum (olayın kendisinden: st bu dinleyiciden sonra güncellenir)
  function renderFs(snap) {
    if (snap && typeof snap.folder_shuffle === 'boolean') fsOn = snap.folder_shuffle;
    else if (fsOn === null && st) fsOn = !!st.folder_shuffle;
    const on = !!fsOn;
    fsBtn.classList.toggle('active', on);
    fsBtn.setAttribute('aria-pressed', String(on));
    fsBtn.setAttribute('aria-label', T(on ? 'Klasörleri karışık çal: açık' : 'Klasörleri karışık çal'));
    requestAnimationFrame(placeFs);
  }
  fsBtn.addEventListener('click', () => {
    const on = !fsOn;
    fsOn = on; renderFs();                                // dokununca hemen
    run(api('folder_shuffle', { on: on }));
    if (window.ConnectAnim) ConnectAnim.show('fshuffle', on, T(on ? 'Klasörleri karışık çal açık' : 'Klasörleri karışık çal kapalı'),
      T(on ? 'Klasör bitince rastgele başka bir klasöre geçilir' : 'Klasör bitince çalma durur'));
  });
  Live.on('music', s => renderFs(s));
  Live.on('music_next_folder', e => {                     // klasör bitti, yenisi başladı
    if (!e) return;
    if (window.ConnectAnim) ConnectAnim.show('fshuffle', true, T('Sıradaki klasör'), e.name || e.folder);
    else if (window.showToast) showToast(T('Sıradaki klasör: {n}', { n: e.name || e.folder }), 3200);
  });
  new MutationObserver(() => { if (__VIEW.classList.contains('active')) renderFs(); }).observe(__VIEW, { attributes: true, attributeFilter: ['class'] });
  new MutationObserver(placeFs).observe($('folderSelectBtn'), { childList: true, subtree: true, characterData: true });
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
      queueVirtual = q.virtual ? q.folder : null;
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
      html.push('<div class="q-swipe"><button class="q-del" aria-label="Listeden çıkar">' + TRASH + '<span>Sil</span></button>' +
        '<div class="queue-item' + (playing ? ' playing' : '') + (s.favorite ? ' favorited' : '') + '" data-pos="' + s.pos + '" data-file="' + esc(s.file) + '">' +
        '<span class="q-index">' + (s.pos + 1) + '</span>' +
        '<div class="q-thumb"><img loading="lazy" alt="" src="/api/music/thumb?file=' + encodeURIComponent(s.file) + '" onerror="this.remove()"></div>' +
        '<div class="q-info"><span class="q-title">' + esc(s.title) + '</span><span class="q-artist">' + esc(s.artist || s.album) + '</span></div>' +
        (playing ? '<div class="eq-bars' + (st.state === 'play' ? '' : ' eq-paused') + '"><span></span><span></span><span></span><span></span><span></span></div>' : '') +
        '<span class="q-dur">' + fmt(s.duration) + '</span>' +
        (/^cdda:\/\//.test(s.file)
          ? '<button class="q-fav-btn q-dl" aria-label="Kopyala" data-n="' + (parseInt(s.file.replace(/^cdda:\/+/, ''), 10) || s.pos + 1) + '">' + DOWNLOAD + '</button>'
          : '<button class="q-fav-btn' + (s.favorite ? ' favorited' : '') + '" aria-label="Favori" aria-pressed="' + !!s.favorite + '" data-file="' + esc(s.file) + '">' + HEART + '</button>') +
        '</div></div>');
    });
    openSwipe = null;
    queueList.querySelectorAll('.q-swipe, .queue-item').forEach(el => el.remove());   // tasarımdaki örnek satırlar da
    queueList.insertAdjacentHTML('afterbegin', html.join(''));
    queueEmpty.textContent = !queue.length ? 'Kuyruk boş — bir klasör seçin' : currentTab === 'favorites' ? 'Henüz favori yok' : 'Eşleşen şarkı yok';
    queueEmpty.style.display = shown ? 'none' : 'block';
    queueCountEl.textContent = (shown > 600 ? '600+ / ' : '') + (currentTab === 'all' && !q ? queue.length : shown) + ' şarkı';
  }
  function renderQueueState() {
    if (st && st.active && st.queue_version !== queueVersion) loadQueue();
    else if (st && !st.active && queueVersion !== null) { queueVersion = null; loadQueue(); }   // çalma bitti: son klasörün listesi
    else renderQueue();
  }
  queueList.addEventListener('click', e => {
    if (holdFired) { holdFired = false; e.stopPropagation(); return; }        // basılı tutma seçim modunu açtı: dokunuş sayılmasın
    if (selMode) {                                                            // seçim modu: dokunuş işaretler / kaldırır
      const it = e.target.closest('.queue-item');
      if (it) { if (selFiles.has(it.dataset.file)) selFiles.delete(it.dataset.file); else selFiles.add(it.dataset.file); applySel(); }
      e.stopPropagation(); return;
    }
    if (swipeClick) { swipeClick = false; e.stopPropagation(); return; }      // kaydırma bitti: dokunuş sayılmasın
    const del = e.target.closest('.q-del');
    if (del) { e.stopPropagation(); removeRow(del.parentNode); return; }
    if (openSwipe) { closeSwipe(); return; }                                  // açık satır varken dokunuş önce onu kapatır
    const dl = e.target.closest('.q-dl');
    if (dl) {                                                                 // CD parçası: kopyalama penceresi
      e.stopPropagation();
      const it = dl.closest('.queue-item'), sg = queue.find(x => x.file === it.dataset.file) || {};
      if (window.CdCopy) CdCopy.open({ n: +dl.dataset.n, title: sg.title, album: sg.album });
      return;
    }
    const fav = e.target.closest('.q-fav-btn');
    if (fav) { e.stopPropagation(); setFavorite(fav.dataset.file, !fav.classList.contains('favorited')); return; }
    const item = e.target.closest('.queue-item');
    if (item && queueVirtual != null) { run(api('folder', { path: queueVirtual, file: item.dataset.file })).then(() => loadQueue()); return; }
    if (item) run(api('play', { pos: +item.dataset.pos }));
  });

  // ---- sola kaydır -> Sil (iPhone gibi): düğme satırın arkasından çıkar; sonuna kadar çekilirse hemen siler.
  // Sil yalnız çalma listesinden çıkarır, dosyaya dokunmaz.
  const DEL_W = 132;                                   // açık durumda görünen Sil düğmesi genişliği
  let openSwipe = null, drag = null, swipeClick = false;
  function rowOf(wrap) { return wrap && wrap.querySelector('.queue-item'); }
  function setX(wrap, x, anim) {
    const row = rowOf(wrap);
    row.style.transition = anim ? 'transform .22s ease' : 'none';
    row.style.transform = x ? 'translateX(' + x + 'px)' : '';
    wrap.classList.toggle('swiping', x < 0);
    wrap.style.setProperty('--del-w', Math.max(0, -x) + 'px');      // düğme yalnız açılan boşluğu doldurur
  }
  function closeSwipe() { if (openSwipe) { setX(openSwipe, 0, true); openSwipe = null; } }
  function removeRow(wrap) {
    const row = rowOf(wrap);
    if (!row || wrap.classList.contains('removing')) return;
    wrap.classList.add('removing');
    setX(wrap, -wrap.offsetWidth, true);
    wrap.style.height = wrap.offsetHeight + 'px';
    requestAnimationFrame(() => { wrap.style.height = '0px'; });
    openSwipe = null;
    api('remove', { pos: +row.dataset.pos, file: row.dataset.file })
      .then(s => { if (s && 'active' in s) { st = s; render(); } return loadQueue(); })
      .catch(e => { toast(e.message); loadQueue(); });
  }
  queueList.addEventListener('pointerdown', e => {
    const wrap = e.target.closest('.q-swipe');
    if (!wrap || e.target.closest('.q-del') || wrap.classList.contains('removing')) return;
    if (selMode || queueList.classList.contains('grid') || queueVirtual != null) return;   // ızgara / sanal listede kaydırıp silme yok          // ızgara diziliminde kaydırıp silme yok (app/list-layout.js)
    if (openSwipe && openSwipe !== wrap) closeSwipe();
    drag = { wrap, id: e.pointerId, x0: e.clientX, y0: e.clientY, base: openSwipe === wrap ? -DEL_W : 0, on: false, x: 0 };
  });
  queueList.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
    if (!drag.on) {
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { drag = null; return; }   // dikey: liste kaysın
      if (Math.abs(dx) < 12) return;
      drag.on = true;
      try { queueList.setPointerCapture(e.pointerId); } catch (err) { /* yok */ }
    }
    drag.x = Math.min(0, drag.base + dx);
    setX(drag.wrap, drag.x, false);
  });
  function endDrag(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag; drag = null;
    if (!d.on) return;
    swipeClick = true; setTimeout(() => { swipeClick = false; }, 350);
    const w = d.wrap.offsetWidth;
    if (d.x < -w * 0.55) { removeRow(d.wrap); return; }                 // sonuna kadar çekildi: hemen sil
    if (d.x < -DEL_W / 2) { setX(d.wrap, -DEL_W, true); openSwipe = d.wrap; }
    else { setX(d.wrap, 0, true); if (openSwipe === d.wrap) openSwipe = null; }
  }
  queueList.addEventListener('pointerup', endDrag);
  queueList.addEventListener('pointercancel', endDrag);
  queueList.addEventListener('scroll', () => { if (openSwipe && !drag) closeSwipe(); }, { passive: true });

  // ---- ızgara diziliminde çoklu seçim: şarkıya basılı tut -> işaret kutuları; alttaki çubuktan "Sil" (listeden çıkarır)
  let selMode = false, holdFired = false, holdT = null, holdAt = null;
  const selFiles = new Set();
  const selBar = document.createElement('div');
  selBar.className = 'q-selbar';
  selBar.innerHTML = '<span class="qs-n"></span><span style="flex:1"></span><button class="qs-btn" data-s="all"></button>' +
    '<button class="qs-btn" data-s="cancel">Vazgeç</button><button class="qs-btn accent" data-s="add">+ Çalma listesi oluştur</button><button class="qs-btn danger" data-s="del">Sil</button>';
  queuePanel.appendChild(selBar);
  const selStyle = document.createElement('style');
  selStyle.textContent =
    '#view-music .q-selbar { position: absolute; left: 18px; right: 18px; bottom: 16px; z-index: 6; display: none; align-items: center; gap: 12px; padding: 12px 14px;' +
    '  border-radius: 16px; background: rgba(22,22,26,.97); border: 1px solid rgba(255,255,255,.14); box-shadow: 0 16px 40px rgba(0,0,0,.55); }' +
    '#view-music .queue-panel.selmode .q-selbar { display: flex; }' +
    '#view-music .qs-n { font-size: 18px; color: #F5F4F1; padding-left: 4px; }' +
    '#view-music .qs-btn { height: 52px; padding: 0 20px; border-radius: 13px; border: 1px solid rgba(255,255,255,.16); background: #1d1d22; color: #F5F4F1; font: 500 17px "IBM Plex Sans", sans-serif; }' +
    '#view-music .qs-btn.danger { background: #E5484D; border-color: #E5484D; color: #fff; font-weight: 600; }' +
    '#view-music .qs-btn:disabled { opacity: .4; }' +
    '#view-music .qs-btn.accent { background: var(--accent); border-color: var(--accent); color: #17130d; font-weight: 600; }' +
    '#view-music .queue-panel.selmode .queue-list:not(.grid) .queue-item.sel { box-shadow: inset 0 0 0 2px var(--accent); background: rgba(var(--accent-rgb),.12); }' +
    '#view-music .queue-panel.selmode .queue-list:not(.grid) { padding-bottom: 96px; }' +
    '#view-music .queue-panel.selmode .queue-list.grid .queue-item::before { content: ""; position: absolute; top: 16px; left: 16px; z-index: 3; width: 30px; height: 30px; border-radius: 50%;' +
    '  border: 2px solid rgba(255,255,255,.85); background: rgba(0,0,0,.45); box-sizing: border-box; }' +
    '#view-music .queue-panel.selmode .queue-list.grid .queue-item.sel::before { background: var(--accent) url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 24 24%27 fill=%27none%27 stroke=%27%231a1206%27 stroke-width=%273%27 stroke-linecap=%27round%27 stroke-linejoin=%27round%27%3E%3Cpath d=%27M6 12l4 4 8-9%27/%3E%3C/svg%3E") center/20px no-repeat; border-color: var(--accent); }' +
    '#view-music .queue-panel.selmode .queue-list.grid .queue-item.sel { box-shadow: inset 0 0 0 2px var(--accent); background: rgba(var(--accent-rgb),.12); }' +
    '#view-music .queue-panel.selmode .queue-list.grid .q-dur { display: none !important; }' +   // süre etiketi işaret kutusunun altında kalmasın
    '#view-music .queue-panel.selmode .queue-list.grid { padding-bottom: 96px; }';
  document.head.appendChild(selStyle);
  let selAny = false;                  // "Yeni çalma listesi" akışı: seçim modu liste diziliminde de açık kalır
  function setSelMode(on, any) {
    selMode = on; selAny = !!(on && any);
    if (!on) selFiles.clear();
    queuePanel.classList.toggle('selmode', on);
    applySel();
  }
  function applySel() {
    if (selMode && !selAny && !queueList.classList.contains('grid')) { selMode = false; selFiles.clear(); queuePanel.classList.remove('selmode'); }   // liste dizilimine geçildi
    const items = queueList.querySelectorAll('.queue-item');
    items.forEach(it => it.classList.toggle('sel', selMode && selFiles.has(it.dataset.file)));
    if (!selMode) return;
    selBar.querySelector('.qs-n').textContent = selAny && !selFiles.size ? T('Şarkılara dokunarak seç, sonra "Çalma listesi oluştur"') : T('{n} seçili', { n: selFiles.size });
    selBar.querySelector('[data-s=del]').style.display = selAny ? 'none' : '';
    selBar.querySelector('[data-s=all]').textContent = T(items.length && selFiles.size >= items.length ? 'Seçimi kaldır' : 'Tümünü seç');
    selBar.querySelector('[data-s=del]').disabled = !selFiles.size;
    selBar.querySelector('[data-s=add]').disabled = !selFiles.size;
  }
  new MutationObserver(applySel).observe(queueList, { attributes: true, attributeFilter: ['class'], childList: true });
  selBar.addEventListener('click', e => {
    const b = e.target.closest('[data-s]');
    if (!b) return;
    if (b.dataset.s === 'cancel') { setSelMode(false); return; }
    if (b.dataset.s === 'add') { plPick(queue.filter(x => selFiles.has(x.file)).map(x => x.file), () => setSelMode(false)); return; }
    if (b.dataset.s === 'all') {
      const items = Array.from(queueList.querySelectorAll('.queue-item'));
      if (selFiles.size >= items.length) selFiles.clear(); else items.forEach(it => selFiles.add(it.dataset.file));
      applySel(); return;
    }
    // Sil: sondan başa doğru çıkar (öndeki şarkıların sırası kaymasın); dosyalara dokunulmaz
    const picks = queue.filter(x => selFiles.has(x.file)).sort((a, b2) => b2.pos - a.pos);
    b.disabled = true;
    (async () => {
      let n = 0, last = null;
      for (const x of picks) {
        try { last = await api('remove', { pos: x.pos, file: x.file }); n++; } catch (err) { toast(err.message); break; }
      }
      if (last && 'active' in last) { st = last; render(); }
      setSelMode(false);
      await loadQueue();
      toast(T('{n} şarkı listeden çıkarıldı', { n }));
    })();
  });
  queueList.addEventListener('pointerdown', e => {
    clearTimeout(holdT);
    const it = e.target.closest('.queue-item');
    if (!it || selMode || e.target.closest('.q-fav-btn')) return;
    if (!queueList.classList.contains('grid') || queueVirtual != null) {      // liste dizilimi: basılı tut = bu şarkıyı bir çalma listesine ekle
      if (st && (st.cd || st.dlna)) return;
      holdAt = { x: e.clientX, y: e.clientY };
      holdT = setTimeout(() => { holdFired = true; closeSwipe(); plPick([it.dataset.file]); setTimeout(() => { holdFired = false; }, 700); }, 600);
      return;
    }
    holdAt = { x: e.clientX, y: e.clientY };
    holdT = setTimeout(() => { holdFired = true; selFiles.clear(); selFiles.add(it.dataset.file); setSelMode(true); setTimeout(() => { holdFired = false; }, 700); }, 550);
  });
  queueList.addEventListener('pointermove', e => { if (holdAt && Math.hypot(e.clientX - holdAt.x, e.clientY - holdAt.y) > 10) clearTimeout(holdT); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => queueList.addEventListener(ev, () => clearTimeout(holdT)));
  queueList.addEventListener('scroll', () => clearTimeout(holdT), { passive: true });

  // ---- çalma listesine ekle: var olan bir listeyi seç ya da yeni liste oluştur (backend/music.py pl_*)
  const plModal = document.createElement('div');
  plModal.className = 'modal-overlay pl-modal';
  plModal.innerHTML = '<div class="modal-card"><div class="modal-head"><span class="modal-title"></span>' +
    '<button class="modal-close" aria-label="Kapat"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg></button></div>' +
    '<div class="pl-new"><input type="text" maxlength="40" autocomplete="off" placeholder="Yeni liste adı"><button class="pl-make" disabled>Oluştur</button></div>' +
    '<div class="pl-or">ya da var olan listeye ekle</div><div class="folder-list"></div></div>';
  folderModal.parentNode.appendChild(plModal);
  const plStyle = document.createElement('style');
  plStyle.textContent =
    '#view-music .pl-modal { align-items: flex-start; padding-top: 54px; z-index: 60; }' +
    '#view-music .pl-new { display: flex; gap: 10px; flex: none; }' +
    '#view-music .pl-new input { flex: 1; min-width: 0; height: 54px; padding: 0 14px; border-radius: 12px; border: 1px solid var(--border); background: #0E0E11; color: var(--text); font: 500 18px "IBM Plex Sans", sans-serif; }' +
    '#view-music .pl-make { height: 54px; padding: 0 20px; border-radius: 12px; border: none; background: var(--accent); color: #17130d; font: 600 17px "IBM Plex Sans", sans-serif; }' +
    '#view-music .pl-make:disabled { opacity: .35; }' +
    '#view-music .pl-or { font: 500 12px "IBM Plex Mono", monospace; letter-spacing: .06em; text-transform: uppercase; color: var(--text-4); margin-bottom: -6px; }' +
    '#view-music .pl-modal.none .pl-or, #view-music .pl-modal.none .folder-list { display: none; }' +
    '#view-music .pl-modal .folder-list:empty::after { content: attr(data-empty); font-size: 15px; color: var(--text-3); padding: 6px 4px; }' +
    '#view-music .folder-row .fr-del { flex: none; min-width: 44px; height: 40px; margin: -6px -4px -6px 4px; padding: 0 10px; border-radius: 10px; border: none; background: rgba(255,255,255,.06); color: var(--text-3); display: flex; align-items: center; justify-content: center; font: 600 15px "IBM Plex Sans", sans-serif; }' +
    '#view-music .folder-row .fr-del svg { width: 18px; height: 18px; } #view-music .folder-row .fr-del > span:not(:only-child) { display: none; }' +
    '#view-music .folder-row .fr-del.sure { background: #E5484D; color: #fff; }' +
    '#view-music .folder-row.pl-off { opacity: .45; }' +
    '#view-music .folder-row.pl-new-row { border-style: dashed; border-color: rgba(var(--accent-rgb),.55); } #view-music .pl-new-row .fr-icon, #view-music .pl-new-row .fr-name { color: var(--accent); }';
  document.head.appendChild(plStyle);
  const plInput = plModal.querySelector('input'), plMake = plModal.querySelector('.pl-make'), plList = plModal.querySelector('.folder-list');
  let plFiles = [], plDone = null;
  function plClose() { plModal.classList.remove('open'); plInput.blur(); if (window.OSK) OSK.close(); }
  function plFinish(r, name) {
    toast(r.added ? T('{n} şarkı eklendi: {a}', { n: r.added, a: name }) : T('Şarkılar zaten bu listede'));
    plClose(); if (plDone) plDone(); loadFolders();
  }
  function plSend(url, method, body, name) {
    return fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(r => r.json().then(d => { if (!r.ok) throw new Error(d.error || 'Hata'); return d; }))
      .then(d => plFinish(d, name || d.name)).catch(e => toast(T(e.message)));
  }
  function plPick(files, done) {
    plFiles = files.filter(Boolean); plDone = done || null;
    if (!plFiles.length) return;
    plModal.querySelector('.modal-title').textContent = T('Çalma listesi oluştur · {n} şarkı', { n: plFiles.length });
    plInput.value = ''; plMake.disabled = true; plList.dataset.empty = T('Henüz liste yok; yukarıdan bir ad yazıp oluştur.');
    plList.innerHTML = ''; plModal.classList.add('none');
    plModal.classList.add('open');
    fetch('/api/music/playlists').then(r => r.json()).then(d => {
      plModal.classList.toggle('none', !d.playlists.some(x => !x.builtin));
      plList.innerHTML = d.playlists.filter(x => !x.builtin).map(x => '<div class="folder-row" data-id="' + esc(x.id) + '">' + PL_ICON +
        '<span class="fr-name no-i18n">' + esc(x.name) + '</span><span class="fr-count">' + x.count + ' şarkı</span></div>').join('');
    }).catch(() => {});
  }
  plInput.addEventListener('input', () => { plMake.disabled = !plInput.value.trim(); });
  plMake.addEventListener('click', () => plSend('/api/music/playlists', 'POST', { name: plInput.value.trim(), files: plFiles }));
  plList.addEventListener('click', e => {
    const row = e.target.closest('.folder-row[data-id]');
    if (row) plSend('/api/music/playlists/' + encodeURIComponent(row.dataset.id), 'PUT', { add: plFiles }, row.querySelector('.fr-name').textContent);
  });
  plModal.querySelector('.modal-close').addEventListener('click', plClose);
  plModal.addEventListener('click', e => { if (e.target === plModal) plClose(); });
  Live.on('music_playlists', () => { if (folderModal.classList.contains('open')) loadFolders(); });

  searchInput.addEventListener('input', renderQueue);
  $('queueClearBtn').addEventListener('click', () => { searchInput.value = ''; renderQueue(); });
  const tabAll = $('tabAll'), tabFav = $('tabFavorites');
  tabAll.addEventListener('click', () => { currentTab = 'all'; tabAll.classList.add('active'); tabFav.classList.remove('active'); renderQueue(); });
  tabFav.addEventListener('click', () => { currentTab = 'favorites'; tabFav.classList.add('active'); tabAll.classList.remove('active'); renderQueue(); });
  $('queueBtn').addEventListener('click', () => {
    if (!queue.length && st && !st.active && st.folder != null) { openFolders(); return; }
    queuePanel.classList.add('open');
  });
  $('hideQueueBtn').addEventListener('click', () => { setSelMode(false); queuePanel.classList.remove('open'); });

  // ---------------------------------------------------------------- klasörler
  function loadFolders() {
    return fetch('/api/music/folders').then(r => r.json()).then(f => { folders = f; renderFolders(); render(); return f; })
      .catch(() => {});
  }
  const CD_ICON = '<svg class="fr-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.6"/></svg>';
  const PL_ICON = '<svg class="fr-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M4 6h11M4 11h11M4 16h7"/><path d="M17 18.5V9l4-1.2"/><circle cx="15.2" cy="18.5" r="1.9"/></svg>';
  const PL_HEART = '<svg class="fr-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><path d="M12 20s-7-4.4-7-9.6A4 4 0 0 1 12 8a4 4 0 0 1 7 2.4C19 15.600 12 20 12 20z"/></svg>';
  function renderFolders() {
    if (libTab && libTab !== 'folders') { renderLib(); return; }       // Sanatçılar / Albümler sekmesi açık
    if (!folders) { folderListEl.innerHTML = '<div class="folder-source-label">Yükleniyor…</div>'; return; }
    const html = [];
    if (folders.updating) html.push('<div class="folder-source-label">Kütüphane taranıyor… (yeni takılan birim)</div>');
    if (folders.cd) {                                   // sürücüde ses CD'si: doğrudan çal (kopyalamadan)
      const c = folders.cd;
      html.push('<div class="folder-source-label">CD / DVD</div>');
      html.push('<div class="folder-row' + (st && st.cd ? ' active' : '') + '" data-cd="1">' + CD_ICON +
        '<span class="fr-name">' + esc(c.album ? (c.artist ? c.artist + ' — ' : '') + c.album : T('Ses CD\'si')) + '</span><span class="fr-count">' + c.tracks + ' parça</span></div>');
    }
    if (folders.playlists && folders.playlists.length) {       // çalma listeleri (Favoriler + kullanıcının listeleri)
      html.push('<div class="folder-source-label">Çalma listeleri</div>');
      html.push('<div class="folder-row pl-new-row" data-new="1"><svg class="fr-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>' +
        '<span class="fr-name">Yeni çalma listesi</span><span class="fr-count">şarkı seç</span></div>');
      folders.playlists.forEach(pl => {
        const n = pl.available < pl.count ? pl.available + ' / ' + pl.count : pl.count;
        html.push('<div class="folder-row' + (st && st.folder === pl.path ? ' active' : '') + (pl.available ? '' : ' pl-off') + '" data-path="' + esc(pl.path) + '">' + (pl.builtin ? PL_HEART : PL_ICON) +
          '<span class="fr-name' + (pl.builtin ? '' : ' no-i18n') + '">' + esc(pl.builtin ? T(pl.name) : pl.name) + '</span><span class="fr-count">' + n + ' şarkı</span>' +
          (pl.builtin ? '' : '<button class="fr-del" data-del="' + esc(pl.id) + '" aria-label="Listeyi sil">' + TRASH + '</button>') + '</div>');
      });
    }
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
    if (window.Marquee) Marquee.scan(folderListEl, '.fr-name');     // sığmayan uzun klasör / liste adları kayar
  }
  folderListEl.addEventListener('click', e => {
    const cdRow = e.target.closest('.folder-row[data-cd]');
    if (cdRow) { folderModal.classList.remove('open'); run(api('cd', {})).then(() => loadQueue()); return; }
    const del = e.target.closest('.fr-del');
    if (del) {                                           // listeyi sil: iki dokunuşla (şarkı dosyalarına dokunulmaz)
      e.stopPropagation();
      if (!del.classList.contains('sure')) { del.classList.add('sure'); del.innerHTML = '<span>' + T('Sil?') + '</span>'; setTimeout(() => { if (del.isConnected) renderFolders(); }, 4000); return; }
      fetch('/api/music/playlists/' + encodeURIComponent(del.dataset.del), { method: 'DELETE' }).then(() => { toast(T('Liste silindi')); loadFolders(); }).catch(() => {});
      return;
    }
    if (e.target.closest('.folder-row[data-new]')) {      // yeni liste: Sıradakiler seçim modunda açılır
      folderModal.classList.remove('open');
      if (st && (st.cd || st.dlna)) { toast(T('CD ve ağdan gelen şarkılar listeye eklenemez; önce bir klasör seç')); return; }
      if (!queue.length) { toast(T('Önce şarkıların olduğu bir klasör seç')); return; }
      if (!queuePanel.classList.contains('open')) $('queueBtn').click();
      closeSwipe(); selFiles.clear(); setSelMode(true, true);
      return;
    }
    const row = e.target.closest('.folder-row[data-path]');
    if (!row) return;
    if (row.classList.contains('pl-off')) { toast(T('Bu listedeki şarkılara ulaşılamıyor; diski takılı mı?')); return; }
    folderModal.classList.remove('open');
    run(api('folder', { path: row.dataset.path })).then(() => loadQueue());
  });
  function openFolders() {
    renderLibTabs();
    renderFolders();
    folderModal.classList.add('open');
    loadFolders();
    if (libTab && libTab !== 'folders') loadLib(libTab);
  }

  // ---------------------------------------------------------------- Klasörler · Sanatçılar · Albümler
  // Şarkı etiketlerinden (backend/music.py _index): sanatçı listesi (arama kutulu) -> sanatçı sayfası (albümleri kapaklarıyla +
  // albümsüz şarkıları), albüm ızgarası (en az 2 şarkılı albümler). Çalma klasörle aynı yoldan (POST /api/music/folder,
  // path = "artist:..." / "album:..."): karışık, tekrar, kaldığı yer, klasörleri karışık çal aynen çalışır.
  var libTab = 'folders', libArtist = null, libQ = '';
  const libData = { artists: null, albums: null, genres: null, years: null, recent: null };
  const TAG_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/></svg>';
  const CAL_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></svg>';
  const NEW_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.8 4.7L18.5 9l-4.7 1.8L12 15.5l-1.8-4.7L5.5 9l4.7-1.3z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg>';
  const ART_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>';
  const NOTE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg>';
  try { libTab = localStorage.getItem('mh_lib_tab') || 'folders'; } catch (e) { /* yok */ }
  const libStyle = document.createElement('style');
  libStyle.textContent =
    // kütüphane penceresi tam ekran (liste paneli gibi): ızgaralar geniş ekrana göre
    '#view-music #folderModal { align-items: stretch; justify-content: stretch; backdrop-filter: none; }' +
    '#view-music #folderModal .modal-card { width: 100%; height: 100%; max-height: none; border-radius: 20px 20px 0 0; border-width: 1px 0 0; padding: 26px 40px 20px;' +
    '  background: #101012; transform: translateY(24px); transition: transform .26s cubic-bezier(.4,0,.2,1); }' +
    '#view-music #folderModal.open .modal-card { transform: none; }' +
    '#view-music #folderModal .lib-grid { grid-template-columns: repeat(6, 1fr); gap: 18px; }' +
    '#view-music #folderModal .lib-years { grid-template-columns: repeat(8, 1fr); }' +
    '#view-music #folderModal .modal-title { display: none; }' +
    '#view-music .lib-tabs { display: flex; gap: 8px; }' +
    '#view-music .lib-tabs button { height: 46px; padding: 0 20px; border-radius: 999px; border: 1px solid var(--border); background: var(--panel-2); color: var(--text-2);' +
    '  font: 500 17px "IBM Plex Sans", sans-serif; display: flex; align-items: center; gap: 8px; cursor: pointer; }' +
    '#view-music .lib-tabs button svg { width: 20px; height: 20px; }' +
    '#view-music .lib-tabs button.on { background: #F5F4F1; color: #111; border-color: #F5F4F1; }' +
    '#view-music .lib-search { display: none; align-items: center; gap: 10px; height: 52px; padding: 0 16px; border-radius: 14px; border: 1px solid var(--border); background: #0f0f12; flex: none; }' +
    '#view-music .lib-search.on { display: flex; } #view-music .lib-search svg { width: 20px; height: 20px; color: var(--text-3); flex: none; }' +
    '#view-music .lib-search input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; color: var(--text); font: 500 18px "IBM Plex Sans", sans-serif; }' +
    '#view-music .lib-av { width: 42px; height: 42px; border-radius: 50%; flex: none; display: grid; place-items: center; background: rgba(var(--accent-rgb),.14); color: var(--accent);' +
    '  font: 600 18px "Space Grotesk", sans-serif; }' +
    '#view-music .lib-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 16px; padding: 6px 2px 10px; }' +
    '#view-music .lib-album { display: flex; flex-direction: column; gap: 6px; min-width: 0; cursor: pointer; }' +
    '#view-music .la-cover { position: relative; aspect-ratio: 1; border-radius: 12px; overflow: hidden; background: #1d1d23; display: grid; place-items: center; color: var(--text-4); border: 2px solid transparent; }' +
    '#view-music .la-cover svg { width: 40%; height: 40%; } #view-music .la-cover img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }' +
    '#view-music .lib-album.active .la-cover { border-color: var(--accent); }' +
    '#view-music .hires-badge { position: absolute; right: 7px; bottom: 7px; width: 23%; max-width: 44px; aspect-ratio: 1; z-index: 1; border-radius: 3px;' +
    '  background: url(/icons/hires-audio.svg) center / contain no-repeat; box-shadow: 0 2px 8px rgba(0,0,0,.55); pointer-events: none; }' +
    '#view-music .hires-badge.row { position: static; width: 30px; flex: none; margin-left: 4px; box-shadow: none; }' +
    '#view-music .lib-album b { font-size: 16px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
    '#view-music .lib-album small { font-size: 14px; color: var(--text-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: -3px; }' +
    '#view-music .lib-head { display: flex; align-items: center; gap: 14px; padding: 2px 0 8px; }' +
    '#view-music .lib-back { width: 50px; height: 50px; flex: none; border-radius: 14px; border: 1px solid var(--border); background: var(--panel-2); color: var(--text); font-size: 24px; cursor: pointer; }' +
    '#view-music .lib-head .lh-t { flex: 1; min-width: 0; } #view-music .lib-head b { display: block; font: 600 22px "Space Grotesk", sans-serif; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
    '#view-music .lib-head small { font-size: 15px; color: var(--text-3); }' +
    '#view-music .lib-play { height: 50px; padding: 0 20px; border-radius: 14px; border: 0; background: var(--accent); color: #1a1208; font: 600 17px "IBM Plex Sans", sans-serif; cursor: pointer; flex: none; }' +
    '#view-music .lib-empty { padding: 30px 6px; color: var(--text-3); font-size: 17px; }' +
    '#view-music .lib-tabs { flex-wrap: nowrap; } #view-music .lib-tabs button { padding: 0 16px; }' +
    '#view-music .lib-years { display: grid; grid-template-columns: repeat(6, 1fr); gap: 10px; padding: 2px 2px 8px; }' +
    '#view-music .lib-year { height: 64px; border-radius: 14px; border: 1px solid var(--border); background: var(--panel-2); display: flex; flex-direction: column;' +
    '  align-items: center; justify-content: center; gap: 2px; cursor: pointer; }' +
    '#view-music .lib-year b { font: 600 20px "Space Grotesk", sans-serif; } #view-music .lib-year small { font-size: 13px; color: var(--text-3); }' +
    '#view-music .lib-year.active { border-color: var(--accent); color: var(--accent); }';
  document.head.appendChild(libStyle);
  const libTabsEl = document.createElement('div');
  libTabsEl.className = 'lib-tabs';
  folderModal.querySelector('.modal-title').after(libTabsEl);
  const libSearch = document.createElement('div');
  libSearch.className = 'lib-search';
  libSearch.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg><input type="text" autocomplete="off" spellcheck="false">';
  folderListEl.parentNode.insertBefore(libSearch, folderListEl);
  const libInput = libSearch.querySelector('input');
  function renderLibTabs() {
    libTabsEl.innerHTML = [['folders', 'Klasörler', FOLDER_ICON], ['artists', 'Sanatçılar', ART_ICON], ['albums', 'Albümler', NOTE_ICON],
      ['genres', 'Türler', TAG_ICON], ['years', 'Yıllar', CAL_ICON], ['recent', 'Yeni', NEW_ICON]].map(t =>
      '<button class="' + (libTab === t[0] ? 'on' : '') + '" data-tab="' + t[0] + '">' + t[2].replace(/class="[^"]*"/, '') + '<span>' + esc(T(t[1])) + '</span></button>').join('');
    libSearch.classList.toggle('on', libTab !== 'folders' && !libArtist);
    libInput.placeholder = T({ albums: 'Albüm ya da sanatçı ara', recent: 'Albüm ya da sanatçı ara', genres: 'Tür ara', years: 'Yıl ara' }[libTab] || 'Sanatçı ara');
  }
  libTabsEl.addEventListener('click', e => {
    const b = e.target.closest('[data-tab]'); if (!b) return;
    libTab = b.dataset.tab; libArtist = null; libQ = ''; libInput.value = '';
    try { localStorage.setItem('mh_lib_tab', libTab); } catch (err) { /* yok */ }
    renderLibTabs(); renderFolders();
    if (libTab !== 'folders') loadLib(libTab);
  });
  libInput.addEventListener('input', () => { libQ = libInput.value.trim().toLocaleLowerCase('tr'); renderLib(); });
  function loadLib(kind) {
    fetch('/api/music/library/' + kind).then(r => r.json()).then(d => { libData[kind] = d.items || []; if (libTab === kind && !libArtist) renderLib(); }).catch(() => {});
  }
  function thumb(file) { return '/api/music/thumb?file=' + encodeURIComponent(file); }
  function albumCard(a) {
    return '<div class="lib-album' + (st && st.folder === a.key ? ' active' : '') + '" data-key="' + esc(a.key) + '"><div class="la-cover">' + NOTE_ICON +
      '<img loading="lazy" alt="" src="' + thumb(a.cover) + '" onerror="this.remove()">' + (a.hires ? '<i class="hires-badge" title="Hi-Res Audio"></i>' : '') + '</div><b class="no-i18n">' + esc(a.name) + '</b>' +
      '<small class="no-i18n">' + esc([libArtist ? '' : a.artist, a.year].filter(Boolean).join(' · ') || T('{n} şarkı', { n: a.songs })) + '</small></div>';
  }
  function renderLib() {
    if (libArtist) { renderArtist(); return; }
    const items = libData[libTab];
    if (!items) { folderListEl.innerHTML = '<div class="folder-source-label">' + esc(T('Yükleniyor…')) + '</div>'; return; }
    const q = libQ;
    if (libTab === 'artists') {
      const list = items.filter(a => !q || a.name.toLocaleLowerCase('tr').includes(q));
      folderListEl.innerHTML = list.length ? list.slice(0, 500).map(a =>
        '<div class="folder-row' + (st && st.folder === a.key ? ' active' : '') + '" data-artist="' + esc(a.name) + '"><span class="lib-av no-i18n">' + esc((a.name.trim()[0] || '?').toLocaleUpperCase('tr')) + '</span>' +
        '<span class="fr-name no-i18n">' + esc(a.name) + '</span><span class="fr-count">' + esc(T('{n} şarkı', { n: a.songs })) + (a.albums ? ' · ' + esc(T('{n} albüm', { n: a.albums })) : '') + '</span></div>').join('')
        : '<div class="lib-empty">' + esc(T(q ? 'Eşleşen sanatçı yok' : 'Sanatçı bilgisi olan şarkı yok')) + '</div>';
    } else if (libTab === 'genres') {
      const list = items.filter(a => !q || a.name.toLocaleLowerCase('tr').includes(q));
      folderListEl.innerHTML = list.length ? list.map(a =>
        '<div class="folder-row' + (st && st.folder === a.key ? ' active' : '') + '" data-set="' + esc(a.key) + '" data-name="' + esc(a.name) + '"><span class="lib-av">' + TAG_ICON.replace('<svg ', '<svg width="20" height="20" ') + '</span>' +
        '<span class="fr-name no-i18n">' + esc(a.name) + '</span><span class="fr-count">' + esc(T('{n} şarkı', { n: a.songs })) + '</span></div>').join('')
        : '<div class="lib-empty">' + esc(T(q ? 'Eşleşen tür yok' : 'Şarkılarda tür bilgisi yok (tür etiketi)')) + '</div>';
    } else if (libTab === 'years') {
      const list = items.filter(a => !q || a.name.includes(q)), groups = [];
      list.forEach(a => { const g = groups[groups.length - 1]; if (g && g.d === a.decade) g.items.push(a); else groups.push({ d: a.decade, items: [a] }); });
      folderListEl.innerHTML = groups.length ? groups.map(g => '<div class="folder-source-label">' + esc(decadeName(g.d)) + '</div><div class="lib-years">' +
        g.items.map(a => '<div class="lib-year' + (st && st.folder === a.key ? ' active' : '') + '" data-set="' + esc(a.key) + '" data-name="' + esc(a.name) + '"><b class="no-i18n">' + esc(a.name) +
          '</b><small>' + esc(T('{n} şarkı', { n: a.songs })) + '</small></div>').join('') + '</div>').join('')
        : '<div class="lib-empty">' + esc(T(q ? 'Eşleşen yıl yok' : 'Şarkılarda yıl bilgisi yok (tarih etiketi)')) + '</div>';
    } else {
      const list = items.filter(a => !q || (a.name + ' ' + a.artist).toLocaleLowerCase('tr').includes(q));
      folderListEl.innerHTML = list.length ? '<div class="lib-grid">' + list.map(albumCard).join('') + '</div>'
        : '<div class="lib-empty">' + esc(T(q ? 'Eşleşen albüm yok' : libTab === 'recent' ? 'Henüz albüm yok' : 'En az iki şarkılı albüm bulunamadı (albüm etiketleri)')) + '</div>';
    }
  }
  function renderArtist() {
    const a = libArtist;
    if (!a.loaded) { folderListEl.innerHTML = '<div class="folder-source-label">' + esc(T('Yükleniyor…')) + '</div>'; return; }
    let h = '<div class="lib-head"><button class="lib-back" aria-label="Geri">‹</button><div class="lh-t"><b class="no-i18n">' + esc(a.name) + '</b><small>' +
      esc(T('{n} şarkı', { n: a.songs })) + (a.albums.length ? ' · ' + esc(T('{n} albüm', { n: a.albums.length })) : '') + '</small></div>' +
      '<button class="lib-play" data-play="' + esc(a.key) + '">▶ ' + esc(T('Tümünü çal')) + '</button></div>';
    if (a.albums.length) h += '<div class="folder-source-label">' + esc(T('Albümler')) + '</div><div class="lib-grid">' + a.albums.map(albumCard).join('') + '</div>';
    if (a.singles.length) h += '<div class="folder-source-label">' + esc(T('Şarkılar')) + '</div>' + a.singles.map(sg =>
      '<div class="folder-row' + (st && st.song && st.song.file === sg.file ? ' active' : '') + '" data-single="' + esc(sg.file) + '">' + NOTE_ICON.replace('<svg ', '<svg class="fr-icon" ') +
      '<span class="fr-name no-i18n">' + esc(sg.title + (a.set && sg.artist ? ' — ' + sg.artist : '')) + '</span>' + (sg.hires ? '<i class="hires-badge row"></i>' : '') + '<span class="fr-count">' + fmt(sg.duration) + '</span></div>').join('');
    folderListEl.innerHTML = h;
  }
  function openArtist(name) {
    libArtist = { name: name, loaded: false };
    renderLibTabs(); renderArtist(); folderListEl.scrollTop = 0;
    fetch('/api/music/library/artist?name=' + encodeURIComponent(name)).then(r => r.json()).then(d => {
      if (!libArtist || libArtist.name !== name) return;
      libArtist = Object.assign({ loaded: true, albums: [], singles: [] }, d); renderArtist();
    }).catch(() => {});
  }
  function decadeName(d) {                           // 1990'lar, 2000'ler, 2010'lar (Türkçe ünlü uyumu: onlar basamağının okunuşuna göre)
    if (window.I18N && I18N.lang === 'en') return d + 's';
    return d + (['1', '3', '4', '6', '9'].indexOf(d.charAt(2)) >= 0 ? "'lar" : "'ler");
  }
  function openSet(key, name) {                      // tür / yıl sayfası: şarkılar, "Tümünü çal"
    libArtist = { name: name, key: key, set: true, loaded: false };
    renderLibTabs(); renderArtist(); folderListEl.scrollTop = 0;
    fetch('/api/music/library/set?key=' + encodeURIComponent(key)).then(r => r.json()).then(d => {
      if (!libArtist || libArtist.key !== key) return;
      libArtist = { name: name, key: key, set: true, loaded: true, songs: d.songs || 0, albums: [], singles: d.items || [] }; renderArtist();
    }).catch(() => {});
  }
  function playSet(key, file) {
    folderModal.classList.remove('open');
    run(api('folder', file ? { path: key, file: file } : { path: key })).then(() => loadQueue());
  }
  // sanatçı / albüm dokunuşları: klasör satırlarının dinleyicisinden önce (yakalama evresi)
  folderListEl.addEventListener('click', e => {
    if (libTab === 'folders') return;
    const art = e.target.closest('[data-artist]'), alb = e.target.closest('.lib-album'), back = e.target.closest('.lib-back'),
      play = e.target.closest('[data-play]'), single = e.target.closest('[data-single]'), set = e.target.closest('[data-set]');
    if (!(art || alb || back || play || single || set)) return;
    e.stopImmediatePropagation();
    if (back) { libArtist = null; renderLibTabs(); renderLib(); return; }
    if (art) { openArtist(art.dataset.artist); return; }
    if (set) { openSet(set.dataset.set, set.dataset.name); return; }
    if (alb) { playSet(alb.dataset.key); return; }
    if (play) { playSet(play.dataset.play); return; }
    if (single) playSet(libArtist.key, single.dataset.single);
  }, true);
  $('folderSelectBtn').addEventListener('click', openFolders);
  $('folderModalClose').addEventListener('click', () => folderModal.classList.remove('open'));
  folderModal.addEventListener('click', e => { if (e.target === folderModal) folderModal.classList.remove('open'); });

  // ---------------------------------------------------------------- canlı
  // ---------------------------------------------------------------- Sözler kartı: şarkı sözleri + sanatçı bilgisi
  // Sözler: .lrc / gömülü etiket, yoksa internetten (backend/lyrics.py). Zaman damgalı sözlerde çalan satır vurgulanır
  // ve liste kendiliğinden kayar; satıra dokununca şarkı oraya atlar. Sanatçı bilgisi Vikipedi'den.
  const lyrBtn = document.createElement('button');
  lyrBtn.className = 'icon-btn toggle-btn';
  lyrBtn.id = 'lyricsBtn';
  lyrBtn.setAttribute('aria-label', 'Sözler');
  lyrBtn.dataset.label = 'Sözler';
  lyrBtn.innerHTML = '<svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h12M4 11h9M4 16h6"/><path d="M17 17V8l4-1v8"/><circle cx="15" cy="17" r="2"/><circle cx="19" cy="15" r="2"/></svg>';
  favBtn.parentNode.insertBefore(lyrBtn, favBtn);
  const lyrCard = document.createElement('div');
  lyrCard.id = 'lyricsCard';
  lyrCard.innerHTML =
    '<div class="ly-head"><div class="ly-ht"><div class="ly-title no-i18n"></div><div class="ly-sub no-i18n"></div></div>' +
    '<button class="ly-close" aria-label="Kapat"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg></button></div>' +
    '<div class="ly-body"><div class="ly-lyrics"><div class="ly-lines no-i18n"></div></div>' +
    '<div class="ly-artist"><div class="la-img"></div><div class="la-name no-i18n"></div><div class="la-desc no-i18n"></div><div class="la-text no-i18n"></div><div class="la-src"></div></div></div>';
  (__VIEW.querySelector('.screen') || __VIEW).appendChild(lyrCard);
  const lyrStyle = document.createElement('style');
  lyrStyle.textContent =
    '#view-music #lyricsCard { position: absolute; inset: 18px; z-index: 40; display: none; flex-direction: column; gap: 14px; padding: 22px 26px 24px; border-radius: 24px;' +
    '  background: #101014; border: 1px solid rgba(255,255,255,.12); box-shadow: 0 30px 90px rgba(0,0,0,.7); }' +
    '#view-music #lyricsCard.open { display: flex; }' +
    '#view-music .side-controls.end { gap: 30px; }' +
    '#view-music #lyricsBtn { color: var(--text); }' +
    '#view-music .ly-head { display: flex; align-items: center; gap: 16px; flex: none; }' +
    '#view-music .ly-ht { flex: 1; min-width: 0; }' +
    '#view-music .ly-title { font: 600 28px "Space Grotesk", sans-serif; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
    '#view-music .ly-sub { font-size: 18px; color: #8C8C93; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
    '#view-music .ly-close { width: 58px; height: 58px; flex: none; border-radius: 15px; border: 1px solid rgba(255,255,255,.14); background: rgba(255,255,255,.06); color: #F5F4F1; display: grid; place-items: center; }' +
    '#view-music .ly-body { flex: 1; min-height: 0; display: flex; gap: 22px; }' +
    '#view-music .ly-lyrics { position: relative; flex: 1.35; min-width: 0; overflow-y: auto; border-radius: 16px; background: rgba(255,255,255,.03); padding: 8px 26px; scrollbar-width: none; }' +
    '#view-music .ly-lyrics::-webkit-scrollbar { display: none; }' +
    '#view-music .ly-lines { padding: 190px 0; }' +
    '#view-music .ly-lines.plain { padding: 16px 0; }' +
    '#view-music .ly-line { font: 500 25px/1.35 "IBM Plex Sans", sans-serif; color: rgba(245,244,241,.34); padding: 9px 0; transition: color .25s ease, transform .25s ease; transform-origin: left center; }' +
    '#view-music .ly-line.on { color: var(--accent); transform: scale(1.06); }' +
    '#view-music .ly-line.past { color: rgba(245,244,241,.55); }' +
    '#view-music .ly-lines.plain .ly-line { color: #D8D8DC; font-size: 22px; padding: 4px 0; min-height: 14px; }' +
    '#view-music .ly-note { color: #8C8C93; font-size: 20px; text-align: center; padding: 150px 20px 0; line-height: 1.5; }' +
    '#view-music .ly-artist { flex: 1; min-width: 0; overflow-y: auto; border-radius: 16px; background: rgba(255,255,255,.03); padding: 20px 22px; display: flex; flex-direction: column; gap: 10px; scrollbar-width: none; }' +
    '#view-music .ly-artist::-webkit-scrollbar { display: none; }' +
    '#view-music .la-img { width: 100%; height: 210px; flex: none; border-radius: 14px; background: #1a1a1f center 22% / cover no-repeat; display: none; }' +
    '#view-music .la-img.on { display: block; }' +
    '#view-music .la-name { font: 600 24px "Space Grotesk", sans-serif; }' +
    '#view-music .la-desc { font-size: 16px; color: var(--accent); margin-top: -6px; }' +
    '#view-music .la-text { font-size: 17.5px; line-height: 1.55; color: #C9C9CE; white-space: pre-line; }' +
    '#view-music .la-src { font-size: 14px; color: #6f6f78; margin-top: auto; padding-top: 8px; }';
  document.head.appendChild(lyrStyle);
  const lyLines = lyrCard.querySelector('.ly-lines'), lyBox = lyrCard.querySelector('.ly-lyrics');
  let lyr = { file: null, synced: [], idx: -1, timer: null, touchAt: 0, seq: 0 };
  function lyrNote(text) { lyLines.className = 'ly-lines plain'; lyLines.innerHTML = '<div class="ly-note i18n">' + esc(text) + '</div>'; }
  function lyrLoad() {
    const song = st && st.song;
    if (!song) { lyrCard.querySelector('.ly-title').textContent = ''; lyrCard.querySelector('.ly-sub').textContent = ''; lyrNote(T('Çalan şarkı yok')); return; }
    if (lyr.file === song.file) return;
    lyr.file = song.file; lyr.synced = []; lyr.idx = -1;
    lyrCard.classList.remove('has-sync');
    const my = ++lyr.seq;
    lyrCard.querySelector('.ly-title').textContent = song.title || song.file.split('/').pop();
    lyrCard.querySelector('.ly-sub').textContent = [song.artist, song.album].filter(Boolean).join(' · ');
    lyrNote(T('Sözler aranıyor…'));
    const q = '/api/music/lyrics?file=' + encodeURIComponent(song.file) + '&title=' + encodeURIComponent(song.title || '') +
      '&artist=' + encodeURIComponent(song.artist || '') + '&duration=' + (song.duration || 0);
    fetch(q).then(r => r.json()).then(d => {
      if (my !== lyr.seq) return;
      if (d.synced && d.synced.length) {
        lyr.synced = d.synced;
        lyrCard.classList.add('has-sync');
        if (lf.classList.contains('open')) lfBuild();
        lyLines.className = 'ly-lines';
        lyLines.innerHTML = d.synced.map((l, i) => '<div class="ly-line" data-i="' + i + '">' + (esc(l.text) || '♪') + '</div>').join('');
        lyBox.scrollTop = 0;
        lyrTick(true); setTimeout(() => lyrTick(true), 200);
      } else if (d.plain) {
        lfCloseFull();
        lyLines.className = 'ly-lines plain';
        lyLines.innerHTML = d.plain.split('\n').map(l => '<div class="ly-line">' + esc(l) + '</div>').join('');
        lyBox.scrollTop = 0;
      } else {
        lfCloseFull();
        lyrNote(T(d.error === 'busy' ? 'Söz servisi şu an cevap vermiyor. Kartı kapatıp biraz sonra yeniden aç.' : d.error ? 'Sözler aranamadı: internet bağlantısı yok' : 'Bu şarkının sözleri bulunamadı'));
        if (d.error) lyr.file = null;                              // kart yeniden açılınca tekrar denensin
      }
      // etiketler ters olabilir (sanatçı "şarkı adı" alanında): ikinci aday olarak diğer alan da gönderilir
      lyrArtist(d.artist || song.artist || '', [d.alt, song.artist, song.title, d.title].filter(x => x && x !== d.artist)[0] || '');
    }).catch(() => { if (my === lyr.seq) { lyrNote(T('Sözler aranamadı: internet bağlantısı yok')); lyr.file = null; } });
  }
  let lyrArtistName = null;
  function lyrArtist(name, alt) {
    const box = lyrCard.querySelector('.ly-artist'), set = (c, t) => { box.querySelector(c).textContent = t || ''; };
    if (name === lyrArtistName) return;
    lyrArtistName = name;
    box.querySelector('.la-img').classList.remove('on');
    set('.la-name', name); set('.la-desc', ''); set('.la-text', name ? T('Sanatçı bilgisi aranıyor…') : T('Sanatçı adı bilinmiyor')); set('.la-src', '');
    if (!name && !alt) return;
    fetch('/api/music/artist?name=' + encodeURIComponent(name) + '&alt=' + encodeURIComponent(alt || '')).then(r => r.json()).then(a => {
      if (name !== lyrArtistName) return;
      if (!a.found) { set('.la-text', T(a.error === 'busy' ? 'Bilgi servisi şu an cevap vermiyor.' : a.error ? 'Bilgi alınamadı: internet bağlantısı yok' : 'Bu sanatçı hakkında bilgi bulunamadı')); if (a.error) lyrArtistName = null; return; }
      set('.la-name', a.name); set('.la-desc', a.description ? a.description.charAt(0).toLocaleUpperCase('tr') + a.description.slice(1) : '');
      set('.la-text', a.text); set('.la-src', T('Kaynak: Vikipedi'));
      const img = box.querySelector('.la-img');
      if (a.image) { img.style.backgroundImage = "url('" + a.image.replace(/'/g, "%27") + "')"; img.classList.add('on'); }
      box.scrollTop = 0;
    }).catch(() => { if (name === lyrArtistName) set('.la-text', T('Bilgi alınamadı: internet bağlantısı yok')); });
  }
  function lyrTick(force) {
    if (!lyr.synced.length) return;
    const pos = position();
    if (pos == null) return;
    let i = -1;
    for (let k = 0; k < lyr.synced.length && lyr.synced[k].t <= pos + 0.25; k++) i = k;
    if (i === lyr.idx && !force) return;
    lyr.idx = i;
    lfShow(i);
    const rows = lyLines.children;
    for (let k = 0; k < rows.length; k++) { rows[k].classList.toggle('on', k === i); rows[k].classList.toggle('past', k < i); }
    if (Date.now() - lyr.touchAt < 4000) return;                 // kullanıcı listeyi elle kaydırıyor: karışma
    const row = rows[Math.max(0, i)];
    if (row) lyBox.scrollTo({ top: row.offsetTop - lyBox.clientHeight / 2 + row.offsetHeight / 2, behavior: force ? 'auto' : 'smooth' });
  }
  function lyrOpen() { lyrCard.classList.add('open'); lyr.touchAt = 0; lyrLoad(); lyrTick(true); setTimeout(() => lyrTick(true), 350); clearInterval(lyr.timer); lyr.timer = setInterval(lyrTick, 250); }
  function lyrClose() { lfCloseFull(); lyrCard.classList.remove('open'); clearInterval(lyr.timer); lyr.timer = null; }
  lyrBtn.addEventListener('click', () => { if (!(st && st.cd)) lyrOpen(); });
  lyrCard.querySelector('.ly-close').addEventListener('click', lyrClose);
  ['pointerdown', 'wheel'].forEach(ev => lyBox.addEventListener(ev, () => { lyr.touchAt = Date.now(); }, { passive: true }));
  lyLines.addEventListener('click', e => {
    const row = e.target.closest('.ly-line[data-i]');
    if (!row || !lyr.synced.length) return;
    lyr.touchAt = 0;
    run(api('seek', { seconds: Math.max(0, lyr.synced[+row.dataset.i].t - 0.2) }));
  });

  // ---------------------------------------------------------------- Tam ekran sözler: arkada kapağın bulanık hâli, ortada çalan satır büyük.
  // Zaman damgalı sözlerde açılır (kartın başındaki düğme). Geçiş biçimi seçilebilir (üstteki düğme ya da sağa / sola kaydırma).
  const LF_MODES = [
    ['scroll', 'Yukarı kayan'], ['slide', 'Yandan kayan'], ['fade', 'Yakınlaşan'], ['flip', 'Dönen'], ['blur', 'Netleşen'],
    ['words', 'Kelime kelime'], ['type', 'Daktilo'], ['karaoke', 'Karaoke'], ['drop', 'Düşen'], ['wave', 'Dalga'],
  ];
  const lfBtn = document.createElement('button');
  lfBtn.className = 'ly-full';
  lfBtn.setAttribute('aria-label', 'Tam ekran');
  lfBtn.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
  lyrCard.querySelector('.ly-head').insertBefore(lfBtn, lyrCard.querySelector('.ly-close'));
  const lf = document.createElement('div');
  lf.id = 'lyricsFull';
  lf.innerHTML = '<div class="lf-bg"></div><div class="lf-shade"></div><div class="lf-stage no-i18n"></div><div class="lf-foot no-i18n"></div>' +
    '<div class="lf-top"><button class="lf-mode"></button><button class="lf-close" aria-label="Kapat"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg></button></div>';
  (__VIEW.querySelector('.screen') || __VIEW).appendChild(lf);
  const lfStyle = document.createElement('style');
  lfStyle.textContent =
    '#view-music .ly-full { width: 58px; height: 58px; flex: none; border-radius: 15px; border: 1px solid rgba(255,255,255,.14); background: rgba(255,255,255,.06); color: #F5F4F1; display: none; place-items: center; }' +
    '#view-music #lyricsCard.has-sync .ly-full { display: grid; }' +
    '#view-music #lyricsFull { position: absolute; inset: 0; z-index: 60; display: none; overflow: hidden; background: #05060a; }' +
    '#view-music #lyricsFull.open { display: block; }' +
    '#view-music .lf-bg { position: absolute; inset: -60px; background: #05060a center / cover no-repeat; filter: blur(34px) saturate(1.3); opacity: .55; transform: scale(1.1); }' +
    '#view-music .lf-shade { position: absolute; inset: 0; background: radial-gradient(ellipse at 50% 50%, rgba(0,0,0,.25), rgba(0,0,0,.78)); }' +
    '#view-music .lf-top { position: absolute; top: 22px; right: 24px; display: flex; gap: 12px; z-index: 3; }' +
    '#view-music .lf-top button { height: 56px; min-width: 56px; padding: 0 18px; border-radius: 15px; border: 1px solid rgba(255,255,255,.16); background: rgba(0,0,0,.35); color: #F5F4F1;' +
    '  font: 500 18px "IBM Plex Sans", sans-serif; display: grid; place-items: center; }' +
    '#view-music .lf-close { padding: 0 !important; }' +
    '#view-music .lf-foot { position: absolute; left: 0; right: 0; bottom: 26px; text-align: center; font: 500 17px "IBM Plex Sans", sans-serif; color: rgba(245,244,241,.62);' +
    '  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding: 0 120px; z-index: 2; }' +
    '#view-music .lf-stage { position: absolute; left: 90px; right: 90px; top: 96px; bottom: 70px; z-index: 2; display: flex; flex-direction: column; align-items: center; justify-content: center;' +
    '  text-align: center; color: #F5F4F1; font-family: "IBM Plex Sans", sans-serif; }' +
    // ortak: önceki / çalan / sonraki satır
    '#view-music .lf-prev, #view-music .lf-next { font-size: 27px; line-height: 1.3; color: rgba(245,244,241,.4); min-height: 36px; max-width: 100%; transition: opacity .35s ease; }' +
    '#view-music .lf-cw { position: relative; width: 100%; height: 230px; margin: 22px 0; perspective: 900px; }' +
    '#view-music .lf-cur { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-size: 58px; font-weight: 600; line-height: 1.18;' +
    '  color: #F5F4F1; text-shadow: 0 0 30px rgba(120,190,255,.25); }' +
    '#view-music .lf-cur > span.t { display: inline-block; max-width: 100%; }' +
    '#view-music .lf-cur .w, #view-music .lf-cur .c { display: inline-block; white-space: pre; }' +
    // giriş / çıkış canlandırmaları
    '#view-music .lf-cur { animation-duration: .6s; animation-fill-mode: both; animation-timing-function: cubic-bezier(.22,.61,.36,1); }' +
    '@keyframes lfSlideIn { from { opacity: 0; transform: translateX(55%); } } @keyframes lfSlideOut { to { opacity: 0; transform: translateX(-55%); } }' +
    '@keyframes lfFadeIn { from { opacity: 0; transform: scale(.78); } } @keyframes lfFadeOut { to { opacity: 0; transform: scale(1.18); } }' +
    '@keyframes lfFlipIn { from { opacity: 0; transform: rotateX(-88deg); } } @keyframes lfFlipOut { to { opacity: 0; transform: rotateX(88deg); } }' +
    '@keyframes lfBlurIn { from { opacity: 0; filter: blur(16px); letter-spacing: .12em; } } @keyframes lfBlurOut { to { opacity: 0; filter: blur(16px); } }' +
    '@keyframes lfDropIn { from { opacity: 0; transform: translateY(-70%) scale(1.05); } 70% { transform: translateY(4%); } } @keyframes lfDropOut { to { opacity: 0; transform: translateY(70%); } }' +
    '@keyframes lfOut { to { opacity: 0; } }' +
    '@keyframes lfWordIn { from { opacity: 0; transform: translateY(34px); } }' +
    '@keyframes lfCharIn { from { opacity: 0; } }' +
    '@keyframes lfWave { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-10px); } }' +
    '#view-music .m-slide .lf-cur.in { animation-name: lfSlideIn; } #view-music .m-slide .lf-cur.out { animation-name: lfSlideOut; }' +
    '#view-music .m-fade .lf-cur.in { animation-name: lfFadeIn; } #view-music .m-fade .lf-cur.out { animation-name: lfFadeOut; }' +
    '#view-music .m-flip .lf-cur.in { animation-name: lfFlipIn; } #view-music .m-flip .lf-cur.out { animation-name: lfFlipOut; }' +
    '#view-music .m-blur .lf-cur.in { animation-name: lfBlurIn; animation-duration: .8s; } #view-music .m-blur .lf-cur.out { animation-name: lfBlurOut; }' +
    '#view-music .m-drop .lf-cur.in { animation-name: lfDropIn; animation-duration: .7s; } #view-music .m-drop .lf-cur.out { animation-name: lfDropOut; }' +
    '#view-music .m-words .lf-cur.out, #view-music .m-type .lf-cur.out, #view-music .m-karaoke .lf-cur.out, #view-music .m-wave .lf-cur.out { animation-name: lfOut; animation-duration: .3s; }' +
    '#view-music .m-words .lf-cur.in .w { animation: lfWordIn .5s cubic-bezier(.22,.61,.36,1) both; }' +
    '#view-music .m-type .lf-cur.in .c { animation: lfCharIn .05s linear both; }' +
    '#view-music .m-wave .lf-cur .w { animation: lfWordIn .5s cubic-bezier(.22,.61,.36,1) both, lfWave 1.6s ease-in-out infinite; }' +
    // karaoke: satır, süresi boyunca soldan sağa renklenir
    '#view-music .m-karaoke .lf-cur > span.t { color: transparent; -webkit-background-clip: text; background-clip: text;' +
    '  background-image: linear-gradient(90deg, var(--accent) 50%, rgba(245,244,241,.42) 50%); background-size: 200% 100%; background-position: 100% 0; animation: lfKara linear both; }' +
    '@keyframes lfKara { to { background-position: 0 0; } }' +
    // yukarı kayan liste
    '#view-music .m-scroll { justify-content: flex-start; overflow: hidden; -webkit-mask: linear-gradient(transparent, #000 22%, #000 78%, transparent); mask: linear-gradient(transparent, #000 22%, #000 78%, transparent); }' +
    '#view-music .lf-list { width: 100%; transition: transform .7s cubic-bezier(.22,.61,.36,1); }' +
    '#view-music .lf-l { font-size: 38px; font-weight: 600; line-height: 1.25; padding: 14px 0; color: rgba(245,244,241,.3); transform: scale(.86); transition: color .5s ease, transform .5s ease, opacity .5s ease; }' +
    '#view-music .lf-l.on { color: #F5F4F1; transform: scale(1.3); text-shadow: 0 0 30px rgba(120,190,255,.25); }' +
    '#view-music .lf-l.far { opacity: .45; }';
  document.head.appendChild(lfStyle);
  const lfStage = lf.querySelector('.lf-stage'), lfModeBtn = lf.querySelector('.lf-mode');
  let lfMode = 'scroll', lfIdx = -2, lfList = null, lfPrev = null, lfNext = null, lfCw = null;
  try { const m = localStorage.getItem('stm.lyricsMode'); if (LF_MODES.some(x => x[0] === m)) lfMode = m; } catch (e) { /* yoksa varsayılan */ }
  const lfText = i => (lyr.synced[i] && lyr.synced[i].text) || (i >= 0 && i < lyr.synced.length ? '♪' : '');
  function lfBuild() {
    lfStage.className = 'lf-stage no-i18n m-' + lfMode;
    lfModeBtn.textContent = T(LF_MODES.find(x => x[0] === lfMode)[1]);
    lfIdx = -2;
    if (lfMode === 'scroll') {
      lfStage.innerHTML = '<div class="lf-list">' + lyr.synced.map((l, i) => '<div class="lf-l" data-i="' + i + '">' + (esc(l.text) || '♪') + '</div>').join('') + '</div>';
      lfList = lfStage.firstChild;
    } else {
      lfStage.innerHTML = '<div class="lf-prev"></div><div class="lf-cw"></div><div class="lf-next"></div>';
      lfList = null; lfPrev = lfStage.querySelector('.lf-prev'); lfNext = lfStage.querySelector('.lf-next'); lfCw = lfStage.querySelector('.lf-cw');
    }
    const song = st && st.song;
    lf.querySelector('.lf-foot').textContent = song ? [song.title || song.file.split('/').pop(), song.artist].filter(Boolean).join('  /  ') : '';
    lf.querySelector('.lf-bg').style.backgroundImage = song ? "url('" + coverUrl(song.file).replace(/'/g, '%27') + "')" : '';
    lfShow(lyr.idx, true);
  }
  function lfCurHtml(i, elapsed) {
    const txt = lfText(i);
    if (lfMode === 'words' || lfMode === 'wave') {
      return '<span class="t">' + txt.split(/(\s+)/).map((w, k) => /^\s+$/.test(w) ? w : '<span class="w" style="animation-delay:' + (k * 0.06).toFixed(2) + 's' +
        (lfMode === 'wave' ? ',' + (0.5 + k * 0.09).toFixed(2) + 's' : '') + '">' + esc(w) + '</span>').join('') + '</span>';
    }
    if (lfMode === 'type') {
      const chars = Array.from(txt), step = Math.min(0.06, Math.max(0.015, lfDur(i) * 0.5 / Math.max(1, chars.length)));
      return '<span class="t">' + chars.map((c, k) => '<span class="c" style="animation-delay:' + (k * step - elapsed).toFixed(3) + 's">' + esc(c) + '</span>').join('') + '</span>';
    }
    if (lfMode === 'karaoke') {
      return '<span class="t" style="animation-duration:' + lfDur(i).toFixed(2) + 's;animation-delay:' + (-elapsed).toFixed(2) + 's">' + esc(txt) + '</span>';
    }
    return '<span class="t">' + esc(txt) + '</span>';
  }
  function lfDur(i) {
    const a = lyr.synced[i], b = lyr.synced[i + 1];
    return a && b ? Math.max(0.8, b.t - a.t) : 4;
  }
  function lfShow(i, force) {
    if (!lf.classList.contains('open') || (i === lfIdx && !force)) return;
    lfIdx = i;
    if (lfList) {
      const rows = lfList.children;
      for (let k = 0; k < rows.length; k++) { rows[k].classList.toggle('on', k === i); rows[k].classList.toggle('far', Math.abs(k - i) > 2); }
      const row = rows[Math.max(0, i)];
      if (row) lfList.style.transform = 'translateY(' + (lfStage.clientHeight / 2 - row.offsetTop - row.offsetHeight / 2) + 'px)';
      return;
    }
    const pos = position(), elapsed = i >= 0 && pos != null ? Math.max(0, pos - lyr.synced[i].t) : 0;
    lfPrev.textContent = lfText(i - 1); lfNext.textContent = lfText(i + 1);
    lfCw.querySelectorAll('.lf-cur').forEach(o => {
      if (force) { o.remove(); return; }
      o.classList.remove('in'); o.classList.add('out');
      setTimeout(() => o.remove(), 700);
    });
    const c = document.createElement('div');
    c.className = 'lf-cur' + (force && lfMode !== 'type' && lfMode !== 'karaoke' ? '' : ' in');
    c.innerHTML = lfCurHtml(i, force ? elapsed : 0);
    lfCw.appendChild(c);
    // uzun satır kutuya sığmazsa küçült
    const t = c.firstChild;
    if (t) for (let fs = 58; fs > 30 && t.offsetHeight > lfCw.clientHeight; fs -= 4) c.style.fontSize = fs - 4 + 'px';
  }
  function lfSetMode(dir) {
    const k = LF_MODES.findIndex(x => x[0] === lfMode);
    lfMode = LF_MODES[(k + dir + LF_MODES.length) % LF_MODES.length][0];
    try { localStorage.setItem('stm.lyricsMode', lfMode); } catch (e) { /* kaydedilemezse bu oturumda kalır */ }
    lfBuild();
  }
  function lfOpenFull() { if (!lyr.synced.length) return; lf.classList.add('open'); lfBuild(); setTimeout(() => lfShow(lyr.idx, true), 60); }
  function lfCloseFull() { lf.classList.remove('open'); lfStage.innerHTML = ''; lfList = null; }
  lfBtn.addEventListener('click', lfOpenFull);
  lf.querySelector('.lf-close').addEventListener('click', lfCloseFull);
  lfModeBtn.addEventListener('click', () => lfSetMode(1));
  let lfSx = null;
  lf.addEventListener('pointerdown', e => { lfSx = e.clientX; });
  lf.addEventListener('pointerup', e => {
    if (lfSx == null) return;
    const dx = e.clientX - lfSx; lfSx = null;
    if (Math.abs(dx) > 80 && !e.target.closest('.lf-top')) lfSetMode(dx < 0 ? 1 : -1);
  });

  // ---------------------------------------------------------------- ses CD'si çalarken: kapağın solundan çıkan dönen CD
  // (CD/DVD Kopyala sayfasındaki diskle aynı görünüm). Yalnız CD'den çalarken görünür; çalarken döner.
  const cdEl = document.createElement('div');
  cdEl.id = 'musicCd';
  cdEl.innerHTML = '<div class="mc-disc"></div><div class="mc-print"></div><div class="mc-sheen"></div><div class="mc-glare"></div>';
  screenEl.insertBefore(cdEl, screenEl.querySelector('.bg-scrim') ? screenEl.querySelector('.bg-scrim').nextSibling : screenEl.firstChild);
  const cdStyle = document.createElement('style');
  cdStyle.textContent =
    '#view-music #musicCd { position: absolute; z-index: 0; border-radius: 50%; opacity: 0; transform: translateX(120px) scale(.9); pointer-events: none;' +
    '  transition: opacity .5s ease, transform .6s cubic-bezier(.22,.61,.36,1); }' +
    '#view-music #musicCd.on { opacity: 1; transform: none; }' +
    '#view-music #musicCd > div { position: absolute; inset: 0; border-radius: 50%; }' +
    '#view-music .mc-disc { background: radial-gradient(circle, #050608 0 8.5%, #3a414d 8.6% 9.6%, #252a33 9.7% 15%, rgba(0,0,0,0) 15.1%),' +
    '  radial-gradient(circle, transparent 0 15%, #2c323d 15.1% 16%, #161a22 16.1% 97%, #3a414d 97.1% 100%); box-shadow: 0 20px 50px rgba(0,0,0,.6), inset 0 0 0 2px rgba(255,255,255,.08); }' +
    '#view-music .mc-print { background: #0e1220 url("icons/brand/stm-audio-cover.svg") center / 104% 104% no-repeat;' +
    '  -webkit-mask: radial-gradient(circle, transparent 0 16.5%, #000 16.7% 95.5%, transparent 95.7%); mask: radial-gradient(circle, transparent 0 16.5%, #000 16.7% 95.5%, transparent 95.7%);' +
    '  animation: musicCdSpin 14s linear infinite; animation-play-state: paused; }' +
    '#view-music #musicCd.spin .mc-print { animation-play-state: running; }' +
    '#view-music .mc-sheen { mix-blend-mode: screen; opacity: .28; background: conic-gradient(from 200deg, #3b2a55, #1d4a6b, #1f5a4a, #5a4a22, #4a2245, #23335f, #1f5550, #5a3a24, #3b2a55);' +
    '  -webkit-mask: radial-gradient(circle, transparent 0 16%, #000 16.2% 96.5%, transparent 96.7%); mask: radial-gradient(circle, transparent 0 16%, #000 16.2% 96.5%, transparent 96.7%); }' +
    '#view-music .mc-glare { background: linear-gradient(115deg, transparent 32%, rgba(255,255,255,.10) 45%, transparent 56%);' +
    '  -webkit-mask: radial-gradient(circle, transparent 0 16%, #000 16.2% 96.5%, transparent 96.7%); mask: radial-gradient(circle, transparent 0 16%, #000 16.2% 96.5%, transparent 96.7%); }' +
    '@keyframes musicCdSpin { to { transform: rotate(360deg); } }' +
    '#view-music .cd-mode #favBtn, #view-music .cd-mode #lyricsBtn, #view-music .dlna-mode #favBtn, #view-music .dlna-mode #lyricsBtn { opacity: .28; pointer-events: none; }' +
    '#view-music .dlna-mode .q-fav-btn { display: none !important; }' +
    '#view-music #cdEjectBtn { display: none; color: var(--text); }' +
    '#view-music .cd-mode #cdEjectBtn { display: inline-flex; }' +
    '#view-music #cdEjectBtn:disabled { opacity: .4; }' +
    '#view-music .cd-mode .q-fav-btn:not(.q-dl) { display: none !important; }' +   // CD'de kalp yok, kopyala düğmesi kalır
    '#view-music .q-dl { width: 56px !important; height: 56px !important; border-radius: 14px; color: var(--accent); background: rgba(var(--accent-rgb),.12) !important; }' +
    '#view-music .q-dl svg { width: 28px !important; height: 28px !important; }' +
    '#view-music .cd-mode #tabFavorites { opacity: .28; pointer-events: none; }' +
    '#view-music .art { z-index: 1; }';
  document.head.appendChild(cdStyle);
  // kapak görünümü (shell/cover-fx.js): kapağa basılı tut -> seçici. CD çalarken (kendi görseli var) düz görünüm.
  const coverFx = CoverFx({ view: __VIEW, screen: screenEl, art: artEl, key: 'cover_style',
    bg: () => artEl.classList.contains('has-cover') ? artEl.style.background : LOGO_BG,
    playing: () => !!(st && st.state === 'play'), disabled: () => !!(st && st.cd) });

  // CD'yi Çıkar: yalnız CD'den çalarken görünür. Çalmayı bırakır (MPD sürücüyü tutmasın), sonra tepsiyi açar.
  const ejectBtn = document.createElement('button');
  ejectBtn.className = 'icon-btn toggle-btn';
  ejectBtn.id = 'cdEjectBtn';
  ejectBtn.setAttribute('aria-label', "CD'yi Çıkar");
  ejectBtn.dataset.label = 'Çıkar';
  ejectBtn.innerHTML = '<svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4l8 10H4z"/><path d="M4 19h16"/></svg>';
  lyrBtn.parentNode.insertBefore(ejectBtn, lyrBtn);
  ejectBtn.addEventListener('click', () => {
    if (ejectBtn.disabled) return;
    ejectBtn.disabled = true;
    fetch('/api/disc/eject', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      .then(r => r.json().then(d => { if (!r.ok) throw new Error(d.error || 'Hata'); }))
      .catch(e => toast(T(e.message)))
      .then(() => { ejectBtn.disabled = false; });
  });
  function renderCd() {
    const on = !!(st && st.cd);
    if (on) {                                            // kapağın boyunda, yarısına yakını kapağın solundan taşar
      const a = artEl.getBoundingClientRect(), h = screenEl.getBoundingClientRect();
      if (a.width) {
        cdEl.style.width = cdEl.style.height = a.height + 'px';
        cdEl.style.top = (a.top - h.top) + 'px';
        cdEl.style.left = (a.left - h.left - a.width * 0.4) + 'px';
      }
    }
    cdEl.classList.toggle('on', on);
    // CD'den çalarken Favori ve Sözler kullanılmaz (CD parçası favorilere eklenmez, sözleri aranmaz)
    screenEl.classList.toggle('cd-mode', on);
    // ağdan (DLNA) gönderilen şarkıda da Favori ve Sözler kullanılmaz
    const net = !!(st && st.dlna);
    screenEl.classList.toggle('dlna-mode', net);
    if (net && lyrCard.classList.contains('open')) lyrClose();
    if (on && lyrCard.classList.contains('open')) lyrClose();
    cdEl.classList.toggle('spin', on && st.state === 'play');
    coverFx.render();
  }

  // sayfa gizliyken kapak ölçülemez (CD görseli boyutsuz kalıyordu): sayfa açılınca yeniden yerleştir
  new MutationObserver(() => { if (__VIEW.classList.contains('active')) requestAnimationFrame(renderCd); })
    .observe(__VIEW, { attributes: true, attributeFilter: ['class'] });
  window.addEventListener('player-layout', () => requestAnimationFrame(renderCd));    // çalar düzeni değişti: CD görseli kapağı izlesin
  Live.on('music', s => { st = s; render(); renderCd(); if (lyrCard.classList.contains('open')) { lyrLoad(); lyrTick(); } });
  // USB takılıp kütüphane güncellenince: klasörler ve (çalmıyorsa) son klasörün listesi yenilensin
  Live.on('music_library', () => { loadFolders(); if (!st || !st.active) loadQueue(); });
  Live.on('storage', () => { loadFolders(); if (!st || !st.active) loadQueue(); });
  Live.on('music_favorites', f => {
    queue.forEach(q => { if (q.file === f.file) q.favorite = f.favorite; });
    renderQueue();
  });

  // sayfa açılınca: klasörleri ve kuyruğu tazele (çalmaya kendiliğinden başlamaz)
  new MutationObserver(() => {
    if (__VIEW.classList.contains('active')) {
      loadFolders();
      loadQueue();                       // çalmıyorsa son klasörün şarkıları (çalmaya başlamaz)
      if (window.Marquee) setTimeout(() => [eyebrowEl, titleEl, albumEl, artistEl].concat(fmtRow.__html ? [fmtRow] : []).forEach(el => Marquee.refresh(el)), 350);
    } else {
      queuePanel.classList.remove('open');
      folderModal.classList.remove('open');
    }
  }).observe(__VIEW, { attributes: true, attributeFilter: ['class'] });

  $('homeBtn').addEventListener('click', () => showView('home'));
