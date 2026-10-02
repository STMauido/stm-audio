  // Ses Ayarları: 10 bant ekolayzır + DAC Pro donanım özellikleri (/api/audio). Tasarım: audio-settings.html
  const bands = [
    { f: '31', label: '31' }, { f: '62', label: '62' }, { f: '125', label: '125' }, { f: '250', label: '250' },
    { f: '500', label: '500' }, { f: '1k', label: '1K' }, { f: '2k', label: '2K' }, { f: '4k', label: '4K' },
    { f: '8k', label: '8K' }, { f: '16k', label: '16K' },
  ];
  const MIN_DB = -12, MAX_DB = 12;
  const presets = {
    'Düz':        [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    'Bas Artır':  [6, 6, 5, 3, 1, 0, 0, 0, 0, 0],
    'Vokal':      [-3, -2, -1, 1, 3, 4, 3, 2, 0, -1],
    'Rock':       [4, 3, 2, 0, -1, -1, 1, 2, 3, 4],
    'Pop':        [1, 2, 2, 1, 0, -1, -1, 1, 2, 3],
  };

  let values = [...presets['Düz']];
  let activePreset = 'Düz';
  let eqAvailable = true;

  const eqBandsEl = $('eqBands');
  const eqLabelsEl = $('eqLabels');
  const presetsRowEl = $('presetsRow');
  const activePresetLabel = $('activePresetLabel');
  const eqCurve = $('eqCurve');
  const eqFill = $('eqFill');
  const eqCard = $('eqCard');
  const eqEnable = $('eqEnable');
  const eqGraphEl = __VIEW.querySelector('.eq-graph');

  // ------------------------------------------------------------ backend
  async function put(path, body) {
    const r = await fetch('/api/audio/' + path, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || ('Hata ' + r.status));
    return d;
  }
  function note(text) { activePresetLabel.textContent = text; }

  // Sürüklerken sesi anında değiştir ama backend'e en fazla ~8 kez/sn yaz
  let sendTimer = null, pending = null;
  function sendBands() {
    pending = { bands: values.slice(), preset: activePreset };
    if (sendTimer) return;
    sendTimer = setTimeout(async () => {
      sendTimer = null;
      const body = pending;
      pending = null;
      try { await put('eq', body); } catch (e) { note('⚠ ' + e.message); }
      if (pending) sendBands();
    }, 120);
  }

  // ------------------------------------------------------------ EQ çizimi (tasarımdaki gibi)
  [12, 6, 0, -6, -12].forEach(db => {
    const top = (100 - pctFromDb(db)) + '%';
    const line = document.createElement('div');
    line.className = 'eq-grid-line' + (db === 0 ? ' zero' : '');
    line.style.top = top;
    eqGraphEl.appendChild(line);
    const label = document.createElement('span');
    label.className = 'eq-scale-label';
    label.style.top = top;
    label.textContent = (db > 0 ? '+' : '') + db;
    eqGraphEl.appendChild(label);
  });

  bands.forEach((b, i) => {
    const band = document.createElement('div');
    band.className = 'eq-band';
    band.dataset.index = i;
    band.innerHTML = '<div class="eq-track"><div class="eq-fill"></div><div class="eq-thumb"></div><span class="eq-val"></span></div>';
    eqBandsEl.appendChild(band);
    const label = document.createElement('span');
    label.textContent = b.label;
    eqLabelsEl.appendChild(label);
  });

  const curveMarkersEl = $('curveMarkers');
  bands.forEach(() => {
    const dot = document.createElement('div');
    dot.className = 'curve-dot';
    curveMarkersEl.appendChild(dot);
    const val = document.createElement('span');
    val.className = 'curve-val';
    curveMarkersEl.appendChild(val);
  });

  Object.keys(presets).forEach(name => {
    const chip = document.createElement('button');
    chip.className = 'preset-chip';
    chip.textContent = name;
    chip.dataset.name = name;
    chip.addEventListener('click', () => applyPreset(name, true));
    presetsRowEl.appendChild(chip);
  });

  function pctFromDb(db) { return ((db - MIN_DB) / (MAX_DB - MIN_DB)) * 100; }
  function fmtDb(v) { return (v > 0 ? '+' : '') + v + ' dB'; }

  function smoothPath(pts) {
    if (pts.length < 2) return '';
    let d = 'M ' + pts[0].x + ' ' + pts[0].y;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i === 0 ? 0 : i - 1], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2 < pts.length ? i + 2 : i + 1];
      d += ' C ' + (p1.x + (p2.x - p0.x) / 6) + ' ' + (p1.y + (p2.y - p0.y) / 6) + ', ' +
        (p2.x - (p3.x - p1.x) / 6) + ' ' + (p2.y - (p3.y - p1.y) / 6) + ', ' + p2.x + ' ' + p2.y;
    }
    return d;
  }

  function renderEQ() {
    const bandEls = eqBandsEl.querySelectorAll('.eq-band');
    const sliderRect = eqBandsEl.getBoundingClientRect();
    const curveRect = __VIEW.querySelector('.eq-curve-zone').getBoundingClientRect();
    if (!sliderRect.width) return;                  // ekran görünür değil
    const curvePts = [];
    bandEls.forEach((band, i) => {
      const pct = pctFromDb(values[i]);
      const topPct = 100 - pct;
      band.querySelector('.eq-thumb').style.top = topPct + '%';
      const valEl = band.querySelector('.eq-val');
      valEl.style.top = 'calc(' + topPct + '% - 34px)';
      valEl.textContent = fmtDb(values[i]);
      const fill = band.querySelector('.eq-fill');
      if (topPct <= 50) { fill.style.top = topPct + '%'; fill.style.height = (50 - topPct) + '%'; }
      else { fill.style.top = '50%'; fill.style.height = (topPct - 50) + '%'; }
      const r = band.getBoundingClientRect();
      curvePts.push({ x: r.left - sliderRect.left + r.width / 2, y: (100 - pct) / 100 * curveRect.height });
    });
    const linePath = smoothPath(curvePts);
    eqCurve.setAttribute('d', linePath);
    const first = curvePts[0], last = curvePts[curvePts.length - 1];
    eqFill.setAttribute('d', linePath + ' L ' + last.x + ' ' + curveRect.height + ' L ' + first.x + ' ' + curveRect.height + ' Z');
    const dots = curveMarkersEl.querySelectorAll('.curve-dot');
    const vals = curveMarkersEl.querySelectorAll('.curve-val');
    curvePts.forEach((p, i) => {
      dots[i].style.left = vals[i].style.left = p.x + 'px';
      dots[i].style.top = vals[i].style.top = p.y + 'px';
      vals[i].textContent = fmtDb(values[i]);
    });
  }

  function markPreset(name) {
    activePreset = name;
    note(name);
    presetsRowEl.querySelectorAll('.preset-chip').forEach(c => c.classList.toggle('active', c.dataset.name === name));
  }
  function applyPreset(name, send) {
    values = [...presets[name]];
    markPreset(name);
    renderEQ();
    if (send) sendBands();
  }

  let dragIndex = null;
  eqBandsEl.addEventListener('pointerdown', e => {
    const bandEl = e.target.closest('.eq-band');
    if (!bandEl || !eqAvailable) return;
    dragIndex = parseInt(bandEl.dataset.index, 10);
    bandEl.classList.add('dragging');
    if (e.target.setPointerCapture) e.target.setPointerCapture(e.pointerId);
    updateDrag(e);
  });
  eqBandsEl.addEventListener('pointermove', e => { if (dragIndex !== null) updateDrag(e); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(evt => eqBandsEl.addEventListener(evt, () => {
    if (dragIndex === null) return;
    eqBandsEl.querySelectorAll('.eq-band').forEach(b => b.classList.remove('dragging'));
    dragIndex = null;
  }));
  function updateDrag(e) {
    const track = eqBandsEl.querySelectorAll('.eq-band')[dragIndex].querySelector('.eq-track');
    const rect = track.getBoundingClientRect();
    const pct = Math.min(1, Math.max(0, 1 - (e.clientY - rect.top) / rect.height));
    const db = Math.round(MIN_DB + pct * (MAX_DB - MIN_DB));
    if (values[dragIndex] === db) return;
    values[dragIndex] = db;
    markPreset('Özel');
    renderEQ();
    sendBands();
  }

  $('resetBtn').addEventListener('click', () => applyPreset('Düz', true));

  eqEnable.addEventListener('change', async () => {
    const on = eqEnable.checked;
    eqCard.classList.toggle('disabled', !on);
    try { await put('eq', { enabled: on }); }
    catch (e) { eqEnable.checked = !on; eqCard.classList.toggle('disabled', on); note('⚠ ' + e.message); }
  });

  // ------------------------------------------------------------ DAC
  const filterListEl = $('filterList');
  const autoMute = $('autoMute');
  const dacKeepalive = $('dacKeepalive');
  const gainBtns = Array.from(__VIEW.querySelectorAll('.gain-btn'));
  let filtersBuilt = false;

  function renderDac(dac) {
    if (!dac) return;
    if (!filtersBuilt && dac.filters) {
      filtersBuilt = true;
      filterListEl.innerHTML = '';
      dac.filters.forEach(f => {
        const row = document.createElement('div');
        row.className = 'filter-row';
        row.dataset.id = f.id;
        row.innerHTML = '<span class="filter-radio"></span><span class="filter-name">' + f.name +
          '<small style="display:block;font-size:.8em;opacity:.6;margin-top:2px;">' + f.desc + '</small></span>';
        row.addEventListener('click', async () => {
          markFilter(f.id);
          try { await put('dac', { filter: f.id }); } catch (e) { note('⚠ ' + e.message); }
        });
        filterListEl.appendChild(row);
      });
    }
    markFilter(dac.filter);
    autoMute.checked = !!dac.auto_mute;
    dacKeepalive.checked = dac.keepalive !== false;
    gainBtns.forEach(b => b.classList.toggle('active', parseInt(b.dataset.gain, 10) === dac.gain));
  }
  function markFilter(id) {
    filterListEl.querySelectorAll('.filter-row').forEach(r => r.classList.toggle('active', r.dataset.id === id));
  }
  autoMute.addEventListener('change', () => put('dac', { auto_mute: autoMute.checked }).catch(e => note('⚠ ' + e.message)));
  dacKeepalive.addEventListener('change', () => put('dac', { keepalive: dacKeepalive.checked }).catch(e => note('⚠ ' + e.message)));
  gainBtns.forEach(btn => btn.addEventListener('click', () => {
    gainBtns.forEach(b => b.classList.toggle('active', b === btn));
    put('dac', { gain: parseInt(btn.dataset.gain, 10) }).catch(e => note('⚠ ' + e.message));
  }));

  // ------------------------------------------------------------ durum
  function renderAll(s) {
    const eq = s.eq;
    eqAvailable = eq.available;
    eqEnable.disabled = !eq.available;
    eqEnable.checked = eq.available && eq.enabled;
    eqCard.classList.toggle('disabled', !eqEnable.checked);
    if (!sendTimer && dragIndex === null) {          // kullanıcı sürüklerken üzerine yazma
      values = eq.bands.map(v => Math.round(v));
      markPreset(eq.preset);
      renderEQ();
    }
    if (!eq.available) note('Ekolayzır eklentisi kurulu değil');
    renderDac(s.dac);
  }
  function load() { fetch('/api/audio').then(r => r.json()).then(renderAll).catch(() => note('Sunucuya ulaşılamadı')); }
  Live.on('audio', renderAll);
  new MutationObserver(() => { if (__VIEW.classList.contains('active')) load(); })
    .observe(__VIEW, { attributes: true, attributeFilter: ['class'] });
  window.addEventListener('resize', renderEQ);
  load();

  // ------------------------------------------------------------ sayfalar: 1) EQ  2) DAC (kaydır ya da noktalara dokun)
  const pager = $('pager');
  const pages = Array.from(pager.querySelectorAll('.page'));
  const pageDots = Array.from(__VIEW.querySelectorAll('.page-dot'));
  let curPage = 0;
  function goToPage(n) {
    curPage = Math.max(0, Math.min(pages.length - 1, n));
    pages.forEach((p, i) => { p.style.transform = 'translateX(' + ((i - curPage) * 100) + '%)'; });
    pageDots.forEach((d, i) => d.classList.toggle('active', i === curPage));
  }
  pageDots.forEach(d => d.addEventListener('click', () => goToPage(parseInt(d.dataset.page, 10))));
  let swipeX = null, swipeY = null;
  pager.addEventListener('pointerdown', e => {
    // EQ sürgüleri ve düğmeler kaydırmayı başlatmaz
    swipeX = e.target.closest('.eq-bands, button, .switch, .filter-row') ? null : e.clientX;
    swipeY = e.clientY;
  });
  pager.addEventListener('pointerup', e => {
    if (swipeX === null) return;
    const dx = e.clientX - swipeX, dy = e.clientY - swipeY;
    swipeX = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) goToPage(curPage + (dx < 0 ? 1 : -1));
  });
  pager.addEventListener('pointercancel', () => { swipeX = null; });
  new MutationObserver(() => { if (__VIEW.classList.contains('active')) goToPage(0); })     // her girişte EQ sayfası
    .observe(__VIEW, { attributes: true, attributeFilter: ['class'] });

  $('backBtn').addEventListener('click', () => showView('settingsmenu'));
  $('homeBtn').addEventListener('click', () => showView('home'));
