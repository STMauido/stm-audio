  // Genel Ayarlar > Ses Göstergesi sayfası: şekil, renk, sesi açarken geçiş süresi, gösterge aç/kapa.
  // Genel Ayarlar'ın içine yerleştirilir; görünür olduğunu 'settings-page' olayından öğrenir.
  // Seçimler /api/settings/volume'a kaydedilir; ortak gösterge (#vol-overlay) anında uygular.
  const screenEl = $('screen');
  const stage = __VIEW.querySelector('.popup-stage');
  let cfg = { popup_enabled: true, popup_shape: 'bar', popup_color: 'var(--accent)', popup_timeout_ms: 1800, fade_in_ms: 1500, popup_unit: 'percent' };
  let volume = { volume: 20, muted: false };
  let hideTimer = null;

  function markActive(selector, attr, value) {
    __VIEW.querySelectorAll(selector).forEach(el => el.classList.toggle('active', el.dataset[attr] === String(value)));
  }
  function renderControls() {
    markActive('.shape-chip', 'shape', cfg.popup_shape);
    markActive('.color-swatch', 'color', cfg.popup_color);
    markActive('.opt-chip[data-fade]', 'fade', cfg.fade_in_ms);
    markActive('.opt-chip[data-enabled]', 'enabled', cfg.popup_enabled ? 1 : 0);
    markActive('.opt-chip[data-unit]', 'unit', cfg.popup_unit || 'percent');
    if (window.VolumeHUD) VolumeHUD.setUnit(cfg.popup_unit);
    screenEl.style.setProperty('--accent', cfg.popup_color);
  }
  function preview() {
    if (!window.VolumeHUD) return;
    const fadeMs = VolumeHUD.draw(stage, volume);
    VolumeHUD.showShape(stage, cfg.popup_shape);
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => VolumeHUD.showShape(stage, null), fadeMs + 2500);
  }

  let saveTimer = null;
  function update(patch) {
    Object.assign(cfg, patch);
    renderControls();
    preview();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      fetch('/api/settings/volume', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cfg),
      }).catch(() => {});
    }, 250);
  }

  __VIEW.querySelectorAll('.shape-chip').forEach(c => c.addEventListener('click', () => update({ popup_shape: c.dataset.shape })));
  __VIEW.querySelectorAll('.color-swatch').forEach(c => c.addEventListener('click', () => update({ popup_color: c.dataset.color })));
  __VIEW.querySelectorAll('.opt-chip[data-fade]').forEach(c => c.addEventListener('click', () => update({ fade_in_ms: parseInt(c.dataset.fade, 10) })));
  __VIEW.querySelectorAll('.opt-chip[data-unit]').forEach(c => c.addEventListener('click', () => update({ popup_unit: c.dataset.unit })));
  __VIEW.querySelectorAll('.opt-chip[data-enabled]').forEach(c => c.addEventListener('click', () => update({ popup_enabled: c.dataset.enabled === '1' })));

  // Bu sayfa açıkken encoder/buton: önizleme burada gösterilir (ortak gösterge kendini gizler)
  let visible = false;
  Live.on('volume', s => {
    volume = s;
    if (visible) preview();
    volume = Object.assign({}, s, { fade: null });   // sonraki önizlemeler (şekil/renk seçimi) geçişi tekrarlamasın
  });
  Live.on('radio', s => { if (s.volume != null && !volume.source) volume = { volume: s.volume, muted: s.muted }; });
  Live.on('settings', s => { if (s.section === 'volume') { Object.assign(cfg, s.values); renderControls(); } });

  document.addEventListener('settings-page', e => {
    visible = e.detail === 'volume';
    if (!visible) return;
    fetch('/api/settings/volume').then(r => r.json()).then(v => { cfg = v; renderControls(); preview(); }).catch(() => {});
  });

  renderControls();
  $('backBtn').addEventListener('click', () => showView('settingsmenu'));
  $('homeBtn').addEventListener('click', () => showView('home'));
