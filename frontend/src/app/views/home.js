  // Ana sayfa: saat, uygulama kutucukları ve alttaki "şimdi çalıyor" paneli (Live 'radio').
  const screenEl = $('screen');

  // ------------------------------------------------------------ saat
  function updateClock() {
    const now = new Date();
    // biçim: Ayarlar > Saat (12/24 saat) — app/clock-format.js sonradan yüklenir, o yüzden yedekli
    if (window.ClockFmt) {
      const p = ClockFmt.parts(now);
      $('clock').innerHTML = p.hh + ':' + p.mm + (p.ampm ? '<span style="font-size:.4em;margin-left:.2em">' + p.ampm + '</span>' : '');
    } else {
      $('clock').textContent = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    }
  }
  updateClock();
  setInterval(updateClock, 5000);
  document.addEventListener('clockfmt', updateClock);
  Live.on('clock', updateClock);

  // ------------------------------------------------------------ gezinme
  const tileViews = {
    tileWebRadio: 'webradio', tileMp3: 'music', tileVideo: 'video', tileFmRadio: 'fmradio', tileBluetooth: 'btmedia',
    tileRecs: 'receditor',                    // radyo kayıtları ve düzenleyici
    tileSignal: 'signal',                     // Ses Yolu: kaynaktan DAC'a sinyal zinciri
  };
  Object.keys(tileViews).forEach(id => {
    const el = $(id);
    if (el) el.addEventListener('click', () => showView(tileViews[id]));
  });
  // Web uygulamaları: ayrı tam ekran pencerede açılır (backend webapps.py); açılana kadar kutucuk sönük
  // ------------------------------------------------------------ kutucuklar: büyük, yeni ikonlar (/icons/home/*.svg)
  // YouTube Music kutucuğu (tasarımda yok) YouTube'un yanına eklenir: 8 kutucuk, 4'erli iki sıra
  (function () {
    const yt = $('tileYoutube');
    if (yt && !$('tileYtMusic')) {
      const t = yt.cloneNode(true);
      t.id = 'tileYtMusic';
      t.querySelector('.icon-badge').className = 'icon-badge';
      t.querySelector('.icon-badge').style.background = 'linear-gradient(155deg, #d94a4a 0%, #8c1530 100%)';
      t.querySelector('.label').textContent = 'YouTube Music';
      yt.after(t);
    }
  })();
  // AUX girişleri: iki kutucuk (Bluetooth'tan sonra). Uzun basınca ad değiştirilir (TV, Telefon...): settings "aux"
  (function () {
    const bt = $('tileBluetooth');
    if (!bt || $('tileAux1')) return;
    let prev = bt;
    [1, 2].forEach(n => {
      const t = bt.cloneNode(true);
      t.id = 'tileAux' + n;
      t.dataset.aux = n;
      t.querySelector('.icon-badge').className = 'icon-badge bg-aux';
      t.querySelector('.icon-badge').insertAdjacentHTML('afterend', '<span class="aux-num">' + n + '</span>');
      t.querySelector('.label').textContent = 'AUX ' + n;
      t.querySelector('.label').classList.add('no-i18n');
      prev.after(t); prev = t;
    });
  })();
  const TILE_ICONS = {
    tileWebRadio: 'STM.audio_Web_Radio.svg', tileMp3: 'icons8_Music.svg', tileVideo: 'icons8_video_file.svg',
    tileFmRadio: 'icons8_radio.svg', tileYoutube: 'icons8_youtube.svg', tileYtMusic: 'youtube_music.svg',
    tileSpotify: 'icons8_spotify.svg', tileSoundcloud: 'soundcloud.svg', tileDeezer: 'deezer.svg', tileAppleMusic: 'applemusic.svg', tileFizy: 'fizy.svg', tileBluetooth: 'icons8_bluetooth_2.svg', tileRecs: 'icons8_recordings.svg',
  };
  Object.keys(TILE_ICONS).forEach(id => {
    const badge = $(id) && $(id).querySelector('.icon-badge');
    if (!badge) return;
    fetch('/icons/home/' + TILE_ICONS[id], { cache: 'no-cache' }).then(r => r.ok ? r.text() : null).then(svg => {
      if (!svg) return;
      badge.innerHTML = svg.replace(/^\uFEFF?<\?xml[^>]*>\s*/, '').replace(/<title>[^<]*<\/title>/, '');
    }).catch(() => {});
  });
  const tileStyle = document.createElement('style');
  tileStyle.textContent =
    '#view-home .app-grid { grid-template-columns: repeat(5, 1fr); max-width: 1180px; gap: 30px 24px; }' +   // 10 kutucuk: 5'erli iki sıra
    '#view-home .bg-aux { background: linear-gradient(155deg, #6b6f7a 0%, #3a3d46 100%); }' +
    '#view-home .app-tile[data-aux] { position: relative; }' +
    '#view-home .aux-num { position: absolute; top: 2px; left: calc(50% + 44px); min-width: 34px; height: 34px; padding: 0 8px;' +
    '  border-radius: 17px; background: var(--accent); color: #1a1206; font: 700 19px "IBM Plex Mono", monospace;' +
    '  display: flex; align-items: center; justify-content: center; box-shadow: 0 4px 10px rgba(0,0,0,.4); }' +
    '#view-home .app-tile .label { max-width: 200px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
    // AUX ad değiştirme penceresi
    '#aux-dlg { position: absolute; inset: 0; z-index: 900; color: #F5F4F1; font-family: \'IBM Plex Sans\', system-ui, sans-serif; display: flex; align-items: flex-start; justify-content: center; padding-top: 18px;' +
    '  background: rgba(0,0,0,.6); opacity: 0; pointer-events: none; transition: opacity .2s ease; }' +
    '#aux-dlg.open { opacity: 1; pointer-events: auto; }' +
    '#aux-dlg .ad-card { width: 1200px; padding: 20px 26px 20px; border-radius: 22px; background: #16161A; border: 1px solid rgba(255,255,255,.12);' +
    '  box-shadow: 0 30px 80px rgba(0,0,0,.6); display: flex; flex-direction: column; gap: 14px; }' +
    '#aux-dlg .ad-top { display: flex; align-items: center; gap: 20px; }' +
    '#aux-dlg .ad-head { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }' +
    '#aux-dlg .ad-title { font: 600 25px "Space Grotesk", sans-serif; }' +
    '#aux-dlg .ad-sub { font-size: 16px; color: #8C8C93; }' +
    '#aux-dlg .ad-mid { display: flex; align-items: center; gap: 16px; }' +
    '#aux-dlg input { flex: 1; min-width: 0; height: 64px; border-radius: 14px; border: 1px solid rgba(255,255,255,.16); background: #0E0E11; color: #fff;' +
    '  font: 22px "IBM Plex Sans", sans-serif; padding: 0 18px; outline: none; }' +
    '#aux-dlg input:focus { border-color: var(--accent); }' +
    '#aux-dlg .ad-chips { display: flex; gap: 10px; flex-wrap: nowrap; }' +
    '#aux-dlg .ad-icons { display: flex; gap: 12px; flex: none; }' +
    '#aux-dlg .ad-icon { width: 64px; height: 64px; border-radius: 16px; border: 2px solid rgba(255,255,255,.12);' +
    '  background: linear-gradient(155deg, #6b6f7a 0%, #3a3d46 100%); display: flex; align-items: center; justify-content: center; padding: 0; }' +
    '#aux-dlg .ad-icon svg { width: 70%; height: 70%; }' +
    '#aux-dlg .ad-icon.on { border-color: var(--accent); box-shadow: 0 0 0 3px rgba(var(--accent-rgb),.35); }' +
    '#aux-dlg .ad-chip { padding: 10px 20px; border-radius: 999px; border: 1px solid rgba(255,255,255,.16); background: transparent; color: #ddd;' +
    '  font-size: 17px; font-family: inherit; white-space: nowrap; }' +
    '#aux-dlg .ad-btns { display: flex; gap: 12px; flex: none; }' +
    '#aux-dlg .ad-btns button { width: 150px; height: 56px; border-radius: 14px; font: 600 18px "IBM Plex Sans", sans-serif; border: 1px solid rgba(255,255,255,.14);' +
    '  background: #26262c; color: #fff; }' +
    '#aux-dlg .ad-btns .ad-save { background: var(--accent); border-color: var(--accent); color: #1a1206; }' +
    '#view-home .app-tile { gap: 14px; }' +
    '#view-home .app-tile .icon-badge { width: 140px; height: 140px; border-radius: 34px; color: #fff; }' +
    '#view-home .app-tile .icon-badge svg { width: 74%; height: 74%; }' +
    '#view-home #tileFizy .icon-badge svg { width: 80% !important; height: 80% !important; }' +   // logo şekli kare değil: küçük görünüyordu
    // üst çubuk: Wi-Fi / Bluetooth simgesi ve yazıları okunaklı olsun
    '#view-home .clock { font-size: 50px; line-height: 1; font-variant-numeric: tabular-nums; }' +   // simgeler / yazılarla dengeli
    // rakamlar sabit genişlikte: saat değişince (11:11 -> 20:00) yanındaki Wi-Fi / Bluetooth / USB kaymasın
    '#view-home .status-sub.mono { display: inline-block; min-width: 8ch; }' +   // "-100 dBm" bile sığsın
    '#view-home .status-icons { gap: 14px; margin-left: 14px; }' +
    '#view-home .status-icon-btn { height: 60px; padding: 0 14px 0 10px; gap: 12px; }' +
    '#view-home .status-icon-btn svg { width: 42px; height: 42px; stroke-width: 1.8; }' +   // iki satırlık yazıyla aynı boyda
    '#view-home .status-text { gap: 3px; }' +
    '#view-home .status-name { font-size: 19px; color: var(--text); }' +
    '#view-home .status-sub { font-size: 15px; color: var(--text-2); }' +
    // beyaz simgeler açık zeminde silik kalıyordu: tasarım renkleri ~%25 koyu
    '#view-home .bg-webradio { background: linear-gradient(155deg, #4a8db3 0%, #33449a 100%); }' +
    '#view-home .bg-mp3 { background: linear-gradient(155deg, #d48f4c 0%, #b35a2a 100%); }' +
    '#view-home .bg-video { background: linear-gradient(155deg, #9163d1 0%, #5a3fad 100%); }' +
    '#view-home .bg-fmradio { background: linear-gradient(155deg, #5aa87a 0%, #2d7a50 100%); }' +
    '#view-home .bg-youtube { background: linear-gradient(155deg, #e03d3d 0%, #a81f1f 100%); }' +
    '#view-home .bg-spotify { background: linear-gradient(155deg, #1fb566 0%, #11733e 100%); }' +
    '#view-home .bg-bluetooth { background: linear-gradient(155deg, #4a88cc 0%, #264e8f 100%); }' +
    '#view-home .app-tile .label { font-size: 20px; color: var(--text); }' +
    // alttaki "şimdi çalıyor" paneli açıkken kutucuklar panelin üstünde kalsın
    '#view-home .grid-wrap { transition: padding .42s cubic-bezier(.22,.61,.36,1); }' +
    '#view-home .screen:not(.no-media) .grid-wrap { padding-bottom: 96px; }';
  document.head.appendChild(tileStyle);

  // ------------------------------------------------------------ AUX: ad (uzun bas) + dokununca
  const AUX_SUGGEST = ['TV', 'Telefon', 'Bilgisayar', 'Pikap', 'CD Çalar', 'Kaset Çalar', 'Oyun Konsolu'];
  const AUX_ICONS = { aux: 'aux_cable.svg', tv: 'aux_tv.svg', pc: 'aux_pc.svg', mobile: 'aux_mobile.svg' };
  const SUGGEST_ICON = { 'TV': 'tv', 'Telefon': 'mobile', 'Bilgisayar': 'pc' };     // öneriye dokununca ikon da seçilir
  const iconSvg = {};                                                               // ikon adı -> svg metni
  Object.keys(AUX_ICONS).forEach(k => fetch('/icons/home/' + AUX_ICONS[k]).then(r => r.ok ? r.text() : '')
    .then(t => { iconSvg[k] = t.replace(/^\uFEFF?<\?xml[^>]*>\s*/, ''); renderAux(); renderIconPick(); }).catch(() => {}));
  let aux = { names: ['', ''], icons: ['aux', 'aux'] };
  function auxName(n) { return (aux.names[n - 1] || '').trim() || 'AUX ' + n; }
  function auxIcon(n) { return AUX_ICONS[aux.icons && aux.icons[n - 1]] ? aux.icons[n - 1] : 'aux'; }
  function renderAux() {
    [1, 2].forEach(n => {
      const t = $('tileAux' + n);
      if (!t) return;
      t.querySelector('.label').textContent = auxName(n);
      const ic = auxIcon(n), badge = t.querySelector('.icon-badge');
      if (iconSvg[ic] && badge.dataset.icon !== ic) { badge.innerHTML = iconSvg[ic]; badge.dataset.icon = ic; }
    });
  }
  function setAux(v) { aux = { names: (v && v.names) || aux.names, icons: (v && v.icons) || aux.icons }; renderAux(); }
  fetch('/api/settings/aux').then(r => r.json()).then(setAux).catch(() => {});
  Live.on('settings', s => { if (s.section === 'aux') setAux(s.values); });

  const auxDlg = document.createElement('div');
  auxDlg.id = 'aux-dlg';
  // yatay yerleşim: ekranın üst kısmında, alçak — altta açılan klavye hiçbir yeri örtmesin
  auxDlg.innerHTML = '<div class="ad-card">' +
    '<div class="ad-top"><div class="ad-head"><div class="ad-title"></div><div class="ad-sub">Bu girişe bağladığın cihazın adı; ana ekranda görünür.</div></div>' +
    '<div class="ad-btns"><button class="ad-reset">Varsayılan</button><button class="ad-cancel">İptal</button><button class="ad-save">Kaydet</button></div></div>' +
    '<div class="ad-mid"><input type="text" maxlength="20" autocomplete="off" placeholder="ör. TV">' +
    '<div class="ad-icons">' + Object.keys(AUX_ICONS).map(k => '<button class="ad-icon" data-icon="' + k + '"></button>').join('') + '</div></div>' +
    '<div class="ad-chips">' + AUX_SUGGEST.map(x => '<button class="ad-chip" data-tr="' + x + '">' + x + '</button>').join('') + '</div></div>';
  document.body.appendChild(auxDlg);                 // her sayfanın üstünde açılabilsin (AUX sayfası da kullanır)
  const auxInput = auxDlg.querySelector('input');
  let auxEditing = 0, pickIcon = 'aux';
  function renderIconPick() {
    auxDlg.querySelectorAll('.ad-icon').forEach(b => {
      if (!b.innerHTML && iconSvg[b.dataset.icon]) b.innerHTML = iconSvg[b.dataset.icon];
      b.classList.toggle('on', b.dataset.icon === pickIcon);
    });
  }
  function openAuxDlg(n) {
    auxEditing = n;
    pickIcon = auxIcon(n); renderIconPick();
    auxDlg.querySelector('.ad-title').textContent = T('AUX {n} adı', { n: n });
    auxInput.value = (aux.names[n - 1] || '').trim();
    auxDlg.classList.add('open');
    setTimeout(() => auxInput.focus(), 60);
  }
  function closeAuxDlg() { auxDlg.classList.remove('open'); auxInput.blur(); if (window.OSK) OSK.close(); }
  function saveAux(name, icon) {
    const names = [0, 1].map(i => aux.names[i] || ''), icons = [0, 1].map(i => (aux.icons && aux.icons[i]) || 'aux');
    names[auxEditing - 1] = name.trim().slice(0, 20);
    icons[auxEditing - 1] = icon;
    setAux({ names, icons }); closeAuxDlg();
    fetch('/api/settings/aux', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ names, icons }) }).catch(() => {});
  }
  auxDlg.addEventListener('click', e => {
    if (e.target === auxDlg || e.target.closest('.ad-cancel')) return closeAuxDlg();
    if (e.target.closest('.ad-save')) return saveAux(auxInput.value, pickIcon);
    if (e.target.closest('.ad-reset')) return saveAux('', 'aux');
    const ib = e.target.closest('.ad-icon');
    if (ib) { pickIcon = ib.dataset.icon; renderIconPick(); return; }
    const c = e.target.closest('.ad-chip');
    if (c) {
      auxInput.value = c.textContent;
      if (SUGGEST_ICON[c.dataset.tr]) { pickIcon = SUGGEST_ICON[c.dataset.tr]; renderIconPick(); }
      auxInput.focus();
    }
  });
  window.AuxDlg = { open: openAuxDlg };
  auxInput.addEventListener('keydown', e => { if (e.key === 'Enter') saveAux(auxInput.value, pickIcon); });

  // AUX: dokununca AUX sayfası; ad / ikon düzenleme modunda köşedeki kalemle (basılı tut -> kutucuklar titrer)
  [1, 2].forEach(n => {
    const t = $('tileAux' + n);
    if (!t) return;
    t.insertAdjacentHTML('beforeend', '<span class="tile-edit" role="button" aria-label="Ad / ikon değiştir">' +
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg></span>');
    t.addEventListener('click', () => { if (window.AuxPage) AuxPage.open(n); });
  });

  // ------------------------------------------------------------ kutucukları yeniden sırala (telefonlardaki gibi)
  // Basılı tut -> kutucuklar titrer; sürükle-bırak ile yer değiştir; "Bitti" ya da boş yere dokun -> kaydet (settings "home")
  const grid = __VIEW.querySelector('.app-grid');
  const editStyle = document.createElement('style');
  editStyle.textContent =
    '@keyframes tileJiggle { 0% { transform: rotate(-1.6deg); } 100% { transform: rotate(1.6deg); } }' +
    '#view-home .app-grid.editing .app-tile { animation: tileJiggle .26s ease-in-out infinite alternate; touch-action: none; }' +
    '#view-home .app-grid.editing .app-tile .icon-badge { transform: none !important; }' +
    '#view-home .app-tile.drag-ghost { opacity: .18; animation: none !important; }' +
    '#home-drag { position: absolute; z-index: 80; pointer-events: none; transform: scale(1.12); filter: drop-shadow(0 18px 30px rgba(0,0,0,.6)); }' +
    '#home-drag .tile-edit { display: none !important; }' +
    '#view-home .tile-edit { position: absolute; top: -4px; left: calc(50% - 86px); width: 38px; height: 38px; border-radius: 50%; z-index: 3;' +
    '  background: #F5F4F1; color: #111; display: none; align-items: center; justify-content: center; box-shadow: 0 4px 12px rgba(0,0,0,.5); }' +
    '#view-home .app-grid.editing .tile-edit { display: flex; }' +
    '#view-home .home-done { position: absolute; top: 26px; right: 30px; z-index: 30; height: 56px; padding: 0 30px; border-radius: 16px; border: none;' +
    '  background: var(--accent); color: #1a1206; font: 700 20px "IBM Plex Sans", sans-serif; display: none; box-shadow: 0 8px 24px rgba(0,0,0,.45); }' +
    '#view-home .home-done.show { display: block; }';
  document.head.appendChild(editStyle);
  const doneBtn = document.createElement('button');
  doneBtn.className = 'home-done';
  doneBtn.textContent = 'Bitti';
  screenEl.appendChild(doneBtn);
  const tiles = () => Array.from(grid.querySelectorAll('.app-tile'));
  let editing = false;

  function applyOrder(order) {
    if (!order || !order.length) return;
    const all = tiles(), byId = {};
    all.forEach(t => { byId[t.id] = t; });
    order.forEach(id => { if (byId[id]) grid.appendChild(byId[id]); });
    all.forEach(t => { if (order.indexOf(t.id) < 0) grid.appendChild(t); });   // yeni eklenen kutucuklar sona
  }
  function saveOrder() {
    fetch('/api/settings/home', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ order: tiles().map(t => t.id) }) }).catch(() => {});
  }
  fetch('/api/settings/home').then(r => r.json()).then(v => applyOrder(v.order)).catch(() => {});
  Live.on('settings', st => { if (st.section === 'home' && !editing) applyOrder(st.values.order); });

  function enterEdit() {
    if (editing) return;
    editing = true;
    tiles().forEach(t => { t.style.animationDelay = (-Math.random() * 0.26).toFixed(2) + 's'; });   // hepsi aynı anda sallanmasın
    grid.classList.add('editing');
    doneBtn.classList.add('show');
    if (navigator.vibrate) navigator.vibrate(15);
  }
  function exitEdit() {
    if (!editing) return;
    editing = false;
    grid.classList.remove('editing');
    doneBtn.classList.remove('show');
    saveOrder();
  }
  doneBtn.addEventListener('click', e => { e.stopPropagation(); exitEdit(); });
  // kutucukların dışına (üst çubuk, boşluk) dokununca da düzenleme biter
  screenEl.addEventListener('pointerdown', e => {
    if (editing && !e.target.closest('.app-grid') && !e.target.closest('.home-done') && !e.target.closest('#aux-dlg')) exitEdit();
  }, true);

  // FLIP: DOM sırası değişince kutucuklar eski yerlerinden yeni yerlerine kayarak gitsin
  function moveTile(el, before) {
    const list = tiles().filter(t => t !== el), first = new Map(list.map(t => [t, t.getBoundingClientRect()]));
    grid.insertBefore(el, before);
    list.forEach(t => {
      const a = first.get(t), b = t.getBoundingClientRect(), dx = a.left - b.left, dy = a.top - b.top;
      if (!dx && !dy) return;
      t.style.translate = dx + 'px ' + dy + 'px';
      t.style.transition = 'none';
      requestAnimationFrame(() => { t.style.transition = 'translate .22s ease'; t.style.translate = '0 0'; });
    });
  }

  let press = null, drag = null;
  grid.addEventListener('pointerdown', e => {
    const tile = e.target.closest('.app-tile');
    if (!tile) { if (editing) exitEdit(); return; }
    press = { tile, id: e.pointerId, x: e.clientX, y: e.clientY, timer: null };
    if (!editing) press.timer = setTimeout(() => { press && (press.long = true); enterEdit(); }, 600);
  });
  grid.addEventListener('pointermove', e => {
    if (!press || e.pointerId !== press.id) return;
    const dx = e.clientX - press.x, dy = e.clientY - press.y;
    if (!editing) { if (Math.hypot(dx, dy) > 12) { clearTimeout(press.timer); press = null; } return; }
    if (!drag) {
      if (Math.hypot(dx, dy) < 10 || e.target.closest('.tile-edit')) return;
      const r = press.tile.getBoundingClientRect(), host = screenEl.getBoundingClientRect();
      const ghost = press.tile.cloneNode(true);
      ghost.id = 'home-drag';
      ghost.style.left = (r.left - host.left) + 'px'; ghost.style.top = (r.top - host.top) + 'px'; ghost.style.width = r.width + 'px';
      screenEl.appendChild(ghost);
      press.tile.classList.add('drag-ghost');
      drag = { ghost, ox: r.left - press.x, oy: r.top - press.y, host };
      try { grid.setPointerCapture(e.pointerId); } catch (err) { /* yok */ }
    }
    drag.ghost.style.left = (e.clientX + drag.ox - drag.host.left) + 'px';
    drag.ghost.style.top = (e.clientY + drag.oy - drag.host.top) + 'px';
    const under = document.elementFromPoint(e.clientX, e.clientY);
    const target = under && under.closest && under.closest('#view-home .app-tile');
    if (target && target !== press.tile && target.id !== 'home-drag') {
      const list = tiles(), from = list.indexOf(press.tile), to = list.indexOf(target);
      moveTile(press.tile, to > from ? target.nextSibling : target);
    }
  });
  function endPress(e) {
    if (!press || (e && e.pointerId !== press.id)) return;
    clearTimeout(press.timer);
    if (drag) {
      drag.ghost.remove();
      press.tile.classList.remove('drag-ghost');
      drag = null;
      press.dragged = true;
    }
    lastPress = press;
    press = null;
  }
  let lastPress = null;
  grid.addEventListener('pointerup', endPress);
  grid.addEventListener('pointercancel', endPress);
  // düzenleme modunda dokunuşlar kutucuğu açmaz; kalem AUX ad / ikon penceresini açar
  grid.addEventListener('click', e => {
    const lp = lastPress; lastPress = null;
    if (!editing && !(lp && lp.long)) return;
    e.stopPropagation(); e.preventDefault();
    const pen = e.target.closest('.tile-edit');
    if (pen && !(lp && lp.dragged)) {
      const t = pen.closest('.app-tile');
      if (t && t.dataset.aux) openAuxDlg(+t.dataset.aux);
    }
  }, true);
  // sayfadan çıkınca düzenleme biter
  new MutationObserver(() => { if (!__VIEW.classList.contains('active')) exitEdit(); })
    .observe(__VIEW, { attributes: true, attributeFilter: ['class'] });

  const appTiles = { tileYoutube: 'youtube', tileYtMusic: 'ytmusic', tileSpotify: 'spotify', tileSoundcloud: 'soundcloud', tileDeezer: 'deezer', tileAppleMusic: 'applemusic', tileFizy: 'fizy' };
  // Ayarlar > Uygulamalar'da "ana ekranda gizli" yapılan uygulamaların kutucukları saklanır
  const TILE_OF = { youtube: 'tileYoutube', spotify: 'tileSpotify', ytmusic: 'tileYtMusic', soundcloud: 'tileSoundcloud', deezer: 'tileDeezer', applemusic: 'tileAppleMusic', fizy: 'tileFizy' };
  function applyHidden(v) {
    const hidden = (v && v.hidden) || [];
    Object.keys(TILE_OF).forEach(app => { const el = $(TILE_OF[app]); if (el) el.style.display = hidden.includes(app) ? 'none' : ''; });
  }
  fetch('/api/settings/apps').then(r => r.json()).then(applyHidden).catch(() => {});
  Live.on('settings', s => { if (s.section === 'apps') applyHidden(s.values); });
  Object.keys(appTiles).forEach(id => {
    const el = $(id);
    if (!el) return;
    el.addEventListener('click', () => {
      el.style.opacity = '.45';
      setTimeout(() => { el.style.opacity = ''; }, 5000);
      fetch('/api/apps/' + appTiles[id] + '/open', { method: 'POST' })
        .then(r => r.json().then(d => {
          if (!r.ok) { el.style.opacity = ''; if (window.showToast) window.showToast(d.error || 'Açılamadı'); }
        }))
        .catch(() => { el.style.opacity = ''; });
    });
  });

  $('settingsBtn').addEventListener('click', () => showView('settingsmenu'));
  $('wifiStatusBtn').addEventListener('click', () => showView('wifi'));
  $('btStatusBtn').addEventListener('click', () => showView('bluetooth'));

  // ------------------------------------------------------------ USB bellek göstergesi (takılıyken görünür)
  const usbBtn = document.createElement('button');
  usbBtn.className = 'status-icon-btn';
  usbBtn.id = 'usbStatusBtn';
  usbBtn.setAttribute('aria-label', 'Depolama');
  usbBtn.style.display = 'none';
  usbBtn.innerHTML =
    '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M12 21V4"/><path d="M9 6.5L12 3l3 3.5"/><circle cx="12" cy="19.5" r="1.8" fill="currentColor"/>' +
    '<path d="M12 15l-5-3V9"/><circle cx="7" cy="7.8" r="1.5"/><path d="M12 13l5-2.5V8"/><rect x="15.6" y="5.6" width="2.8" height="2.8" rx=".4"/></svg>' +
    '<span class="status-text"><span class="status-name"></span><span class="status-sub"></span></span>';
  $('btStatusBtn').after(usbBtn);
  usbBtn.addEventListener('click', () => showView('storage'));
  function gb(b) { return b >= 1e9 ? (b / 1e9).toFixed(1).replace('.', ',') + ' GB' : Math.round(b / 1e6) + ' MB'; }
  function renderUsb(st) {
    const usb = ((st && st.devices) || []).filter(d => d.kind === 'usb' && d.mounted);
    usbBtn.style.display = usb.length ? '' : 'none';
    if (!usb.length) return;
    usbBtn.querySelector('.status-name').textContent = usb.length === 1 ? (usb[0].volume || usb[0].label || 'USB') : usb.length + ' USB bellek';
    const free = usb.reduce((a, d) => a + (d.free || 0), 0);
    usbBtn.querySelector('.status-sub').textContent = free ? gb(free) + ' boş' : 'Takılı';
  }
  function loadUsb() { fetch('/api/storage').then(r => r.json()).then(renderUsb).catch(() => {}); }
  // takıldı / çıkarıldı: olay kısa biçimde gelir ({volumes}); ayrıntıyı (ad, boş alan) hemen iste
  Live.on('storage', loadUsb);
  loadUsb();
  setInterval(loadUsb, 60000);              // boş alan zamanla değişir

  // ------------------------------------------------------------ şimdi çalıyor paneli
  const mediaBtn = $('demoToggle');
  const bar = __VIEW.querySelector('.now-bar');
  const barBg = bar.querySelector('.now-bar-bg');
  const thumb = bar.querySelector('.now-thumb');
  const titleBox = bar.querySelector('.now-title');
  const titleEl = bar.querySelector('.now-title-in');
  const srcEl = bar.querySelector('.now-src');
  const timeEl = bar.querySelector('.now-time');
  const progEl = bar.querySelector('.now-prog i');
  const subEl = bar.querySelector('.now-sub');
  const [prevBtn, playBtn, nextBtn] = bar.querySelectorAll('.now-transport .icon-btn');
  const playIcon = playBtn.querySelector('svg');
  const dbEl = __VIEW.querySelector('.db-level');        // saatin altında: ses seviyesi (0-100)
  const PAUSE = '<path d="M8 5h4v14H8zM13 5h4v14h-4z"/>';
  const PLAY = '<path d="M7 5l13 7-13 7z"/>';
  let radio = null;
  let bt = null;                 // Bluetooth durumu: telefon çalarken panel telefonu gösterir
  let shownLogo;
  let music = null;              // müzik çalar durumu: MP3 çalarken panel şarkıyı gösterir
  let app = null;                // web uygulaması (fizy, Spotify…): küçültülüp arkada çalarken panel onu gösterir
  function appActive() { return !!(app && app.active); }
  function btActive() { return !!(bt && bt.streaming && bt.now); }
  function musicActive() { return !!(music && music.active && music.song); }

  mediaBtn.setAttribute('aria-label', 'Şimdi çalıyor paneli');
  mediaBtn.title = 'Şimdi çalıyor';

  // Panel açık/kapalı tercihi bu cihazda hatırlanır
  function panelOpen() {
    try { return localStorage.getItem('homeMediaPanel') !== '0'; } catch (e) { return true; }
  }
  function setPanel(open) {
    screenEl.classList.toggle('no-media', !open);
    try { localStorage.setItem('homeMediaPanel', open ? '1' : '0'); } catch (e) { /* yoksa sorun değil */ }
  }
  mediaBtn.addEventListener('click', () => setPanel(screenEl.classList.contains('no-media')));
  setPanel(panelOpen());

  function render() {
    if (appActive()) return renderApp();
    if (btActive()) return renderBt();
    if (musicActive()) return renderMusic();
    const st = radio && radio.station;
    const on = !!(radio && radio.desired);
    const playing = on && radio.state === 'play';

    mediaBtn.classList.toggle('media-on', on);
    bar.classList.toggle('paused', !playing);
    mediaBtn.classList.toggle('spinning', playing);         // çalarken ikonun çevresinde dönen halka
    playIcon.innerHTML = on ? PAUSE : PLAY;
    playBtn.classList.toggle('active', on);
    playBtn.setAttribute('aria-label', on ? 'Durdur' : 'Oynat');

    if (!st) {
      titleEl.textContent = 'Çalan medya yok';
      subEl.textContent = 'Web Radyo\'yu açmak için dokunun';
    } else {
      const song = radio.title && radio.title.toLocaleLowerCase('tr') !== st.name.toLocaleLowerCase('tr')
        ? (radio.artist ? radio.artist + ' - ' : '') + radio.title : null;
      titleEl.textContent = song || st.name;
      const status = radio.message ? '⚠ ' + radio.message
        : !on ? 'Durduruldu' : radio.retrying ? 'Yeniden bağlanıyor…' : !playing ? 'Bağlanıyor…' : '';
      const base = song ? st.name : (st.genre ? st.genre.charAt(0).toLocaleUpperCase('tr') + st.genre.slice(1) : 'Canlı yayın');
      subEl.textContent = status ? (song ? st.name + ' · ' : '') + status : base;
    }
    // canlı yayında kalma süresi: çalmaya başladığı andan beri (istasyon değişince sıfırlanır)
    const rid = st ? st.id : null;
    if (!playing || rid !== liveId) { liveSince = playing ? Date.now() : 0; liveId = playing ? rid : null; }
    setMeta('WEB RADYO', !!st && on, false);
    renderVolume();
    setLogo(st && st.logo);
  }

  // Telefon (Bluetooth) çalarken: panel telefondaki şarkıyı gösterir, düğmeler telefona gider
  function renderBt() {
    const now = bt.now;
    const playing = now.status === 'playing';
    mediaBtn.classList.toggle('media-on', true);
    bar.classList.toggle('paused', !playing);
    mediaBtn.classList.toggle('spinning', playing);         // çalarken ikonun çevresinde dönen halka
    playIcon.innerHTML = playing ? PAUSE : PLAY;
    playBtn.classList.toggle('active', playing);
    titleEl.textContent = now.title || 'Bluetooth ses';
    subEl.textContent = (now.artist ? now.artist + ' · ' : '') + (now.device || 'Bluetooth');
    if (now.position_ms != null && now.position_ms !== btPos) { btPos = now.position_ms; btAt = Date.now(); }
    setMeta('BLUETOOTH', false, !!now.duration_ms);
    renderVolume();
    setLogo(null);
  }

  // Müzik (MP3/FLAC) çalarken: şarkı, sanatçı, kapak; düğmeler müzik çalara gider
  function renderMusic() {
    const song = music.song;
    const playing = music.state === 'play';
    mediaBtn.classList.toggle('media-on', true);
    bar.classList.toggle('paused', !playing);
    mediaBtn.classList.toggle('spinning', playing);         // çalarken ikonun çevresinde dönen halka
    playIcon.innerHTML = playing ? PAUSE : PLAY;
    playBtn.classList.toggle('active', playing);
    playBtn.setAttribute('aria-label', playing ? 'Duraklat' : 'Oynat');
    titleEl.textContent = song.title;
    subEl.textContent = (song.artist || song.album || '') + (playing ? '' : (song.artist || song.album ? ' · ' : '') + 'Duraklatıldı');
    setMeta('MÜZİK', false, !!song.duration);
    renderVolume();
    setLogo('/api/music/cover?file=' + encodeURIComponent(song.file), true);
  }

  // Arkada çalan uygulama: şarkı / sanatçı / kapak sayfadan; düğmeler uygulamaya, dokununca uygulama geri gelir
  function renderApp() {
    const m = app.meta || {};
    const playing = !!m.playing;
    mediaBtn.classList.toggle('media-on', true);
    bar.classList.toggle('paused', !playing);
    mediaBtn.classList.toggle('spinning', playing);
    playIcon.innerHTML = playing ? PAUSE : PLAY;
    playBtn.classList.toggle('active', playing);
    playBtn.setAttribute('aria-label', playing ? 'Duraklat' : 'Oynat');
    titleEl.textContent = m.title || app.name || '';
    subEl.textContent = [m.artist, app.name].filter(Boolean).join(' · ') + (playing || !m.title ? '' : ' · ' + (window.T ? T('Duraklatıldı') : 'Duraklatıldı'));
    setMeta(String(app.name || '').toLocaleUpperCase('tr'), false, false);
    renderVolume();
    setLogo(m.art || null, !!m.art);
  }

  function setLogo(logo, cover) {
    // logo: küçük resimde ve bulanık arka planda (değişmedikçe yeniden çizme)
    if (shownLogo === logo) return;
    shownLogo = logo;
    thumb.classList.toggle('has-logo', !!logo);
    const paint = (url, dark) => {
      thumb.style.background = url ? (dark ? '#222' : '#fff') + " url('" + url + "') center/cover no-repeat" : '';
      tint(url);
    };
    if (!logo || !cover) return paint(logo, false);
    // şarkı kapağı: yoksa (kapaksız dosya, ses CD'si) Müzik Çalar'daki gibi varsayılan kapak görünsün
    const fallback = 'icons/brand/stm-audio-cover.svg', img = new Image();
    paint(fallback, true);
    img.onload = () => { if (shownLogo === logo) paint(logo, true); };
    img.src = logo;
  }

  // ---- panel yardımcıları: kaynak rozeti, süre / ilerleme, kayan başlık, kapak rengi, ses çubukları, kaydırma
  let liveSince = 0, liveId = null, btPos = 0, btAt = 0;
  const mmss = sec => { sec = Math.max(0, Math.floor(sec)); const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, x = String(sec % 60).padStart(2, '0');
    return h ? h + ':' + String(m).padStart(2, '0') + ':' + x : m + ':' + x; };
  function setMeta(src, live, prog) {
    srcEl.textContent = window.T ? T(src) : src;
    bar.classList.toggle('live', live);
    bar.classList.toggle('has-prog', prog);
    tick();
    requestAnimationFrame(marquee);
  }
  function tick() {
    let txt = '', frac = null;
    if (appActive()) { /* uygulama süresi bilinmiyor */ }
    else if (btActive()) {
      const n = bt.now, d = n.duration_ms;
      if (d) { const p = Math.min(d, btPos + (n.status === 'playing' ? Date.now() - btAt : 0)); txt = mmss(p / 1000) + ' / ' + mmss(d / 1000); frac = p / d; }
    } else if (musicActive()) {
      const d = music.song.duration;
      if (d && music.elapsed != null) {
        const p = Math.min(d, music.elapsed + (music.state === 'play' && music.at ? Date.now() / 1000 - music.at : 0));
        txt = mmss(p) + ' / ' + mmss(d); frac = p / d;
      }
    } else if (liveSince) txt = mmss((Date.now() - liveSince) / 1000);
    timeEl.textContent = txt;
    progEl.style.width = frac == null ? '0%' : (frac * 100).toFixed(2) + '%';
  }
  setInterval(() => { if (__VIEW.classList.contains('active') && !screenEl.classList.contains('no-media')) tick(); }, 1000);
  let mqText = '';
  function marquee() {
    if (mqText === titleEl.textContent && titleBox.classList.contains('marq') === (titleEl.scrollWidth > titleBox.clientWidth + 2)) return;
    mqText = titleEl.textContent;
    titleBox.classList.remove('marq');
    const over = titleEl.scrollWidth - titleBox.clientWidth;
    if (over > 2) {
      titleBox.style.setProperty('--mq', -over + 'px');
      titleBox.style.setProperty('--mqd', Math.max(4, over / 30) + 's');
      titleBox.classList.add('marq');
    }
  }
  // kapak / logo rengi: renk tonu kümelerinden en baskın ikisi (beyaz, siyah, gri pikseller sayılmaz)
  const tintCache = {};
  function setTint(c) { bar.style.setProperty('--c1', c[0]); bar.style.setProperty('--c2', c[1]); }
  let tintUrl = null;
  function tint(url) {
    tintUrl = url;
    if (!url) return setTint(['91,155,217', '140,90,200']);
    if (tintCache[url]) return setTint(tintCache[url]);
    const im = new Image();
    im.onload = () => {
      try {
        const N = 32, cv = document.createElement('canvas');
        cv.width = cv.height = N;
        const cx = cv.getContext('2d');
        cx.drawImage(im, 0, 0, N, N);
        const px = cx.getImageData(0, 0, N, N).data, B = 12, w = new Array(B).fill(0), acc = [];
        for (let k = 0; k < B; k++) acc.push([0, 0, 0]);
        for (let i = 0; i < px.length; i += 4) {
          const r = px[i], g = px[i + 1], b = px[i + 2], a = px[i + 3];
          const mx = Math.max(r, g, b), mn = Math.min(r, g, b), sat = mx ? (mx - mn) / mx : 0;
          if (a < 128 || mx < 40 || sat < 0.25) continue;
          let h = 0;
          if (mx === r) h = ((g - b) / (mx - mn)) % 6; else if (mx === g) h = (b - r) / (mx - mn) + 2; else h = (r - g) / (mx - mn) + 4;
          const k = Math.floor(((h * 60 + 360) % 360) / (360 / B)), wt = sat * (mx / 255);
          w[k] += wt; acc[k][0] += r * wt; acc[k][1] += g * wt; acc[k][2] += b * wt;
        }
        const order = w.map((v, k) => k).sort((a, b) => w[b] - w[a]);
        const col = k => w[k] > 0.5 ? acc[k].map(v => Math.round(v / w[k])).join(',') : null;
        const c1 = col(order[0]) || '91,155,217', c2 = col(order[1]) || c1;
        tintCache[url] = [c1, c2];
        if (tintUrl === url) setTint(tintCache[url]);
      } catch (e) { setTint(['91,155,217', '140,90,200']); }
    };
    im.src = url;
  }
  // yatay L / R seviye göstergesi (-40 .. 0 dBFS; ölçek: -10 dB'ye kadar doğrusal, son 10 dB geniş); panel açık ve çalarken
  // seviye yayını istenir. Dolgu hızlı çıkar yavaş iner; tepe işaretçisi 1,2 sn durur, sonra iner.
  const vuPos = db => db <= -10 ? Math.max(0, (db + 40) / 30) * 0.6 : 0.6 + Math.min(1, (db + 10) / 10) * 0.4;
  const vuF = Array.from(bar.querySelectorAll('.vu-f')), vuP = Array.from(bar.querySelectorAll('.vu-p'));
  const vuV = [0, 0], vuPk = [{ v: 0, at: 0 }, { v: 0, at: 0 }];
  bar.querySelectorAll('.vu-sc span').forEach(el => { el.style.left = (vuPos(+el.textContent) * 100) + '%'; });
  let vizPing = 0;
  Live.on('levels', s => {
    if (!s || s.l == null || bar.classList.contains('paused') || screenEl.classList.contains('no-media') || !__VIEW.classList.contains('active')) return;
    const now = Date.now(), lv = [s.l, s.r], pv = [s.pl != null ? s.pl : s.l, s.pr != null ? s.pr : s.r];
    for (let k = 0; k < 2; k++) {
      const x = vuPos(lv[k]);
      vuV[k] = x > vuV[k] ? x : vuV[k] * 0.9 + x * 0.1;
      vuF[k].style.clipPath = 'inset(0 ' + ((1 - vuV[k]) * 100).toFixed(1) + '% 0 0)';
      const pk = vuPk[k], px = vuPos(pv[k]);
      if (px >= pk.v || now - pk.at > 1200) { pk.v = px >= pk.v ? px : Math.max(px, pk.v - 0.02); if (px >= pk.v) pk.at = now; }
      const w = vuP[k].parentNode.clientWidth || 278;                         // bölme aralığı 10 px: işaretçi bir bölmeye otursun
      vuP[k].style.left = Math.max(0, Math.round(pk.v * w / 10) * 10 - 10) + 'px';
      vuP[k].style.opacity = pk.v > 0.02 ? '.9' : '0';
    }
  });
  setInterval(() => {
    if (!__VIEW.classList.contains('active') || screenEl.classList.contains('no-media') || bar.classList.contains('paused')) return;
    if (Date.now() - vizPing < 3000) return;
    vizPing = Date.now();
    fetch('/api/viz', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"on":true}' }).catch(() => {});
  }, 1000);
  // sola / sağa kaydırma: sonraki / önceki (başlıktaki dokunuş sayfayı açar; kaydırınca açmaz)
  let sw = null, swUsed = 0;
  bar.addEventListener('pointerdown', e => {
    if (e.target.closest('.now-transport')) return;
    sw = { x: e.clientX, y: e.clientY, dx: 0 };
  });
  bar.addEventListener('pointermove', e => {
    if (!sw) return;
    sw.dx = e.clientX - sw.x;
    if (Math.abs(sw.dx) > 12 && Math.abs(sw.dx) > Math.abs(e.clientY - sw.y)) {
      bar.classList.add('swiping');
      bar.querySelector('.now-text').style.transform = 'translateX(' + (sw.dx * 0.45).toFixed(1) + 'px)';
    }
  });
  function swEnd() {
    if (!sw) return;
    const dx = sw.dx;
    sw = null;
    bar.classList.remove('swiping');
    bar.querySelector('.now-text').style.transform = '';
    if (Math.abs(dx) > 70) { swUsed = Date.now(); (dx < 0 ? nextBtn : prevBtn).click(); }
  }
  bar.addEventListener('pointerup', swEnd);
  bar.addEventListener('pointercancel', swEnd);
  bar.addEventListener('click', e => { if (Date.now() - swUsed < 400 && !e.target.closest('.now-transport')) { e.stopPropagation(); e.preventDefault(); } }, true);

  function renderVolume() {
    if (dbEl) {
      // ses göstergesiyle aynı ölçek (0-100)
      dbEl.textContent = !radio || radio.volume == null ? '' : radio.muted ? 'Sessiz' : 'Ses ' + radio.volume;
    }
  }

  function command(path) {
    fetch('/api/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      .then(r => r.json()).then(s => { if (s && 'desired' in s) { radio = s; render(); } }).catch(() => {});
  }
  function btCommand(cmd) { fetch('/api/bt/player/' + cmd, { method: 'POST' }).catch(() => {}); }
  function appCommand(cmd) {
    fetch('/api/apps/media', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cmd }) }).catch(() => {});
  }
  function musicCommand(cmd) {
    fetch('/api/music/' + cmd, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(() => {});
  }
  prevBtn.addEventListener('click', () => appActive() ? appCommand('prev') : btActive() ? btCommand('previous') : musicActive() ? musicCommand('prev') : command('radio/prev'));
  nextBtn.addEventListener('click', () => appActive() ? appCommand('next') : btActive() ? btCommand('next') : musicActive() ? musicCommand('next') : command('radio/next'));
  playBtn.addEventListener('click', () => {
    if (appActive()) return appCommand('toggle');
    if (btActive()) return btCommand(bt.now.status === 'playing' ? 'pause' : 'play');
    if (musicActive()) return musicCommand('toggle');
    command(radio && radio.desired ? 'radio/stop' : 'radio/play');
  });
  [thumb, bar.querySelector('.now-text')].forEach(el => el.addEventListener('click', () => {
    if (appActive()) { fetch('/api/apps/' + app.active + '/open', { method: 'POST' }).catch(() => {}); return; }   // uygulama geri gelir
    showView(btActive() ? 'btmedia' : musicActive() ? 'music' : 'webradio');
  }));

  // Üst durum çubuğundaki Bluetooth: bağlı cihaz / açık / kapalı
  const btName = $('btStatusBtn').querySelector('.status-name');
  const btSub = $('btStatusBtn').querySelector('.status-sub');
  function renderBtStatus() {
    const dev = bt && bt.devices.find(d => d.connected);
    if (!bt || !bt.available) { btName.textContent = 'Bluetooth'; btSub.textContent = 'Adaptör yok'; }
    else if (!bt.powered) { btName.textContent = 'Bluetooth'; btSub.textContent = 'Kapalı'; }
    else if (dev) { btName.textContent = dev.name; btSub.textContent = btActive() ? 'Çalıyor' : 'Bağlı'; }
    else { btName.textContent = 'Bluetooth'; btSub.textContent = bt.discoverable ? 'Keşfedilebilir' : 'Açık'; }
  }
  btName.textContent = 'Bluetooth';
  btSub.textContent = '…';

  Live.on('radio', s => { radio = s; render(); });
  Live.on('bt', s => { bt = s; render(); renderBtStatus(); });
  Live.on('music', s => { music = s; render(); });
  Live.on('app', s => { app = s; render(); renderAppBg(); });

  // Arkada (küçültülmüş) çalan uygulama: üst çubukta simge + ad + durum, kutucuğunda ekolayzır işareti; dokununca geri gelir
  const appSt = $('appStatusBtn');
  let runBadge = null;
  function renderAppBg() {
    const bg = !!(app && app.active && app.minimized);
    const tile = bg && $(TILE_OF[app.active]);
    const playing = !!(app && app.meta && app.meta.playing);
    appSt.hidden = !bg;
    if (bg) {
      const ico = appSt.querySelector('.app-st-ico'), src = tile && tile.querySelector('.icon-badge svg');
      if (ico.dataset.app !== app.active) {
        ico.dataset.app = app.active;
        ico.innerHTML = src ? src.outerHTML : '';
        const cs = tile ? getComputedStyle(tile) : null;
        ico.style.setProperty('--c1', cs ? cs.getPropertyValue('--c1').trim() : '');      // kutucuğun renkleri (CARD_BG)
        ico.style.setProperty('--c2', cs ? cs.getPropertyValue('--c2').trim() : '');
      }
      appSt.querySelector('.status-name').textContent = app.name || '';
      appSt.querySelector('.status-sub').textContent = T(playing ? 'Arkada çalıyor' : 'Arkada · duraklatıldı');
      appSt.classList.toggle('paused', !playing);
    }
    if (runBadge && (!bg || runBadge.parentNode !== (tile && tile.querySelector('.icon-badge')))) { runBadge.remove(); runBadge = null; }
    if (bg && tile && !runBadge) {
      runBadge = document.createElement('span');
      runBadge.className = 'run-badge';
      runBadge.innerHTML = '<i></i><i></i><i></i>';
      tile.querySelector('.icon-badge').appendChild(runBadge);
    }
    if (runBadge) runBadge.classList.toggle('paused', !playing);
  }
  appSt.addEventListener('click', () => { if (app && app.active) fetch('/api/apps/' + app.active + '/open', { method: 'POST' }).catch(() => {}); });
  render();

  // ------------------------------------------------------------ kart görünümü: tek sıra, yana kaydırmalı uzun kartlar
  // Her kutucuk kendi renginde dikey bir kart: başlık üstte, ikon ortada, arkada ikonun büyük soluk kopyası ve halkalar.
  // Ekranda 5 kart görünür, sonraki kartın kenarı sağda seçilir; parmakla sola / sağa kaydırılır (kart hizasına oturur).
  // İleride gerçek arka plan resmi konursa: .tile-art yerine karta background-image verilir (CARD_BG).
  (function () {
    const CARD_BG = {
      tileWebRadio: ['#3b7fe6', '#1d3f9f'], tileMp3: ['#ec9440', '#a8461a'], tileVideo: ['#9166ea', '#4a2ea6'],
      tileFmRadio: ['#35ad70', '#19653f'], tileYoutube: ['#ea4444', '#8c1616'], tileYtMusic: ['#e04a6c', '#74102e'],
      tileRecs: ['#1fb5c9', '#0b5566'], tileSpotify: ['#22be6b', '#0c5a30'], tileSoundcloud: ['#ff7a1a', '#a8340a'], tileDeezer: ['#a855ff', '#4a1499'], tileAppleMusic: ['#fb5c74', '#e01a33'], tileFizy: ['#ffdc33', '#f0b000'], tileBluetooth: ['#3f8ded', '#1c3f93'], tileAux1: ['#75809a', '#333a4c'], tileSignal: ['#d9a441', '#7a4a10'], tileAux2: ['#6a7890', '#2f3646'],
    };
    const st = document.createElement('style');
    st.textContent =
      '#view-home .screen { --tile-h: 356px; }' +
      '#view-home .screen:not(.no-media) { --tile-h: 300px; }' +
      '#view-home .grid-wrap { align-items: center; justify-content: flex-start; min-height: 0; margin: 0 -44px; }' +
      // ekrana tam beş kart sığar (5 x 227 + 4 x 24 + iki yanda 25 = 1281): altıncı kart kaydırınca görünür
      '#view-home .app-grid { display: flex; flex-wrap: nowrap; gap: 24px; max-width: none; width: 100%; overflow-x: auto; overflow-y: hidden; padding: 16px 29px 22px;' +
      '  scroll-snap-type: x proximity; scroll-padding-left: 29px; scrollbar-width: none; touch-action: pan-x; overscroll-behavior-x: contain; }' +
      '#view-home .app-grid::-webkit-scrollbar { display: none; }' +
      '#view-home .app-tile { position: relative; flex: 0 0 227px; height: var(--tile-h); padding: 0; gap: 0; border-radius: 24px; overflow: hidden; scroll-snap-align: start;' +
      '  justify-content: flex-start; background: linear-gradient(165deg, var(--c1, #555) 0%, var(--c2, #222) 100%); isolation: isolate;' +
      '  box-shadow: inset 0 1px 0 rgba(255,255,255,.22), 0 14px 28px rgba(0,0,0,.45); transition: height .42s cubic-bezier(.22,.61,.36,1), transform .15s ease; }' +
      '#view-home .app-tile:active { transform: scale(.97); }' +
      // arka süs: sağ altta halkalar + üstten hafif ışık
      '#view-home .app-tile::before { content: ""; position: absolute; inset: 0; z-index: -1; background:' +
      '  radial-gradient(circle at 82% 92%, rgba(255,255,255,.16) 0 15%, transparent 15.6% 24%, rgba(255,255,255,.10) 24.6% 33%, transparent 33.6% 43%, rgba(255,255,255,.07) 43.6% 53%, transparent 53.6% 64%, rgba(255,255,255,.04) 64.6% 75%, transparent 75.6%),' +
      '  linear-gradient(180deg, rgba(255,255,255,.10), transparent 38%); }' +
      '#view-home .app-tile .tile-art { position: absolute; z-index: -1; left: -58px; bottom: -64px; width: 250px; height: 250px; opacity: .13; transform: rotate(-14deg); pointer-events: none; }' +
      '#view-home .app-tile .tile-art svg { width: 100%; height: 100%; }' +
      '#view-home .app-tile .label { order: -1; margin-top: 30px; font: 500 25px "IBM Plex Sans", system-ui, sans-serif; color: #fff; max-width: 204px; text-shadow: 0 2px 8px rgba(0,0,0,.25); transition: margin-top .42s cubic-bezier(.22,.61,.36,1); }' +
      '#view-home .app-tile .icon-badge { width: 134px; height: 134px; margin: auto 0; border-radius: 0; background: none !important; box-shadow: none; filter: drop-shadow(0 3px 4px rgba(0,0,0,.35)) drop-shadow(0 16px 22px rgba(0,0,0,.5));' +
      '  transition: scale .42s cubic-bezier(.22,.61,.36,1), transform .15s ease; }' +
      '#view-home .app-tile .icon-badge svg { width: 100%; height: 100%; }' +
      // medya paneli açılınca kart kısalır: ikon boyutu bir anda değişmesin, kartla aynı hızda yakınlaşarak küçülsün
      // (scale: yerleşimi bozmaz), yazı da kayarak yer değiştirsin
      '#view-home .screen:not(.no-media) .app-tile .icon-badge { scale: .836; }' +
      '#view-home .screen:not(.no-media) .app-tile .label { margin-top: 22px; }' +
      '#view-home .screen:not(.no-media) .grid-wrap { padding-bottom: 86px; }' +
      '#view-home .aux-num { top: 18px; left: auto; right: 16px; }' +
      '#view-home .tile-edit { top: 14px; left: 14px; }' +
      '#home-drag { height: var(--tile-h); }' +
      // düzenleme modunda sallanma: uzun kartta daha az açı
      '@keyframes tileJiggle { 0% { transform: rotate(-.7deg); } 100% { transform: rotate(.7deg); } }' +
      Object.keys(CARD_BG).map(id => '#view-home #' + id + ', #home-drag[data-src="' + id + '"] { --c1: ' + CARD_BG[id][0] + '; --c2: ' + CARD_BG[id][1] + '; }').join('');
    document.head.appendChild(st);
    // ikonun büyük soluk kopyası (ikon dosyası sonradan yüklendiği / AUX ikonu değiştiği için izlenir)
    grid.querySelectorAll('.app-tile').forEach(t => {
      const badge = t.querySelector('.icon-badge');
      if (!badge) return;
      const art = document.createElement('div');
      art.className = 'tile-art';
      t.appendChild(art);
      const sync = () => { const svg = badge.querySelector('svg'); art.innerHTML = svg ? svg.outerHTML : ''; };
      new MutationObserver(sync).observe(badge, { childList: true });
      sync();
    });
    // düzenleme modunda sürüklerken kenara gelince sıra kendiliğinden kayar (ekran dışındaki kartlara ulaşmak için)
    let edgeT = null, edgeDir = 0;
    grid.addEventListener('pointermove', e => {
      edgeDir = !grid.classList.contains('editing') || !document.getElementById('home-drag') ? 0 : e.clientX > innerWidth - 110 ? 1 : e.clientX < 110 ? -1 : 0;
      if (edgeDir && !edgeT) edgeT = setInterval(() => { if (!edgeDir || !document.getElementById('home-drag')) { clearInterval(edgeT); edgeT = null; return; } grid.scrollLeft += edgeDir * 16; }, 30);
    });
  })();
