  // Ayarlar > Spektrum: tema, ne zaman açılsın, bekleme süresi, çubuk ayarları (/api/settings/spectrum).
  // Gösterge app/viz.js'te; buradaki değişiklikler "settings" olayıyla ona anında ulaşır.
  let cfg = {};

  // tema düğmelerinde gerçek önizleme (tools/make_meter_thumbs.py üretir: /meters/thumbs/<tema>.jpg)
  const style = document.createElement('style');
  style.textContent =
    '#view-spectrum .mode-tile { padding: 8px; gap: 8px; }' +
    '#view-spectrum .mode-swatch { height: auto; aspect-ratio: 16 / 9; border-radius: 6px;' +
    '  background-size: cover !important; background-position: center !important; box-shadow: inset 0 0 0 1px rgba(255,255,255,.08); }' +
    '#view-spectrum .mode-tile .m-name { font-size: 15px; }' +
    '#view-spectrum .mode-swatch::before, #view-spectrum .mode-swatch::after { display: none !important; }' +
    '#view-spectrum .mode-tile.active .mode-swatch { box-shadow: 0 0 0 2px var(--spectrum); }';
  document.head.appendChild(style);
  __VIEW.querySelectorAll('.mode-tile').forEach(t => {
    t.querySelector('.mode-swatch').style.background = "#000 url('/meters/thumbs/" + t.dataset.mode + ".jpg?v=2')";
  });
  const specEnable = $('specEnable');
  const modeCard = $('modeCard');
  const whenList = $('whenList');
  const delayChips = $('delayChips');
  const barCard = __VIEW.querySelector('.bar-card:not(.ice-card):not(.fire-card)');
  const iceCard = __VIEW.querySelector('.ice-card');
  const fireCard = __VIEW.querySelector('.fire-card');
  const ranges = { bars: ['barsCountRange', 'barsCountVal'], segments: ['segCountRange', 'segCountVal'], fall_speed: ['fallSpeedRange', 'fallSpeedVal'] };

  function render() {
    specEnable.checked = cfg.enabled !== false;
    modeCard.classList.toggle('disabled', !specEnable.checked);
    whenList.style.opacity = specEnable.checked ? '1' : '.35';
    whenList.style.pointerEvents = specEnable.checked ? 'auto' : 'none';
    __VIEW.querySelectorAll('.mode-tile').forEach(t => t.classList.toggle('active', t.dataset.mode === cfg.mode));
    __VIEW.querySelectorAll('.when-row').forEach(r => r.classList.toggle('active', r.dataset.when === cfg.when));
    delayChips.classList.toggle('disabled', !specEnable.checked || cfg.when === 'always');
    delayChips.querySelectorAll('.t-chip').forEach(c => c.classList.toggle('active', +c.dataset.val === +cfg.delay_s));
    barCard.style.display = cfg.mode === 'bar' ? '' : 'none';
    const isIce = String(cfg.mode || '').indexOf('ice-') === 0;
    iceCard.style.display = isIce ? '' : 'none';
    iceCard.querySelectorAll('#icePalette .t-chip').forEach(c => c.classList.toggle('active', c.dataset.val === (cfg.ice_palette || 'ice')));
    if (cfg.ice_sens != null) { $('iceSensRange').value = cfg.ice_sens; $('iceSensVal').textContent = (+cfg.ice_sens).toFixed(1); }
    $('iceAutoSwitch').checked = !!cfg.ice_auto;
    fireCard.style.display = cfg.mode === 'fire' ? '' : 'none';
    $('noneCard').style.display = cfg.mode === 'bar' || cfg.mode === 'fire' || isIce ? 'none' : '';      // Yeşil Damla / Mavi Neon'un ayarı yok
    [['fire_sens', 'fireSens'], ['fire_speed', 'fireSpeed'], ['fire_height', 'fireHeight']].forEach(([k, id]) => {
      if (cfg[k] != null) { $(id + 'Range').value = cfg[k]; $(id + 'Val').textContent = (+cfg[k]).toFixed(k === 'fire_height' ? 2 : 1); }
    });
    $('fireSparksSwitch').checked = cfg.fire_sparks !== false;
    $('swipeChange').checked = cfg.swipe_change !== false;
    $('holdPicker').checked = cfg.hold_picker !== false;
    Object.keys(ranges).forEach(k => {
      if (cfg[k] == null) return;
      $(ranges[k][0]).value = cfg[k];
      $(ranges[k][1]).textContent = cfg[k];
    });
    $('sideMetersSwitch').checked = cfg.side_meters !== false;
  }
  function save(patch) {
    Object.assign(cfg, patch);
    render();
    fetch('/api/settings/spectrum', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) })
      .then(r => r.json()).then(v => { cfg = v; render(); }).catch(() => {});
  }

  specEnable.addEventListener('change', () => save({ enabled: specEnable.checked }));
  __VIEW.querySelectorAll('.mode-tile').forEach(tile => tile.addEventListener('click', () => {
    // seçili temaya tekrar dokunmak: çalan bir şey varsa önizle
    if (tile.dataset.mode === cfg.mode && window.Viz) { window.Viz.show('preview'); return; }
    save({ mode: tile.dataset.mode });
  }));
  __VIEW.querySelectorAll('.when-row').forEach(row => row.addEventListener('click', () => save({ when: row.dataset.when })));
  delayChips.querySelectorAll('.t-chip').forEach(c => c.addEventListener('click', () => save({ delay_s: +c.dataset.val })));
  Object.keys(ranges).forEach(k => {
    const r = $(ranges[k][0]);
    r.addEventListener('input', () => { $(ranges[k][1]).textContent = r.value; });
    r.addEventListener('change', () => save({ [k]: +r.value }));
  });
  $('sideMetersSwitch').addEventListener('change', e => save({ side_meters: e.target.checked }));
  $('icePalette').addEventListener('click', e => { const c = e.target.closest('.t-chip'); if (c) save({ ice_palette: c.dataset.val }); });
  $('iceSensRange').addEventListener('input', e => { $('iceSensVal').textContent = (+e.target.value).toFixed(1); });
  $('iceSensRange').addEventListener('change', e => save({ ice_sens: +e.target.value }));
  $('iceAutoSwitch').addEventListener('change', e => save({ ice_auto: e.target.checked }));
  [['fire_sens', 'fireSens', 1], ['fire_speed', 'fireSpeed', 1], ['fire_height', 'fireHeight', 2]].forEach(([k, id, d]) => {
    $(id + 'Range').addEventListener('input', e => { $(id + 'Val').textContent = (+e.target.value).toFixed(d); });
    $(id + 'Range').addEventListener('change', e => save({ [k]: +e.target.value }));
  });
  $('fireSparksSwitch').addEventListener('change', e => save({ fire_sparks: e.target.checked }));
  // dokunma hareketleri penceresi
  $('swipeChange').addEventListener('change', e => save({ swipe_change: e.target.checked }));
  $('holdPicker').addEventListener('change', e => save({ hold_picker: e.target.checked }));

  fetch('/api/settings/spectrum').then(r => r.json()).then(v => { cfg = v; render(); }).catch(() => {});
  Live.on('settings', s => { if (s.section === 'spectrum') { cfg = s.values; render(); } });

  // ------------------------------------------------------------ bölümler: soldaki listeden seçilir (Genel Ayarlar ile aynı düzen)
  const pages = Array.from($('pager').querySelectorAll('.page'));
  const sideNav = $('sideNav');
  const NAV_ICON = {
    themes: '<rect x="3" y="12" width="3" height="9" rx="1"/><rect x="8.5" y="7" width="3" height="14" rx="1"/><rect x="14" y="3" width="3" height="18" rx="1"/><rect x="19.5" y="9" width="2" height="12" rx="1"/>',
    timing: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9 2h6"/>',
    theme: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  };
  sideNav.innerHTML = pages.map((p, i) => '<button class="sn-btn" data-i="' + i + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    (NAV_ICON[p.dataset.page] || '') + '</svg><span>' + p.dataset.title + '</span></button>').join('');
  const navBtns = Array.from(sideNav.children);
  sideNav.addEventListener('click', e => { const b = e.target.closest('.sn-btn'); if (b) goToPage(+b.dataset.i); });
  let curPage = 0;
  function goToPage(n) {
    curPage = Math.max(0, Math.min(pages.length - 1, n));
    pages.forEach((p, i) => p.classList.toggle('on', i === curPage));
    navBtns.forEach((b, i) => b.classList.toggle('active', i === curPage));
    $('pageSub').textContent = pages[curPage].dataset.title;
  }
  goToPage(0);
  new MutationObserver(() => { if (__VIEW.classList.contains('active')) goToPage(0); })      // her girişte temalar bölümü
    .observe(__VIEW, { attributes: true, attributeFilter: ['class'] });

  $('backBtn').addEventListener('click', () => showView('settingsmenu'));
  $('homeBtn').addEventListener('click', () => showView('home'));
