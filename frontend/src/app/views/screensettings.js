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
  const svStyle = document.createElement('style');
  svStyle.textContent =
    '#view-screensettings .sv-extra .section-block { margin-top: 12px; margin-bottom: 0; }' +
    '#view-screensettings .sv-extra .sv-two { display: flex; gap: 20px; align-items: flex-start; }' +
    '#view-screensettings .sv-extra .sv-two .chip-row { flex-wrap: nowrap; gap: 6px; }' +
    '#view-screensettings .sv-extra .sv-two .t-chip { padding-left: 12px; padding-right: 12px; white-space: nowrap; }' +
    '#view-screensettings .sv-extra .section-name { margin-bottom: 8px; }' +
    '#view-screensettings .sv-extra .t-chip { padding-top: 9px; padding-bottom: 9px; }' +
    '#view-screensettings .sv-size { margin-top: 14px; }' +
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

  // ---------- sayfalar: sağa-sola kaydır ya da alttaki noktalara dokun ----------
  const pager = $('pager');
  const pages = Array.from(pager.querySelectorAll('.page'));
  const pageDots = Array.from(__VIEW.querySelectorAll('#pageDots .page-dot'));
  const pageSub = $('pageSub');
  const hostView = screenEl.closest('.view');
  let currentPage = 0;

  function announcePage() {
    const visible = !hostView || hostView.classList.contains('active');
    document.dispatchEvent(new CustomEvent('settings-page', { detail: visible ? pages[currentPage].dataset.page : null }));
  }
  function goToPage(n) {
    currentPage = Math.max(0, Math.min(pages.length - 1, n));
    pages.forEach((p, i) => { p.style.transform = 'translateX(' + ((i - currentPage) * 100) + '%)'; });
    pageDots.forEach((d, i) => d.classList.toggle('active', i === currentPage));
    pageSub.textContent = pages[currentPage].dataset.title;
    announcePage();
  }
  pageDots.forEach(d => d.addEventListener('click', () => goToPage(parseInt(d.dataset.page, 10))));

  PageSwipe(screenEl, { next: () => goToPage(currentPage + 1), prev: () => goToPage(currentPage - 1) });

  if (hostView) {
    new MutationObserver(() => {
      if (hostView.classList.contains('active')) goToPage(0);
      else announcePage();
    }).observe(hostView, { attributes: true, attributeFilter: ['class'] });
  }
  goToPage(0);
