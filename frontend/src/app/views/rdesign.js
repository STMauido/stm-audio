  // Kumanda Tasarımı (Genel Ayarlar > Kumanda > Tasarımı Aç): IR kumanda sayfası çizme. Kayıt: backend/remote_design.py.
  // Ölçüler kumandanın pikselleri (320 x 480); ekranda 1,25 kat büyük gösterilir. Yalnız sayfa açıkken çalışır.
  // Hizalama: buton sürüklenirken önce diğer butonların kenar / ortasına ve sayfa ortasına (renkli kılavuz çizgi), yoksa ızgaraya oturur.
  const tr = (s, p) => window.T ? T(s, p) : s;
  const W = 320, H = 480, MAXH = 1440, TOP = 64, FOOT = 14, MIN = 28, MAXKEYS = 48, NEAR = 4, DMIN = 110, MAXDPAD = 4;
  const P = {                                   // ikonlar: 24 x 24 çizgi yolları (kumanda için aynı yollardan resim üretilecek)
    power: ['Güç', 'M12 3v9M6.3 6.8a8 8 0 1 0 11.4 0'], source: ['Kaynak', 'M13 4h5a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-5M3 12h11M10 8l4 4-4 4'],
    home: ['Ana sayfa', 'M3 11l9-8 9 8M5.5 9.5V20h13V9.5M10 20v-6h4v6'], menu: ['Menü', 'M4 6h16M4 12h16M4 18h16'], back: ['Geri', 'M8 5L3 10l5 5M3 10h11a5 5 0 0 1 0 10h-3'],
    exit: ['Çıkış', 'M10 4H5v16h5M9 12h11M16 8l4 4-4 4'], info: ['Bilgi', 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M12 11v5M12 7.6v.1'], settings: ['Ayarlar', 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4'],
    up: ['Yukarı', 'M5 15l7-7 7 7'], down: ['Aşağı', 'M5 9l7 7 7-7'], left: ['Sol', 'M15 5l-7 7 7 7'], right: ['Sağ', 'M9 5l7 7-7 7'],
    plus: ['Artı', 'M12 5v14M5 12h14'], minus: ['Eksi', 'M5 12h14'], check: ['Tamam', 'M4 13l5 5L20 6'], close: ['Kapat', 'M6 6l12 12M18 6L6 18'],
    'vol-up': ['Ses +', 'M3 9.5v5h3.5L11 18V6L6.5 9.5zM18 9v6M15 12h6'], 'vol-down': ['Ses -', 'M3 9.5v5h3.5L11 18V6L6.5 9.5zM15 12h6'], mute: ['Sessiz', 'M3 9.5v5h3.5L11 18V6L6.5 9.5zM16 9.5l5 5M21 9.5l-5 5'], volume: ['Ses', 'M3 9.5v5h3.5L11 18V6L6.5 9.5zM15 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11'],
    play: ['Oynat', 'M7 4.5v15l12-7.5z'], pause: ['Duraklat', 'M8 5v14M16 5v14'], 'play-pause': ['Oynat / Duraklat', 'M4 5v14l9-7zM17 5v14M21 5v14'], stop: ['Durdur', 'M6 6h12v12H6z'],
    prev: ['Önceki', 'M6 5v14M19 5v14L9 12z'], next: ['Sonraki', 'M18 5v14M5 5v14l10-7z'], rewind: ['Geri sar', 'M11 6v12l-8-6zM21 6v12l-8-6z'], forward: ['İleri sar', 'M3 6v12l8-6zM13 6v12l8-6z'],
    record: ['Kayıt', 'M12 5a7 7 0 1 0 0 14a7 7 0 0 0 0-14M12 10a2 2 0 1 0 0 4a2 2 0 0 0 0-4'], eject: ['Çıkar', 'M5 14l7-9 7 9zM5 19h14'], repeat: ['Tekrarla', 'M4 11V9a3 3 0 0 1 3-3h12M16 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H5M8 21l-3-3 3-3'], shuffle: ['Karıştır', 'M3 7h3l10 10h5M3 17h3l3-3M13 10l3-3h5M18 4l3 3-3 3M18 14l3 3-3 3'],
    list: ['Liste', 'M9 6h11M9 12h11M9 18h11M4.5 6v.1M4.5 12v.1M4.5 18v.1'], keypad: ['Rakamlar', 'M6 5v.1M12 5v.1M18 5v.1M6 11v.1M12 11v.1M18 11v.1M6 17v.1M12 17v.1M18 17v.1'], tv: ['TV', 'M3 5h18v12H3zM8 21h8'], monitor: ['Görüntü', 'M4 4h16a1 1 0 0 1 1 1v11H3V5a1 1 0 0 1 1-1M12 16v4M8 20h8'],
    aspect: ['Görüntü oranı', 'M3 5h18v14H3zM6.5 11V8.5H9M17.5 13v2.5H15'], picture: ['Resim', 'M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 5M16 9v.1'], subtitles: ['Altyazı', 'M3 5h18v14H3zM6 12h4M13 12h5M6 15.5h7M16 15.5h2'], satellite: ['Uydu', 'M4 10a10 10 0 0 0 10 10zM9 15l5-5M14 4a6 6 0 0 1 6 6M14 8a2 2 0 0 1 2 2'],
    radio: ['Radyo', 'M3 9h18v11H3zM6 9l11-5M8 12.5a2.2 2.2 0 1 0 0 4.4a2.2 2.2 0 0 0 0-4.4M14 13h4M14 16.5h4'], music: ['Müzik', 'M9 18V5l11-2v13M6.5 15.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 0 0 0-5M17.5 13.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 0 0 0-5'], disc: ['Disk', 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M12 10a2 2 0 1 0 0 4a2 2 0 0 0 0-4'], speaker: ['Hoparlör', 'M6 3h12v18H6zM12 11a3 3 0 1 0 0 6a3 3 0 0 0 0-6M12 6.5v.1'],
    bluetooth: ['Bluetooth', 'M7 7.5l10 9-5 4.5V3l5 4.5-10 9'], wifi: ['Wi-Fi', 'M2.5 9a14 14 0 0 1 19 0M6 12.8a9 9 0 0 1 12 0M9.3 16.4a4 4 0 0 1 5.4 0M12 19.8v.1'], globe: ['İnternet', 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M3 12h18M12 3a13 13 0 0 1 0 18M12 3a13 13 0 0 0 0 18'], usb: ['USB', 'M12 21V3M9 6l3-3 3 3M12 17l-5-3v-3M12 14l5-3V8'],
    eq: ['Ton', 'M6 4v7M6 15v5M12 4v3M12 11v9M18 4v10M18 18v2M4 13h4M10 9h4M16 16h4'], snow: ['Soğutma', 'M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M9.5 4.5L12 7l2.5-2.5M9.5 19.5L12 17l2.5 2.5'], sun: ['Isıtma', 'M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4'], drop: ['Nem alma', 'M12 3s-6.5 7-6.5 11.5a6.5 6.5 0 0 0 13 0C18.5 10 12 3 12 3z'],
    fan: ['Fan', 'M12 10a2 2 0 1 0 0 4a2 2 0 0 0 0-4M12 10c-3-2-3-7 1-7s3 5-1 7M13.7 13c3.3-1.6 7.6 1 5.6 4.5s-5.7 0-5.6-4.5M10.3 13c.1 4.5-3.6 8-5.6 4.5s2.3-6.1 5.6-4.5'], thermo: ['Sıcaklık', 'M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0M12 9v8'], swing: ['Salınım', 'M4 5h16M7 9l-3 10M12 9v10M17 9l3 10'], timer: ['Zamanlayıcı', 'M12 6a7.5 7.5 0 1 0 0 15a7.5 7.5 0 0 0 0-15M12 10v4l2.5 1.5M9.5 2.5h5'],
    moon: ['Uyku', 'M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z'], light: ['Işık', 'M9 18h6M10 21h4M8.5 15a6 6 0 1 1 7 0v.5h-7z'], auto: ['Otomatik', 'M4 12a8 8 0 0 1 14-5.3L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.3L4 15M4 20v-5h5'], search: ['Ara', 'M11 4a7 7 0 1 0 0 14a7 7 0 0 0 0-14M16 16l5 5'],
    star: ['Favori', 'M12 3.5l2.6 5.5 6 .8-4.4 4.2 1.1 6L12 17l-5.3 3 1.1-6L3.4 9.8l6-.8z'], lock: ['Kilit', 'M5 11h14v10H5zM8 11V8a4 4 0 0 1 8 0v3'], mic: ['Mikrofon', 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21'],
  };
  const svg = n => P[n] ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="' + P[n][1] + '"/></svg>' : '';
  const BGS = ['', '#b3261e', '#e06c1f', '#c79a1b', '#2e8b57', '#1b8a9a', '#2d62c9', '#6a3fb5', '#505050'];
  const FGS = ['#ffffff', '#ffd54a', '#7fe8dc', '#ff8a80', '#9ec1ff', '#8c8c93'];
  const PAGES = ['#1a2238', '#15171a', '#000000', '#14302b', '#2c1a36', '#33201a'];
  const PBGS = ['', '#232c47', '#2a2d33', '#0e1220', '#14302b', '#2c1a36', '#33201a', '#2d62c9', '#505050'];   // panel zeminleri
  const uid = () => Math.random().toString(36).slice(2, 10).padEnd(8, '0');

  // ---------------------------------------------------------------- şablonlar: [ikon, yazı, x, y, g, y, ek]
  const R = { repeat: true }, RED = { bg: '#b3261e' };
  const TPL = {
    'Boş Sayfa': [],
    'Televizyon': [['power', '', 20, 70, 80, 40, RED], ['source', '', 120, 70, 80, 40], ['mute', '', 220, 70, 80, 40], ['home', '', 20, 124, 80, 40], ['menu', '', 120, 124, 80, 40], ['list', '', 220, 124, 80, 40],
      ['', 'OK', 90, 186, 140, 140, { kind: 'dpad', bg: '#232c47' }],
      ['back', '', 20, 172, 70, 40], ['exit', '', 230, 172, 70, 40], ['info', '', 20, 300, 70, 40], ['settings', '', 230, 300, 70, 40],
      ['vol-up', '', 20, 350, 80, 46, R], ['vol-down', '', 20, 410, 80, 46, R], ['play-pause', '', 120, 350, 80, 46], ['keypad', '', 120, 410, 80, 46], ['', 'CH +', 220, 350, 80, 46, R], ['', 'CH -', 220, 410, 80, 46, R]],
    'Amfi': [['power', '', 20, 70, 80, 40, RED], ['light', '', 120, 70, 80, 40], ['mute', '', 220, 70, 80, 40], ['tv', 'TV', 20, 130, 80, 60], ['disc', 'CD', 120, 130, 80, 60], ['radio', 'TUNER', 220, 130, 80, 60, { font: 12 }],
      ['bluetooth', 'BT', 20, 206, 80, 60], ['usb', 'USB', 120, 206, 80, 60], ['source', 'AUX', 220, 206, 80, 60], ['', 'BAS +', 20, 290, 80, 46, R], ['', 'BAS -', 20, 350, 80, 46, R], ['', 'TİZ +', 220, 290, 80, 46, R], ['', 'TİZ -', 220, 350, 80, 46, R],
      ['vol-up', '', 120, 290, 80, 76, { repeat: true, shape: 'round', bg: '#2d62c9' }], ['vol-down', '', 120, 380, 80, 76, { repeat: true, shape: 'round', bg: '#2d62c9' }]],
    'Klima': [['power', '', 110, 70, 100, 60, { bg: '#b3261e', shape: 'round' }], ['plus', '', 110, 150, 100, 60, R], ['thermo', '', 135, 220, 50, 40], ['minus', '', 110, 270, 100, 60, R], ['snow', 'SERİN', 10, 150, 90, 60, { font: 12 }], ['sun', 'SICAK', 220, 150, 90, 60, { font: 12 }],
      ['drop', 'NEM', 10, 270, 90, 60, { font: 12 }], ['auto', 'OTO', 220, 270, 90, 60, { font: 12 }], ['fan', 'FAN', 10, 350, 90, 60, { font: 12 }], ['swing', 'SALINIM', 110, 350, 100, 60, { font: 12 }], ['timer', 'SÜRE', 220, 350, 90, 60, { font: 12 }]],
    'Uydu Alıcısı': [['power', '', 20, 70, 80, 36, RED], ['tv', '', 120, 70, 80, 36], ['mute', '', 220, 70, 80, 36]]
      .concat([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n, i) => ['', '' + n, 20 + i % 3 * 100, 116 + Math.floor(i / 3) * 44, 80, 36, { font: 20 }]), [['', 'EPG', 20, 248, 80, 36], ['', '0', 120, 248, 80, 36, { font: 20 }], ['list', '', 220, 248, 80, 36],
        ['menu', '', 20, 294, 80, 36], ['up', '', 120, 294, 80, 36, R], ['exit', '', 220, 294, 80, 36], ['left', '', 20, 338, 80, 36, R], ['', 'OK', 120, 338, 80, 36, { bg: '#505050' }], ['right', '', 220, 338, 80, 36, R],
        ['vol-up', '', 20, 382, 80, 36, R], ['down', '', 120, 382, 80, 36, R], ['', 'CH +', 220, 382, 80, 36, R], ['vol-down', '', 20, 426, 80, 36, R], ['info', '', 120, 426, 80, 36], ['', 'CH -', 220, 426, 80, 36, R]]),
  };
  const mk = a => Object.assign({ id: uid(), kind: 'key', line: true, lc: '#ffffff', icon: a[0], text: a[1], x: a[2], y: a[3], w: a[4], h: a[5], font: 15, shape: 'rect', fg: '#ffffff', bg: '', repeat: false }, a[6]);

  // ---------------------------------------------------------------- durum
  const stage = $('stage'), props = $('props'), sheet = $('sheet');
  let list = [], cur = null, sel = null, grid = 10, snap = true, prev = false, hist = [], fut = [], timer = null, dirty = null, sure = null, loaded = false;
  const bot = () => cur.height - FOOT;         // butonların inebileceği en alt nokta
  let blocked = false;                          // sayfa daha kısalamadı: nedeni yazılır
  let scroll = 0;                               // uzun sayfada görünen yerin başı
  const key = () => cur && cur.keys.find(k => k.id === sel);
  const snapOf = () => JSON.stringify(cur);

  function saved(t, err) { const s = $('saved'); s.textContent = t ? tr(t) : ''; s.classList.toggle('err', !!err); }
  // kayıt: değişiklikten yarım saniye sonra; sayfadan / kumandadan çıkarken hemen. İstekler sırayla gider (eskisi yenisini ezmesin)
  let chain = Promise.resolve();
  function flush() {
    clearTimeout(timer); timer = null;
    if (!dirty) return chain;
    const r = dirty, body = JSON.stringify(r); dirty = null;
    chain = chain.then(() => fetch('/api/remote-designs/' + r.id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body }))
      .then(x => { if (!x.ok) throw 0; if (!dirty) saved('Kaydedildi'); })
      .catch(() => { if (!dirty && list.indexOf(r) >= 0) dirty = r; saved('Kaydedilemedi', true); });
    return chain;
  }
  function touch() { if (sent.id === cur.id) sent.current = false; if (dirty && dirty !== cur) flush(); dirty = cur; saved('Kaydediliyor…'); clearTimeout(timer); timer = setTimeout(flush, 500); }
  // değişiklik: önceki hal geri alma listesine girer
  function change(fn) { const b = snapOf(); fn(); arrangeAll(); if (snapOf() === b) return; blocked = false; hist.push(b); if (hist.length > 60) hist.shift(); fut = []; touch(); draw(); }
  function step(from, to) {
    if (!from.length) return;
    to.push(snapOf()); Object.assign(cur, JSON.parse(from.pop()));
    if (!key()) sel = null;
    touch(); draw();
  }

  // ---------------------------------------------------------------- çizim
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const hits = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  // yön tuşları dairedir: köşesindeki boşluğa giren buton çakışmış sayılmaz. Panel zemindir, hiç çakışmaz.
  const inRing = (d, o) => { const r = d.w / 2, cx = d.x + r, cy = d.y + r;
    if (o.kind === 'dpad') return Math.hypot(cx - o.x - o.w / 2, cy - o.y - o.w / 2) < r + o.w / 2;
    return Math.hypot(cx - clamp(cx, o.x, o.x + o.w), cy - clamp(cy, o.y, o.y + o.h)) < r; };
  const clash = (a, b) => hits(a, b) && (a.kind === 'dpad' ? inRing(a, b) : b.kind === 'dpad' ? inRing(b, a) : true);
  const overlapping = r => { const l = r.keys.filter(k => k.kind !== 'panel'); return l.filter(a => l.some(b => a !== b && clash(a, b))); };
  const dpx = w => clamp(Math.floor(w / 5), 20, 48);        // ok boyu: remote_design.py dpad_px ve kumanda ile aynı
  const DIRS = [['up', .5, .155, 'u'], ['left', .155, .5, 'l'], ['right', .845, .5, 'r'], ['down', .5, .845, 'd']];
  const dic = (k, p) => (k.icons && P[k.icons[p]] ? k.icons[p] : '') || { u: 'up', l: 'left', r: 'right', d: 'down', o: '' }[p];   // seçilmediyse ok
  const cpx = k => k.text ? Math.max(16, Math.floor(dpx(k.w) * 2 / 3)) : dpx(k.w);       // ortadaki ikon: yazı da varsa küçük
  const svgAt = (n, s) => svg(n).replace('<svg', '<svg style="width:' + s + 'px;height:' + s + 'px"');
  function dpadHtml(k) {
    const s = dpx(k.w);
    return DIRS.map(d => '<span data-d="' + d[0] + '" style="width:' + s + 'px;height:' + s + 'px;left:calc(' + d[1] * 100 + '% - ' + s / 2 + 'px);top:calc(' + d[2] * 100 + '% - ' + s / 2 + 'px)">' +
      svgAt(dic(k, d[3]), s) + '</span>').join('') + '<span class="ok" data-d="ok">' + svgAt(dic(k, 'o'), cpx(k)) + (k.text ? '<b>' + esc(k.text) + '</b>' : '') + '</span>';
  }
  const lcss = k => '--lc:' + (k.line ? k.lc : 'transparent') + ';';
  function keyHtml(k, bad) {
    if (k.kind !== 'key') {
      const on = k.id === sel && !prev;
      return '<div class="k ' + k.kind + (k.kind === 'dpad' || k.shape === 'round' ? ' round' : '') + (bad ? ' hit' : '') + (on ? ' sel' : '') + '" data-id="' + k.id +
        '" style="left:' + k.x + 'px;top:' + k.y + 'px;width:' + k.w + 'px;height:' + k.h + 'px;' + lcss(k) + 'color:' + k.fg + ';font-size:' + k.font + 'px;' + (k.bg ? 'background:' + k.bg : '') + '">' +
        (k.kind === 'dpad' ? dpadHtml(k) : svg(k.icon)) + (on ? '<i class="hd"></i>' : '') + '</div>';
    }
    return '<div class="k' + (k.shape === 'round' ? ' round' : '') + (k.icon && k.text && k.h >= 44 ? ' col' : '') + (bad ? ' hit' : '') + (k.id === sel && !prev ? ' sel' : '') + '" data-id="' + k.id +
      '" style="left:' + k.x + 'px;top:' + k.y + 'px;width:' + k.w + 'px;height:' + k.h + 'px;' + lcss(k) + 'color:' + k.fg + ';font-size:' + k.font + 'px;' + (k.bg ? 'background:' + k.bg : '') + '">' +
      svg(k.icon) + (k.text ? '<span>' + esc(k.text) + '</span>' : '') + (k.id === sel && !prev && !k.in ? '<i class="hd"></i>' : '') + '</div>';
  }
  // kılavuz ızgara: ince çizgiler, her 5 adımda bir belirgin çizgi, sayfanın orta çizgileri
  function gridCss() {
    if (!grid) return '';
    const ln = (d, s, a) => 'repeating-linear-gradient(' + d + ',rgba(255,255,255,' + a + ') 0 1px,transparent 1px ' + s + 'px)';
    return '<div class="grid" style="background:linear-gradient(90deg,transparent 159.5px,rgba(var(--accent-rgb),.55) 159.5px 160.5px,transparent 160.5px),' +
      [ln('90deg', grid * 5, .16), ln('180deg', grid * 5, .16), ln('90deg', grid, .075), ln('180deg', grid, .075)].join(',') + '"></div>';
  }
  function stageHtml(r, edit) {
    const bad = edit ? overlapping(r) : [];
    const h = r.height || H;
    return '<div class="clip"><div class="page" style="height:' + h + 'px;transform:translateY(' + (edit ? -scroll : 0) + 'px)">' + (edit && !prev ? gridCss() : '') +
      (edit ? '<div class="off" style="top:' + (h - FOOT) + 'px;bottom:0"></div>' : '') +
      '<div class="no-i18n">' + r.keys.map(k => keyHtml(k, bad.indexOf(k) >= 0)).join('') + '</div><div class="guides no-i18n"></div></div></div>' +
      (edit ? '<div class="off" style="top:0;height:60px"></div>' : '') +
      '<div class="sb no-i18n"><span>STM.audio</span><span>12:30</span></div><div class="ttl no-i18n">' + esc(r.name) + '</div><div class="lrn no-i18n">' + esc(tr('Öğret')) + '</div>' +
      '<div class="dots"><i></i><i></i><i></i></div>';
  }
  function draw() {
    $('empty').hidden = !!cur; stage.hidden = !cur;
    scroll = cur ? clamp(scroll, 0, cur.height - H) : 0;
    if (cur) { stage.style.background = cur.bg; stage.classList.toggle('prev', prev); stage.innerHTML = stageHtml(cur, true); }
    $('rlist').innerHTML = list.map(r => '<button class="ritem' + (r === cur ? ' on' : '') + '" data-id="' + r.id + '"><b class="no-i18n">' + esc(r.name) + '</b><small class="no-i18n">' + esc(tr('{n} buton', { n: r.keys.filter(k => k.kind !== 'panel').length })) + '</small></button>').join('');
    $('undo').disabled = !hist.length; $('redo').disabled = !fut.length;
    $('addKey').disabled = !cur || cur.keys.length >= MAXKEYS || prev; $('prevBtn').disabled = !cur; $('prevBtn').classList.toggle('on', prev);
    $('gridBtn').textContent = grid ? tr('Izgara {n}', { n: grid }) : tr('Izgara Kapalı'); $('gridBtn').classList.toggle('on', !!grid);
    $('snapBtn').textContent = tr('Hizala'); $('snapBtn').classList.toggle('on', snap);
    drawProps(); drawSent(); drawBar();
  }
  // uzun sayfa: sağdaki çubukla, boş yerden sürükleyerek ya da tekerlekle kayar
  const vsb = $('vsb'), thumb = vsb.firstElementChild, BARH = 600;
  function drawBar() {
    vsb.hidden = !cur || cur.height <= H;
    if (vsb.hidden) return;
    const t = BARH * H / cur.height;
    thumb.style.height = t + 'px'; thumb.style.top = (BARH - t) * scroll / (cur.height - H) + 'px';
  }
  function scrollTo(v) {
    if (!cur) return;
    scroll = Math.round(Math.max(0, Math.min(cur.height - H, v)));
    const p = stage.querySelector('.page');
    if (p) p.style.transform = 'translateY(' + -scroll + 'px)';
    drawBar();
  }
  const reveal = k => { if (k.y - scroll < TOP) scrollTo(k.y - TOP - 10); else if (k.y + k.h - scroll > H - FOOT) scrollTo(k.y + k.h - H + FOOT + 10); };
  let bar = null;
  vsb.addEventListener('pointerdown', e => {
    if (!cur) return;
    const r = vsb.getBoundingClientRect(), t = thumb.getBoundingClientRect(), k = BARH / r.height;
    if (e.clientY < t.top || e.clientY > t.bottom) scrollTo(((e.clientY - r.top) * k - t.height * k / 2) / (BARH - t.height * k) * (cur.height - H));
    bar = { y: e.clientY, s: scroll, f: k * (cur.height - H) / (BARH - t.height * k) };
    try { vsb.setPointerCapture(e.pointerId); } catch (err) {}
  });
  vsb.addEventListener('pointermove', e => { if (bar) scrollTo(bar.s + (e.clientY - bar.y) * bar.f); });
  ['pointerup', 'pointercancel'].forEach(t => vsb.addEventListener(t, () => { bar = null; }));
  stage.addEventListener('wheel', e => { e.preventDefault(); scrollTo(scroll + e.deltaY / 2); }, { passive: false });
  const swatches = (f, l, v) => '<div class="sw" data-f="' + f + '">' + l.map(c => '<button data-v="' + c + '" class="' + (c ? '' : 'none') + (c === v ? ' on' : '') + '"' + (c ? ' style="background:' + c + '"' : '') + '></button>').join('') + '</div>';
  const stepper = (f, v) => '<div class="st" data-f="' + f + '"><button data-d="-1">−</button><span class="no-i18n">' + v + '</span><button data-d="1">+</button></div>';
  const seg = (f, l, v) => '<div class="seg" data-f="' + f + '">' + l.map(x => '<button class="b' + (x[0] === v ? ' on' : '') + '" data-v="' + x[0] + '">' + tr(x[1]) + '</button>').join('') + '</div>';
  const LCS = ['', '#ffffff', '#ffd54a', '#7fe8dc', '#ff8a80', '#9ec1ff', '#ff9d3c', '#4cd07d', '#8c8c93'];      // çerçeve: ilk seçenek çizgisiz
  const lineRow = k => rowH('Çerçeve', swatches('lc', LCS, k.line ? k.lc : ''));
  const rowH = (l, c) => '<div class="r"><label>' + tr(l) + '</label>' + c + '</div>';
  // ---- panelin kendi dizilimi: "in" alanı panelin kimliği olan butonlar panel genişliğinde alt alta durur; ilki üstte, sonuncusu altta,
  // panelin ikonu tam ortada. Boy ve aralıklar panelin ölçüsünden hesaplanır; sığmazsa panel büyür.
  const GAP = 8, KMAX = 56, PICO = 24;
  const inPanel = (p, k) => { const x = k.x + k.w / 2, y = k.y + k.h / 2; return x > p.x && x < p.x + p.w && y > p.y && y < p.y + p.h; };
  const panelOf = k => cur.keys.filter(p => p.kind === 'panel' && inPanel(p, k)).sort((a, b) => a.w * a.h - b.w * b.h)[0];      // iç içeyse en küçüğü
  const members = p => cur.keys.filter(k => k.in === p.id);
  const home = k => k.kind === 'key' && (cur.keys.find(p => p.id === k.in) || panelOf(k));
  function stack(p, w, h, n, allRound) {       // dönüş: { pad, w, h, ys } ya da sığmıyorsa null
    const ico = p.icon ? PICO : 0, m = Math.ceil(n / 2), N = ico ? 2 * m : Math.max(2, n);      // N: yer sayısı; tek sayıda buton varsa biri boş kalır
    const calc = (pad, max) => {
      const iw = w - 2 * pad, ih = h - 2 * pad;
      let bh = Math.min(max || KMAX, Math.floor(ico ? (ih - ico - N * GAP) / N : (ih - (N - 1) * GAP) / N));
      if (n === 1 && !ico && bh < MIN) bh = Math.min(KMAX, ih);
      if (iw < MIN || bh < MIN) return null;
      const g = ico ? (ih - ico - N * bh) / N : (ih - N * bh) / (N - 1), ys = [];
      for (let i = 0; i < n; i++) { const s = i < m ? i : N - n + i; ys.push(Math.round(pad + s * (bh + g) + (ico && i >= m ? ico + g : 0))); }
      return { pad, w: iw, h: bh, ys };
    };
    if (p.shape !== 'round') return calc(GAP);
    const c = allRound && calc(GAP, w - 2 * GAP);          // yuvarlak panelde yuvarlak butonlar: uçlara tam oturur
    return c && c.h >= c.w ? c : calc(4 + Math.ceil(Math.min(w, h) * .147));
  }
  function room(p, n, allRound) {              // [w, h, dizilim]: panelin yetecek en küçük büyümesi
    for (let w = p.w; w <= W - p.x; w += 2) for (let h = p.h; h <= bot() - p.y; h++) { const s = stack(p, w, h, n, allRound); if (s) return [w, h, s]; }
    return null;
  }
  function arrange(p) {
    const l = members(p);
    if (!l.length) return;
    const r = room(p, l.length, l.every(k => k.shape === 'round'));
    if (!r) return;
    p.w = r[0]; p.h = r[1];
    l.forEach((k, i) => { k.x = p.x + r[2].pad; k.w = r[2].w; k.y = p.y + r[2].ys[i]; k.h = r[2].h; });
  }
  const arrangeAll = () => { cur.keys.forEach(k => { if (k.kind === 'panel') arrange(k); }); };
  // panele girecekler: elle üstüne konmuş butonlar da ilk eklemede sıraya katılır
  const joiners = p => members(p).length ? [] : cur.keys.filter(k => k.kind === 'key' && !k.in && panelOf(k) === p).sort((a, b) => a.y - b.y || a.x - b.x);
  function canAdd(p) {
    const l = members(p).concat(joiners(p));
    return cur.keys.length < MAXKEYS && !!room(p, l.length + 1, p.shape === 'round' && l.every(k => k.shape === 'round'));
  }
  function addInto(p, src) {                   // src: çoğaltılan buton; yoksa son butonun görünümüyle yenisi
    if (!canAdd(p)) return;
    change(() => {
      joiners(p).forEach(k => { k.in = p.id; cur.keys.splice(cur.keys.indexOf(k), 1); cur.keys.push(k); });
      const like = src || members(p).pop(), n = mk(['', tr('Yeni'), p.x, p.y, 80, 40]);
      if (like) ['shape', 'font', 'fg', 'bg', 'line', 'lc'].forEach(f => { n[f] = like[f]; }); else if (p.shape === 'round') n.shape = 'round';
      if (src) ['icon', 'text', 'repeat'].forEach(f => { n[f] = src[f]; });
      n.in = p.id;
      cur.keys.splice(src ? cur.keys.indexOf(src) + 1 : cur.keys.length, 0, n); sel = n.id;
    });
    reveal(key());
  }
  function drawProps() {
    sure = null;
    const k = key(), bad = cur ? overlapping(cur).length : 0;
    const warn = bad ? '<div class="note bad">' + esc(tr('{n} buton üst üste geliyor (kırmızı çerçeveli)', { n: bad })) + '</div>' : '';
    if (!cur) { props.innerHTML = '<div class="pt">' + tr('Nasıl çalışır?') + '</div><div class="note">' + tr('Yeni bir kumanda ekle, butonları parmağınla sürükle. Her değişiklik kendiliğinden kaydedilir.') + '</div>'; return; }
    if (prev) { props.innerHTML = '<div class="pt">' + tr('Ön İzleme') + '</div><div class="note">' + tr('Sayfa kumandada böyle görünecek. Butonlara dokunup basılı halini görebilirsin; kızılötesi kod gönderilmez.') + '</div>'; return; }
    const tail = '<div class="r">' + (k && k.in ? '<button class="b grow" id="pPanel">' + tr('Paneli Seç') : '<button class="b grow" id="pCenter">' + tr('Yatay Ortala')) + '</button><button class="b grow" id="pCopy">' + tr('Çoğalt') + '</button><button class="b grow warn" id="pDel">' + tr('Sil') + '</button></div>';
    const pos = () => rowH('Konum', stepper('x', k.x) + stepper('y', k.y));
    if (k && k.kind === 'dpad') {
      const own = Object.keys(k.icons || {}).some(p => k.icons[p]);
      props.innerHTML = '<div class="pt"><span>' + tr('Yön Tuşları') + '</span>' + (own ? '<button class="b sm" id="pArrows">' + tr('Oklara dön') + '</button>' : '') + '</div>' + warn +
        rowH('İkonlar', '<div class="dic">' + ['u', 'l', 'o', 'r', 'd'].map(p => '<button class="b' + (p === 'o' ? ' mid' : '') + (k.icons && k.icons[p] ? ' on' : '') + '" data-di="' + p + '">' + (svg(dic(k, p)) || '+') + '</button>').join('') + '</div>') +
        rowH('Orta yazı', '<input type="text" id="pText" maxlength="6" autocomplete="off" spellcheck="false" autocapitalize="off" value="' + esc(k.text) + '">') +
        rowH('Yazı boyu', seg('font', [[10, '10'], [12, '12'], [15, '15'], [20, '20'], [28, '28']], k.font)) +
        rowH('Zemin', swatches('bg', ['', '#232c47'].concat(BGS.slice(1, 8)), k.bg)) + rowH('Renk', swatches('fg', FGS, k.fg)) + lineRow(k) + rowH('Boyut', stepper('w', k.w)) + pos() +
        '<div class="note">' + tr('Dört yön ve ortadaki tuş ayrı ayrı öğretilir. Yönler basılı tutulunca tekrarlar.') + '</div>' + tail;
    } else if (k && k.kind === 'panel') {
      const ok = canAdd(k), own = members(k).length;
      props.innerHTML = '<div class="pt">' + tr('Panel') + '</div>' + warn + '<button class="b main" id="pInto"' + (ok ? '' : ' disabled') + '>' + tr('+ İçine Buton Ekle') + '</button>' +
        (ok ? '' : '<div class="note">' + tr('Panelde yeni butona yer yok: paneli yukarı taşı ya da sayfayı uzat.') + '</div>') +
        rowH('Orta ikon', '<button class="b grow" id="pIcon">' + (svg(k.icon) || tr('İkon seç')) + '</button>' + (k.icon ? '<button class="b" id="pNoIcon">' + tr('Kaldır') + '</button>' : '')) +
        (k.icon ? rowH('Renk', swatches('fg', FGS, k.fg)) : '') + rowH('Şekil', seg('shape', [['rect', 'Köşeli'], ['round', 'Yuvarlak']], k.shape)) + rowH('Zemin', swatches('bg', PBGS, k.bg)) +
        lineRow(k) + rowH('Boyut', stepper('w', k.w) + stepper('h', k.h)) + pos() +
        '<div class="note">' + tr(own ? 'İçindeki butonlar panelin ölçüsüne göre kendiliğinden dizilir; paneli taşıyınca birlikte gelir.' : 'Panel yalnız zemindir: kod göndermez, butonların arkasında durur. Üstüne istediğin butonları koyabilirsin.') + '</div>' + tail;
    } else if (k) {
      const pan = home(k);                     // paneldeki buton: altına bir tane daha
      props.innerHTML = '<div class="pt"><span>' + tr('Buton') + '</span>' + (pan ? '<button class="b sm" id="pInto"' + (canAdd(pan) ? '' : ' disabled') + '>' + tr('+ Panele Ekle') + '</button>' :
        '<span class="note no-i18n">' + esc(k.text || (P[k.icon] ? tr(P[k.icon][0]) : '')) + '</span>') + '</div>' + warn +
        rowH('İkon', '<button class="b grow" id="pIcon">' + (svg(k.icon) || tr('İkon seç')) + '</button>' + (k.icon ? '<button class="b" id="pNoIcon">' + tr('Kaldır') + '</button>' : '')) +
        rowH('Yazı', '<input type="text" id="pText" maxlength="16" autocomplete="off" spellcheck="false" autocapitalize="off" value="' + esc(k.text) + '">') +
        (k.text ? rowH('Yazı boyu', seg('font', [[10, '10'], [12, '12'], [15, '15'], [20, '20'], [28, '28']], k.font)) : '') +
        rowH('Şekil', seg('shape', [['rect', 'Köşeli'], ['round', 'Yuvarlak']], k.shape)) + rowH('Zemin', swatches('bg', BGS, k.bg)) + rowH('Renk', swatches('fg', FGS, k.fg)) + lineRow(k) +
        (k.in ? '<div class="note">' + tr('Yeri ve boyu panelden gelir. Sırasını değiştirmek için panelin içinde sürükle, ayırmak için dışına bırak.') + '</div>' : rowH('Boyut', stepper('w', k.w) + stepper('h', k.h)) + pos()) +
        rowH('Basılı tutma', seg('repeat', [['0', 'Bir kez gönder'], ['1', 'Tekrarla']], k.repeat ? '1' : '0')) +
        tail;
    } else {
      props.innerHTML = '<div class="pt">' + tr('Sayfa') + '</div>' + warn +
        rowH('Ad', '<input type="text" id="pName" maxlength="18" autocomplete="off" spellcheck="false" value="' + esc(cur.name) + '">') + rowH('Arka plan', swatches('page', PAGES, cur.bg)) + rowH('Sayfa boyu', stepper('height', cur.height)) +
        (blocked ? '<div class="note bad">' + tr('Daha kısalmıyor: en alttaki buton bir başkasının üstüne binecek. Önce butonlara yer aç.') + '</div>' : '') +
        '<div class="note">' + tr('Bir ekran 480. Sayfayı uzatırsan kumandada yukarı aşağı kaydırılır; burada sağdaki çubukla ya da boş yerden sürükleyerek gez.') + '</div>' +
        '<div class="note">' + tr('Butona dokun: özellikleri burada açılır. Sürükle: yerini değiştir. Köşesindeki noktadan çek: boyutunu değiştir.') + '</div>' +
        '<div class="note">' + tr('Hizala açıkken buton; ızgaraya, sayfanın ortasına ve diğer butonların kenarlarına oturur. Renkli çizgi neye hizalandığını gösterir.') + '</div>' +
        (sent.id === cur.id ? '<button class="b" id="pUnsend" style="margin-top:auto">' + tr('Kumandadan Kaldır') + '</button>' : '') +
        '<button class="b warn" id="pDelR"' + (sent.id === cur.id ? '' : ' style="margin-top:auto"') + '>' + tr('Kumandayı Sil') + '</button>';
    }
  }

  // ---------------------------------------------------------------- sürükleme, boyutlandırma ve kılavuz çizgiler
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function lines(axis, k) {                    // hizalanabilecek yerler: sayfa ortası + diğer butonların başı / ortası / sonu
    const p = axis === 'x' ? ['x', 'w'] : ['y', 'h'], out = [axis === 'x' ? W / 2 : (TOP + bot()) / 2];
    cur.keys.forEach(o => { if (o !== k && o.in !== k.id) out.push(o[p[0]], o[p[0]] + o[p[1]] / 2, o[p[0]] + o[p[1]]); });
    return out;
  }
  // v: istenen değer; offs: butonun hizaya gelebilecek noktaları (başı, ortası, sonu). Dönüş: [değer, kılavuz | null]
  function fit(axis, k, v, offs) {
    if (!snap) return [Math.round(v), null];
    let best = null;
    lines(axis, k).forEach(l => offs.forEach(o => { const d = Math.abs(v + o - l), n = l - o; if (d <= NEAR && n === Math.round(n) && (!best || d < best[0])) best = [d, n, l]; }));
    if (best) return [best[1], best[2]];
    const g = grid || 1;
    return [Math.round((v + offs[offs.length - 1]) / g) * g - offs[offs.length - 1], null];
  }
  let drag = null, pan = null, edge = null;
  function startPan(e) {
    if (cur.height <= H) return;
    pan = { id: e.pointerId, y: e.clientY, s: scroll, scale: stage.getBoundingClientRect().width / W };
    try { stage.setPointerCapture(e.pointerId); } catch (err) {}
  }
  // buton ekranın alt / üst kenarına sürüklenince sayfa kendiliğinden kayar
  function edgeScroll(e) {
    const r = stage.getBoundingClientRect(), y = (e.clientY - r.top) / drag.scale, d = y < 84 ? -7 : y > H - 30 ? 7 : 0;
    clearInterval(edge); edge = null;
    if (d && drag.moved && cur.height > H) edge = setInterval(() => {
      const was = scroll;
      if (drag) scrollTo(scroll + d);
      if (!drag || scroll === was) { clearInterval(edge); edge = null; } else moveDrag(e);
    }, 30);
  }
  stage.addEventListener('pointerdown', e => {
    if (!cur || e.button > 0 || drag) return;
    const el = e.target.closest('.k'), k = el && cur.keys.find(x => x.id === el.dataset.id);
    if (prev) startPan(e);
    if (prev && k && k.kind !== 'key') {        // yön tuşlarında yalnız basılan bölüm parlar; panel basılmaz
      if (k.kind === 'panel') return;
      const b = el.getBoundingClientRect(), x = (e.clientX - b.left) / b.width - .5, y = (e.clientY - b.top) / b.height - .5;
      const d = Math.hypot(x, y) < .19 ? 'ok' : Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : y > 0 ? 'down' : 'up', t = el.querySelector('[data-d="' + d + '"]');
      t.classList.add('tap'); setTimeout(() => t.classList.remove('tap'), 260); return;
    }
    if (prev) { if (el) { el.classList.add('tap'); setTimeout(() => el.classList.remove('tap'), 260); } return; }
    if (document.activeElement && document.activeElement.tagName === 'INPUT') document.activeElement.blur();     // klavye açıksa kapansın, yazı kaydolsun
    const size = !!e.target.closest('.hd');
    if ((k ? k.id : null) !== sel) { sel = k ? k.id : null; draw(); }
    if (!k) return startPan(e);
    drag = { s0: scroll, k, size, id: e.pointerId, sx: e.clientX, sy: e.clientY, o: { x: k.x, y: k.y, w: k.w, h: k.h }, before: snapOf(), moved: false, scale: stage.getBoundingClientRect().width / W };
    try { stage.setPointerCapture(e.pointerId); } catch (err) {}
  });
  stage.addEventListener('pointermove', e => {
    if (pan && e.pointerId === pan.id) { scrollTo(pan.s - (e.clientY - pan.y) / pan.scale); return; }
    if (!drag || e.pointerId !== drag.id) return;
    moveDrag(e);
    edgeScroll(e);
  });
  function moveDrag(e) {
    const { k, o, size, scale } = drag, dx = (e.clientX - drag.sx) / scale, dy = (e.clientY - drag.sy) / scale + scroll - drag.s0;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;                // küçük titreme: yalnız seçim
    drag.moved = true;
    let gx, gy;
    if (size) {
      let w, h;
      [w, gx] = fit('x', k, o.w + dx, [o.x]); [h, gy] = fit('y', k, o.h + dy, [o.y]);
      k.w = clamp(w, MIN, W - k.x); k.h = clamp(h, MIN, bot() - k.y);
      if (k.kind === 'dpad') {                   // daire kalsın: parmağın daha çok çektiği kenar belirler
        if (dx >= dy) gy = null; else gx = null;
        const s = clamp(dx >= dy ? w : h, DMIN, Math.min(W - k.x, bot() - k.y));
        if (s !== (dx >= dy ? w : h)) gx = gy = null;
        k.w = k.h = s;
      } else { if (k.w !== w) gx = null; if (k.h !== h) gy = null; }
    } else {
      let x, y;
      [x, gx] = fit('x', k, o.x + dx, [o.w / 2, o.w, 0]); [y, gy] = fit('y', k, o.y + dy, [o.h / 2, o.h, 0]);
      k.x = clamp(x, 0, W - k.w); k.y = clamp(y, TOP, bot() - k.h);
      if (k.x !== x) gx = null; if (k.y !== y) gy = null;
    }
    const el = stage.querySelector('.k[data-id="' + k.id + '"]'), mine = k.kind === 'panel' ? members(k) : [];
    if (mine.length) { arrange(k); mine.forEach(o => { const n = stage.querySelector('.k[data-id="' + o.id + '"]').style; n.left = o.x + 'px'; n.top = o.y + 'px'; n.width = o.w + 'px'; n.height = o.h + 'px'; }); }
    const bad = overlapping(cur);
    if (size && k.kind === 'dpad') { el.innerHTML = dpadHtml(k) + '<i class="hd"></i>'; }
    el.style.left = k.x + 'px'; el.style.top = k.y + 'px'; el.style.width = k.w + 'px'; el.style.height = k.h + 'px';
    stage.querySelectorAll('.k').forEach(n => n.classList.toggle('hit', bad.some(b => b.id === n.dataset.id)));
    const tipY = k.y > TOP + 22 ? k.y - 20 : k.y + k.h + 8;
    stage.querySelector('.guides').innerHTML = (gx != null ? '<i class="gl v" style="left:' + gx + 'px"></i>' : '') + (gy != null ? '<i class="gl h" style="top:' + gy + 'px"></i>' : '') +
      '<div class="tip" style="left:' + clamp(k.x, 2, W - 70) + 'px;top:' + tipY + 'px">' + (size ? k.w + ' × ' + k.h : k.x + ', ' + k.y) + '</div>';
  }
  function drop(e) {
    if (pan && e.pointerId === pan.id) pan = null;
    clearInterval(edge); edge = null;
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag; drag = null;
    if (d.moved && d.k.kind === 'key') {        // panele bırakıldı: sırasına girer; dışına bırakıldı: ayrılır
      const p = panelOf(d.k), was = d.k.in;
      d.k.in = p && (was === p.id || (members(p).length && room(p, members(p).length + 1, false))) ? p.id : undefined;
      if (d.k.in) { const l = members(p).sort((a, b) => a.y + a.h / 2 - b.y - b.h / 2); cur.keys = cur.keys.filter(k => k.in !== p.id).concat(l); }
    }
    if (d.moved) arrangeAll();
    if (d.moved && snapOf() !== d.before) { hist.push(d.before); if (hist.length > 60) hist.shift(); fut = []; touch(); }
    if (d.moved) draw();
  }
  stage.addEventListener('pointerup', drop);
  stage.addEventListener('pointercancel', drop);

  // ---------------------------------------------------------------- özellikler
  const numSize = { x: k => [0, W - k.w], y: k => [TOP, bot() - k.h], w: k => [MIN, W - k.x], h: k => [MIN, bot() - k.y] };
  function freeSpot(w, h) {                     // yeni buton: ilk boş yer, yoksa ortaya
    const look = (y0, y1) => { for (let y = y0; y + h <= y1; y += 10) for (let x = 10; x + w <= W - 10; x += 10) { const t = { x: x - 5, y: y - 5, w: w + 10, h: h + 10 }; if (!cur.keys.some(k => k.kind !== 'panel' && hits(t, k))) return [x, y]; } };
    return look(Math.ceil(scroll / 10) * 10 + 70, scroll + H - FOOT) || look(70, bot()) || [Math.round((W - w) / 2), scroll + 240];
  }
  props.addEventListener('click', e => {
    const b = e.target.closest('button'), k = key();
    if (!b || !cur) return;
    const f = b.parentElement.dataset.f;
    if (b.id === 'pDelR') {                     // iki dokunuşta silinir
      if (!sure) { sure = setTimeout(() => { sure = null; b.classList.remove('sure'); b.textContent = tr('Kumandayı Sil'); }, 3000); b.classList.add('sure'); b.textContent = tr('Emin misiniz? Tekrar dokunun'); return; }
      clearTimeout(sure); sure = null;
      const r = cur;
      if (dirty === r) { dirty = null; clearTimeout(timer); }
      chain = chain.then(() => fetch('/api/remote-designs/' + r.id, { method: 'DELETE' })).then(x => { if (!x.ok) throw 0; list = list.filter(y => y !== r); if (cur === r) pick(list[0]); else draw(); saved(''); }).catch(() => saved('Kaydedilemedi', true));
      return;
    }
    if (b.id === 'pUnsend') {
      fetch('/api/remote-design-sent', { method: 'DELETE' }).then(x => { if (!x.ok) throw 0; return x.json(); }).then(d => { sent = d; draw(); }).catch(() => sendErr('Kaldırılamadı'));
      return;
    }
    if (f === 'page') return change(() => { cur.bg = b.dataset.v; });
    if (f === 'height') {                       // 5'in katları. Kısalırken en alttaki parça kenarla birlikte yukarı çıkar; başkasına binecekse durur
      const up = b.dataset.d > 0, h = clamp(up ? Math.floor(cur.height / 5) * 5 + 5 : Math.ceil(cur.height / 5) * 5 - 5, H, MAXH), low = h - FOOT;
      const moved = cur.keys.filter(o => !o.in && o.y + o.h > low), was = overlapping(cur).length, all = cur.keys.map(o => o.y);      // paneldekiler panelle gider
      moved.forEach(o => { const d = low - o.h - o.y; o.y += d; members(o).forEach(n => { n.y += d; }); });
      const bad = overlapping(cur).length > was || moved.some(o => o.y < TOP);
      const to = moved.map(o => o.y);
      cur.keys.forEach((o, n) => { o.y = all[n]; });         // değişiklik change() içinde yapılsın (geri alma)
      blocked = bad;
      if (bad) { drawProps(); return; }
      change(() => { cur.height = h; moved.forEach((o, n) => { o.y = to[n]; }); });
      if (up) scrollTo(MAXH);                   // eklenen yer görünsün
      return;
    }
    if (!k) return;
    if (b.id === 'pIcon') return iconSheet(v => { const n = key(); if (n) n.icon = v; });
    if (b.id === 'pArrows') return change(() => { k.icons = {}; });
    if (b.dataset.di) {                         // yön tuşunun bir bölümü; ilk seçenek: ok / ikonsuz
      const p = b.dataset.di, names = { u: 'Yukarı', l: 'Sol', o: 'Ortadaki tuş', r: 'Sağ', d: 'Aşağı' };
      return iconSheet(v => { const n = key(); if (n) n.icons = Object.assign({}, n.icons, { [p]: v }); }, names[p], p === 'o' ? 'İkonsuz' : 'Ok', dic({}, p));
    }
    if (b.id === 'pInto') {
      const p = k.kind === 'panel' ? k : home(k);
      if (p) addInto(p);
      return;
    }
    if (b.id === 'pPanel') { sel = k.in; return draw(); }
    if (b.id === 'pNoIcon') return change(() => { k.icon = ''; });
    if (b.id === 'pCenter') return change(() => { k.x = Math.round((W - k.w) / 2); });
    if (b.id === 'pDel') return change(() => { members(k).forEach(o => { delete o.in; }); cur.keys.splice(cur.keys.indexOf(k), 1); sel = null; });
    if (b.id === 'pCopy' && k.in) return addInto(home(k), k);
    if (b.id === 'pCopy') { const inside = members(k); if (cur.keys.length + inside.length < MAXKEYS && (k.kind !== 'dpad' || dpads() < MAXDPAD)) change(() => { const s = freeSpot(k.w, k.h), n = Object.assign({}, k, { id: uid(), x: s[0], y: clamp(s[1], TOP, bot() - k.h) }); cur.keys.push(n); inside.forEach(o => cur.keys.push(Object.assign({}, o, { id: uid(), in: n.id }))); sel = n.id; }); reveal(key()); return; }
    if (numSize[f]) return change(() => { const l = k.kind === 'dpad' && f === 'w' ? [DMIN, Math.min(W - k.x, bot() - k.y)] : numSize[f](k), g = snap && grid ? grid : 1, d = +b.dataset.d; k[f] = clamp(d > 0 ? Math.floor(k[f] / g) * g + g : Math.ceil(k[f] / g) * g - g, l[0], l[1]); if (k.kind === 'dpad') k.h = k.w; });
    if (f === 'lc') return change(() => { k.line = !!b.dataset.v; if (k.line) k.lc = b.dataset.v; });
    if (f === 'font') return change(() => { k.font = +b.dataset.v; });
    if (f === 'repeat') return change(() => { k.repeat = b.dataset.v === '1'; });
    if (f) change(() => { k[f] = b.dataset.v; if (f === 'shape') members(k).forEach(o => { o.shape = k.shape; }); });
  });
  // + / − basılı tutulunca ilerler, tuttukça hızlanır; bütün basış tek bir geri alma adımıdır
  let hold = null;
  function holdEnd() {
    if (!hold) return;
    const h = hold; hold = null;
    clearTimeout(h.t); clearInterval(h.t);
    if (h.n && cur === h.r && snapOf() !== h.before) { hist = h.hist.concat(h.before); draw(); }
  }
  props.addEventListener('pointerdown', e => {
    const b = e.target.closest('.st button');
    holdEnd();
    if (!b || !cur) return;
    const q = '[data-f="' + b.parentElement.dataset.f + '"] [data-d="' + b.dataset.d + '"]', h = hold = { n: 0, r: cur, before: snapOf(), hist: hist.slice() };
    h.t = setTimeout(() => {
      try { props.setPointerCapture(e.pointerId); } catch (err) {}      // düğme her adımda yeniden çizilir: parmağı panel izlesin
      h.t = setInterval(() => {
        h.n++;
        for (let i = Math.min(4, 1 + Math.floor(h.n / 15)); i > 0; i--) { const x = props.querySelector(q); if (x) x.click(); }
      }, 80);
    }, 400);
  });
  ['pointerup', 'pointercancel'].forEach(t => window.addEventListener(t, holdEnd));
  // yazı / ad: yazarken sayfada hemen görünür, bitince (klavye kapanınca) tek bir geri alma adımı olur
  let typing = null;
  props.addEventListener('focusin', e => { if (e.target.tagName === 'INPUT') typing = { before: snapOf(), k: key(), r: cur }; });
  props.addEventListener('input', e => {
    if (!typing || typing.r !== cur) return;
    const v = e.target.value.replace(/[^ -~öÖçÇşŞıİğĞüÜ]/g, '');      // kumandanın yazı tipinde olan karakterler
    if (v !== e.target.value) e.target.value = v;
    if (e.target.id === 'pName') cur.name = v; else if (typing.k) typing.k.text = v;
    stage.innerHTML = stageHtml(cur, true);
    touch();
  });
  props.addEventListener('focusout', () => {
    const t = typing; typing = null;
    if (!t) return;
    if (t.k) t.k.text = t.k.text.trim(); else t.r.name = t.r.name.trim() || tr('Kumanda');
    if (t.r === cur && snapOf() !== t.before) { hist.push(t.before); fut = []; touch(); }
    setTimeout(() => { if (!drag && !typing) draw(); }, 0);
  });

  // ---------------------------------------------------------------- kumandaya gönderme
  // İkonlar burada 24 x 24 saydamlık resmine çevrilir (kumandada SVG yok). Kumanda kapalıysa tasarım bekler, bağlanınca alır.
  let sent = {}, sentErr = '', poll = null;
  function iconData(n, px) {
    const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
    c.width = c.height = px; g.scale(px / 24, px / 24);
    g.strokeStyle = '#fff'; g.lineWidth = 2; g.lineCap = g.lineJoin = 'round';
    g.stroke(new Path2D(P[n][1]));
    const d = g.getImageData(0, 0, px, px).data;
    let s = '';
    for (let i = 3; i < d.length; i += 4) s += String.fromCharCode(d[i]);
    return btoa(s);
  }
  function drawSent() {
    const s = $('sendSt'), mine = cur && sent.id === cur.id;
    const t = sentErr || (!mine ? '' : !sent.current ? 'Değişti: yeniden gönder' : sent.on_remote ? 'Kumandada' : 'Gönderildi, kumandanın alması bekleniyor');
    s.textContent = t ? tr(t) : ''; s.hidden = !t;
    s.className = 'sst' + (sentErr ? ' bad' : mine && sent.current && sent.on_remote ? ' ok' : '');
    $('send').disabled = !cur || !cur.keys.length;
  }
  function sendErr(t) { sentErr = t; drawSent(); }
  function checkSent(n) {                       // n: daha kaç kez bakılacak (2 sn arayla, yalnız sayfa açıkken)
    clearTimeout(poll);
    return fetch('/api/remote-design-sent').then(r => r.ok ? r.json() : sent).then(d => {
      const was = sent.id; sent = d; if (was !== d.id && !drag && !typing) draw(); else drawSent();
      if (n > 1 && d.id && !d.on_remote && __VIEW.classList.contains('active')) poll = setTimeout(() => checkSent(n - 1), 2000);
    }).catch(() => {});
  }
  $('send').addEventListener('click', () => {
    if (!cur) return;
    if (document.activeElement && document.activeElement.tagName === 'INPUT') document.activeElement.blur();
    const r = cur, icons = {}; sentErr = '';
    r.keys.forEach(k => {
      if (k.kind === 'dpad') ['u', 'l', 'r', 'd', 'o'].forEach(p => { const n = dic(k, p), s = p === 'o' ? cpx(k) : dpx(k.w); if (n) icons[n + '@' + s] = iconData(n, s); });
      else if (P[k.icon]) icons[k.icon] = iconData(k.icon, 24);
    });
    flush().then(() => { if (dirty === r) throw 0; return fetch('/api/remote-design-sent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: r.id, icons }) }); })
      .then(x => { if (!x.ok) throw 0; return x.json(); }).then(d => { sent = d; draw(); checkSent(30); }).catch(() => sendErr('Gönderilemedi'));
  });

  // ---------------------------------------------------------------- pencereler
  let onPick = null;
  function openSheet(title, html, tpl, fn) { $('shTitle').textContent = tr(title); $('shIn').innerHTML = html; $('shIn').classList.toggle('t', tpl === true); $('shIn').classList.toggle('a', tpl === 'a'); $('shIn').scrollTop = 0; onPick = fn; sheet.hidden = false; }
  function iconSheet(set, part, none, noneIcon) {
    openSheet(part ? tr('İkon Seç') + ' · ' + tr(part) : 'İkon Seç', (none ? '<button class="ic" data-v="">' + (svg(noneIcon) || '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14" stroke-dasharray="2 4"/></svg>') + '<span>' + tr(none) + '</span></button>' : '') + Object.keys(P).map(n => '<button class="ic" data-v="' + n + '">' + svg(n) + '<span>' + tr(P[n][0]) + '</span></button>').join(''), false, v => change(() => set(v)));
  }
  function tplSheet() {
    openSheet('Yeni Kumanda', Object.keys(TPL).map(n => '<button class="tp" data-v="' + n + '"><span class="mini"><div class="stage prev" style="background:#1a2238">' +
      stageHtml({ name: n === 'Boş Sayfa' ? '' : tr(n), keys: TPL[n].map(mk) }, false) + '</div></span><span>' + tr(n) + '</span></button>').join(''), true, n => {
      const name = (n === 'Boş Sayfa' ? tr('Kumanda') : tr(n)).slice(0, 18);
      flush().then(() => fetch('/api/remote-designs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, bg: '#1a2238', keys: TPL[n].map(mk) }) }))
        .then(x => x.json().then(d => { if (!x.ok) throw new Error(d.error); list.push(d); pick(d); saved('Kaydedildi'); })).catch(err => saved(err.message || 'Kaydedilemedi', true));
    });
  }
  sheet.addEventListener('click', e => {
    const b = e.target.closest('[data-v]');
    if (b) { const fn = onPick; sheet.hidden = true; fn(b.dataset.v); } else if (e.target === sheet || e.target.closest('#shClose')) sheet.hidden = true;
  });

  // ---------------------------------------------------------------- üst düğmeler, liste
  function pick(r) { flush(); scroll = 0; blocked = false; if (r) r.height = r.height || H; cur = r || null; sel = null; hist = []; fut = []; prev = false; draw(); }
  $('rlist').addEventListener('click', e => { const b = e.target.closest('.ritem'); if (b && (!cur || b.dataset.id !== cur.id)) pick(list.find(r => r.id === b.dataset.id)); });
  $('addRemote').addEventListener('click', () => { if (loaded) tplSheet(); else load(); });
  // eklenecek parça: buton / yön tuşları / panel
  const ADD = {
    key: ['Buton', 'Tek tuş: ikon, yazı ya da ikisi birden', () => ['', tr('Yeni'), 0, 0, 80, 40]],
    dpad: ['Yön Tuşları', 'Yuvarlak, tek parça: dört yön ve ortada OK', () => ['', 'OK', 0, 0, 150, 150, { kind: 'dpad', bg: '#232c47' }]],
    panel: ['Panel', 'Arkada duran zemin: butonları gruplar, kod göndermez', () => ['', '', 0, 0, 140, 140, { kind: 'panel', bg: '#232c47' }]],
  };
  const dpads = () => cur.keys.filter(k => k.kind === 'dpad').length;
  function addPart(v) {
    change(() => { const k = mk(ADD[v][2]()), s = freeSpot(k.w, k.h); k.x = Math.round(s[0]); k.y = clamp(s[1], TOP, bot() - k.h); cur.keys.push(k); sel = k.id; });
    reveal(key());
  }
  $('addKey').addEventListener('click', () => {
    const pic = { key: [['power', tr('Güç'), 20, 35, 110, 50]], dpad: [['', 'OK', 15, 0, 120, 120, { kind: 'dpad', bg: '#232c47' }]],
      panel: [['', '', 10, 0, 130, 120, { kind: 'panel', bg: '#232c47' }], ['plus', '', 45, 12, 60, 40], ['minus', '', 45, 68, 60, 40]] };
    openSheet('Ne eklensin?', Object.keys(ADD).filter(v => v !== 'dpad' || dpads() < MAXDPAD).map(v => '<button class="ad" data-v="' + v + '"><span class="pic no-i18n">' + pic[v].map(a => keyHtml(mk(a))).join('') + '</span><b>' +
      tr(ADD[v][0]) + '</b><small>' + tr(ADD[v][1]) + '</small></button>').join(''), 'a', addPart);
  });
  $('undo').addEventListener('click', () => step(hist, fut));
  $('redo').addEventListener('click', () => step(fut, hist));
  $('gridBtn').addEventListener('click', () => { grid = { 10: 20, 20: 5, 5: 0, 0: 10 }[grid]; draw(); });
  $('snapBtn').addEventListener('click', () => { snap = !snap; draw(); });
  $('prevBtn').addEventListener('click', () => { prev = !prev; sel = null; draw(); });
  $('backBtn').addEventListener('click', () => { if (!sheet.hidden) { sheet.hidden = true; return; } flush(); showView('screensettings'); });
  function load() {
    flush().then(() => fetch('/api/remote-designs')).then(r => { if (!r.ok) throw 0; return r.json(); }).then(d => {
      if (dirty) return;                        // kaydedilememiş değişiklik var: eldekini ezme
      const id = cur && cur.id;
      list = d.remotes; loaded = true;
      list.forEach(r => r.keys.forEach(k => { k.kind = k.kind || 'key'; if (k.line === undefined) k.line = true; k.lc = k.lc || '#ffffff'; }));
      list.forEach(r => { r.height = r.height || H; }); saved('');
      sentErr = ''; pick(list.find(r => r.id === id) || list[0]); checkSent(30);
    }).catch(() => saved('Tasarımlar alınamadı', true));
  }
  window.__viewShowCallbacks.rdesign = load;
  document.addEventListener('langchange', () => { if (loaded) draw(); });
  draw();
