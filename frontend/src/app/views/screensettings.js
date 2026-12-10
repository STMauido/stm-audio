  // Genel Ayarlar > Ekran / Bekleme: parlaklıklar, karartma ve otomatik bekleme süreleri (/api/settings/screen).
  // Kaydırıcı sürüklenirken parlaklık anında ekrana yansır (/api/screen/preview), bırakınca kaydedilir.
  // Sayfalar (Ekran, Bekleme, Ses Göstergesi, Klavye) sağa-sola kaydırılır; gömülü sayfalar görünürlüklerini
  // 'settings-page' olayından öğrenir.
  const screenEl = $('screen');
  const bgAmbient = $('bgAmbient');

  const touchSlider = $('touchSlider');
  const idleSlider = $('idleSlider');
  const standbySlider = $('standbySlider');
  const sliders = { touch_brightness: touchSlider, idle_brightness: idleSlider, standby_brightness: standbySlider };
  const alwaysOn = $('alwaysOn');
  const brightCard = $('brightCard');
  const dimChips = $('dimChips');
  const standbyChips = $('standbyChips');

  let cfg = {};

  function renderBrightness() {
    $('touchVal').textContent = touchSlider.value + '%';
    $('idleVal').textContent = idleSlider.value + '%';
    $('standbyVal').textContent = standbySlider.value + '%';
    $('touchFill').style.width = touchSlider.value + '%';
    $('idleFill').style.width = idleSlider.value + '%';
    $('standbyFill').style.width = standbySlider.value + '%';
    bgAmbient.style.opacity = 0.5 + (touchSlider.value / 100) * 0.5;
  }
  function selectChip(group, val) {
    group.querySelectorAll('.t-chip').forEach(c => c.classList.toggle('active', +c.dataset.val === +val));
  }
  function render() {
    Object.keys(sliders).forEach(k => { if (cfg[k] != null) sliders[k].value = cfg[k]; });
    alwaysOn.checked = !!cfg.always_on;
    brightCard.classList.toggle('always-on', alwaysOn.checked);
    dimChips.classList.toggle('disabled', alwaysOn.checked);
    standbyChips.classList.toggle('disabled', alwaysOn.checked);
    selectChip(dimChips, cfg.dim_after_s);
    selectChip(standbyChips, cfg.standby_after_s);
    __VIEW.querySelectorAll('#saverChips .theme-chip').forEach(c => c.classList.toggle('active', c.dataset.saver === cfg.saver));
    renderSaver();
    $('showTime').checked = cfg.show_time !== false;
    $('showDate').checked = cfg.show_date !== false;
    renderBrightness();
  }

  function save(patch) {
    Object.assign(cfg, patch);
    render();
    fetch('/api/settings/screen', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) })
      .then(r => r.json()).then(v => { cfg = v; render(); }).catch(() => {});
  }

  // ---- kaydırıcılar: sürüklerken canlı önizleme (en fazla ~12/sn), bırakınca kaydet ----
  let previewAt = 0, previewTimer = null;
  function preview(pct) {
    const send = () => {
      previewAt = Date.now();
      fetch('/api/screen/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pct: +pct }) }).catch(() => {});
    };
    clearTimeout(previewTimer);
    if (Date.now() - previewAt > 80) send(); else previewTimer = setTimeout(send, 80);
  }
  Object.keys(sliders).forEach(k => {
    const s = sliders[k];
    s.addEventListener('input', () => {
      if (k === 'idle_brightness' && +idleSlider.value > +touchSlider.value) idleSlider.value = touchSlider.value;
      if (k === 'touch_brightness' && +idleSlider.value > +touchSlider.value) idleSlider.value = touchSlider.value;
      renderBrightness();
      preview(s.value);
    });
    s.addEventListener('change', () => {
      clearTimeout(previewTimer);
      const patch = { [k]: +s.value };
      if (k === 'touch_brightness') patch.idle_brightness = +idleSlider.value;   // boşta, dokunmadan yüksek olamaz
      save(patch);
      // önizlemeyi bitir: ekran dokunma parlaklığına döner
      fetch('/api/screen/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(() => {});
    });
  });

  alwaysOn.addEventListener('change', () => save({ always_on: alwaysOn.checked }));
  dimChips.querySelectorAll('.t-chip').forEach(c => c.addEventListener('click', () => save({ dim_after_s: +c.dataset.val })));
  standbyChips.querySelectorAll('.t-chip').forEach(c => c.addEventListener('click', () => save({ standby_after_s: +c.dataset.val })));
  __VIEW.querySelectorAll('#saverChips .theme-chip').forEach(c => c.addEventListener('click', () => save({ saver: c.dataset.saver })));
  $('showTime').addEventListener('change', e => save({ show_time: e.target.checked }));
  $('showDate').addEventListener('change', e => save({ show_date: e.target.checked }));
  // sağ kart = bekleme ekranı: önizleme bekleme ekranını gösterir (dokununca bu sayfaya döner)
  $('previewSaverBtn').addEventListener('click', () => { window.__standbyPreviewFrom = 'screensettings'; showView('standby'); });

  // ---------- ekran koruyucu: aç/kapa, başlama süresi, saat boyutu, resim değişimi (saver-card'a eklenir) ----------
  const artChip = __VIEW.querySelector('#saverChips [data-saver="artwork"] .t-label');
  if (artChip) artChip.textContent = 'Resim';
  __VIEW.querySelector('.saver-card .card-note').textContent = 'Ana ekranda boşta kalınca açılır (müzik çalarken spektrum öncelikli).';
  const sv = document.createElement('div');
  sv.className = 'sv-extra';
  sv.innerHTML =
    '<div class="always-on-row" style="margin-top:18px">' +
      '<div class="always-on-text"><span class="always-on-name">Ekran Koruyucu</span>' +
      '<span class="always-on-desc">Kapalıyken hiç devreye girmez</span></div>' +
      '<button class="t-chip sv-preview" id="svPreview">Önizle</button>' +
      '<label class="switch"><input type="checkbox" id="svEnable"><span class="track"></span><span class="thumb"></span></label>' +
    '</div>' +
    '<div class="section-block sv-dep"><span class="section-name">Başlama Süresi</span><div class="chip-row" id="svDelay">' +
      [[30, '30 sn'], [60, '1 dk'], [120, '2 dk'], [300, '5 dk'], [600, '10 dk']].map(([v, t]) => '<button class="t-chip" data-val="' + v + '">' + t + '</button>').join('') +
    '</div></div>' +

    '<div class="section-block sv-dep sv-clockrow"><span class="section-name">Saat</span>' +
      '<div class="chip-row"><button class="t-chip" id="svShowTime">Saat</button><button class="t-chip" id="svShowDate">Tarih</button>' +
      '<input type="range" id="svSize" min="60" max="280" step="5"><span class="bright-val" id="svSizeVal"></span></div></div>' +
    // "Resim Değişimi" (yalnız resim stilinde) ve "Kapatma" aynı satırda: kart taşmasın
    '<div class="section-block sv-dep sv-two" style="margin-bottom:0">' +
      '<div id="svPhotoBlock"><span class="section-name">Resim Değişimi</span><div class="chip-row" id="svInterval">' +
      [[30, '30 sn'], [60, '1 dk'], [300, '5 dk'], [600, '10 dk']].map(([v, t]) => '<button class="t-chip" data-val="' + v + '">' + t + '</button>').join('') +
      '</div></div>' +
      '<div><span class="section-name">Kapatma</span><div class="chip-row" id="svUnlock">' +
      '<button class="t-chip" data-val="swipe">Kaydırınca</button><button class="t-chip" data-val="tap">Dokununca</button></div></div>' +
    '</div>';
  __VIEW.querySelector('.saver-card').appendChild(sv);
  // bekleme ekranı saat boyutu: sağ kartta, "Saati / Tarihi Göster" ile birlikte
  const sizeBlock = document.createElement('div');
  sizeBlock.className = 'sv-size';
  sizeBlock.innerHTML = '<div class="bright-head"><span class="clock-opt-name">Saat Boyutu</span><span class="bright-val" id="sbSizeVal"></span></div>' +
    '<input type="range" id="sbSize" min="100" max="280" step="4">';
  $('clockOpts').appendChild(sizeBlock);
  // bekleme ekranı saat stili: dokununca 9 stilin canlı önizlemeli seçim ekranı (app/standby-clocks.js)
  const styleRow = document.createElement('button');
  styleRow.className = 'sbc-row';
  styleRow.innerHTML = '<span class="sbc-ic"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/><path d="M3.5 3.5l2 2M20.5 3.5l-2 2"/></svg></span>' +
    '<span class="sbc-txt"><span class="sbc-lbl">Saat Stili</span><span class="sbc-cur" id="sbStyleName">Klasik</span></span>' +
    '<span class="sbc-go">Değiştir<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg></span>';
  $('clockOpts').insertBefore(styleRow, $('clockOpts').firstChild);
  const pick = document.createElement('div');
  pick.className = 'sbc-pick';
  pick.innerHTML = '<div class="sbc-head"><span class="sbc-title">Saat Stili</span><button class="sbc-close" aria-label="Kapat">' +
    '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div><div class="sbc-grid"></div>';
  __VIEW.appendChild(pick);
  let pickUis = [], pickTimer = null;
  function closePick() {
    pick.classList.remove('open');
    clearInterval(pickTimer); pickTimer = null;
    pickUis.forEach(u => u.destroy()); pickUis = [];
    pick.querySelector('.sbc-grid').innerHTML = '';
  }
  function openPick() {
    if (!window.StandbyClocks) return;
    const grid = pick.querySelector('.sbc-grid'), cur = cfg.standby_clock_style || 'classic';
    grid.innerHTML = StandbyClocks.ORDER.map(id => '<button class="sbc-tile' + (id === cur ? ' on' : '') + '" data-id="' + id + '"><div class="sbc-pv"><div class="sbc-stage"></div></div>' +
      '<span class="sbc-name">' + StandbyClocks.name(id) + '</span></button>').join('');
    pickUis = Array.from(grid.querySelectorAll('.sbc-stage')).map(st => StandbyClocks.mount(st, st.closest('.sbc-tile').dataset.id,
      { size: +cfg.standby_clock_size || 208, showTime: cfg.show_time !== false, showDate: cfg.show_date !== false }));
    pickTimer = setInterval(() => pickUis.forEach(u => u.update()), 1000);
    pick.classList.add('open');
  }
  styleRow.addEventListener('click', openPick);
  pick.querySelector('.sbc-close').addEventListener('click', closePick);
  pick.querySelector('.sbc-grid').addEventListener('click', e => {
    const t = e.target.closest('.sbc-tile');
    if (!t) return;
    save({ standby_clock_style: t.dataset.id });
    closePick();
  });
  new MutationObserver(() => { if (!__VIEW.classList.contains('active')) closePick(); }).observe(__VIEW, { attributes: true, attributeFilter: ['class'] });
  const svStyle = document.createElement('style');
  svStyle.textContent =
    '#view-screensettings .sv-extra .section-block { margin-top: 12px; margin-bottom: 0; }' +
    '#view-screensettings .sv-extra .sv-two { display: flex; gap: 20px; align-items: flex-start; }' +
    '#view-screensettings .sv-extra .sv-two .chip-row { flex-wrap: nowrap; gap: 6px; }' +
    '#view-screensettings .sv-extra .sv-two .t-chip { padding-left: 12px; padding-right: 12px; white-space: nowrap; }' +
    '#view-screensettings .sv-extra .section-name { margin-bottom: 8px; }' +
    '#view-screensettings .sv-extra .t-chip { padding-top: 9px; padding-bottom: 9px; }' +
    '#view-screensettings .sv-size { margin-top: 14px; }' +
    '#view-screensettings .sbc-row { width: 100%; display: flex; align-items: center; gap: 14px; padding: 12px 14px; margin: 2px 0 12px; text-align: left;' +
    '  background: rgba(var(--accent-rgb), .1); border: 1px solid rgba(var(--accent-rgb), .35); border-radius: 16px; color: inherit; font: inherit; cursor: pointer; }' +
    '#view-screensettings .sbc-row:active { transform: scale(.98); background: rgba(var(--accent-rgb), .18); }' +
    '#view-screensettings .sbc-ic { width: 50px; height: 50px; flex: none; border-radius: 13px; display: grid; place-items: center; color: #0b0b0e;' +
    '  background: linear-gradient(160deg, rgba(var(--accent-rgb), 1), rgba(var(--accent-rgb), .7)); box-shadow: 0 4px 14px rgba(var(--accent-rgb), .35); }' +
    '#view-screensettings .sbc-txt { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }' +
    '#view-screensettings .sbc-lbl { font-size: 18px; font-weight: 600; color: #F5F4F1; }' +
    '#view-screensettings .sbc-cur { font-size: 15px; color: var(--accent); font-weight: 500; }' +
    '#view-screensettings .sbc-go { display: flex; align-items: center; gap: 4px; padding: 8px 10px 8px 14px; border-radius: 10px; background: rgba(255,255,255,.08); font-size: 15px; color: #F5F4F1; flex: none; }' +
    '#view-screensettings .sbc-pick { position: absolute; inset: 0; z-index: 60; background: #0a0a0d; display: none; flex-direction: column; align-items: center; padding: 18px 0 0; }' +
    '#view-screensettings .sbc-pick.open { display: flex; }' +
    '#view-screensettings .sbc-head { width: 1052px; display: flex; align-items: center; justify-content: space-between; margin-bottom: 14px; }' +
    '#view-screensettings .sbc-title { font: 600 26px "Space Grotesk", sans-serif; color: #fff; }' +
    '#view-screensettings .sbc-close { width: 54px; height: 54px; border-radius: 14px; border: 1px solid rgba(255,255,255,.14); background: rgba(255,255,255,.06); color: #fff; display: grid; place-items: center; }' +
    '#view-screensettings .sbc-grid { display: grid; grid-template-columns: repeat(3, 340px); gap: 14px 16px; }' +
    '#view-screensettings .sbc-tile { position: relative; padding: 0; border: 2px solid rgba(255,255,255,.08); border-radius: 14px; background: #000; overflow: hidden; cursor: pointer; }' +
    '#view-screensettings .sbc-tile.on { border-color: var(--accent); box-shadow: 0 0 0 3px rgba(var(--accent-rgb), .25); }' +
    '#view-screensettings .sbc-tile:active { transform: scale(.97); }' +
    '#view-screensettings .sbc-pv { width: 336px; height: 189px; overflow: hidden; pointer-events: none; }' +
    '#view-screensettings .sbc-stage { width: 1280px; height: 720px; transform: scale(.2625); transform-origin: 0 0; display: flex; align-items: center; justify-content: center; }' +
    '#view-screensettings .sbc-name { position: absolute; left: 10px; bottom: 8px; padding: 3px 10px; border-radius: 8px; background: rgba(0,0,0,.65); color: #fff; font-size: 15px; font-weight: 600; }' +
    '#view-screensettings .sbc-tile.on .sbc-name { background: var(--accent); color: #000; }' +
    '#view-screensettings .sv-size .bright-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }' +
    '#view-screensettings .sv-size input[type=range] { width: 100%; }' +
    '#view-screensettings .sv-extra .always-on-row { margin-top: 12px !important; padding-top: 12px; padding-bottom: 12px; }' +
    '#view-screensettings .sv-extra.off .sv-dep { opacity: .35; pointer-events: none; }' +
    // sığsın: stil kutucukları daha basık, saat satırı tek sırada (saat / tarih / boyut)
    '#view-screensettings .saver-card .theme-chip { padding-top: 10px; padding-bottom: 10px; }' +
    '#view-screensettings .saver-card .theme-swatch { height: 34px; }' +
    '#view-screensettings .sv-clockrow .chip-row { align-items: center; flex-wrap: nowrap; }' +
    '#view-screensettings .sv-clockrow input[type=range] { flex: 1; min-width: 0; margin-left: 10px; }' +
    '#view-screensettings .sv-clockrow .bright-val { flex: none; width: 62px; text-align: right; }' +
    '#view-screensettings .sv-preview { margin-left: auto; margin-right: 14px; }';
  document.head.appendChild(svStyle);

  function renderSaver() {
    sv.classList.toggle('off', !cfg.saver_enabled);
    $('svEnable').checked = !!cfg.saver_enabled;
    $('svDelay').querySelectorAll('.t-chip').forEach(c => c.classList.toggle('active', +c.dataset.val === +cfg.saver_delay_s));
    $('svUnlock').querySelectorAll('.t-chip').forEach(c => c.classList.toggle('active', c.dataset.val === (cfg.saver_unlock === 'tap' ? 'tap' : 'swipe')));
    $('svInterval').querySelectorAll('.t-chip').forEach(c => c.classList.toggle('active', +c.dataset.val === +cfg.saver_photo_interval_s));
    if (cfg.saver_clock_size) { $('svSize').value = cfg.saver_clock_size; $('svSizeVal').textContent = cfg.saver_clock_size + ' px'; }
    $('svShowTime').classList.toggle('active', cfg.saver_show_time !== false);
    $('svShowDate').classList.toggle('active', cfg.saver_show_date !== false);
    const sb = +cfg.standby_clock_size || 208;
    $('sbSize').value = sb; $('sbSizeVal').textContent = sb + ' px';
    if (window.StandbyClocks) $('sbStyleName').textContent = StandbyClocks.name(cfg.standby_clock_style);
    $('svPhotoBlock').style.display = cfg.saver === 'artwork' ? '' : 'none';
  }
  $('svEnable').addEventListener('change', e => save({ saver_enabled: e.target.checked }));
  $('svDelay').addEventListener('click', e => { const c = e.target.closest('.t-chip'); if (c) save({ saver_delay_s: +c.dataset.val }); });
  $('svUnlock').addEventListener('click', e => { const c = e.target.closest('.t-chip'); if (c) save({ saver_unlock: c.dataset.val }); });
  $('svInterval').addEventListener('click', e => { const c = e.target.closest('.t-chip'); if (c) save({ saver_photo_interval_s: +c.dataset.val }); });
  $('svSize').addEventListener('input', e => { $('svSizeVal').textContent = e.target.value + ' px'; });
  $('svSize').addEventListener('change', e => save({ saver_clock_size: +e.target.value }));
  $('svShowTime').addEventListener('click', () => save({ saver_show_time: cfg.saver_show_time === false }));
  $('svShowDate').addEventListener('click', () => save({ saver_show_date: cfg.saver_show_date === false }));
  $('svPreview').addEventListener('click', () => { if (window.Saver) window.Saver.show(true); });
  $('sbSize').addEventListener('input', e => { $('sbSizeVal').textContent = e.target.value + ' px'; });
  $('sbSize').addEventListener('change', e => save({ standby_clock_size: +e.target.value }));

  fetch('/api/settings/screen').then(r => r.json()).then(v => { cfg = v; render(); }).catch(() => {});

  // ---------- Oynatma: radyonun kendiliğinden çalması (settings "radio") ----------
  const radioResume = $('radioResume'), radioAutoplay = $('radioAutoplay');
  function renderRadio(r) {
    if (!r) return;
    radioResume.checked = !!r.resume_on_boot;
    radioAutoplay.checked = r.autoplay_page !== false;
  }
  function saveRadio(patch) {
    fetch('/api/settings/radio', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) })
      .then(r => r.json()).then(renderRadio).catch(() => {});
  }
  radioResume.addEventListener('change', () => saveRadio({ resume_on_boot: radioResume.checked }));
  radioAutoplay.addEventListener('change', () => saveRadio({ autoplay_page: radioAutoplay.checked }));
  fetch('/api/settings/radio').then(r => r.json()).then(renderRadio).catch(() => {});
  Live.on('settings', s => { if (s.section === 'radio') renderRadio(s.values); });
  Live.on('settings', s => { if (s.section === 'screen') { cfg = s.values; render(); } });

  // ---------- Dil (settings "general"; çeviriyi i18n.js uygular) ----------
  const langChips = $('langChips');
  function renderLang(v) {
    const l = (v && v.language) || 'tr';
    langChips.querySelectorAll('.lang-chip').forEach(c => c.classList.toggle('active', c.dataset.val === l));
  }
  langChips.addEventListener('click', e => {
    const c = e.target.closest('.lang-chip');
    if (!c) return;
    renderLang({ language: c.dataset.val });
    fetch('/api/settings/general', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ language: c.dataset.val }) })
      .then(r => r.json()).then(renderLang).catch(() => {});
  });
  fetch('/api/settings/general').then(r => r.json()).then(renderLang).catch(() => {});
  Live.on('settings', s => { if (s.section === 'general') renderLang(s.values); });

  $('backBtn').addEventListener('click', () => showView('settingsmenu'));
  $('homeBtn').addEventListener('click', () => showView('home'));

  // ---------- bölümler: soldaki listeden seçilir; seçilen bölüm hafifçe belirerek gelir ----------
  const pager = $('pager');
  const pages = Array.from(pager.querySelectorAll('.page'));
  const pageSub = $('pageSub');
  const sideNav = $('sideNav');
  const hostView = screenEl.closest('.view');
  let currentPage = 0;
  const NAV_ICON = {
    screen: '<path d="M12 3v1M12 20v1M4.2 4.2l.7.7M19.1 19.1l.7.7M3 12h1M20 12h1M4.2 19.8l.7-.7M19.1 4.9l.7-.7"/><circle cx="12" cy="12" r="4.5"/>',
    standby: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
    homescreen: '<rect x="3" y="4" width="18" height="14" rx="2"/><path d="M7 21h10"/><rect x="6.5" y="8" width="4" height="6" rx="1"/><rect x="13.5" y="8" width="4" height="6" rx="1"/>',
    music: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
    playback: '<path d="M4.9 19.1a10 10 0 0 1 0-14.2M19.1 4.9a10 10 0 0 1 0 14.2M7.8 16.2a6 6 0 0 1 0-8.4M16.2 7.8a6 6 0 0 1 0 8.4"/><circle cx="12" cy="12" r="2"/>',
    volume: '<path d="M11 5L6 9H3v6h3l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
    keyboard: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',   // Dil ve Klavye
    display: '<rect x="2" y="4" width="20" height="14" rx="2"/><path d="M7 21l5-3 5 3"/>',
    handset: '<rect x="7" y="2" width="10" height="20" rx="3"/><circle cx="12" cy="7" r="1.6"/><path d="M10 12h4M10 15.5h4"/>',
    maintenance: '<path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6l8-3z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
  };
  sideNav.innerHTML = pages.map((p, i) => '<button class="sn-btn" data-i="' + i + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    (NAV_ICON[p.dataset.page] || '') + '</svg><span>' + p.dataset.title + '</span></button>').join('');
  const navBtns = Array.from(sideNav.children);
  sideNav.addEventListener('click', e => { const b = e.target.closest('.sn-btn'); if (b) goToPage(+b.dataset.i); });

  function announcePage() {
    const visible = !hostView || hostView.classList.contains('active');
    document.dispatchEvent(new CustomEvent('settings-page', { detail: visible ? pages[currentPage].dataset.page : null }));
  }
  function goToPage(n) {
    currentPage = Math.max(0, Math.min(pages.length - 1, n));
    pages.forEach((p, i) => p.classList.toggle('on', i === currentPage));
    navBtns.forEach((b, i) => b.classList.toggle('active', i === currentPage));
    pageSub.textContent = pages[currentPage].dataset.title;
    announcePage();
  }

  if (hostView) {
    new MutationObserver(() => {
      if (hostView.classList.contains('active')) goToPage(0);
      else announcePage();
    }).observe(hostView, { attributes: true, attributeFilter: ['class'] });
  }
  goToPage(0);
