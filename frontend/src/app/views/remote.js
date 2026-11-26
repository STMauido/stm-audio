  // Ayarlar > Kumanda: IR kumanda tuşlarını öğretme (backend remote.py, /api/remote). Simgeler tasarımdan kopyalandı
  // (remote-page.html); öğrenme gerçek alıcıdan: 'Öğren' -> kumandada tuşa bas -> kod kaydedilir, sıradakine geçilir.
  const svgIcons = {
    power: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v9"/><path d="M18.4 6.6a9 9 0 1 1-12.8 0"/></svg>',
    playpause: '<svg width="30" height="30" viewBox="0 0 24 24" fill="#fff"><path d="M8 5h4v14H8zM13 5h4v14h-4z"/></svg>',
    next: '<svg width="30" height="30" viewBox="0 0 24 24" fill="#fff"><path d="M16 6h2v12h-2zM5 6l9 6-9 6z"/></svg>',
    prev: '<svg width="30" height="30" viewBox="0 0 24 24" fill="#fff"><path d="M6 6h2v12H6zM19 6l-9 6 9 6z"/></svg>',
    up: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>',
    down: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12l7 7 7-7"/></svg>',
    left: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5M12 5l-7 7 7 7"/></svg>',
    right: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M12 5l7 7-7 7"/></svg>',
    ok: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/></svg>',
    home: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-7 9 7"/><path d="M5 10v9a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1v-9"/></svg>',
    back: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/></svg>',
    chup: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 11l5-5 5 5"/><path d="M7 17l5-5 5 5"/></svg>',
    chdown: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7l5 5 5-5"/><path d="M7 13l5 5 5-5"/></svg>',
    volup: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 5V4L8 9H4z"/><path d="M19 9v6M16 12h6"/></svg>',
    voldown: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 5V4L8 9H4z"/><path d="M16 12h6"/></svg>',
    mute: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 5V4L8 9H4z"/><path d="M17 9l6 6M23 9l-6 6"/></svg>',
    webradio: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11.5a8 8 0 0 1 16 0"/><path d="M7 13.8a4.5 4.5 0 0 1 10 0"/><circle cx="12" cy="16" r="1.6" fill="#fff" stroke="none"/><path d="M9 20h6"/></svg>',
    fmradio: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v6"/><path d="M8 5.5l4 3.5 4-3.5"/><rect x="4" y="10" width="16" height="11" rx="2"/><circle cx="9" cy="15.5" r="2"/><path d="M14 14h3M14 17h3"/></svg>',
    mp3: '<svg width="28" height="28" viewBox="0 0 24 24" fill="#fff"><path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg>',
    bluetooth: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7l10 10-5 5V2l5 5L7 17"/></svg>',
    youtube: '<svg width="26" height="26" viewBox="0 0 24 24" fill="#fff"><path d="M9.5 8.5v7l6-3.5z"/></svg>',
    spotify: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"><path d="M6 10.5c4-1.2 8-1.2 12 .5"/><path d="M6.5 14c3.2-1 6.8-1 11 .3"/><path d="M7 17.3c2.6-.7 5.4-.7 8 .3"/></svg>',
    soundcloud: '<svg width="28" height="28" viewBox="0 0 64 64" fill="#fff"><path d="M31.5 21.6c1.9-.9 4-1.4 6.2-1.4 7.4 0 13.5 5.6 14.2 12.8.6-.2 1.3-.3 2-.3 4.6 0 8.1 3.4 8.1 7.7S58.5 45 53.9 45H33a1.5 1.5 0 0 1-1.5-1.5z"/></svg>',
    ytmusic: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M10 8.5v7l5.5-3.5z" fill="#fff" stroke="none"/></svg>',
  };
  const smallIcons = {
    power: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v9"/><path d="M18.4 6.6a9 9 0 1 1-12.8 0"/></svg>',
    playpause: '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5h4v14H8zM13 5h4v14h-4z"/></svg>',
    next: '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M16 6h2v12h-2zM5 6l9 6-9 6z"/></svg>',
    prev: '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M6 6h2v12H6zM19 6l-9 6 9 6z"/></svg>',
    up: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>',
    down: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12l7 7 7-7"/></svg>',
    left: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5M12 5l-7 7 7 7"/></svg>',
    right: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M12 5l7 7-7 7"/></svg>',
    ok: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/></svg>',
    home: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-7 9 7"/><path d="M5 10v9a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1v-9"/></svg>',
    back: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/></svg>',
    chup: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 11l5-5 5 5"/><path d="M7 17l5-5 5 5"/></svg>',
    chdown: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7l5 5 5-5"/><path d="M7 13l5 5 5-5"/></svg>',
    volup: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 5V4L8 9H4z"/><path d="M19 9v6M16 12h6"/></svg>',
    voldown: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 5V4L8 9H4z"/><path d="M16 12h6"/></svg>',
    mute: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 5V4L8 9H4z"/><path d="M17 9l6 6M23 9l-6 6"/></svg>',
    webradio: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11.5a8 8 0 0 1 16 0"/><path d="M7 13.8a4.5 4.5 0 0 1 10 0"/><circle cx="12" cy="16" r="1.6" fill="currentColor" stroke="none"/><path d="M9 20h6"/></svg>',
    fmradio: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v6"/><path d="M8 5.5l4 3.5 4-3.5"/><rect x="4" y="10" width="16" height="11" rx="2"/><circle cx="9" cy="15.5" r="2"/><path d="M14 14h3M14 17h3"/></svg>',
    mp3: '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg>',
    bluetooth: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7l10 10-5 5V2l5 5L7 17"/></svg>',
    youtube: '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M9.5 8.5v7l6-3.5z"/></svg>',
    spotify: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 10.5c4-1.2 8-1.2 12 .5"/><path d="M6.5 14c3.2-1 6.8-1 11 .3"/><path d="M7 17.3c2.6-.7 5.4-.7 8 .3"/></svg>',
    soundcloud: '<svg width="13" height="13" viewBox="0 0 64 64" fill="currentColor"><path d="M31.5 21.6c1.9-.9 4-1.4 6.2-1.4 7.4 0 13.5 5.6 14.2 12.8.6-.2 1.3-.3 2-.3 4.6 0 8.1 3.4 8.1 7.7S58.5 45 53.9 45H33a1.5 1.5 0 0 1-1.5-1.5z"/></svg>',
    ytmusic: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M10 8.5v7l5.5-3.5z" fill="currentColor" stroke="none"/></svg>',
  };


  // tasarımda simgesi olmayan tuşlar
  Object.assign(svgIcons, {
    search: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>',
    ok: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/></svg>',
    webradio: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="11" r="2"/><path d="M8.5 7.5a5 5 0 0 0 0 7M15.5 7.5a5 5 0 0 1 0 7M5.6 4.6a9 9 0 0 0 0 12.8M18.4 4.6a9 9 0 0 1 0 12.8M12 13v8"/></svg>',
    fmradio: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="8" width="18" height="12" rx="2"/><path d="M7 8l10-5"/><circle cx="9" cy="14" r="2.5"/><path d="M15 12h3M15 16h3"/></svg>',
    mp3: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg>',
    sleep: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
    favorites: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z"/></svg>',
    list: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>',
    spectrum: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"><path d="M4 20v-6M9 20V8M14 20v-9M19 20V4"/></svg>',
  });
  ['ok', 'list', 'favorites', 'search', 'spectrum', 'sleep', 'webradio', 'fmradio', 'mp3'].forEach(k => {
    if (!smallIcons[k]) smallIcons[k] = svgIcons[k].replace(/width="\d+" height="\d+"/, 'width="14" height="14"').replace(/#fff/g, 'currentColor');
  });

  const NAMES = {
    power: 'Güç', playpause: 'Oynat / Duraklat', next: 'Sonraki', prev: 'Önceki', up: 'Yukarı', down: 'Aşağı', left: 'Sol',
    right: 'Sağ', ok: 'Tamam / Seç', list: 'Liste', favorites: 'Favoriler', search: 'Arama', spectrum: 'Spektrum', home: 'Ana Sayfa', back: 'Geri', chup: 'Kanal +', chdown: 'Kanal −', volup: 'Ses +',
    voldown: 'Ses −', mute: 'Sessiz', sleep: 'Uyku', webradio: 'Web Radyo', fmradio: 'FM Radyo', mp3: 'Müzik Çalar', bluetooth: 'Bluetooth',
    youtube: 'YouTube', ytmusic: 'YouTube Music', spotify: 'Spotify', soundcloud: 'SoundCloud',
  };
  let functions = [];
  let st = { available: false, keymap: {}, protocol: null };
  let currentIndex = 0, learning = false, lastDetected = null;

  const fnDisplay = $('fnDisplay'), fnCore = $('fnCore'), statusName = $('statusName'), statusDetail = $('statusDetail');
  const statusPosition = $('statusPosition'), hexRow = $('hexRow'), protocolValue = $('protocolValue');
  const learnBtn = $('learnBtn'), progressFill = $('progressFill'), progressCount = $('progressCount'), fnGrid = $('fnGrid');

  (function () {                                   // sol kartın sağ sütunu: ad, durum, kod, öğret düğmesi
    const info = document.createElement('div');
    info.className = 'teach-info';
    const lb = $('learnBtn');
    lb.parentNode.insertBefore(info, lb);
    ['statusName', 'hexRow', 'learnBtn'].forEach(id => info.appendChild($(id)));
    $('protocolValue').closest('.protocol-row').appendChild($('statusDetail'));   // durum yazısı üstteki tür kutusunda
    // önceki / sonraki tuş: kartın üstünde, iki geniş düğme
    const nav = document.createElement('div');
    nav.className = 'teach-nav';
    const pv = $('prevFnBtn'), nx = $('nextFnBtn');
    pv.insertAdjacentHTML('beforeend', '<span>' + T('Önceki tuş') + '</span>');
    nx.insertAdjacentHTML('afterbegin', '<span>' + T('Sonraki tuş') + '</span>');
    nav.append(pv, nx);
    $('progressFill').closest('.progress-row').before(nav);
  })();
  // Bluetooth / USB kumanda (backend/hid_remote.py): tuş listesinin başlığında bağlı olanın adı
  const hidChip = document.createElement('span');
  hidChip.className = 'hid-chip';
  __VIEW.querySelector('.functions-card .section-head').appendChild(hidChip);
  function hidRender(s) {
    const d = (s && s.devices) || [];
    hidChip.classList.toggle('on', !!d.length);
    hidChip.textContent = d.length ? '● ' + d.map(x => x.name).join(', ') : T('BT / USB kumanda yok');
    hidChip.title = T('Bluetooth ya da USB kumanda / klavye takılınca öğretmeden çalışır');
  }
  if (window.Live) Live.on('hid_remote', hidRender);
  const style = document.createElement('style');
  style.textContent =
    '#view-remote .status-name { font-size: 32px; }' +
    '#view-remote .status-detail { font-size: 21px; }' +
    '#view-remote .status-detail.warn { color: var(--accent); }' +
    '#view-remote .status-position { font-size: 15px; margin-top: -4px; margin-bottom: 8px; }' +
    '#view-remote .fn-display { width: 136px; height: 136px; }' +
    '#view-remote .fn-display .core { transform: scale(.82); }' +
    '#view-remote .carousel-row { margin-bottom: 0; }' +
    '#view-remote .progress-row { margin-top: 12px; padding-top: 12px; }' +
    '#view-remote .hex-row { font-size: 19px; }' +
    '#view-remote .protocol-label, #view-remote .protocol-value { font-size: 19px; }' +
    '#view-remote .learn-btn { font-size: 21px; min-height: 58px; }' +
    '#view-remote .reset-btn { font-size: 17px; min-height: 48px; }' +
    '#view-remote .p-label { font-size: 17px; }' +
    '#view-remote .fc-label { font-size: 15px; line-height: 1.2; }' +
    '#view-remote .fc-icon svg { width: 18px; height: 18px; }' +
    '#view-remote .fc-icon .num-glyph { font-size: 15px !important; }' +
    '#view-remote .section-name { font-size: 16px; }' +
    '#view-remote .fn-cell.pressed { outline: 2px solid var(--accent); outline-offset: 1px; background: rgba(var(--accent-rgb),.18); }' +
    // ---- düzen: sol öğretme kartı geniş ve iki sütunlu, sağda dar tuş listesi
    '#view-remote .teach-card { flex: 1; width: auto; display: grid; grid-template-columns: 300px 1fr; grid-template-rows: auto 1fr auto auto;' +
    '  grid-template-areas: "proto proto" "show info" "nav nav" "prog prog" "reset reset"; grid-template-rows: auto 1fr auto auto auto; column-gap: 26px; row-gap: 8px; align-items: center; text-align: left; }' +
    '#view-remote .teach-nav { grid-area: nav; display: flex; gap: 12px; margin-top: 22px; }' +
    '#view-remote .teach-nav .nav-arrow { flex: 1; width: auto; height: 54px; border-radius: 16px; display: flex; align-items: center; justify-content: center; gap: 10px;' +
    '  font: 600 21px "IBM Plex Sans", sans-serif; color: var(--text); background: var(--panel-2); border: 1px solid var(--border); }' +
    '#view-remote .teach-nav .nav-arrow svg { width: 28px; height: 28px; flex: none; }' +
    '#view-remote .teach-nav .nav-arrow:active { transform: scale(.97); background: rgba(255,255,255,.08); }' +
    '#view-remote .teach-card .protocol-row { grid-area: proto; }' +
    '#view-remote .teach-card .carousel-row { grid-area: show; justify-content: center; align-self: center; }' +
    '#view-remote .teach-card .status-position { grid-area: show; align-self: end; justify-self: center; margin: 0; }' +
    '#view-remote .teach-info { grid-area: info; display: flex; flex-direction: column; align-items: flex-start; gap: 10px; min-width: 0; }' +
    '#view-remote .teach-info .status-name { font-size: 46px; line-height: 1.1; }' +
    '#view-remote .teach-card .protocol-row { display: flex; align-items: center; gap: 12px; }' +
    '#view-remote .teach-card .protocol-row .protocol-value { order: 2; }' +
    '#view-remote .teach-card .protocol-row .protocol-label { order: 1; }' +
    '#view-remote .teach-card .protocol-row .status-detail { order: 3; margin: 0 0 0 auto; font-size: 20px; text-align: right; min-width: 0;' +
    '  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
    '#view-remote .teach-info .hex-row { font-size: 22px; }' +
    '#view-remote .teach-card .protocol-label, #view-remote .teach-card .protocol-value { font-size: 22px; }' +
    '#view-remote .teach-card .status-position { font-size: 18px; }' +
    '#view-remote .teach-card .p-label { font-size: 20px; }' +
    '#view-remote .teach-card .learn-btn { font-size: 23px; min-height: 56px; }' +
    '#view-remote .teach-card .reset-btn { font-size: 20px; min-height: 48px; }' +
    '#view-remote .teach-info .hex-row { margin: 0; }' +
    '#view-remote .teach-info .learn-btn { width: 100%; margin-top: 6px; }' +
    '#view-remote .teach-card .progress-row { grid-area: prog; margin: 0; padding-top: 4px; }' +
    '#view-remote .teach-card .reset-btn { grid-area: reset; margin: 0; }' +
    '#view-remote .teach-card .fn-display { width: 176px; height: 176px; } #view-remote .teach-card .fn-display .core { transform: none; }' +
    '#view-remote .functions-card { flex: none; width: 430px; }' +
    '#view-remote .fn-grid { grid-template-columns: 1fr; gap: 6px; }' +
    '#view-remote .fn-cell { flex-direction: row; align-items: center; gap: 12px; padding: 9px 12px; min-height: 52px; text-align: left; }' +
    '#view-remote .fn-cell .fc-icon { flex: none; }' +
    '#view-remote .fn-cell .fc-label { flex: 1; min-width: 0; font-size: 17px; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
    '#view-remote .fn-cell .fc-code { flex: none; font: 500 13px "IBM Plex Mono", monospace; color: var(--text-3); }' +
    '#view-remote .fn-cell .fc-dot { flex: none; }' +
    '#view-remote .functions-card .section-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }' +
    '#view-remote .hid-chip { min-width: 0; font-size: 14px; color: var(--text-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
    '#view-remote .hid-chip.on { color: var(--good); }';
  document.head.appendChild(style);

  function build() {
    functions = st.functions.map(id => ({
      id, name: id.startsWith('num') ? id.slice(3) + ' Tuşu' : NAMES[id] || id,
      digit: id.startsWith('num') ? id.slice(3) : undefined,
      learned: !!st.keymap[id], hexCode: st.keymap[id] ? st.keymap[id].code : null,
    }));
  }
  function iconFor(fn, size) {
    if (fn.digit !== undefined) {
      return '<span class="num-glyph" style="font-size:' + (size === 'big' ? '46px' : '11px') + ';">' + fn.digit + '</span>';
    }
    return (size === 'big' ? svgIcons[fn.id] : smallIcons[fn.id]) || '';
  }
  function updateProgress() {
    const n = functions.filter(f => f.learned).length;
    progressCount.textContent = n + ' / ' + functions.length;
    progressFill.style.width = (functions.length ? n / functions.length * 100 : 0) + '%';
  }
  function renderDisplay() {
    const fn = functions[currentIndex];
    if (!fn) return;
    fnCore.innerHTML = iconFor(fn, 'big');
    fnDisplay.classList.toggle('learned', fn.learned && !learning);
    fnDisplay.classList.toggle('listening', learning);
    statusPosition.textContent = (currentIndex + 1) + ' / ' + functions.length;
    statusName.textContent = fn.name;
    statusDetail.classList.remove('warn');
    if (!st.available) {
      statusDetail.textContent = 'IR alıcı bulunamadı (GPIO 5)';
      statusDetail.classList.add('warn');
    } else if (learning) {
      statusDetail.textContent = 'Kumandanda bu tuşa bas…';
    } else {
      statusDetail.textContent = fn.learned ? 'Öğrenildi — tekrar öğretebilirsin' : 'Öğretmek için hazır';
    }
    learnBtn.textContent = learning ? 'İptal' : (fn.learned ? 'Yeniden Öğret' : 'Öğren');
    learnBtn.classList.toggle('cancel', learning);
    learnBtn.disabled = !st.available;
    if (fn.learned && !learning) { hexRow.textContent = fn.hexCode; hexRow.classList.add('show'); }
    else hexRow.classList.remove('show');
    protocolValue.textContent = st.protocol || 'Algılanmadı';
    protocolValue.classList.toggle('set', !!st.protocol);
  }
  function renderGrid() {
    fnGrid.innerHTML = functions.map((fn, i) =>
      '<button class="fn-cell' + (fn.learned ? ' learned' : '') + (i === currentIndex ? ' current' : '') + '" data-i="' + i + '" data-id="' + fn.id + '"' +
      ' title="' + fn.name + (fn.learned ? ' — ' + fn.hexCode : '') + '">' +
      '<div class="fc-icon">' + iconFor(fn, 'small') + '</div><span class="fc-label">' + fn.name + '</span>' +
      '<span class="fc-code no-i18n">' + (fn.learned ? fn.hexCode : '') + '</span><span class="fc-dot"></span></button>').join('');
  }
  function renderAll() { updateProgress(); renderDisplay(); renderGrid(); }

  fnGrid.addEventListener('click', e => {
    const c = e.target.closest('.fn-cell');
    if (!c || learning) return;
    currentIndex = +c.dataset.i;
    renderDisplay(); renderGrid();
  });
  function goTo(d) { if (learning) return; currentIndex = (currentIndex + d + functions.length) % functions.length; renderDisplay(); renderGrid(); }
  $('prevFnBtn').addEventListener('click', () => goTo(-1));
  $('nextFnBtn').addEventListener('click', () => goTo(1));

  function startLearning() {
    const fn = functions[currentIndex];
    learning = true;
    renderDisplay();
    fetch('/api/remote/learn', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ func: fn.id }) })
      .then(r => r.json()).then(d => {
        const wasLearning = learning;
        learning = false;
        if (d.keymap) { st = d; build(); }
        if (d.learned) {
          // sıradaki öğrenilmemiş tuşa geç
          const next = functions.findIndex((f, i) => i > currentIndex && !f.learned);
          if (next >= 0) currentIndex = next;
          renderAll();
        } else {
          renderAll();
          if (wasLearning) { statusDetail.textContent = 'Tuş algılanmadı — tekrar dene'; statusDetail.classList.add('warn'); }
        }
      }).catch(() => { learning = false; renderAll(); });
  }
  function cancelLearning() {
    learning = false;
    fetch('/api/remote/cancel', { method: 'POST' }).catch(() => {});
    renderDisplay();
  }
  learnBtn.addEventListener('click', () => (learning ? cancelLearning() : startLearning()));

  $('resetBtn').addEventListener('click', function () {
    if (this.dataset.confirm) {                         // yazıya bakılmaz: dil değişince de çalışsın
      fetch('/api/remote', { method: 'DELETE' }).then(r => r.json()).then(d => { st = d; build(); currentIndex = 0; renderAll(); });
      delete this.dataset.confirm;
      this.textContent = 'Tüm Eşleşmeleri Sıfırla';
    } else {
      this.dataset.confirm = '1';
      this.textContent = 'Emin misiniz?';
      setTimeout(() => { delete this.dataset.confirm; this.textContent = 'Tüm Eşleşmeleri Sıfırla'; }, 3000);
    }
  });

  // deneme: öğrenilmiş bir tuşa basınca kutusu yanıp söner; bilinmeyen kod altta gösterilir
  Live.on('input', e => {
    if (!e || e.event !== 'remote' || !__VIEW.classList.contains('active') || learning) return;
    if (e.key) {
      const c = fnGrid.querySelector('[data-id="' + e.key + '"]');
      if (c) { c.classList.add('pressed'); setTimeout(() => c.classList.remove('pressed'), 400); }
    } else {
      hexRow.textContent = 'Tanımsız tuş: ' + e.code;
      hexRow.classList.add('show');
    }
  });
  Live.on('remote_unknown', e => {                  // başka kumandanın / öğretilmemiş tuşun kodu (ekranı uyandırmaz)
    if (!e || !__VIEW.classList.contains('active') || learning) return;
    hexRow.textContent = 'Tanımsız tuş: ' + e.code;
    hexRow.classList.add('show');
  });
  Live.on('remote_state', s => { if (!learning) { st = s; build(); renderAll(); } });

  function load() {
    fetch('/api/remote').then(r => r.json()).then(d => { st = d; build(); renderAll(); }).catch(() => {});
  }
  new MutationObserver(() => {
    if (__VIEW.classList.contains('active')) load(); else if (learning) cancelLearning();
  }).observe(__VIEW, { attributes: true, attributeFilter: ['class'] });
  load();

  $('homeBtn').addEventListener('click', () => showView('home'));
  $('backBtn').addEventListener('click', () => showView('settingsmenu'));
