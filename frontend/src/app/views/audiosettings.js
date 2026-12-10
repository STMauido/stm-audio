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
  // ---- kendi eklentimizin (mh_eq) süzgeçleri: RBJ ikinci derece; [tür, f, kazanç, Q] -> dB
  let engineMh = false;
  function biquadDb(type, f0, gain, Q, f) {
    if (!type || type === 'off' || Math.abs(gain) < 0.01) return 0;
    const A = Math.pow(10, gain / 40), w0 = 2 * Math.PI * Math.min(f0, FS * 0.45) / FS, cs = Math.cos(w0), al = Math.sin(w0) / (2 * Math.max(Q, 0.05));
    let b, a;
    if (type === 'peak') { b = [1 + al * A, -2 * cs, 1 - al * A]; a = [1 + al / A, -2 * cs, 1 - al / A]; }
    else {
      const sq = 2 * Math.sqrt(A) * al;
      if (type === 'lowshelf') {
        b = [A * ((A + 1) - (A - 1) * cs + sq), 2 * A * ((A - 1) - (A + 1) * cs), A * ((A + 1) - (A - 1) * cs - sq)];
        a = [(A + 1) + (A - 1) * cs + sq, -2 * ((A - 1) + (A + 1) * cs), (A + 1) + (A - 1) * cs - sq];
      } else {
        b = [A * ((A + 1) + (A - 1) * cs + sq), -2 * A * ((A - 1) + (A + 1) * cs), A * ((A + 1) + (A - 1) * cs - sq)];
        a = [(A + 1) - (A - 1) * cs + sq, 2 * ((A - 1) - (A + 1) * cs), (A + 1) - (A - 1) * cs - sq];
      }
    }
    const w = 2 * Math.PI * f / FS, c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
    const num = Math.pow(b[0] + b[1] * c1 + b[2] * c2, 2) + Math.pow(b[1] * s1 + b[2] * s2, 2);
    const den = Math.pow(a[0] + a[1] * c1 + a[2] * c2, 2) + Math.pow(a[1] * s1 + a[2] * s2, 2);
    return 10 * Math.log10(Math.max(1e-12, num / den));
  }
  function respDb(f, vals) {
    if (engineMh) { let d = 0; for (let k = 0; k < vals.length; k++) d += biquadDb('peak', F0 * Math.pow(2, k), vals[k], 1.41, f); return d; }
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
    $('gainSub').textContent = !eqEnable.checked && !(peq.available && peq.enabled) ? 'EQ kapalı: uygulanmıyor' : pre.auto ? 'Otomatik' : 'Elle ayarlı';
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

  // ------------------------------------------------------------ Parametrik EQ (kendi eklentimiz; /api/audio/peq)
  const PEQ_COL = ['#4F8BFF', '#3FC5B0', '#7BC96F', '#D9B44A', '#F2A65A', '#E8705D', '#E85D9C', '#A77BF3', '#6FA8FF', '#9AA3B2'];
  const TYPE_SHORT = { peak: 'Tepe', lowshelf: 'Alçak raf', highshelf: 'Yüksek raf', off: 'Kapalı' };
  const peqCard = $('peqCard'), peqTabs = $('peqTabs'), peqSvg = $('peqSvg'), peqGraph = $('peqGraph'), peqEnable = $('peqEnable'), hubPeqEnable = $('hubPeqEnable');
  let peq = { available: false, enabled: false, bands: [] }, peqSel = 0, peqDrag = false, peqSendT = null, peqPending = false;
  const PR = 13, FMIN = 20, FMAX = 20000;           // grafik: ±13 dB, 20 Hz - 20 kHz
  function fmtF(f) { return f >= 10000 ? (f / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : f >= 1000 ? (f / 1000).toFixed(2).replace(/\.?0+$/, '') + 'k' : (f >= 100 ? Math.round(f) : +f.toFixed(1)) + ''; }
  function peqDb(f, only) {
    let d = 0;
    peq.bands.forEach((b, i) => { if (only == null || only === i) d += biquadDb(b.type, b.f, b.gain, b.q, f); });
    return d;
  }
  function peqGeom() {
    const r = peqGraph.getBoundingClientRect(), L = 46, T = 10, R = 12, B = 26;
    return { W: r.width, H: r.height, L, T, PW: r.width - L - R, PH: r.height - T - B, left: r.left, top: r.top };
  }
  function renderPeqGraph() {
    const g = peqGeom();
    if (!g.W) return;
    const X = f => g.L + Math.log(f / FMIN) / Math.log(FMAX / FMIN) * g.PW;
    const Y = db => g.T + (1 - (Math.max(-PR, Math.min(PR, db)) + PR) / (2 * PR)) * g.PH;
    let h = '';
    [-12, -6, 0, 6, 12].forEach(db => {
      h += '<line x1="' + g.L + '" x2="' + (g.L + g.PW) + '" y1="' + Y(db) + '" y2="' + Y(db) + '" stroke="rgba(255,255,255,' + (db ? .07 : .2) + ')"/>' +
        '<text x="' + (g.L - 8) + '" y="' + (Y(db) + 5) + '" text-anchor="end" fill="#8C8C93" font-size="13" font-family="IBM Plex Mono">' + (db > 0 ? '+' : '') + db + '</text>';
    });
    [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000].forEach(f => {
      h += '<line x1="' + X(f) + '" x2="' + X(f) + '" y1="' + g.T + '" y2="' + (g.T + g.PH) + '" stroke="rgba(255,255,255,.05)"/>' +
        '<text x="' + X(f) + '" y="' + (g.H - 7) + '" text-anchor="middle" fill="#8C8C93" font-size="13" font-family="IBM Plex Mono">' + fmtF(f) + '</text>';
    });
    const N = 160, fs = [];
    for (let i = 0; i <= N; i++) fs.push(FMIN * Math.pow(FMAX / FMIN, i / N));
    const path = fn => fs.map((f, i) => (i ? 'L' : 'M') + X(f).toFixed(1) + ' ' + Y(fn(f)).toFixed(1)).join(' ');
    peq.bands.forEach((b, i) => {
      if (b.type === 'off' || Math.abs(b.gain) < 0.01) return;
      h += '<path d="' + path(f => peqDb(f, i)) + '" fill="none" stroke="' + PEQ_COL[i] + '" stroke-width="' + (i === peqSel ? 2 : 1.2) + '" opacity="' + (i === peqSel ? .95 : .55) + '"/>';
    });
    h += '<path d="' + path(f => peqDb(f)) + '" fill="none" stroke="#F5F4F1" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>';
    peq.bands.forEach((b, i) => {
      const sel = i === peqSel;
      h += '<circle cx="' + X(b.f) + '" cy="' + Y(b.type === 'off' ? 0 : b.gain) + '" r="' + (sel ? 11 : 7) + '" fill="' + (b.type === 'off' ? '#131316' : PEQ_COL[i]) + '" stroke="' + (sel ? '#fff' : PEQ_COL[i]) + '" stroke-width="' + (sel ? 3 : 2) + '"/>';
    });
    peqSvg.setAttribute('viewBox', '0 0 ' + g.W + ' ' + g.H);
    peqSvg.innerHTML = h;
  }
  function renderPeqHub() {
    let d = '';
    for (let i = 0; i <= 100; i++) {
      const db = Math.max(-12, Math.min(12, peqDb(FMIN * Math.pow(FMAX / FMIN, i / 100))));
      d += (i ? ' L ' : 'M ') + (i * 3) + ' ' + (75 - db / 12 * 68).toFixed(1);
    }
    $('hubPeqPath').setAttribute('d', d);
    $('hubPeqFill').setAttribute('d', d + ' L 300 150 L 0 150 Z');
    const used = peq.bands.filter(b => b.type !== 'off' && Math.abs(b.gain) >= 0.01).length;
    $('hubPeqName').textContent = !peq.available ? T('Kurulum bekliyor') : used ? T('{n} bant etkin', { n: used }) : T('Düz');
    $('hubPeq').classList.toggle('off', !peq.available || !peq.enabled);
    hubPeqEnable.checked = peqEnable.checked = peq.available && peq.enabled;
    hubPeqEnable.disabled = peqEnable.disabled = !peq.available;
    peqCard.classList.toggle('disabled', !peq.available || !peq.enabled);
  }
  function renderPeq() {
    if (peq.bands.length && peqTabs.children.length !== peq.bands.length) {
      peqTabs.innerHTML = peq.bands.map((b, i) => '<button class="peq-tab" data-i="' + i + '" style="--c:' + PEQ_COL[i] + '"><span class="pf no-i18n"><i></i><b></b></span><span class="pt"></span></button>').join('');
    }
    peq.bands.forEach((b, i) => {
      const t = peqTabs.children[i];
      t.classList.toggle('active', i === peqSel);
      t.classList.toggle('flat', b.type === 'off' || Math.abs(b.gain) < 0.01);
      t.querySelector('b').textContent = fmtF(b.f);
      const pt = t.querySelector('.pt'), txt = TYPE_SHORT[b.type] || '';
      if (pt.dataset.k !== txt) { pt.dataset.k = txt; pt.textContent = txt; }
    });
    const b = peq.bands[peqSel];
    if (b) {
      $('peqF').textContent = fmtF(b.f) + ' Hz';
      $('peqG').textContent = (b.gain > 0 ? '+' : '') + b.gain.toFixed(1) + ' dB';
      $('peqQ').textContent = b.q.toFixed(2);
      __VIEW.querySelectorAll('#peqTypes .t-btn').forEach(x => x.classList.toggle('active', x.dataset.type === b.type));
    }
    renderPeqGraph();
    renderPeqHub();
  }
  function sendPeq() {                                 // sürüklerken anında duyulsun ama saniyede en çok ~8 istek
    peqPending = true;
    if (peqSendT) return;
    peqSendT = setTimeout(() => {
      peqSendT = null; peqPending = false;
      put('peq', { bands: peq.bands }).then(st => { if (!peqPending && !peqDrag) { renderGainFrom(st); } }).catch(e => note('⚠ ' + e.message));
      if (peqPending) sendPeq();
    }, 120);
  }
  function setBand(patch) {
    const b = peq.bands[peqSel];
    if (!b) return;
    Object.assign(b, patch);
    b.f = Math.max(20, Math.min(20000, b.f));
    b.gain = Math.max(-12, Math.min(12, Math.round(b.gain * 4) / 4));
    b.q = Math.max(0.1, Math.min(20, +b.q.toFixed(2)));
    renderPeq();
    sendPeq();
  }
  function stepBand(k, d) {
    const b = peq.bands[peqSel];
    if (!b) return;
    if (k === 'gain') setBand({ gain: b.gain + d * 0.5 });
    else if (k === 'q') setBand({ q: d > 0 ? b.q * 1.1 + 0.005 : b.q / 1.1 - 0.005 });
    else { const f = b.f * Math.pow(2, d / 24); setBand({ f: +(f >= 1000 ? Math.round(f / 10) * 10 : f >= 100 ? Math.round(f) : f.toFixed(1)) }); }
  }
  peqTabs.addEventListener('click', e => { const t = e.target.closest('.peq-tab'); if (t) { peqSel = +t.dataset.i; renderPeq(); } });
  $('peqTypes').addEventListener('click', e => { const t = e.target.closest('.t-btn'); if (t) setBand({ type: t.dataset.type }); });
  // − / + : dokun = bir adım, basılı tut = hızlı tekrar
  let repT = null;
  __VIEW.querySelectorAll('.peq-step .ps-b').forEach(btn => {
    const k = btn.parentNode.dataset.k, d = +btn.dataset.d;
    const stop = () => { clearTimeout(repT); clearInterval(repT); repT = null; };
    btn.addEventListener('pointerdown', () => { stop(); stepBand(k, d); repT = setTimeout(() => { repT = setInterval(() => stepBand(k, d), 70); }, 450); });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => btn.addEventListener(ev, stop));
  });
  // grafikte nokta sürükle: yatay = frekans, dikey = kazanç (en yakın bant seçilir)
  function graphPoint(e) {
    const g = peqGeom();
    const f = FMIN * Math.pow(FMAX / FMIN, Math.max(0, Math.min(1, (e.clientX - g.left - g.L) / g.PW)));
    const db = (1 - (e.clientY - g.top - g.T) / g.PH) * 2 * PR - PR;
    return { f, db, g };
  }
  peqGraph.addEventListener('pointerdown', e => {
    if (!peq.bands.length) return;
    const g = peqGeom(); let best = -1, bd = 60;
    peq.bands.forEach((b, i) => {
      const x = g.left + g.L + Math.log(b.f / FMIN) / Math.log(FMAX / FMIN) * g.PW;
      const y = g.top + g.T + (1 - ((b.type === 'off' ? 0 : b.gain) + PR) / (2 * PR)) * g.PH;
      const dist = Math.hypot(e.clientX - x, e.clientY - y) - (i === peqSel ? 12 : 0);      // seçili banda öncelik
      if (dist < bd) { bd = dist; best = i; }
    });
    if (best < 0) return;
    peqSel = best; peqDrag = true;
    try { peqGraph.setPointerCapture(e.pointerId); } catch (err) { /* yok say */ }
    renderPeq();
  });
  peqGraph.addEventListener('pointermove', e => {
    if (!peqDrag) return;
    const p = graphPoint(e), b = peq.bands[peqSel];
    const f = p.f >= 1000 ? Math.round(p.f / 10) * 10 : p.f >= 100 ? Math.round(p.f) : +p.f.toFixed(1);
    setBand(b.type === 'off' ? { f } : { f, gain: Math.round(p.db * 2) / 2 });
  });
  ['pointerup', 'pointercancel'].forEach(ev => peqGraph.addEventListener(ev, () => { peqDrag = false; }));
  function togglePeq(on) {
    peq.enabled = on; renderPeqHub();
    put('peq', { enabled: on }).then(renderAll).catch(e => { note('⚠ ' + e.message); load(); });
  }
  peqEnable.addEventListener('change', () => togglePeq(peqEnable.checked));
  hubPeqEnable.addEventListener('change', () => togglePeq(hubPeqEnable.checked));
  hubPeqEnable.closest('.switch').addEventListener('click', e => e.stopPropagation());
  let peqResetArmed = null;
  $('peqReset').addEventListener('click', e => {
    const b = e.currentTarget;
    if (!peqResetArmed) { b.textContent = T('Emin misin?'); peqResetArmed = setTimeout(() => { peqResetArmed = null; b.textContent = T('Sıfırla'); }, 3000); return; }
    clearTimeout(peqResetArmed); peqResetArmed = null; b.textContent = T('Sıfırla');
    put('peq', { reset: true }).then(renderAll).catch(err => note('⚠ ' + err.message));
  });
  function renderGainFrom(st) {                        // yalnız ön kazanç göstergesi (sürükleme sırasında bantların üstüne yazmadan)
    if (!st || !st.eq) return;
    pre.value = +st.eq.preamp_db || 0;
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
    engineMh = s.engine === 'mh';
    if (s.peq && !peqDrag && !peqSendT) { peq = s.peq; renderPeq(); }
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
  window.addEventListener('resize', renderPeqGraph);
  load();

  // ------------------------------------------------------------ bölümler: soldaki listeden seçilir (Genel Ayarlar ile aynı düzen)
  const pager = $('pager');
  const pages = Array.from(pager.querySelectorAll('.page'));
  const NAV_ICON = {
    hub: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    eq: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    peq: '<path d="M2 15c3 0 4-9 7-9s3 12 6 12 3-6 7-6"/>',
    dac: '<rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6" rx="1"/><path d="M9 2v2M15 2v2M9 20v2M15 20v2M2 9h2M2 15h2M20 9h2M20 15h2"/>',
  };
  $('sideNav').innerHTML = pages.map((p, i) => '<button class="sn-btn" data-i="' + i + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    (NAV_ICON[p.dataset.page] || '') + '</svg><span>' + p.dataset.title + '</span></button>').join('');
  const navBtns = Array.from($('sideNav').children);
  $('sideNav').addEventListener('click', e => { const b = e.target.closest('.sn-btn'); if (b) goToPage(+b.dataset.i); });
  let curPage = 0, backTo = 'settingsmenu';     // geri: Ses Yolu'ndan gelindiyse oraya döner
  function goToPage(n) {
    curPage = Math.max(0, Math.min(pages.length - 1, n));
    pages.forEach((p, i) => p.classList.toggle('on', i === curPage));
    navBtns.forEach((b, i) => b.classList.toggle('active', i === curPage));
    $('pageSub').textContent = pages[curPage].dataset.title;
    requestAnimationFrame(() => { renderEQ(); renderPeqGraph(); });         // grafikler görünür genişliğe göre çizilir
  }
  // her girişte genel bakış; başka sayfa window.__audioPage = 'eq' | 'peq' | 'dac' ile doğrudan bir bölümü açtırabilir
  new MutationObserver(() => {
    if (!__VIEW.classList.contains('active')) return;
    const want = window.__audioPage;
    backTo = window.__audioBack || 'settingsmenu';
    window.__audioPage = window.__audioBack = null;
    goToPage(want ? pages.findIndex(p => p.dataset.page === want) : 0);
  })
    .observe(__VIEW, { attributes: true, attributeFilter: ['class'] });

  goToPage(0);
  $('backBtn').addEventListener('click', () => showView(backTo));
  $('homeBtn').addEventListener('click', () => showView('home'));
