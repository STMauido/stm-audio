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

  // hazır ayarlar: yerleşikler + kullanıcının kaydettikleri (kesik çerçeveli)
  let userPresets = [], presetSig = null;
  function allPresets() {
    const all = Object.assign({}, presets);
    userPresets.forEach(u => { all[u.name] = u.bands.map(v => Math.round(v)); });
    return all;
  }
  function buildPresets() {
    const sig = JSON.stringify(userPresets);
    if (sig === presetSig) return;
    presetSig = sig;
    presetsRowEl.innerHTML = '';
    const user = new Set(userPresets.map(u => u.name));
    Object.keys(allPresets()).forEach(name => {
      const chip = document.createElement('button');
      const mine = user.has(name) && !presets[name];
      chip.className = 'preset-chip' + (mine ? ' user no-i18n' : '');
      chip.textContent = name;
      chip.dataset.name = name;
      chip.addEventListener('click', () => applyPreset(name, true));
      presetsRowEl.appendChild(chip);
    });
  }
  buildPresets();

  // ---- gerçek frekans tepkisi (yaklaşık): Eq10 = 10 bant geçiren süzgecin toplamı; her biri kendi kazancıyla çarpılır
  const FS = 48000, BAND_Q = 1.2, F0 = 31.25;
  const bp = bands.map((b, i) => {
    const w = 2 * Math.PI * F0 * Math.pow(2, i) / FS, al = Math.sin(w) / (2 * BAND_Q);
    return { b0: al, a0: 1 + al, a1: -2 * Math.cos(w), a2: 1 - al };
  });
  function bandResp(k, f) {                       // k. süzgecin f frekansındaki karmaşık tepkisi [re, im]
    const w = 2 * Math.PI * f / FS, c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w), q = bp[k];
    const nr = q.b0 * (1 - c2), ni = q.b0 * s2;
    const dr = q.a0 + q.a1 * c1 + q.a2 * c2, di = -q.a1 * s1 - q.a2 * s2, d = dr * dr + di * di;
    return [(nr * dr + ni * di) / d, (ni * dr - nr * di) / d];
  }
  function respDb(f, vals) {
    let re = 0, im = 0, r0 = 0, i0 = 0;
    for (let k = 0; k < bp.length; k++) {
      const h = bandResp(k, f), g = Math.pow(10, vals[k] / 20);
      re += g * h[0]; im += g * h[1]; r0 += h[0]; i0 += h[1];
    }
    return 20 * Math.log10(Math.max(1e-6, Math.hypot(re, im) / Math.max(1e-6, Math.hypot(r0, i0))));
  }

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
    // eğri: 22 Hz - 22 kHz arası hesaplanan tepki (bant ortaları sürgülerin tam üstünde)
    const step = curvePts[1].x - curvePts[0].x, H = curveRect.height;
    const yOf = db => (1 - (Math.max(-13, Math.min(13, db)) - MIN_DB) / (MAX_DB - MIN_DB)) * H;
    const line = [];
    for (let o = -0.5; o <= 9.3001; o += 0.1) line.push({ x: curvePts[0].x + o * step, y: yOf(respDb(F0 * Math.pow(2, o), values)) });
    curvePts.forEach((p, i) => { p.y = yOf(respDb(F0 * Math.pow(2, i), values)); });      // noktalar eğrinin üstünde
    const linePath = smoothPath(line);
    eqCurve.setAttribute('d', linePath);
    const first = line[0], last = line[line.length - 1];
    eqFill.setAttribute('d', linePath + ' L ' + last.x + ' ' + H + ' L ' + first.x + ' ' + H + ' Z');
    renderHubCurve();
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
    $('hubPreset').textContent = name;
    $('hubPreset').classList.toggle('no-i18n', !presets[name] && name !== 'Özel');
    $('delPresetBtn').style.display = !presets[name] && userPresets.some(u => u.name === name) ? '' : 'none';
  }
  function applyPreset(name, send) {
    const src = allPresets()[name];
    if (!src) return;
    values = [...src];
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
    renderHub();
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

  // ------------------------------------------------------------ ana sayfa kartları
  function renderHubCurve() {
    let d = '';
    for (let i = 0; i <= 100; i++) {
      const db = Math.max(-12, Math.min(12, respDb(F0 * Math.pow(2, -0.5 + i * 0.098), values)));
      d += (i ? ' L ' : 'M ') + (i * 3) + ' ' + (75 - db / 12 * 68).toFixed(1);
    }
    $('hubCurvePath').setAttribute('d', d);
    $('hubCurveFill').setAttribute('d', d + ' L 300 150 L 0 150 Z');
  }
  let pre = { auto: true, manual: 0, value: 0, limit: 12 };
  function renderGain() {
    $('gainVal').textContent = (pre.value > 0 ? '+' : '') + pre.value.toFixed(1);
    $('gainAuto').checked = pre.auto;
    $('gainSub').textContent = !eqEnable.checked ? 'Grafik EQ kapalı: uygulanmıyor' : pre.auto ? 'Otomatik' : 'Elle ayarlı';
    $('gainMinus').disabled = pre.auto || pre.manual <= -pre.limit;
    $('gainPlus').disabled = pre.auto || pre.manual >= 0;
  }
  function stepGain(d) {
    pre.manual = Math.max(-pre.limit, Math.min(0, Math.round((pre.manual + d) * 2) / 2));
    pre.value = pre.manual;
    renderGain();
    put('eq', { preamp_db: pre.manual }).catch(e => note('⚠ ' + e.message));
  }
  $('gainMinus').addEventListener('click', () => stepGain(-0.5));
  $('gainPlus').addEventListener('click', () => stepGain(0.5));
  $('gainAuto').addEventListener('change', e => {
    pre.auto = e.target.checked;
    // elle moda geçerken otomatiğin o anki değeriyle başla: ses seviyesi sıçramasın
    const body = { preamp_auto: pre.auto };
    if (!pre.auto) { pre.manual = Math.max(-pre.limit, Math.min(0, Math.round(pre.value * 2) / 2)); body.preamp_db = pre.manual; }
    renderGain();
    put('eq', body).catch(err => note('⚠ ' + err.message));
  });
  const hubEqEnable = $('hubEqEnable');
  hubEqEnable.addEventListener('change', () => { eqEnable.checked = hubEqEnable.checked; eqEnable.dispatchEvent(new Event('change')); });
  hubEqEnable.closest('.switch').addEventListener('click', e => e.stopPropagation());     // anahtar: karta girme
  __VIEW.querySelectorAll('.hub-link').forEach(c => c.addEventListener('click', () => goToPage(+c.dataset.go)));
  function renderHub(s) {
    hubEqEnable.checked = eqEnable.checked;
    hubEqEnable.disabled = eqEnable.disabled;
    $('hubEq').classList.toggle('off', !eqEnable.checked);
    const dac = s && s.dac;
    if (dac) {
      const f = (dac.filters || []).find(x => x.id === dac.filter);
      $('hubFilter').textContent = f ? f.name : '—';
      $('hubAnalog').textContent = dac.gain == null ? '—' : dac.gain + ' dB';
      $('hubMute').textContent = dac.auto_mute ? 'Açık' : 'Kapalı';
    }
    renderGain();
  }

  // ------------------------------------------------------------ ayarı kaydet / sil
  const presetDlg = $('presetDlg'), presetName = $('presetName');
  function closeDlg() { presetDlg.classList.remove('open'); presetName.blur(); if (window.OSK) OSK.close(); }
  $('savePresetBtn').addEventListener('click', () => {
    presetName.value = presets[activePreset] || activePreset === 'Özel' ? '' : activePreset;
    presetDlg.classList.add('open');
    setTimeout(() => presetName.focus(), 50);
  });
  function savePreset() {
    const name = presetName.value.trim();
    if (!name) return;
    if (presets[name] || name === 'Özel') { note('⚠ ' + T('Bu ad kullanılamaz')); return; }
    closeDlg();
    put('eq', { bands: values.slice(), save_preset: name }).then(renderAll).catch(e => note('⚠ ' + e.message));
  }
  $('presetOk').addEventListener('click', savePreset);
  presetName.addEventListener('keydown', e => { if (e.key === 'Enter') savePreset(); });
  $('presetCancel').addEventListener('click', closeDlg);
  presetDlg.addEventListener('click', e => { if (e.target === presetDlg) closeDlg(); });
  let delArmed = null;
  $('delPresetBtn').addEventListener('click', e => {
    const b = e.currentTarget;
    if (!delArmed) {                                      // iki dokunuş: yanlışlıkla silinmesin
      b.textContent = T('Emin misin?');
      delArmed = setTimeout(() => { delArmed = null; b.textContent = T('Sil'); }, 3000);
      return;
    }
    clearTimeout(delArmed); delArmed = null; b.textContent = T('Sil');
    put('eq', { delete_preset: activePreset }).then(renderAll).catch(err => note('⚠ ' + err.message));
  });

  // ------------------------------------------------------------ durum
  function renderAll(s) {
    const eq = s.eq;
    userPresets = eq.user_presets || [];
    buildPresets();
    pre = { auto: eq.preamp_auto !== false, manual: +eq.preamp_manual || 0, value: +eq.preamp_db || 0, limit: eq.preamp_limit || 12 };
    eqAvailable = eq.available;
    eqEnable.disabled = !eq.available;
    eqEnable.checked = eq.available && eq.enabled;
    eqCard.classList.toggle('disabled', !eqEnable.checked);
    if (!sendTimer && dragIndex === null) {          // kullanıcı sürüklerken üzerine yazma
      values = eq.bands.map(v => Math.round(v));
      markPreset(eq.preset);
      renderEQ();
    }
    else markPreset(activePreset);
    if (!eq.available) note('Ekolayzır eklentisi kurulu değil');
    renderDac(s.dac);
    renderHub(s);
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
  PageSwipe(__VIEW, { next: () => goToPage(curPage + 1), prev: () => goToPage(curPage - 1), ignore: '.eq-bands, .presets-row',
                     enabled: () => !presetDlg.classList.contains('open') });   // EQ sürgüleri kendi sürüklenir
  new MutationObserver(() => { if (__VIEW.classList.contains('active')) goToPage(0); })     // her girişte ana sayfa
    .observe(__VIEW, { attributes: true, attributeFilter: ['class'] });

  $('backBtn').addEventListener('click', () => showView('settingsmenu'));
  $('homeBtn').addEventListener('click', () => showView('home'));
