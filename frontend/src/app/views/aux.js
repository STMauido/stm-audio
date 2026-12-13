  // AUX girişi sayfası (ana ekrandaki AUX 1 / AUX 2 kutucukları). Ses kartı (TLV320AIC3104 ADC) takılınca
  // girişin sesi buraya gelecek: şimdilik sayfa, ayarlar (kazanç / AGC / denge — settings "aux") ve
  // seviye göstergeleri hazır; "Demo" göstergeleri sahte bir sinyalle oynatır. Ad / ikon: home.js (AuxDlg).
  // İki görünüm (settings aux.layout): "play" = çalıyor ekranı gibi (ikon + ışıklı seviye çubukları, ayarlar alttan açılan
  // panelde), "amp" = hi-fi amfi ön paneli (iki analog VU ibresi, döner düğmeler, AGC tuşu). Üst çubuktaki düğmeyle değişir.
  const METER_MIN = -60;                            // seviye çubuğu alt sınırı (dBFS)
  const SCALE = [-60, -40, -30, -20, -10, -6, -3, 0];
  const VU_REF = -18;                               // 0 VU = −18 dBFS
  const ICONS = { aux: 'aux_cable.svg', tv: 'aux_tv.svg', pc: 'aux_pc.svg', mobile: 'aux_mobile.svg' };
  const iconSvg = {};
  let cfg = { names: ['', ''], icons: ['aux', 'aux'], gain: [0, 0], agc: [false, false], balance: [0, 0], layout: 'play' };
  let input = 1, status = { present: false, signal: [false, false] }, demo = false;
  const screen = $('screen');

  function name(n) { return (cfg.names[n - 1] || '').trim() || 'AUX ' + n; }
  function icon(n) { return ICONS[cfg.icons && cfg.icons[n - 1]] ? cfg.icons[n - 1] : 'aux'; }
  function num(v, d) { return (v > 0 ? '+' : '') + v.toFixed(d).replace('.', ','); }
  function balText(b) { return b === 0 ? T('Orta') : (b < 0 ? 'L ' : 'R ') + Math.abs(b * 10) + '%'; }
  const NS = 'http://www.w3.org/2000/svg';
  function sv(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    Object.keys(attrs).forEach(k => e.setAttribute(k, attrs[k]));
    if (parent) parent.appendChild(e);
    return e;
  }

  Object.keys(ICONS).forEach(k => fetch('/icons/home/' + ICONS[k]).then(r => r.ok ? r.text() : '')
    .then(t => { iconSvg[k] = t.replace(/^﻿?<\?xml[^>]*>\s*/, ''); render(); }).catch(() => {}));

  // ---------------------------------------------------------------- analog VU (amfi görünümü)
  // ibre ekseni yüzün altında (görünmez); ölçek gerçek VU aralığında: −20 … +3, gerilimle doğrusal
  const VW = 502, PX = 251, PY = 330, RS = 246, A_MAX = 46;
  function vuPos(vu) { return (Math.pow(10, vu / 20) - 0.1) / (Math.pow(10, 3 / 20) - 0.1); }
  function vuAng(p) { return -A_MAX + 2 * A_MAX * p; }
  function polar(r, a) { const t = a * Math.PI / 180; return [PX + r * Math.sin(t), PY - r * Math.cos(t)]; }
  function arc(r, a0, a1) {
    const p0 = polar(r, a0), p1 = polar(r, a1);
    return 'M' + p0[0].toFixed(1) + ' ' + p0[1].toFixed(1) + ' A' + r + ' ' + r + ' 0 0 1 ' + p1[0].toFixed(1) + ' ' + p1[1].toFixed(1);
  }
  const vus = Array.from(__VIEW.querySelectorAll('.vu')).map((box, k) => {
    const s = box.querySelector('svg'), id = 'auxvu' + k;
    const defs = sv('defs', {}, s);
    const g1 = sv('radialGradient', { id: id + 'f', cx: '50%', cy: '118%', r: '120%' }, defs);
    [['0', '#fff4d2'], ['.42', '#ffdc8e'], ['.7', '#e7a849'], ['1', '#6c4111']].forEach(([o, c]) => sv('stop', { offset: o, 'stop-color': c }, g1));
    const g2 = sv('linearGradient', { id: id + 'h', x1: '0', y1: '0', x2: '0', y2: '1' }, defs);
    [['0', '#2a2522', '1'], ['1', '#0d0b0a', '1']].forEach(([o, c, a]) => sv('stop', { offset: o, 'stop-color': c, 'stop-opacity': a }, g2));
    const g3 = sv('linearGradient', { id: id + 'g', x1: '0', y1: '0', x2: '1', y2: '1' }, defs);
    [['0', '#fff', '.28'], ['.45', '#fff', '0']].forEach(([o, c, a]) => sv('stop', { offset: o, 'stop-color': c, 'stop-opacity': a }, g3));
    sv('rect', { x: 0, y: 0, width: VW, height: 254, fill: 'url(#' + id + 'f)' }, s);
    const ink = '#2b1b08';
    // ana ölçek ve kırmızı bölge
    sv('path', { d: arc(RS, -A_MAX, A_MAX), fill: 'none', stroke: ink, 'stroke-width': 2 }, s);
    sv('path', { d: arc(RS + 5, vuAng(vuPos(0)), A_MAX), fill: 'none', stroke: '#c22a17', 'stroke-width': 9 }, s);
    // ara çizgiler
    for (let vu = -20; vu <= 3; vu += 0.5) {
      const a = vuAng(vuPos(vu)), p0 = polar(RS, a), p1 = polar(RS + 6, a);
      if (vu < -10 && vu % 2 !== 0) continue;
      sv('line', { x1: p0[0], y1: p0[1], x2: p1[0], y2: p1[1], stroke: vu > 0 ? '#c22a17' : ink, 'stroke-width': 1.2 }, s);
    }
    [-20, -10, -7, -5, -3, -2, -1, 0, 1, 2, 3].forEach(vu => {
      const a = vuAng(vuPos(vu)), p0 = polar(RS, a), p1 = polar(RS + 15, a), pt = polar(RS + 30, a);
      const red = vu > 0;
      sv('line', { x1: p0[0], y1: p0[1], x2: p1[0], y2: p1[1], stroke: red ? '#c22a17' : ink, 'stroke-width': vu === 0 ? 3 : 2.2 }, s);
      const t = sv('text', { x: pt[0], y: pt[1] + 6, 'text-anchor': 'middle', fill: red ? '#b3200f' : ink,
        'font-family': 'Space Grotesk, sans-serif', 'font-size': 19, 'font-weight': 600 }, s);
      t.textContent = vu > 0 ? '+' + vu : vu === 0 ? '0' : '−' + Math.abs(vu);
    });
    // iç ölçek: yüzde
    sv('path', { d: arc(RS - 34, -A_MAX, A_MAX), fill: 'none', stroke: ink, 'stroke-width': 1, opacity: .6 }, s);
    [0, 20, 40, 60, 80, 100].forEach(pc => {
      const a = vuAng(pc / 100 * vuPos(0)), p0 = polar(RS - 34, a), p1 = polar(RS - 42, a), pt = polar(RS - 56, a);
      sv('line', { x1: p0[0], y1: p0[1], x2: p1[0], y2: p1[1], stroke: ink, 'stroke-width': 1.2, opacity: .6 }, s);
      const t = sv('text', { x: pt[0], y: pt[1] + 4, 'text-anchor': 'middle', fill: ink, opacity: .55, 'font-family': 'IBM Plex Mono, monospace', 'font-size': 11 }, s);
      t.textContent = pc;
    });
    const vuT = sv('text', { x: PX, y: 198, 'text-anchor': 'middle', fill: ink, opacity: .78, 'font-family': 'Space Grotesk, sans-serif',
      'font-size': 34, 'font-weight': 700, 'letter-spacing': 2 }, s);
    vuT.textContent = 'VU';
    const ch = sv('text', { x: 34, y: 196, fill: ink, opacity: .6, 'font-family': 'IBM Plex Mono, monospace', 'font-size': 16, 'font-weight': 600 }, s);
    ch.textContent = k ? 'R' : 'L';
    // ibre + alt kapak + cam yansıması
    const needle = sv('g', { class: 'needle' }, s);
    sv('line', { x1: PX, y1: PY, x2: PX, y2: PY - RS - 10, stroke: '#140c04', 'stroke-width': 2.6, 'stroke-linecap': 'round' }, needle);
    sv('path', { d: 'M0 214 Q' + PX + ' 196 ' + VW + ' 214 L' + VW + ' 254 L0 254 Z', fill: 'url(#' + id + 'h)' }, s);
    sv('circle', { cx: PX, cy: 238, r: 7, fill: '#3a332c' }, s);
    sv('path', { d: 'M0 0 H' + (VW * .62) + ' L0 ' + 150 + ' Z', fill: 'url(#' + id + 'g)' }, s);
    return { needle, pk: box.querySelector('.pk'), cur: -A_MAX - 2, target: -A_MAX - 2, pkUntil: 0 };
  });
  let needleRaf = null, needleT = 0;
  function needleFrame(now) {
    needleRaf = null;
    const dt = Math.min(80, now - (needleT || now)); needleT = now;
    const k = 1 - Math.exp(-dt / 75);                 // VU ibresi: ~300 ms'de oturur
    let moving = false;
    vus.forEach(v => {
      v.cur += (v.target - v.cur) * k;
      if (Math.abs(v.target - v.cur) > 0.05) moving = true;
      v.needle.setAttribute('transform', 'rotate(' + v.cur.toFixed(2) + ' ' + PX + ' ' + PY + ')');
      v.pk.classList.toggle('on', now < v.pkUntil);
    });
    if (moving || vus.some(v => now < v.pkUntil + 50)) needleRaf = requestAnimationFrame(needleFrame);
    else needleT = 0;
  }
  function kickNeedles() { if (!needleRaf) needleRaf = requestAnimationFrame(needleFrame); }

  // ---------------------------------------------------------------- döner düğmeler (amfi görünümü)
  // parmakla düğmenin çevresinde döndürülür; çift dokunuş varsayılana döndürür
  function makeKnob(el, onChange) {
    const s = el.querySelector('svg'), min = +el.dataset.min, max = +el.dataset.max, step = +el.dataset.step, def = +el.dataset.def;
    const C = 75, A0 = -135, A1 = 135, N = 21;
    const defs = sv('defs', {}, s);
    const gb = sv('radialGradient', { id: el.id + 'b', cx: '50%', cy: '35%', r: '70%' }, defs);
    [['0', '#55555d'], ['1', '#16161a']].forEach(([o, c]) => sv('stop', { offset: o, 'stop-color': c }, gb));
    const gc = sv('linearGradient', { id: el.id + 'c', x1: '0', y1: '0', x2: '0', y2: '1' }, defs);
    [['0', '#3d3d44'], ['1', '#1d1d21']].forEach(([o, c]) => sv('stop', { offset: o, 'stop-color': c }, gc));
    const dots = [];
    for (let i = 0; i < N; i++) {
      const a = (A0 + (A1 - A0) * i / (N - 1)) * Math.PI / 180, big = i % 5 === 0;
      dots.push(sv('circle', { cx: C + 68 * Math.sin(a), cy: C - 68 * Math.cos(a), r: big ? 3 : 2, fill: '#3b3b42' }, s));
    }
    sv('circle', { cx: C, cy: C, r: 54, fill: '#000', opacity: .45 }, s);
    sv('circle', { cx: C, cy: C, r: 51, fill: 'url(#' + el.id + 'b)' }, s);
    sv('circle', { cx: C, cy: C, r: 49, fill: 'none', stroke: 'rgba(255,255,255,.10)', 'stroke-width': 4, 'stroke-dasharray': '2 3' }, s);
    sv('circle', { cx: C, cy: C, r: 39, fill: 'url(#' + el.id + 'c)', stroke: 'rgba(255,255,255,.12)', 'stroke-width': 1 }, s);
    const rot = sv('g', {}, s);
    sv('line', { x1: C, y1: C - 47, x2: C, y2: C - 30, stroke: '#FFB547', 'stroke-width': 4.5, 'stroke-linecap': 'round' }, rot);
    let val = def;
    const ang = v => A0 + (A1 - A0) * (v - min) / (max - min);
    function draw(v) {
      val = v;
      rot.setAttribute('transform', 'rotate(' + ang(v).toFixed(1) + ' ' + C + ' ' + C + ')');
      const pv = (v - min) / (max - min), pd = (def - min) / (max - min);
      dots.forEach((d, i) => {
        const p = i / (N - 1), on = (p >= Math.min(pv, pd) - 1e-6 && p <= Math.max(pv, pd) + 1e-6);
        d.setAttribute('fill', on && !el.classList.contains('off') ? '#FFB547' : '#3b3b42');
      });
    }
    let drag = null, lastTap = 0;
    const angleAt = e => { const r = s.getBoundingClientRect(); return Math.atan2(e.clientX - (r.left + r.width / 2), -(e.clientY - (r.top + r.height / 2))) * 180 / Math.PI; };
    s.addEventListener('pointerdown', e => {
      if (el.classList.contains('off')) return;
      e.preventDefault();
      try { s.setPointerCapture(e.pointerId); } catch (err) { /* yok */ }
      drag = { id: e.pointerId, a: angleAt(e), v: val, raw: val, moved: false };
    });
    s.addEventListener('pointermove', e => {
      if (!drag || e.pointerId !== drag.id) return;
      let a = angleAt(e), d = a - drag.a;
      if (d > 180) d -= 360; if (d < -180) d += 360;
      drag.a = a;
      if (Math.abs(d) > 0.5) drag.moved = true;
      drag.raw = Math.max(min, Math.min(max, drag.raw + d / (A1 - A0) * (max - min)));
      const v = Math.round(drag.raw / step) * step;
      if (v !== val) { draw(v); onChange(v); }
    });
    const end = e => {
      if (!drag || e.pointerId !== drag.id) return;
      const moved = drag.moved; drag = null;
      if (moved) return;
      const now = performance.now();
      if (now - lastTap < 350) { draw(def); onChange(def); lastTap = 0; } else lastTap = now;
    };
    s.addEventListener('pointerup', end);
    s.addEventListener('pointercancel', end);
    return { set(v) { if (!drag) draw(v); }, get dragging() { return !!drag; } };
  }
  const kGain = makeKnob($('kGain'), v => patch('gain', v));
  const kBal = makeKnob($('kBal'), v => patch('balance', v));

  // ---------------------------------------------------------------- çizim
  $('scale').innerHTML = SCALE.map(db => '<span style="left:' + ((db - METER_MIN) / -METER_MIN * 100) + '%">' +
    (db === 0 ? '0' : '−' + Math.abs(db)) + '</span>').join('');

  function render() {
    const i = input - 1, nm = name(input);
    screen.dataset.layout = cfg.layout === 'amp' ? 'amp' : 'play';
    __VIEW.querySelectorAll('#lookSeg button').forEach(b => b.classList.toggle('active', b.dataset.look === screen.dataset.layout));
    $('devName').textContent = nm;
    $('ampName').textContent = nm;
    const kind = T('AUX {n} · Hat girişi', { n: input });
    $('devKind').textContent = kind;
    $('ampKind').textContent = kind;
    $('devNum').textContent = input;
    const badge = $('devBadge'), ic = icon(input);
    if (iconSvg[ic] && badge.dataset.icon !== ic) {
      badge.innerHTML = iconSvg[ic];
      badge.dataset.icon = ic;
    }
    __VIEW.querySelectorAll('#inputSeg button').forEach(b => {
      const n = +b.dataset.n;
      b.classList.toggle('active', n === input);
      b.querySelector('.nm').textContent = name(n);
    });
    const g = +(cfg.gain[i] || 0), bal = +(cfg.balance[i] || 0), agc = !!cfg.agc[i];
    $('gain').value = g; $('gain').disabled = agc;
    $('gainVal').textContent = agc ? T('Otomatik') : num(g, 1) + ' dB';
    $('agc').checked = agc;
    $('balance').value = bal;
    $('balVal').textContent = balText(bal);
    $('setVal').textContent = (agc ? 'AGC' : num(g, 1) + ' dB') + (bal ? ' · ' + balText(bal) : '');
    $('kGain').classList.toggle('off', agc);
    kGain.set(g); kBal.set(bal);
    $('kGain').querySelector('.kv').textContent = agc ? T('Otomatik') : num(g, 1) + ' dB';
    $('kBal').querySelector('.kv').textContent = balText(bal);
    $('pAgc').classList.toggle('on', agc);
    renderStatus();
  }
  function renderStatus() {
    const pill = $('sigPill'), sig = demo || (status.present && status.signal[input - 1]), wait = !status.present && !demo;
    pill.classList.toggle('on', !!sig);
    pill.classList.toggle('wait', wait);
    $('sigText').textContent = demo ? T('Demo sinyali') : !status.present ? T('Ses kartı bekleniyor') : sig ? T('Sinyal var') : T('Sinyal yok');
    $('ampLed').className = 'led' + (sig ? ' on' : wait ? ' wait' : '');
    $('demoBtn').classList.toggle('on', demo);
  }

  // ---------------------------------------------------------------- seviye göstergeleri
  const bars = Array.from(__VIEW.querySelectorAll('.lv')).map(m => ({
    fill: m.querySelector('.fill'), peak: m.querySelector('.peak'), db: m.querySelector('.db'), hold: METER_MIN, holdT: 0,
  }));
  const halo = $('halo');
  let clipUntil = 0;
  function pos(db) { return Math.max(0, Math.min(1, (db - METER_MIN) / -METER_MIN)); }
  function setLevels(l, r, now) {
    const amp = screen.dataset.layout === 'amp';
    [l, r].forEach((db, k) => {
      const m = bars[k], p = pos(db);
      if (!amp) {
        m.fill.style.clipPath = 'inset(0 ' + ((1 - p) * 100).toFixed(2) + '% 0 0)';
        if (db >= m.hold || now - m.holdT > 1500) { m.hold = db; m.holdT = now; }
        const hp = pos(m.hold);
        m.peak.style.left = 'calc(' + (hp * 100).toFixed(2) + '% - 3px)';
        m.peak.style.opacity = hp > 0 ? '1' : '0';
        m.db.textContent = db <= METER_MIN ? '−∞ dB' : (db >= 0 ? '0,0' : '−' + Math.abs(db).toFixed(1).replace('.', ',')) + ' dB';
      }
      const vu = Math.max(-40, Math.min(5, db - VU_REF));
      vus[k].target = Math.max(-A_MAX - 2, Math.min(A_MAX + 3, vuAng(vuPos(vu))));
      if (db > -3) vus[k].pkUntil = now + 900;
      if (db > -0.5) clipUntil = now + 1200;
    });
    $('clipLed').classList.toggle('on', now < clipUntil);
    if (!amp) {
      const p = Math.max(pos(l), pos(r)), q = Math.max(0, (p - 0.45) / 0.55);
      halo.style.transform = 'scale(' + (0.85 + q * 0.3).toFixed(3) + ')';
      halo.style.opacity = (0.22 + q * 0.75).toFixed(3);
    }
    if (amp) kickNeedles();
  }

  // demo: müziğe benzer dalgalanan sahte seviye (kazanç ve denge ayarı da uygulanır)
  let raf = null, env = -30, target = -18, nextBeat = 0;
  function frame(now) {
    raf = null;
    if (!demo || !__VIEW.classList.contains('active')) return;
    if (now > nextBeat) { target = -24 + Math.random() * 20; nextBeat = now + 180 + Math.random() * 260; }
    env += (target - env) * 0.18;
    const i = input - 1, gain = cfg.agc[i] ? 0 : +(cfg.gain[i] || 0), bal = +(cfg.balance[i] || 0) / 10;
    const base = env + gain + (Math.random() - 0.5) * 3;
    const l = base + (bal > 0 ? 20 * Math.log10(1 - bal + 1e-3) : 0) + (Math.random() - 0.5) * 2;
    const r = base + (bal < 0 ? 20 * Math.log10(1 + bal + 1e-3) : 0) + (Math.random() - 0.5) * 2;
    setLevels(Math.min(0, l), Math.min(0, r), now);
    raf = requestAnimationFrame(frame);
  }
  function setDemo(on) {
    demo = on;
    renderStatus();
    if (on && !raf) raf = requestAnimationFrame(frame);
    if (!on) setLevels(-120, -120, performance.now());
  }
  $('demoBtn').addEventListener('click', () => setDemo(!demo));
  if (!/[?&]dev=1\b/.test(location.search)) $('demoBtn').style.display = 'none';     // demo yalnız geliştirmede (?dev=1)

  // ---------------------------------------------------------------- ayarlar
  let saveTimer = null, pending = {};
  function save(extra) {
    Object.assign(pending, extra || { gain: cfg.gain, agc: cfg.agc, balance: cfg.balance });
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      const body = pending; pending = {};
      fetch('/api/settings/aux', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body) }).catch(() => {});
    }, 300);
  }
  function patch(key, val) {
    const arr = [0, 1].map(k => (cfg[key] || [])[k]);
    arr[input - 1] = val;
    cfg[key] = arr;
    render(); save();
  }
  $('gain').addEventListener('input', e => patch('gain', +e.target.value));
  $('agc').addEventListener('change', e => patch('agc', e.target.checked));
  $('balance').addEventListener('input', e => patch('balance', +e.target.value));
  $('balance').addEventListener('dblclick', () => patch('balance', 0));
  $('pAgc').querySelector('button').addEventListener('click', () => patch('agc', !cfg.agc[input - 1]));

  function setCfg(v) {
    if (!v) return;
    cfg = Object.assign({}, cfg, v);
    ['gain', 'agc', 'balance'].forEach(k => { if (!Array.isArray(cfg[k])) cfg[k] = [cfg[k], cfg[k]]; });
    render();
  }
  fetch('/api/settings/aux').then(r => r.json()).then(setCfg).catch(() => {});
  Live.on('settings', s => { if (s.section === 'aux' && !kGain.dragging && !kBal.dragging) setCfg(s.values); });
  function loadStatus() {
    fetch('/api/aux/status').then(r => r.json()).then(s => { status = s; renderStatus(); }).catch(() => {});
  }

  // ---------------------------------------------------------------- ayar paneli (çalıyor görünümü)
  function sheet(on) { screen.classList.toggle('sheet-open', on); }
  $('setBtn').addEventListener('click', () => sheet(true));
  $('sheetBg').addEventListener('click', () => sheet(false));
  $('sheetDone').addEventListener('click', () => sheet(false));

  // ---------------------------------------------------------------- gezinme
  __VIEW.querySelector('#inputSeg').addEventListener('click', e => {
    const b = e.target.closest('button[data-n]');
    if (b) { input = +b.dataset.n; render(); }
  });
  __VIEW.querySelector('#lookSeg').addEventListener('click', e => {
    const b = e.target.closest('button[data-look]');
    if (!b || b.dataset.look === cfg.layout) return;
    cfg.layout = b.dataset.look;
    sheet(false); render(); save({ layout: cfg.layout });
    if (cfg.layout === 'amp') kickNeedles();
  });
  const edit = () => { if (window.AuxDlg) AuxDlg.open(input); };
  const eq = () => showView('audiosettings');
  const viz = () => { if (window.Viz) Viz.show(); };
  $('editBtn').addEventListener('click', edit);
  $('ampEdit').addEventListener('click', edit);
  $('eqBtn').addEventListener('click', eq);
  $('ampEq').addEventListener('click', eq);
  $('vizBtn').addEventListener('click', viz);
  $('ampViz').addEventListener('click', viz);
  $('homeBtn').addEventListener('click', () => { sheet(false); showView('home'); });
  window.__viewShowCallbacks.aux = () => { loadStatus(); if (demo && !raf) raf = requestAnimationFrame(frame); kickNeedles(); };

  window.AuxPage = { open(n) { input = n === 2 ? 2 : 1; sheet(false); render(); loadStatus(); showView('aux'); } };
  render();
  setLevels(-120, -120, performance.now());
