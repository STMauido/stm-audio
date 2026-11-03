  // Depolama Alanı: M.2 NVMe SSD, USB bellekler (her biri ayrı kart) ve dahili hafıza (eMMC) — /api/storage.
  // Kartlar tasarımdaki kartlardan kopyalanır (simgeler dahil). "Güvenle Çıkar": çalma durur, veri diske yazılır,
  // birim ayrılır; çıkarılmış ama takılı birim "Bağla" ile geri bağlanır.
  const layout = __VIEW.querySelector('.layout');
  const tplCards = Array.from(layout.querySelectorAll('.card'));
  const ICONS = {
    ssd: tplCards[0].querySelector('.dev-icon').innerHTML,
    usb: tplCards[1].querySelector('.dev-icon').innerHTML,
    internal: tplCards[2].querySelector('.dev-icon').innerHTML,
    disc: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/><path d="M12 5.5a6.5 6.5 0 0 1 6.5 6.5" stroke-linecap="round"/></svg>',
  };
  const EJECT_ICON = (tplCards[1].querySelector('.eject-btn svg') || { outerHTML: '' }).outerHTML;
  const CHECK = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>';

  const style = document.createElement('style');
  style.textContent =
    // Genel Ayarlar düzeni: solda birim listesi, sağda seçilen birimin kartı (hafifçe belirerek gelir)
    '#view-storage .layout { position: relative; display: block; margin: 88px 0 24px 236px; }' +
    '#view-storage .st-page { position: absolute; inset: 0; display: flex; min-width: 0; opacity: 0; visibility: hidden; transform: translateY(14px);' +
    '  transition: opacity .22s ease, transform .3s cubic-bezier(.22,.61,.36,1), visibility 0s linear .3s; }' +
    '#view-storage .st-page.on { opacity: 1; visibility: visible; transform: none; transition: opacity .22s ease, transform .3s cubic-bezier(.22,.61,.36,1), visibility 0s; }' +
    '#view-storage .st-page .card { flex: 1; min-width: 0; }' +
    '#view-storage .side-nav { position: absolute; z-index: 2; left: 44px; top: 114px; bottom: 24px; width: 214px; display: flex; flex-direction: column; gap: 6px; }' +
    '#view-storage .sn-btn { display: flex; align-items: center; gap: 14px; height: 60px; padding: 0 16px; border-radius: 14px; border: 1px solid transparent;' +
    '  background: transparent; color: var(--text-2, #C9C9CE); font: 500 18px "IBM Plex Sans", system-ui, sans-serif; text-align: left; cursor: pointer; flex: none;' +
    '  transition: background .2s ease, color .2s ease, border-color .2s ease; }' +
    '#view-storage .sn-btn svg { width: 24px; height: 24px; flex: none; color: var(--text-3, #8C8C93); stroke: currentColor; }' +
    '#view-storage .sn-btn span { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
    '#view-storage .sn-btn.off { opacity: .55; }' +
    '#view-storage .sn-btn:active { transform: scale(.98); }' +
    '#view-storage .sn-btn.active { background: rgba(var(--accent-rgb),.12); border-color: rgba(var(--accent-rgb),.35); color: var(--text, #F5F4F1); }' +
    '#view-storage .sn-btn.active svg { color: var(--accent); }' +
    '#view-storage .header-text .h-sub { font-size: 16px; color: var(--text-3, #8C8C93); }' +
    // tam sayfa kart: iki sütun + altta düğmeler; büyük, okunaklı yazılar
    '#view-storage .card.big { display: grid; grid-template-columns: 370px minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) auto; column-gap: 44px; row-gap: 18px; padding: 30px 36px 28px; opacity: 1; }' +
    '#view-storage .card.big .c-left { display: flex; flex-direction: column; gap: 16px; min-width: 0; }' +
    '#view-storage .card.big .c-right { display: flex; flex-direction: column; justify-content: center; min-width: 0; min-height: 0; overflow: hidden; }' +
    '#view-storage .card.big.unmounted .c-left, #view-storage .card.big.unmounted .c-right { opacity: .6; }' +
    '#view-storage .card.big .dev-head { gap: 20px; margin: 0; }' +
    '#view-storage .card.big .dev-icon { width: 84px; height: 84px; border-radius: 22px; flex: none; }' +
    '#view-storage .card.big .dev-icon svg { width: 42px; height: 42px; }' +
    '#view-storage .card.big .dev-type { font-size: 17px; letter-spacing: .08em; }' +
    '#view-storage .card.big .dev-name { font-size: 28px; line-height: 1.2; white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }' +
    '#view-storage .card.big .status-chip { font-size: 17px; padding: 8px 16px; align-self: flex-start; margin: 0; }' +
    '#view-storage .card.big .cap-big { display: flex; align-items: baseline; gap: 12px; margin-top: auto; }' +
    '#view-storage .card.big .cap-big b { font: 600 64px/1 "Space Grotesk", sans-serif; }' +
    '#view-storage .card.big .cap-big span { font-size: 24px; color: var(--text-3, #8C8C93); }' +
    '#view-storage .card.big .cap-track { height: 16px; margin: 0; border-radius: 999px; }' +
    '#view-storage .card.big .cap-label { font-size: 19px; margin: 0; }' +
    '#view-storage .card.big .detail-list { gap: 0; margin: 0; }' +
    '#view-storage .card.big .detail-row { padding: 15px 0; border-bottom: 1px solid rgba(255,255,255,.07); }' +
    '#view-storage .card.big .detail-row:last-child { border-bottom: 0; }' +
    '#view-storage .card.big .detail-row .k { font-size: 20px; }' +
    '#view-storage .card.big .detail-row .v { font-size: 21px; text-align: right; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }' +
    '#view-storage .card.big .empty-msg { margin: 0; padding: 10px 0 18px; align-items: flex-start; text-align: left; }' +
    '#view-storage .card.big .empty-msg .e-title { font-size: 26px; }' +
    '#view-storage .card.big .empty-msg .e-sub { font-size: 19px; line-height: 1.45; margin-top: 6px; }' +
    '#view-storage .card.big .c-btns { grid-column: 1 / -1; display: flex; gap: 16px; }' +
    '#view-storage .card.big .c-btns .eject-btn { flex: 1; min-height: 72px; margin: 0 !important; font-size: 21px; border-radius: 18px; gap: 12px; }' +
    '#view-storage .card.big .c-btns .eject-btn svg { width: 26px; height: 26px; }' +
    '#view-storage .card.big .c-btns .fmt-btn { flex: 0 0 230px; color: #ff9aaa; background: rgba(232,93,117,.14); }' +
    '#view-storage .h-sub { font-size: 16px; color: var(--text-3); }' +
    '#view-storage .dev-type { font-size: 15px; }' +
    '#view-storage .dev-name { font-size: 20px; }' +
    '#view-storage .cap-label { font-size: 15px; }' +
    '#view-storage .detail-row, #view-storage .detail-row .k, #view-storage .detail-row .v { font-size: 16px; }' +
    '#view-storage .status-chip { font-size: 14px; }' +
    '#view-storage .eject-btn { font-size: 16px; min-height: 52px; }' +
    '#view-storage .eject-btn.err { color: var(--accent); }' +
    '#view-storage .empty-msg .e-title { font-size: 18px; }' +
    '#view-storage .empty-msg .e-sub { font-size: 15px; }' +
    '#view-storage .browse-btn { margin-top: auto; }' +
    '#view-storage .browse-btn + .eject-btn { margin-top: 10px; }' +
    // dosya gezgini
    '#fb { position: absolute; inset: 0; z-index: 30; display: flex; flex-direction: column; padding: 24px 44px 20px;' +
    '  background: #0B0B0D; opacity: 0; pointer-events: none; transform: translateY(16px);' +
    '  transition: opacity .22s ease, transform .22s ease; color: var(--text, #F5F4F1); }' +
    '#fb.open { opacity: 1; pointer-events: auto; transform: none; }' +
    '#fb .fb-head { display: flex; align-items: center; gap: 16px; flex: none; }' +
    '#fb .fb-btn { width: 56px; height: 56px; flex: none; border-radius: 14px; border: 1px solid rgba(255,255,255,.14);' +
    '  background: rgba(255,255,255,.06); color: inherit; display: flex; align-items: center; justify-content: center; cursor: pointer; }' +
    '#fb .fb-btn:active { transform: scale(.92); background: rgba(255,255,255,.14); }' +
    '#fb .fb-btn:disabled { opacity: .3; }' +
    '#fb .fb-title { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }' +
    '#fb .fb-name { font: 600 26px "Space Grotesk", sans-serif; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
    '#fb .fb-crumbs { display: flex; gap: 6px; flex-wrap: nowrap; overflow: hidden; font-size: 16px; color: var(--text-3, #8C8C93); }' +
    '#fb .fb-crumbs span { white-space: nowrap; cursor: pointer; } #fb .fb-crumbs span.sep { cursor: default; opacity: .5; }' +
    '#fb .fb-crumbs span:last-child { color: var(--text-2, #C9C8C4); }' +
    '#fb .fb-sum { flex: none; font: 15px "IBM Plex Mono", monospace; color: var(--text-3, #8C8C93); margin: 16px 2px 10px; }' +
    '#fb .fb-list { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; padding-right: 12px; }' +
    '#fb .fb-list::-webkit-scrollbar { width: 24px; } #fb .fb-list::-webkit-scrollbar-button { display: none; height: 0; width: 0; }' +
    '#fb .fb-list::-webkit-scrollbar-track, #fb .fb-list::-webkit-scrollbar-track-piece, #fb .fb-list::-webkit-scrollbar-corner { background: transparent; }' +
    '#fb .fb-list::-webkit-scrollbar-thumb { background: rgba(255,255,255,.35); border-radius: 999px; border: 2px solid transparent; background-clip: padding-box; min-height: 40px; }' +
    '#fb .fb-row { display: flex; align-items: center; gap: 18px; padding: 12px 18px; min-height: 72px; border-radius: 14px; flex: none;' +
    '  background: rgba(255,255,255,.035); border: 1px solid rgba(255,255,255,.07); }' +
    '#fb .fb-row.dir { cursor: pointer; } #fb .fb-row.dir:active { background: rgba(255,255,255,.1); }' +
    '#fb .fb-ic { width: 48px; height: 48px; flex: none; border-radius: 12px; display: flex; align-items: center; justify-content: center; }' +
    '#fb .fb-ic svg { width: 26px; height: 26px; }' +
    '#fb .t-dir .fb-ic { background: rgba(var(--accent-rgb),.16); color: var(--accent); }' +
    '#fb .t-audio .fb-ic { background: rgba(63,197,192,.15); color: #3FC5C0; }' +
    '#fb .t-video .fb-ic { background: rgba(155,110,240,.18); color: #A98BF5; }' +
    '#fb .t-image .fb-ic { background: rgba(91,155,217,.18); color: #6FB0EE; }' +
    '#fb .t-text .fb-ic, #fb .t-archive .fb-ic, #fb .t-other .fb-ic { background: rgba(255,255,255,.07); color: #B8B7B3; }' +
    '#fb .fb-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }' +
    '#fb .fb-n { font-size: 19px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
    '#fb .fb-m { font-size: 14.5px; color: var(--text-3, #8C8C93); }' +
    '#fb .fb-r { flex: none; font: 16px "IBM Plex Mono", monospace; color: var(--text-2, #C9C8C4); }' +
    '#fb .fb-chev { flex: none; color: var(--text-4, #5A5A60); }' +
    '#fb .fb-empty { text-align: center; color: var(--text-3, #8C8C93); font-size: 18px; padding: 60px 0; }' +
    // dosya yöneticisi: araçlar, seçim, alt çubuk, iş paneli, pencereler
    '#fb .fb-tool { height: 56px; padding: 0 18px; border-radius: 14px; border: 1px solid rgba(255,255,255,.14); background: rgba(255,255,255,.06);' +
    '  color: inherit; display: flex; align-items: center; gap: 10px; font-size: 17px; cursor: pointer; flex: none; }' +
    '#fb .fb-tool.on { background: var(--accent); border-color: var(--accent); color: #1a1206; }' +
    '#fb .fb-tool:active { transform: scale(.95); }' +
    '#fb .fb-check { display: none; width: 30px; height: 30px; flex: none; border-radius: 50%; border: 2px solid rgba(255,255,255,.35); align-items: center; justify-content: center; }' +
    '#fb .fb-check svg { width: 20px; height: 20px; }' +
    '#fb.mode-select .fb-check { display: flex; }' +
    '#fb .fb-row.sel { background: rgba(var(--accent-rgb),.12); border-color: rgba(var(--accent-rgb),.55); }' +
    '#fb .fb-row.sel .fb-check { background: var(--accent); border-color: var(--accent); color: #1a1206; }' +
    '#fb .fb-row { cursor: pointer; } #fb .fb-row.disabled { opacity: .4; }' +
    '#fb.mode-pick .fb-sel, #fb.mode-pick .fb-find { display: none; }' +
    '#fb .fb-search { display: none; gap: 12px; margin-top: 14px; flex: none; } #fb.searching .fb-search { display: flex; }' +
    '#fb .fb-search .fb-input { flex: 1; min-width: 0; }' +
    '#fb.searching .fb-sel, #fb.searching .fb-new { display: none; }' +
    '#fb .fb-tag { color: var(--accent); font-weight: 500; }' +
    '#fb .fb-row.flash { border-color: var(--accent); background: rgba(var(--accent-rgb),.16); transition: background .4s ease; }' +
    '#fb .fb-bar { display: none; flex: none; align-items: center; gap: 10px; margin-top: 12px; padding: 12px 14px; border-radius: 16px;' +
    '  background: rgba(255,255,255,.05); border: 1px solid rgba(255,255,255,.1); }' +
    '#fb.has-bar .fb-bar { display: flex; }' +
    '#fb .fb-count { font-size: 17px; color: #F5F4F1; padding: 0 6px; white-space: nowrap; }' +
    '#fb .fb-gap { flex: 1; }' +
    '#fb .fb-act { height: 52px; padding: 0 18px; border-radius: 13px; border: 1px solid rgba(255,255,255,.16); background: #1d1d22; color: #F5F4F1;' +
    '  font: 500 16.5px "IBM Plex Sans", sans-serif; cursor: pointer; white-space: nowrap; }' +
    '#fb .fb-act:disabled { opacity: .35; } #fb .fb-act.danger { color: #FF7A7A; }' +
    '#fb .fb-act.primary { background: var(--accent); border-color: var(--accent); color: #1a1206; font-weight: 700; }' +
    '#fb .fb-job { flex: none; } #fb.has-job .fb-job { margin-top: 14px; padding: 14px 18px; border-radius: 16px; background: rgba(111,176,238,.08); border: 1px solid rgba(111,176,238,.3); }' +
    '#fb .fbj-top { display: flex; align-items: center; justify-content: space-between; gap: 14px; }' +
    '#fb .fbj-t { font-size: 18px; } #fb .fbj-t.ok { color: #3FC58A; } #fb .fbj-t.bad { color: var(--accent); }' +
    '#fb .fbj-p { font: 600 22px "Space Grotesk", sans-serif; }' +
    '#fb .fbj-bar { height: 8px; border-radius: 4px; background: rgba(255,255,255,.08); margin: 10px 0; overflow: hidden; }' +
    '#fb .fbj-bar i { display: block; height: 100%; background: linear-gradient(90deg, #4f8fd8, #8fd0ff); transition: width .3s ease; }' +
    '#fb .fbj-bot { display: flex; align-items: center; gap: 12px; }' +
    '#fb .fbj-cur { flex: 1; min-width: 0; font-size: 15px; color: #C9C9CE; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
    '#fb .fbj-st { font: 14px "IBM Plex Mono", monospace; color: #8C8C93; white-space: nowrap; }' +
    '#fb .fbj-err { margin-top: 8px; font-size: 14px; color: var(--accent); }' +
    '#fb .fb-dlg { position: absolute; inset: 0; z-index: 5; display: none; align-items: flex-start; justify-content: center; padding-top: 40px; background: rgba(0,0,0,.6); }' +
    '#fb .fb-dlg.open { display: flex; }' +
    '#fb .fb-dlg-card { width: 640px; padding: 26px 28px 22px; border-radius: 22px; background: #16161A; border: 1px solid rgba(255,255,255,.12);' +
    '  box-shadow: 0 30px 80px rgba(0,0,0,.6); display: flex; flex-direction: column; gap: 14px; }' +
    '#fb .fb-dlg-title { font: 600 23px "Space Grotesk", sans-serif; } #fb .fb-dlg-note { font-size: 16px; color: #8C8C93; }' +
    '#fb .fb-input { height: 58px; border-radius: 14px; border: 1px solid rgba(255,255,255,.16); background: #0E0E11; color: #fff; font: 20px "IBM Plex Sans", sans-serif; padding: 0 16px; outline: none; }' +
    '#fb .fb-input:focus { border-color: var(--accent); }' +
    '#fb .fb-dlg-btns { display: flex; gap: 12px; justify-content: flex-end; }';
  document.head.appendChild(style);

  const svg = d => '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>';
  const FOLDER_SVG = svg('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>');
  const FB_ICONS = {
    dir: FOLDER_SVG,
    audio: svg('<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>'),
    video: svg('<rect x="2" y="5" width="15" height="14" rx="2"/><path d="M17 10l5-3v10l-5-3z"/>'),
    image: svg('<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/>'),
    text: svg('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h6"/>'),
    archive: svg('<path d="M21 8v13H3V8M1 3h22v5H1zM10 12h4"/>'),
    other: svg('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>'),
  };
  const TYPE_NAMES = { audio: 'Müzik', video: 'Video', image: 'Resim', text: 'Belge', archive: 'Arşiv', other: 'Dosya' };

  // ---- dosya gezgini: diskin içinde klasör klasör gez (yalnız görüntüleme)
  const Browser = (() => {
    const host = layout.closest('.screen') || __VIEW;
    const el = document.createElement('div');
    el.id = 'fb';
    const ICON_NEW = svg('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 11v5M9.5 13.5h5"/>');
    const ICON_SEL = svg('<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M8 12l3 3 5-6"/>');
    el.innerHTML =
      '<div class="fb-head">' +
      '<button class="fb-btn fb-up" aria-label="Üst klasör">' + svg('<path d="M15 18l-6-6 6-6"/>') + '</button>' +
      '<div class="fb-title"><div class="fb-name"></div><div class="fb-crumbs"></div></div>' +
      '<button class="fb-tool fb-find" aria-label="Ara">' + svg('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>') + '<span>Ara</span></button>' +
      '<button class="fb-tool fb-new">' + ICON_NEW + '<span>Yeni klasör</span></button>' +
      '<button class="fb-tool fb-sel">' + ICON_SEL + '<span>Seç</span></button>' +
      '<button class="fb-btn fb-close" aria-label="Kapat">' + svg('<path d="M18 6L6 18M6 6l12 12"/>') + '</button></div>' +
      '<div class="fb-search"><input class="fb-input fb-q" maxlength="60" autocomplete="off" autocapitalize="off" placeholder="Dosya adı, şarkı adı ya da sanatçı ara">' +
      '<button class="fb-act fb-q-clear">' + esc('Kapat') + '</button></div>' +
      '<div class="fb-job"></div>' +
      '<div class="fb-sum"></div><div class="fb-list"></div>' +
      '<div class="fb-bar"></div>' +
      '<div class="fb-dlg"><div class="fb-dlg-card"></div></div>';
    host.appendChild(el);
    const q = c => el.querySelector(c);
    // mode: 'browse' | 'select' | 'pick' (kopyala / taşı hedefi seçiliyor)
    let root = null, title = '', path = '', seq = 0, entries = [], mode = 'browse', selected = new Set(), roots = [];
    let pickOp = null, pickSrc = null, pickRoot = null, pickTitle = '';
    let job = null;
    function size(b) {
      if (b == null) return '';
      if (b < 1024) return b + ' B';
      if (b < 1048576) return Math.round(b / 1024) + ' KB';
      if (b < 1073741824) return (b / 1048576).toFixed(1).replace('.', ',') + ' MB';
      return (b / 1073741824).toFixed(1).replace('.', ',') + ' GB';
    }
    function dur(sec) {
      if (sec == null || !isFinite(sec)) return '';
      sec = Math.round(sec);
      return sec >= 60 ? T('{m} dk {s} sn', { m: Math.floor(sec / 60), s: sec % 60 }) : T('{s} sn', { s: sec });
    }
    function date(t) {
      return t ? new Date(t * 1000).toLocaleDateString(window.I18N ? I18N.locale() : 'tr-TR', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
    }
    function post(url, body) {
      return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })
        .then(r => r.json().then(d => { if (!r.ok) throw new Error(d.error || d.detail || 'Hata'); return d; }));
    }
    function toast(m) { if (window.showToast) window.showToast(m); }
    function rel(name) { return (path ? path + '/' : '') + name; }

    // ---------------------------------------------------------------- liste
    function crumbs() {
      const parts = path ? path.split('/') : [];
      const head = mode === 'pick' ? (pickRoot ? pickTitle : T('Hedef seç')) : title;
      const html = ['<span data-p="">' + esc(head) + '</span>'];
      if (mode !== 'pick' || pickRoot) parts.forEach((p, i) => html.push('<span class="sep">›</span><span data-p="' + esc(parts.slice(0, i + 1).join('/')) + '">' + esc(p) + '</span>'));
      q('.fb-crumbs').innerHTML = html.join('');
      q('.fb-name').textContent = mode === 'pick' ? T(pickOp === 'move' ? 'Nereye taşınsın?' : 'Nereye kopyalansın?') : parts.length ? parts[parts.length - 1] : title;
      q('.fb-up').disabled = mode === 'pick' ? !pickRoot : !parts.length;
      el.classList.toggle('mode-select', mode === 'select');
      el.classList.toggle('mode-pick', mode === 'pick');
      q('.fb-sel').classList.toggle('on', mode === 'select');
    }
    function curRoot() { return mode === 'pick' ? pickRoot : root; }
    function renderRows() {
      const list = q('.fb-list');
      if (mode === 'pick' && !pickRoot) {                  // hedef: disk seçimi
        list.innerHTML = roots.map(r => '<div class="fb-row t-dir dir pick-root' + (r.writable ? '' : ' disabled') + '" data-root="' + esc(r.id) + '" data-title="' + esc(r.name) + '">' +
          '<div class="fb-ic">' + (FB_ICONS.dir) + '</div><div class="fb-info"><span class="fb-n no-i18n">' + esc(r.kind === 'internal' ? T('Dahili Hafıza') : r.name) + '</span>' +
          '<span class="fb-m">' + esc((r.kind === 'ssd' ? 'SSD · ' : r.kind === 'usb' ? 'USB · ' : '') + (r.writable ? T('{a} boş', { a: size(r.free) }) : T('Salt okunur'))) + '</span></div>' +
          '<span class="fb-chev">' + svg('<path d="M9 18l6-6-6-6"/>') + '</span></div>').join('');
        q('.fb-sum').textContent = T('{n} öğe seçili', { n: pickSrc.paths.length });
        return;
      }
      const shown = mode === 'pick' ? entries.filter(e => e.type === 'dir') : entries;
      list.innerHTML = shown.length ? shown.map(e => {
        const dir = e.type === 'dir', on = selected.has(e.name);
        const meta = dir ? (e.count == null ? '' : e.count ? T('{n} öğe', { n: e.count }) : T('Boş')) : (TYPE_NAMES[e.type] || 'Dosya') + (e.ext ? ' · ' + e.ext.toUpperCase() : '');
        return '<div class="fb-row t-' + e.type + (dir ? ' dir' : '') + (on ? ' sel' : '') + '" data-name="' + esc(e.name) + '">' +
          '<span class="fb-check">' + (on ? svg('<path d="M6 12l4 4 8-9"/>') : '') + '</span>' +
          '<div class="fb-ic">' + FB_ICONS[e.type] + '</div>' +
          '<div class="fb-info"><span class="fb-n no-i18n">' + esc(e.name) + '</span><span class="fb-m">' + esc(meta) + ' · ' + esc(date(e.mtime)) + '</span></div>' +
          (dir ? '<span class="fb-chev">' + svg('<path d="M9 18l6-6-6-6"/>') + '</span>' : '<span class="fb-r">' + size(e.size) + '</span>') +
          '</div>';
      }).join('') : '<div class="fb-empty">' + esc(T('Bu klasör boş')) + '</div>';
      if (window.Marquee) Marquee.scan(list, '.fb-n');      // sığmayan uzun adlar kayar
      renderBar();
    }
    function load(p) {
      path = p; crumbs();
      if (mode === 'pick' && !pickRoot) { renderRows(); renderBar(); return; }
      const my = ++seq;
      q('.fb-sum').textContent = T('Yükleniyor…');
      fetch('/api/storage/browse?root=' + encodeURIComponent(curRoot()) + '&path=' + encodeURIComponent(p))
        .then(r => r.json().then(d => { if (!r.ok) throw new Error(d.error || 'Hata'); return d; }))
        .then(d => {
          if (my !== seq) return;
          entries = d.entries;
          const sum = [];
          if (d.dirs) sum.push(T('{n} klasör', { n: d.dirs }));
          if (d.files) sum.push(T('{n} dosya', { n: d.files }), size(d.size));
          q('.fb-sum').textContent = (sum.join(' · ') || T('Boş klasör')) + (d.truncated ? ' · ' + T('İlk 2000 öğe gösteriliyor') : '');
          renderRows();
          q('.fb-list').scrollTop = 0;
          if (flashName) {                                   // aramadan gelindi: dosyayı göster ve vurgula
            const hit = Array.from(q('.fb-list').querySelectorAll('.fb-row[data-name]')).find(r => r.dataset.name === flashName);
            flashName = null;
            if (hit) { const L = q('.fb-list'); L.scrollTop = Math.max(0, hit.getBoundingClientRect().top - L.getBoundingClientRect().top + L.scrollTop - (L.clientHeight - hit.offsetHeight) / 2);   // yalnız liste kaysın
              hit.classList.add('flash'); setTimeout(() => hit.classList.remove('flash'), 2600); }
          }
        })
        .catch(err => { if (my === seq) { q('.fb-sum').textContent = '⚠ ' + err.message; entries = []; q('.fb-list').innerHTML = ''; renderBar(); } });
    }
    function reload() { if (searching) runSearch(); else load(path); }

    // ---------------------------------------------------------------- arama (bulunulan klasör ve altındakiler)
    let searching = false, results = [], searchT = null, flashName = null;
    function setSearch(on) {
      searching = on;
      el.classList.toggle('searching', on);
      q('.fb-find').classList.toggle('on', on);
      const inp = q('.fb-q');
      if (on) { if (mode === 'select') { mode = 'browse'; selected.clear(); crumbs(); renderBar(); } inp.value = ''; results = []; renderSearch(); setTimeout(() => inp.focus(), 60); }
      else { inp.blur(); if (window.OSK) OSK.close(); clearTimeout(searchT); seq++; load(path); }
    }
    function runSearch() {
      const text = q('.fb-q').value.trim();
      if (text.replace(/\s/g, '').length < 2) { results = []; renderSearch(); return; }
      const my = ++seq;
      q('.fb-sum').textContent = T('Aranıyor…');
      fetch('/api/storage/search?root=' + encodeURIComponent(curRoot()) + '&path=' + encodeURIComponent(path) + '&q=' + encodeURIComponent(text))
        .then(r => r.json().then(d => { if (!r.ok) throw new Error(d.error || 'Hata'); return d; }))
        .then(d => {
          if (my !== seq || !searching) return;
          results = d.results;
          renderSearch(d.truncated);
          q('.fb-list').scrollTop = 0;
        })
        .catch(err => { if (my === seq) { q('.fb-sum').textContent = '⚠ ' + err.message; q('.fb-list').innerHTML = ''; } });
    }
    function renderSearch(truncated) {
      const text = q('.fb-q').value.trim();
      q('.fb-sum').textContent = text.replace(/\s/g, '').length < 2 ? T('Aramak için en az 2 harf yaz')
        : T('{n} sonuç', { n: results.length }) + (truncated ? ' · ' + T('Daha fazlası var; aramayı daralt') : '');
      q('.fb-list').innerHTML = results.length ? results.map((e, i) => {
        const dir = e.type === 'dir';
        const where = (title + (e.dir ? ' / ' + e.dir.split('/').join(' / ') : ''));
        return '<div class="fb-row t-' + e.type + (dir ? ' dir' : '') + '" data-hit="' + i + '">' +
          '<div class="fb-ic">' + FB_ICONS[e.type] + '</div>' +
          '<div class="fb-info"><span class="fb-n no-i18n">' + esc(e.name) + '</span><span class="fb-m no-i18n">' + (e.tag ? '<b class="fb-tag">♪ ' + esc(e.tag) + '</b> · ' : '') + esc(where) + '</span></div>' +
          (dir ? '<span class="fb-chev">' + svg('<path d="M9 18l6-6-6-6"/>') + '</span>' : '<span class="fb-r">' + size(e.size) + '</span>') +
          '</div>';
      }).join('') : (text.replace(/\s/g, '').length < 2 ? '' : '<div class="fb-empty">' + esc(T('Eşleşen dosya ya da klasör yok')) + '</div>');
      if (window.Marquee) Marquee.scan(q('.fb-list'), '.fb-n');
    }
    q('.fb-find').addEventListener('click', () => { if (mode !== 'pick') setSearch(!searching); });
    q('.fb-q-clear').addEventListener('click', () => setSearch(false));
    q('.fb-q').addEventListener('input', () => { clearTimeout(searchT); searchT = setTimeout(runSearch, 400); });
    q('.fb-q').addEventListener('keydown', e => { if (e.key === 'Enter') { clearTimeout(searchT); runSearch(); e.target.blur(); if (window.OSK) OSK.close(); } });

    // ---------------------------------------------------------------- alt çubuk
    function renderBar() {
      const bar = q('.fb-bar');
      if (mode === 'select') {
        const n = selected.size;
        bar.innerHTML = '<span class="fb-count">' + esc(T('{n} seçili', { n })) + '</span>' +
          '<button class="fb-act" data-a="all">' + esc(T(n === entries.length && n ? 'Seçimi kaldır' : 'Tümünü seç')) + '</button>' +
          '<span class="fb-gap"></span>' +
          '<button class="fb-act" data-a="copy"' + (n ? '' : ' disabled') + '>' + esc(T('Kopyala')) + '</button>' +
          '<button class="fb-act" data-a="move"' + (n ? '' : ' disabled') + '>' + esc(T('Taşı')) + '</button>' +
          '<button class="fb-act" data-a="rename"' + (n === 1 ? '' : ' disabled') + '>' + esc(T('Yeniden adlandır')) + '</button>' +
          '<button class="fb-act danger" data-a="delete"' + (n ? '' : ' disabled') + '>' + esc(T('Sil')) + '</button>' +
          '<button class="fb-act" data-a="done">' + esc(T('Bitti')) + '</button>';
      } else if (mode === 'pick') {
        bar.innerHTML = '<span class="fb-count">' + esc(T(pickOp === 'move' ? '{n} öğe taşınacak' : '{n} öğe kopyalanacak', { n: pickSrc.paths.length })) + '</span>' +
          '<span class="fb-gap"></span><button class="fb-act" data-a="cancel-pick">' + esc(T('İptal')) + '</button>' +
          '<button class="fb-act primary" data-a="here"' + (pickRoot ? '' : ' disabled') + '>' + esc(T(pickOp === 'move' ? 'Buraya taşı' : 'Buraya kopyala')) + '</button>';
      } else bar.innerHTML = '';
      el.classList.toggle('has-bar', mode !== 'browse');
    }

    // ---------------------------------------------------------------- pencereler (ad gir / onay)
    function dialog(html, onOk, okText, danger) {
      const dlg = q('.fb-dlg'), card = q('.fb-dlg-card');
      card.innerHTML = html + '<div class="fb-dlg-btns"><button class="fb-act" data-d="no">' + esc(T('İptal')) + '</button>' +
        '<button class="fb-act ' + (danger ? 'danger' : 'primary') + '" data-d="ok">' + esc(T(okText || 'Tamam')) + '</button></div>';
      dlg.classList.add('open');
      const input = card.querySelector('input');
      if (input) { setTimeout(() => input.focus(), 50); input.addEventListener('keydown', e => { if (e.key === 'Enter') done(true); }); }
      function done(ok) {
        dlg.classList.remove('open');
        if (input) input.blur();
        if (window.OSK) OSK.close();
        if (ok) onOk(input ? input.value.trim() : true);
      }
      card.onclick = e => { const b = e.target.closest('[data-d]'); if (b) done(b.dataset.d === 'ok'); };
    }
    function askName(titleText, value, cb) {
      dialog('<div class="fb-dlg-title">' + esc(titleText) + '</div><input class="fb-input" maxlength="200" autocomplete="off" value="' + esc(value || '') + '">',
        v => { if (v) cb(v); });
    }

    // ---------------------------------------------------------------- işlemler
    function newFolder() {
      const r = curRoot();
      if (!r) return;
      askName(T('Yeni klasör adı'), '', name => post('/api/files/mkdir', { root: r, path, name })
        .then(() => { toast(T('"{a}" oluşturuldu', { a: name })); reload(); }).catch(e => toast(e.message)));
    }
    function startPick(op) {
      pickOp = op; pickSrc = { root, paths: Array.from(selected).map(rel), title, path };
      mode = 'pick'; pickRoot = null; selected.clear();
      fetch('/api/files/roots').then(r => r.json()).then(rs => { roots = rs; load(''); }).catch(() => {});
    }
    function endPick(reloadSrc) {
      mode = 'browse'; root = pickSrc.root; title = pickSrc.title; const back = pickSrc.path;
      pickOp = pickSrc = pickRoot = null;
      load(reloadSrc ? back : back);
    }
    function doBar(a) {
      if (a === 'all') {
        if (selected.size === entries.length) selected.clear(); else entries.forEach(e => selected.add(e.name));
        renderRows();
      } else if (a === 'done') { mode = 'browse'; selected.clear(); crumbs(); renderRows(); }
      else if (a === 'copy' || a === 'move') startPick(a);
      else if (a === 'rename') {
        const old = Array.from(selected)[0];
        askName(T('Yeni ad'), old, name => post('/api/files/rename', { root, path: rel(old), name })
          .then(() => { selected.clear(); mode = 'browse'; crumbs(); reload(); }).catch(e => toast(e.message)));
      } else if (a === 'delete') {
        const n = selected.size;
        dialog('<div class="fb-dlg-title">' + esc(T('{n} öğe silinsin mi?', { n })) + '</div><div class="fb-dlg-note">' +
          esc(T('Silinen dosyalar geri alınamaz.')) + '</div>', () => post('/api/files/delete', { root, paths: Array.from(selected).map(rel) })
          .then(d => { if (d.errors && d.errors.length) toast(d.errors[0]); else toast(T('{n} öğe silindi', { n: d.deleted })); selected.clear(); mode = 'browse'; crumbs(); reload(); })
          .catch(e => toast(e.message)), 'Sil', true);
      } else if (a === 'cancel-pick') endPick();
      else if (a === 'here') {
        post('/api/files/transfer', { op: pickOp, src_root: pickSrc.root, paths: pickSrc.paths, dst_root: pickRoot, dst_path: path })
          .then(j => { setJob(j); endPick(true); }).catch(e => toast(e.message));
      }
    }

    // ---------------------------------------------------------------- kopyalama işi paneli
    function setJob(j) { job = j; renderJob(); }
    function renderJob() {
      const box = q('.fb-job');
      if (!job) { box.innerHTML = ''; el.classList.remove('has-job'); return; }
      el.classList.add('has-job');
      const j = job, op = j.op === 'move' ? T('Taşınıyor') : T('Kopyalanıyor');
      if (j.running) {
        box.innerHTML = '<div class="fbj-top"><span class="fbj-t">' + esc(j.paused ? T('Duraklatıldı') : op) + ' → <span class="no-i18n">' + esc(j.dest) + '</span></span>' +
          '<span class="fbj-p">' + Math.floor(j.percent || 0) + '%</span></div>' +
          '<div class="fbj-bar"><i style="width:' + (j.percent || 0) + '%"></i></div>' +
          '<div class="fbj-bot"><span class="fbj-cur no-i18n">' + esc(j.current || '') + '</span>' +
          '<span class="fbj-st">' + j.done_items + ' / ' + j.total_items + (j.speed && !j.paused ? ' · ' + esc(size(j.speed)) + '/' + esc(T('sn')) : '') +
          (j.eta != null && !j.paused ? ' · ' + esc(T('kalan {a}', { a: dur(j.eta) })) : '') + '</span>' +
          '<button class="fb-act" data-j="' + (j.paused ? 'resume' : 'pause') + '">' + esc(j.paused ? T('Devam') : T('Duraklat')) + '</button>' +
          '<button class="fb-act danger" data-j="cancel">' + esc(T('İptal')) + '</button></div>';
      } else {
        const ok = j.phase === 'done' && !j.errors.length;
        const msg = j.phase === 'done' ? (j.errors.length ? T('Tamamlandı, {n} hata', { n: j.errors.length }) : T('Tamamlandı'))
          : j.phase === 'cancelled' ? T('İptal edildi') : T('Başarısız');
        box.innerHTML = '<div class="fbj-top"><span class="fbj-t ' + (ok ? 'ok' : 'bad') + '">' + esc(msg) + ' · <span class="no-i18n">' + esc(j.dest) + '</span></span>' +
          '<button class="fb-act" data-j="clear">' + esc(T('Kapat')) + '</button></div>' +
          (j.errors.length ? '<div class="fbj-err no-i18n">' + esc(j.errors.slice(0, 3).join(' · ')) + '</div>' : '');
      }
    }
    q('.fb-job').addEventListener('click', e => {
      const b = e.target.closest('[data-j]');
      if (!b) return;
      post('/api/files/job/' + b.dataset.j).then(d => { setJob(d.job); if (b.dataset.j === 'clear') reload(); }).catch(err => toast(err.message));
    });
    let lastPhase = null;
    Live.on('files_job', j => {
      job = j; renderJob();
      if (j && !j.running && lastPhase === 'running' && el.classList.contains('open')) reload();   // bitti: listeyi tazele
      lastPhase = j && j.running ? 'running' : null;
    });
    fetch('/api/files/job').then(r => r.json()).then(d => setJob(d.job)).catch(() => {});

    // ---------------------------------------------------------------- dokunuşlar
    function up() {
      if (mode === 'pick' && pickRoot && !path) { pickRoot = null; load(''); return; }
      if (path) load(path.split('/').slice(0, -1).join('/'));
    }
    function close() { el.classList.remove('open'); seq++; mode = 'browse'; selected.clear(); searching = false; el.classList.remove('searching'); q('.fb-find').classList.remove('on'); q('.fb-q').blur(); if (window.OSK) OSK.close(); }
    q('.fb-up').addEventListener('click', up);
    q('.fb-close').addEventListener('click', close);
    q('.fb-new').addEventListener('click', newFolder);
    q('.fb-sel').addEventListener('click', () => { if (mode === 'pick') return; mode = mode === 'select' ? 'browse' : 'select'; selected.clear(); crumbs(); renderRows(); renderBar(); });
    q('.fb-bar').addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && !b.disabled) doBar(b.dataset.a); });
    q('.fb-crumbs').addEventListener('click', e => {
      const c = e.target.closest('span[data-p]');
      if (!c) return;
      if (mode === 'pick' && !c.dataset.p && !path) { pickRoot = null; load(''); return; }
      load(c.dataset.p);
    });
    // basılı tut: seçim modu (o satır seçili)
    let holdT = null, held = false;
    q('.fb-list').addEventListener('pointerdown', e => {
      const r = e.target.closest('.fb-row[data-name]');
      held = false; clearTimeout(holdT);
      if (!r || mode !== 'browse' || searching) return;
      holdT = setTimeout(() => { held = true; mode = 'select'; selected.clear(); selected.add(r.dataset.name); crumbs(); renderRows(); }, 600);
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => q('.fb-list').addEventListener(ev, () => clearTimeout(holdT)));
    q('.fb-list').addEventListener('click', e => {
      if (held) { held = false; return; }
      const hitRow = e.target.closest('.fb-row[data-hit]');
      if (hitRow) {                                          // arama sonucu: klasörse aç, dosyaysa bulunduğu klasörü aç
        const it = results[+hitRow.dataset.hit];
        searching = false; el.classList.remove('searching'); q('.fb-find').classList.remove('on');
        q('.fb-q').blur(); if (window.OSK) OSK.close();
        if (it.type === 'dir') load((it.dir ? it.dir + '/' : '') + it.name);
        else { flashName = it.name; load(it.dir); }
        return;
      }
      const pr = e.target.closest('.pick-root');
      if (pr) { if (pr.classList.contains('disabled')) return; pickRoot = pr.dataset.root; pickTitle = pr.dataset.title === 'Dahili Hafıza' ? T('Dahili Hafıza') : pr.dataset.title; load(''); return; }
      const r = e.target.closest('.fb-row[data-name]');
      if (!r) return;
      if (mode === 'select') {
        const n = r.dataset.name;
        if (selected.has(n)) selected.delete(n); else selected.add(n);
        renderRows();
        return;
      }
      if (r.classList.contains('dir')) load(rel(r.dataset.name));
    });
    return {
      open(r, t) { root = r; title = t; mode = 'browse'; searching = false; el.classList.remove('searching'); q('.fb-find').classList.remove('on'); selected.clear(); q('.fb-list').innerHTML = ''; el.classList.add('open'); load(''); },
      close, isOpen: () => el.classList.contains('open'),
      back() {
        if (q('.fb-dlg').classList.contains('open')) { q('.fb-dlg').classList.remove('open'); return; }
        if (searching) { setSearch(false); return; }
        if (mode === 'pick') { if (pickRoot || path) up(); else endPick(); return; }
        if (mode === 'select') { mode = 'browse'; selected.clear(); crumbs(); renderRows(); return; }
        if (path) up(); else close();
      },
    };
  })();
  window.StorageBrowser = Browser;

  let counts = {};
  let health = {};                  // disk adı -> sağlık özeti (/api/storage/health, SMART)
  let disc = null;            // CD / DVD sürücüsü (/api/disc)
  function loadDisc() { return fetch('/api/disc').then(r => r.json()).then(d => { disc = d; }).catch(() => {}); }
  Live.on('disc', d => { disc = d; if (__VIEW.classList.contains('active')) load(); });            // birim adı -> {songs, videos}

  function esc(t) { const e = document.createElement('div'); e.textContent = t == null ? '' : t; return e.innerHTML; }
  function gb(b) {
    if (b == null) return '—';
    const g = b / 1e9;
    return g >= 100 ? Math.round(g) + ' GB' : g >= 1 ? g.toFixed(1).replace('.', ',') + ' GB' : Math.round(b / 1e6) + ' MB';
  }
  function row(k, v) { return '<div class="detail-row"><span class="k">' + k + '</span><span class="v">' + esc(v) + '</span></div>'; }

  // ---- disk sağlığı: SSD'de SMART (kalan ömür, yazılan veri, çalışma süresi, sıcaklık, hata sayaçları), eMMC'de ömür tahmini
  function num(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
  function tb(b) { return b >= 1e12 ? (b / 1e12).toFixed(1).replace('.', ',') + ' TB' : Math.round(b / 1e9) + ' GB'; }
  function healthRows(h, emmc) {
    if (!h || h.error) return [];
    const p = h.health;
    const bad = h.passed === false || (h.realloc > 0) || (h.pending > 0) || h.pre_eol === 'urgent';
    const word = bad ? 'Sorunlu' : p == null ? (h.passed ? 'İyi' : '—') : p >= 80 ? 'İyi' : p >= 40 ? 'Orta' : 'Zayıf';
    const col = bad || (p != null && p < 40) ? '#e85d75' : p != null && p < 80 ? '#f5c451' : '#2ec4b6';
    const pct = p == null ? '' : emmc ? '%' + p + '–' + Math.min(100, p + 10) + ' · ' : '%' + p + ' · ';
    const rows = ['<div class="detail-row"><span class="k">Sağlık</span><span class="v" style="color:' + col + ';font-weight:600;">' + esc(pct + T(word)) + '</span></div>'];
    if (h.written) rows.push(row('Yazılan Veri', tb(h.written)));
    if (h.hours != null) rows.push(row('Çalışma Süresi', num(h.hours) + ' ' + T('saat')));
    if (h.temp != null) rows.push(row('Sıcaklık', h.temp + ' °C'));
    if (h.realloc != null || h.crc != null) {
      const e = [];
      if (h.realloc != null) e.push(T('bozuk alan') + ' ' + h.realloc);
      if (h.crc != null) e.push(T('bağlantı') + ' ' + h.crc);
      rows.push(row('Hata Sayaçları', e.join(' · ')));
    }
    return rows;
  }

  // Her kart tam sayfa: solda aygıt, durum ve doluluk; sağda ayrıntılar; altta yan yana büyük düğmeler.
  function card(opts) {
    const el = document.createElement('div');
    el.className = 'card big' + (opts.off ? ' unmounted' : '');
    el.dataset.page = opts.page || opts.type;
    el.dataset.icon = opts.icon; if (opts.off) el.dataset.off = '1';
    let left = '<div class="dev-head"><div class="dev-icon">' + ICONS[opts.icon] + '</div>' +
      '<div class="dev-text"><span class="dev-type">' + esc(opts.type) + '</span><span class="dev-name">' + esc(opts.name) + '</span></div></div>' +
      '<span class="status-chip' + (opts.off ? ' off' : '') + '"><span class="dot"></span>' + esc(opts.status) + '</span>';
    if (opts.total) {
      const pct = Math.max(1, Math.round(opts.used / opts.total * 100));
      left += '<div class="cap-big"><b class="no-i18n">' + gb(opts.free != null ? opts.free : opts.total - opts.used) + '</b><span>' + esc(T('boş')) + '</span></div>' +
        '<div class="cap-track"><div class="cap-fill" style="width:' + pct + '%;"></div></div>' +
        '<div class="cap-label"><span class="used">' + gb(opts.used) + ' kullanıldı</span><span>' + gb(opts.total) + '</span></div>';
    }
    let right = '';
    if (opts.empty) {
      right += '<div class="empty-msg"><span class="e-title">' + esc(opts.empty[0]) + '</span><span class="e-sub">' + esc(opts.empty[1]) + '</span></div>';
    }
    if (opts.rows && opts.rows.length) right += '<div class="detail-list">' + opts.rows.join('') + '</div>';
    let btns = '';
    if (opts.browse) btns += '<button class="eject-btn browse-btn" data-root="' + esc(opts.browse.root) + '" data-title="' + esc(opts.browse.title) + '">' +
      FOLDER_SVG + ' ' + esc('Göz at') + '</button>';
    if (opts.button) btns += '<button class="eject-btn" data-act="' + opts.button.act + '" data-part="' + esc(opts.button.part) + '">' +
      (opts.button.act === 'eject' ? EJECT_ICON + ' ' : '') + esc(opts.button.label) + '</button>';
    if (opts.format) btns += '<button class="eject-btn fmt-btn" data-disk="' + esc(opts.format) + '">' + esc(T('Biçimlendir')) + '</button>';
    el.innerHTML = '<div class="c-left">' + left + '</div><div class="c-right">' + right + '</div>' + (btns ? '<div class="c-btns">' + btns + '</div>' : '');
    return el;
  }

  function contentText(vol) {
    const c = counts[vol];
    if (!c) return null;
    return [c.songs ? c.songs + ' şarkı' : null, c.videos ? c.videos + ' video' : null].filter(Boolean).join(' · ') || 'Müzik / video yok';
  }

  // ---- sayfalar: 1) Dahili depolama (M.2 SSD + dahili hafıza)  2) Çıkarılabilir (USB'ler + CD / DVD); 3'ten fazla kart yeni sayfaya
  let page = 0, pageCount = 1, pageNames = [];
  function render(d) {
    lastInfo = d;
    // Windows'tan kalan küçük sistem bölümleri (EFI, kurtarma, MSR) ayrı kart olarak gösterilmez: bir diskte büyük
    // bölüm varsa 1,5 GB'tan küçükler gizlenir (hepsi küçükse en büyüğü kalır)
    const byDisk = {};
    d.devices.forEach(x => { (byDisk[x.disk] = byDisk[x.disk] || []).push(x); });
    d = Object.assign({}, d, { devices: d.devices.filter(x => {
      const g = byDisk[x.disk];
      if (g.length < 2 || (x.size || 0) >= 1.5e9) return true;
      return !g.some(o => (o.size || 0) >= 1.5e9) && x === g.reduce((a, b) => ((b.size || 0) > (a.size || 0) ? b : a));
    }) });
    d.devices.forEach(x => { x.hidden_parts = byDisk[x.disk].length - 1; });
    const ssds = d.devices.filter(x => x.kind === 'ssd');
    const usbs = d.devices.filter(x => x.kind !== 'ssd');
    const fixed = [], removable = [];
    // M.2 SSD
    if (!ssds.length) {
      fixed.push(card({ icon: 'ssd', type: 'SSD', page: 'SSD', name: 'Takılı Değil', status: 'Bağlı Değil', off: true,
        empty: ['SSD algılanmadı', 'SATA çeviricisine ya da M.2 yuvasına takıldığında burada görünecek'] }));
    }
    ssds.forEach(x => fixed.push(deviceCard(x)));
    // dahili hafıza (eMMC, sistem diski)
    const i = d.internal;
    fixed.push(card({ icon: 'internal', type: 'Dahili Hafıza', page: 'Dahili Hafıza', name: 'eMMC ' + gb(i.disk_size), status: 'Sistem Diski',
      total: i.total, used: i.used, free: i.free,
      rows: [row('Boş Alan', gb(i.free)), row('Dosya Sistemi', i.fs_name), row('İçerik', contentText('__internal') || '—'),
             row('Müzik Klasörü', '~/Music · ~/Videos')].concat(healthRows(health.mmcblk0, true)),
      browse: { root: 'internal', title: 'Dahili Hafıza' } }));
    usbs.forEach(x => removable.push(deviceCard(x)));
    if (!usbs.length) {
      removable.push(card({ icon: 'usb', type: 'USB Depolama', page: 'USB', name: 'Takılı Değil', status: 'Bağlı Değil', off: true,
        empty: ['USB bellek takılı değil', 'Taktığında birkaç saniye içinde burada ve müzik / video listelerinde görünür'] }));
    }
    // CD / DVD sürücüsü (M.2 -> SATA): kopyalama sayfası
    const dc = disc && disc.disc;
    removable.push(card({ icon: 'disc', type: 'CD / DVD', page: 'CD / DVD', name: !disc || !disc.drive ? 'Sürücü yok' : dc ? (dc.kind === 'audio' ? 'Ses CD\'si' : dc.kind === 'data' ? (dc.label || 'Veri diski') : 'Boş disk') : 'Disk yok',
      status: disc && disc.drive ? (dc ? 'Disk takılı' : 'Sürücü hazır') : 'Bağlı Değil', off: !disc || !disc.drive,
      empty: !dc ? [!disc || !disc.drive ? 'DVD sürücüsü bağlı değil' : 'Sürücüde disk yok', 'Diskteki müzikleri SSD\'ye ya da USB\'ye kopyala'] : null,
      rows: dc ? [row('Tür', dc.kind === 'audio' ? 'Ses CD\'si' : 'Veri diski')].concat(dc.kind === 'audio' ? [row('Parça', String(dc.tracks.length))] : [row('Dosya', String(dc.files)), row('Boyut', gb(dc.size))]) : [],
      button: { act: 'disc', part: '', label: 'CD / DVD Kopyala' } }));
    // her birim kendi bölümünde; soldaki listeden seçilir. Birimler değişince seçili olan (adıyla) korunur
    const cards = fixed.concat(removable);
    const keep = pageNames[page];
    layout.innerHTML = '';
    cards.forEach(c => { const el = document.createElement('div'); el.className = 'st-page'; el.appendChild(c); layout.appendChild(el); });
    pageCount = cards.length; pageNames = cards.map(c => c.dataset.page);
    sideNav.innerHTML = cards.map((c, k) => '<button class="sn-btn' + (c.dataset.off ? ' off' : '') + '" data-i="' + k + '">' +
      (ICONS[c.dataset.icon] || '') + '<span class="no-i18n">' + esc(T(c.dataset.page)) + '</span></button>').join('');
    const k = pageNames.indexOf(keep);
    goToPage(k >= 0 ? k : Math.min(page, pageCount - 1));
  }
  function goToPage(n) {
    page = Math.max(0, Math.min(pageCount - 1, n));
    layout.querySelectorAll('.st-page').forEach((el, k) => el.classList.toggle('on', k === page));
    sideNav.querySelectorAll('.sn-btn').forEach((b, k) => b.classList.toggle('active', k === page));
    subEl.textContent = pageNames[page] || '';
  }
  const subEl = document.createElement('span');
  subEl.className = 'h-sub';
  __VIEW.querySelector('.header-text').appendChild(subEl);
  const sideNav = document.createElement('nav');
  sideNav.className = 'side-nav';
  layout.before(sideNav);
  sideNav.addEventListener('click', e => { const b = e.target.closest('.sn-btn'); if (b) goToPage(+b.dataset.i); });

  function deviceCard(x) {
    const isSsd = x.kind === 'ssd';
    const type = !isSsd ? 'USB Depolama' : x.bus === 'sata' ? (x.hdd ? 'SATA Disk' : 'SATA SSD') : 'M.2 NVMe SSD';
    const name = (x.label ? x.label + ' · ' : '') + (x.model || gb(x.disk_size));
    const kindName = isSsd ? 'SSD' : 'USB';
    const pageName = kindName + (x.label && x.label.toUpperCase() !== kindName ? ' · ' + x.label : '');     // "SSD · SSD" olmasın
    if (!x.mounted) {
      const canMount = !!x.fstype;
      return card({ icon: isSsd ? 'ssd' : 'usb', type, page: pageName, name, status: canMount ? 'Çıkarıldı' : 'Bağlanamaz', off: true,
        empty: canMount ? ['Güvenle çıkarıldı', 'Şimdi çıkarabilirsin; tekrar kullanmak için "Bağla"ya dokun']
                        : ['Biçimlendirilmemiş', 'Bu bölümde tanınan bir dosya sistemi yok'],
        rows: [row('Aygıt', x.dev), row('Boyut', gb(x.size))].concat(x.fs_name ? [row('Dosya Sistemi', x.fs_name)] : []),
        button: canMount ? { act: 'mount', part: x.part, label: 'Bağla' } : null, format: x.disk });
    }
    return card({ icon: isSsd ? 'ssd' : 'usb', type, page: pageName, name, status: x.readonly ? 'Bağlı (salt okunur)' : 'Bağlı',
      total: x.total, used: x.used, free: x.free,
      rows: [row('Boş Alan', gb(x.free)), row('Dosya Sistemi', x.fs_name || '—'),
             row('İçerik', contentText(x.volume) || '…'), row('Bağlama Noktası', x.mountpoint), row('Aygıt', x.dev)]
             .concat(healthRows(health[x.disk], false)),
      browse: x.mountpoint ? { root: x.mountpoint, title: x.label || x.model || type } : null,
      button: x.managed ? { act: 'eject', part: x.part, label: 'Güvenle Çıkar' } : null, format: x.disk });
  }

  layout.addEventListener('click', e => {
    const fb = e.target.closest('.fmt-btn');
    if (fb) { Fmt.open(fb.dataset.disk); return; }
    if (e.target.closest('.eject-btn[data-act="disc"]')) { if (window.DiscPage) DiscPage.open(); return; }
    const br = e.target.closest('.browse-btn');
    if (br) { Browser.open(br.dataset.root, br.dataset.title); return; }
    const b = e.target.closest('.eject-btn[data-act]');
    if (!b || b.disabled) return;
    const act = b.dataset.act;
    b.disabled = true;
    b.textContent = act === 'eject' ? 'Çıkarılıyor…' : 'Bağlanıyor…';
    fetch('/api/storage/' + act, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ part: b.dataset.part }) })
      .then(r => r.json().then(d => { if (!r.ok) throw new Error(d.error || 'Hata'); return d; }))
      .then(d => { render(d); if (act === 'mount') loadCounts(); })
      .catch(err => { b.disabled = false; b.classList.add('err'); b.textContent = '⚠ ' + err.message; });
  });

  // ---- Biçimlendir: diski baştan tek bölüm olarak biçimlendirir (backend: /api/storage/format, root yardımcısı)
  let lastInfo = null;
  const Fmt = (() => {
    const FS = [['exfat', 'exFAT', 'Önerilen · Windows, Mac ve Linux'], ['ntfs', 'NTFS', 'Windows'], ['ext4', 'ext4', 'Yalnız bu cihaz · en sağlam'],
      ['vfat', 'FAT32', 'Eski cihazlar · 4 GB üstü dosya yok']];
    const host = layout.closest('.screen') || __VIEW;
    const el = document.createElement('div');
    el.id = 'fmt-dlg';
    host.appendChild(el);
    const st = document.createElement('style');
    st.textContent =
      '#fmt-dlg { position: absolute; inset: 0; z-index: 70; display: none; align-items: flex-start; justify-content: center; padding-top: 34px; background: rgba(0,0,0,.66); }' +
      '#fmt-dlg.open { display: flex; }' +
      '#fmt-dlg .fd-card { width: 900px; padding: 26px 30px 24px; border-radius: 24px; background: linear-gradient(180deg, #1c1c22, #15151a); box-shadow: inset 0 1px 0 rgba(255,255,255,.07), 0 30px 80px rgba(0,0,0,.6);' +
      '  display: flex; flex-direction: column; gap: 16px; color: #F5F4F1; }' +
      '#fmt-dlg .fd-title { font: 600 26px "Space Grotesk", sans-serif; }' +
      '#fmt-dlg .fd-sub { font-size: 17px; color: #9a9aa4; margin-top: -8px; }' +
      '#fmt-dlg .fd-fs { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }' +
      '#fmt-dlg .fd-opt { padding: 14px 16px; border-radius: 16px; border: 2px solid transparent; background: #23232b; color: #F5F4F1; text-align: left; font-family: inherit; box-shadow: inset 0 1px 0 rgba(255,255,255,.07); }' +
      '#fmt-dlg .fd-opt b { display: block; font: 600 21px "Space Grotesk", sans-serif; } #fmt-dlg .fd-opt small { display: block; font-size: 14px; color: #9a9aa4; margin-top: 4px; line-height: 1.3; }' +
      '#fmt-dlg .fd-opt.on { border-color: var(--accent); background: rgba(var(--accent-rgb),.12); }' +
      '#fmt-dlg .fd-row { display: flex; align-items: center; gap: 14px; } #fmt-dlg .fd-row span { font-size: 17px; color: #9a9aa4; width: 110px; }' +
      '#fmt-dlg input { flex: 1; height: 56px; border-radius: 14px; border: 1px solid rgba(255,255,255,.1); background: #0d0d11; color: #fff; font: 20px "IBM Plex Sans", sans-serif; padding: 0 16px; outline: none; }' +
      '#fmt-dlg .fd-warn { padding: 14px 18px; border-radius: 14px; background: rgba(232,93,117,.13); color: #ff9aaa; font-size: 17px; line-height: 1.45; }' +
      '#fmt-dlg .fd-btns { display: flex; justify-content: flex-end; gap: 12px; }' +
      '#fmt-dlg .fd-btns button { height: 56px; padding: 0 26px; border-radius: 14px; border: 0; background: #2b2b35; color: #F5F4F1; font: 600 18px "IBM Plex Sans", sans-serif; }' +
      '#fmt-dlg .fd-btns .danger { background: #E5484D; color: #fff; } #fmt-dlg .fd-btns button:disabled { opacity: .4; }' +
      '#fmt-dlg .fd-prog { font-size: 20px; padding: 26px 0 10px; text-align: center; } #fmt-dlg .fd-prog small { display: block; font-size: 16px; color: #9a9aa4; margin-top: 8px; }';
    document.head.appendChild(st);
    let disk = null, fs = 'exfat', armed = false, job = null;
    const STEP = { unmount: 'Disk ayrılıyor…', partition: 'Bölüm oluşturuluyor…', format: 'Biçimlendiriliyor…', mount: 'Bağlanıyor…' };
    function info() { return lastInfo && lastInfo.devices.filter(x => x.disk === disk); }
    function render() {
      const parts = info() || [], d0 = parts[0] || {};
      const title = (d0.model || disk) + ' · ' + gb(d0.disk_size);
      if (job && job.disk === disk && (job.running || job.step === 'done' || job.error)) {
        el.innerHTML = '<div class="fd-card"><div class="fd-title">' + esc(T('Biçimlendir')) + '</div><div class="fd-sub no-i18n">' + esc(title) + '</div>' +
          (job.running ? '<div class="fd-prog">' + esc(T(STEP[job.step] || 'Hazırlanıyor…')) + '<small>' + esc(T('Bu birkaç saniye ile birkaç dakika sürebilir. Cihazı kapatma.')) + '</small></div>'
            : job.error ? '<div class="fd-warn">⚠ ' + esc(job.error) + '</div>'
            : '<div class="fd-prog">✓ ' + esc(T('{a} olarak biçimlendirildi', { a: job.fs_name })) + '<small>' + esc(T('Disk bağlandı ve kullanıma hazır.')) + '</small></div>') +
          '<div class="fd-btns">' + (job.running ? '' : '<button data-a="close">' + esc(T('Kapat')) + '</button>') + '</div></div>';
        return;
      }
      el.innerHTML = '<div class="fd-card"><div class="fd-title">' + esc(T('Diski biçimlendir')) + '</div><div class="fd-sub no-i18n">' + esc(title) + '</div>' +
        '<div class="fd-fs">' + FS.map(f => '<button class="fd-opt' + (f[0] === fs ? ' on' : '') + '" data-fs="' + f[0] + '"><b class="no-i18n">' + f[1] + '</b><small>' + esc(T(f[2])) + '</small></button>').join('') + '</div>' +
        '<div class="fd-row"><span>' + esc(T('Disk adı')) + '</span><input id="fdLabel" maxlength="16" autocomplete="off" placeholder="SSD"></div>' +
        '<div class="fd-warn">' + esc(T('Diskteki her şey silinecek ({n} bölüm). Bu işlem geri alınamaz.', { n: parts.length + (parts[0] ? parts[0].hidden_parts || 0 : 0) })) + '</div>' +
        '<div class="fd-btns"><button data-a="close">' + esc(T('İptal')) + '</button><button class="danger" data-a="go">' + esc(T(armed ? 'Evet, sil ve biçimlendir' : 'Biçimlendir')) + '</button></div></div>';
    }
    el.addEventListener('click', e => {
      const o = e.target.closest('.fd-opt');
      if (o) { fs = o.dataset.fs; armed = false; const lbl = (el.querySelector('#fdLabel') || {}).value; render(); if (lbl) el.querySelector('#fdLabel').value = lbl; return; }
      const b = e.target.closest('[data-a]');
      if (!b) { if (e.target === el && !(job && job.running)) close(); return; }
      if (b.dataset.a === 'close') { close(); return; }
      if (!armed) { armed = true; b.textContent = T('Evet, sil ve biçimlendir'); return; }       // iki dokunuş: yanlışlıkla silinmesin
      const label = (el.querySelector('#fdLabel').value || '').trim() || 'SSD';
      if (window.OSK) OSK.close();
      b.disabled = true;
      fetch('/api/storage/format', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ disk, fs, label }) })
        .then(r => r.json().then(d => { if (!r.ok) throw new Error(d.error || 'Hata'); return d; }))
        .then(j => { job = j; render(); })
        .catch(err => { job = { disk, error: err.message }; render(); });
    });
    Live.on('storage_format', j => { job = j; if (el.classList.contains('open')) render(); });
    function close() { el.classList.remove('open'); armed = false; if (window.OSK) OSK.close(); if (job && !job.running) job = null; }
    return { open(d) { disk = d; armed = false; fs = 'exfat'; if (job && !job.running) job = null; render(); el.classList.add('open'); }, close, isOpen: () => el.classList.contains('open') };
  })();

  // birimlerdeki şarkı / video sayıları
  function loadCounts() {
    return Promise.all([
      fetch('/api/music/folders').then(r => r.json()).catch(() => null),
      fetch('/api/video/list').then(r => r.json()).catch(() => null),
    ]).then(([m, v]) => {
      const c = {};
      (m && m.groups || []).forEach(g => g.folders.forEach(f => {
        const top = f.path.split('/')[0];
        const key = g.kind === 'internal' ? '__internal' : top;
        if (f.path === top || g.kind === 'internal') {
          c[key] = c[key] || { songs: 0, videos: 0 };
          c[key].songs += f.count;
        }
      }));
      (v && v.items || []).forEach(it => {
        const key = it.id.startsWith('internal/') ? '__internal' : it.id.split('/')[0];
        c[key] = c[key] || { songs: 0, videos: 0 };
        c[key].videos += 1;
      });
      counts = c;
    });
  }

  function load() {
    Promise.all([fetch('/api/storage').then(r => r.json()), loadDisc()]).then(([d]) => render(d)).catch(() => {});
    // sağlık ayrı ve yavaş (SMART okuması): gelince kartlar yeniden çizilir
    fetch('/api/storage/health').then(r => r.json()).then(h => { health = h.disks || {}; if (lastInfo) render(lastInfo); }).catch(() => {});
  }
  Live.on('storage', () => { if (__VIEW.classList.contains('active')) loadCounts().then(load); });

  new MutationObserver(() => {
    if (__VIEW.classList.contains('active')) { load(); loadCounts().then(load); }
  }).observe(__VIEW, { attributes: true, attributeFilter: ['class'] });

  // gezgin açıkken Geri: üst klasöre (kökteyse gezgini kapatır)
  $('backBtn').addEventListener('click', () => { if (Fmt.isOpen()) Fmt.close(); else if (Browser.isOpen()) Browser.back(); else showView('settingsmenu'); });
  $('homeBtn').addEventListener('click', () => { Browser.close(); showView('home'); });
