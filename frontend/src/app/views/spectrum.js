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
  const gestureDlg = $('gestureDlg');
  $('gestureBtn').addEventListener('click', () => gestureDlg.classList.add('open'));
  $('gestureClose').addEventListener('click', () => gestureDlg.classList.remove('open'));
  gestureDlg.addEventListener('click', e => { if (e.target === gestureDlg) gestureDlg.classList.remove('open'); });
  $('swipeChange').addEventListener('change', e => save({ swipe_change: e.target.checked }));
  $('holdPicker').addEventListener('change', e => save({ hold_picker: e.target.checked }));

  fetch('/api/settings/spectrum').then(r => r.json()).then(v => { cfg = v; render(); }).catch(() => {});
  Live.on('settings', s => { if (s.section === 'spectrum') { cfg = s.values; render(); } });

  // ------------------------------------------------------------ sayfalar: 1) temalar  2) zamanlama + tema ayarları
  const pages = Array.from($('pager').querySelectorAll('.page'));
  const pageDots = Array.from(__VIEW.querySelectorAll('.page-dot'));
  let curPage = 0;
  function goToPage(n) {
    curPage = Math.max(0, Math.min(pages.length - 1, n));
    pages.forEach((p, i) => { p.style.transform = 'translateX(' + ((i - curPage) * 100) + '%)'; });
    pageDots.forEach((d, i) => d.classList.toggle('active', i === curPage));
  }
  pageDots.forEach(d => d.addEventListener('click', () => goToPage(parseInt(d.dataset.page, 10))));
  PageSwipe(__VIEW, { next: () => goToPage(curPage + 1), prev: () => goToPage(curPage - 1),
                     enabled: () => !gestureDlg.classList.contains('open') });
  new MutationObserver(() => { if (__VIEW.classList.contains('active')) goToPage(0); })      // her girişte temalar sayfası
    .observe(__VIEW, { attributes: true, attributeFilter: ['class'] });

  $('backBtn').addEventListener('click', () => showView('settingsmenu'));
  $('homeBtn').addEventListener('click', () => showView('home'));
