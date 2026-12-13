  // FM Radyo sayfası (backend/fm_radio.py, Si4703). İki görünüm (settings fm.layout): "modern" = çalıyor ekranı gibi
  // (logo, RDS adı ve yazısı, sürüklenebilir frekans cetveli, hafıza şeridi), "vintage" = eski hi-fi tuner (arkadan
  // aydınlatmalı cam skala ve kayan ibre, sinyal ibresi, VFD ekran, büyük ayar düğmesi, 1–6 hafıza tuşları).
  // Alıcı yoksa denetimler soluk, üstte "FM alıcı bağlı değil" yazar; geliştirmede (?dev=1) demo istasyonlarla çalışır.
  // Logolar: Web Radyo istasyon listesinden ada göre eşleştirilir (RDS adı ya da hafıza adı).
  const BAND_LO = 87.5, BAND_HI = 108.0, NCH = 205;
  const PTY = ['', 'Haber', 'Güncel', 'Bilgi', 'Spor', 'Eğitim', 'Drama', 'Kültür', 'Bilim', 'Çeşitli', 'Pop Müzik', 'Rock Müzik',
    'Hafif Müzik', 'Hafif Klasik', 'Klasik', 'Diğer Müzik', 'Hava Durumu', 'Ekonomi', 'Çocuk', 'Sosyal', 'Din', 'Canlı Bağlantı',
    'Seyahat', 'Eğlence', 'Caz', 'Country', 'Ulusal Müzik', 'Nostalji', 'Halk Müziği', 'Belgesel', 'Alarm Testi', 'Alarm'];
  const NS = 'http://www.w3.org/2000/svg';
  const screen = $('screen');
  let st = { present: false, on: false, freq: 100.0, rssi: 0, stereo: false, mono: false, busy: null, scan_progress: 0,
             rds: { ps: '', rt: '', pty: 0, pi: null, ct: null, ok: false }, stations: [] };
  let cfg = { presets: [], layout: 'modern', mono: false };
  let logos = [], demo = false, view = null;        // view: ekranda gösterilen frekans (sürüklerken st.freq'ten önce gelir)

  function sv(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    Object.keys(attrs).forEach(k => e.setAttribute(k, attrs[k]));
    if (parent) parent.appendChild(e);
    return e;
  }
  const fstr = f => (+f).toFixed(1);
  const chOf = f => Math.max(0, Math.min(NCH, Math.round((f - BAND_LO) * 10)));
  const fOf = c => Math.round((BAND_LO + c / 10) * 10) / 10;
  const near = (a, b) => Math.abs(a - b) < 0.05;

  // ---------------------------------------------------------------- logolar (Web Radyo listesinden)
  const norm = s => (s || '').toLocaleLowerCase('tr').replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ı/g, 'i').replace(/ö/g, 'o')
    .replace(/ş/g, 's').replace(/ü/g, 'u').replace(/[^a-z0-9]/g, '').replace(/^(radyo|radio)/, '').replace(/(fm|radyo|radio)$/, '');
  function logoFor(name) {
    const n = norm(name);
    if (n.length < 3) return null;
    let best = null;
    logos.forEach(s => {
      if (!s.n) return;
      // ad ("fm", "radyo" atılmış hali) aynı ya da en çok 1 harf fazlası; "power" ≠ "powerturk" / "powerxl"
      if ((s.n.startsWith(n) || n.startsWith(s.n)) && Math.abs(s.n.length - n.length) <= 1) { if (!best || Math.abs(s.n.length - n.length) < Math.abs(best.n.length - n.length)) best = s; }
    });
    return best && best.logo;
  }
  fetch('/api/radio').then(r => r.json()).then(d => {
    logos = (d.stations || []).filter(s => s.logo).map(s => ({ n: norm(s.name), logo: s.logo }));
    renderAll();
  }).catch(() => {});
  function stationName(f) {
    const p = cfg.presets.find(x => near(x.freq, f));
    if (p && p.name) return p.name;
    const s = (st.stations || []).find(x => near(x.freq, f));
    return s && s.name ? s.name : '';
  }
  function logoTile(el, name, f) {
    const url = logoFor(name);
    if (url) {
      if (!el.querySelector('img') || el.querySelector('img').getAttribute('src') !== url) { el.textContent = ''; const im = document.createElement('img'); im.src = url; el.appendChild(im); }
    } else el.textContent = name ? name.slice(0, 2).toUpperCase() : fstr(f);
  }

  // ---------------------------------------------------------------- modern: frekans cetveli
  const ruler = $('ruler'), rsvg = $('rulerSvg');
  function drawRuler() {
    const W = ruler.clientWidth || 1152;
    rsvg.setAttribute('viewBox', '0 0 ' + W + ' 96');
    rsvg.textContent = '';
    for (let c = 0; c <= NCH; c++) {
      const f = fOf(c), x = c / NCH * W, major = near(f % 1, 0) || near(f % 1, 1), half = near(f % 1, 0.5);
      sv('line', { x1: x, x2: x, y1: major ? 30 : half ? 38 : 44, y2: 58, stroke: major ? 'rgba(255,255,255,.55)' : 'rgba(255,255,255,.2)', 'stroke-width': major ? 2 : 1 }, rsvg);
      if (major && Math.round(f) % 2 === 0) {
        const t = sv('text', { x, y: 82, 'text-anchor': 'middle', fill: 'rgba(255,255,255,.5)', 'font-family': 'IBM Plex Mono, monospace', 'font-size': 14 }, rsvg);
        t.textContent = Math.round(f);
      }
    }
    (st.stations || []).forEach(s => sv('circle', { cx: chOf(s.freq) / NCH * W, cy: 16, r: 3.5, fill: 'rgba(255,255,255,.45)' }, rsvg));
    cfg.presets.forEach(p => sv('circle', { cx: chOf(p.freq) / NCH * W, cy: 16, r: 5, fill: 'rgb(var(--accent-rgb))' }, rsvg));
    placeNeedles();
  }
  function rulerFreq(e) {
    const r = ruler.getBoundingClientRect();
    return fOf(Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * NCH));
  }
  let rdrag = null;
  ruler.addEventListener('pointerdown', e => {
    e.preventDefault();
    try { ruler.setPointerCapture(e.pointerId); } catch (err) { /* yok */ }
    rdrag = e.pointerId; ruler.classList.add('drag'); preview(rulerFreq(e));
  });
  ruler.addEventListener('pointermove', e => { if (rdrag === e.pointerId) preview(rulerFreq(e)); });
  const rEnd = e => { if (rdrag !== e.pointerId) return; rdrag = null; ruler.classList.remove('drag'); tune(rulerFreq(e)); };
  ruler.addEventListener('pointerup', rEnd);
  ruler.addEventListener('pointercancel', rEnd);

  // ---------------------------------------------------------------- vintage: cam skala
  const dial = $('dial'), dsvg = $('dialSvg');
  const DX0 = 56;                                     // skalanın iki yandaki boşluğu
  function drawDial() {
    const W = dial.clientWidth || 1180, H = dial.clientHeight || 216, x = c => DX0 + c / NCH * (W - 2 * DX0);
    dsvg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    dsvg.textContent = '';
    const cream = '#f3dcaa';
    const lbl = (tx, X, Y, sz, op, anc, w) => { const t = sv('text', { x: X, y: Y, 'text-anchor': anc || 'middle', fill: cream, opacity: op,
      'font-family': 'Space Grotesk, sans-serif', 'font-size': sz, 'font-weight': w || 600 }, dsvg); t.textContent = tx; return t; };
    lbl('FM', 22, 66, 18, .8, 'middle', 700);
    lbl('MHz', W - 28, 102, 13, .6);
    for (let c = 0; c <= NCH; c++) {
      const f = fOf(c), X = x(c), major = near(f % 1, 0) || near(f % 1, 1), half = near(f % 1, 0.5);
      sv('line', { x1: X, x2: X, y1: 78, y2: major ? 104 : half ? 96 : 88, stroke: cream, opacity: major ? .85 : .4, 'stroke-width': major ? 2 : 1 }, dsvg);
      if (major && Math.round(f) % 2 === 0) lbl(String(Math.round(f)), X, 66, 24, .92);
    }
    sv('line', { x1: x(0), x2: x(NCH), y1: 78, y2: 78, stroke: cream, opacity: .6, 'stroke-width': 1.5 }, dsvg);
    // istasyon adları skalaya basılı gibi: hafızalar önce, sonra taranmış istasyonlar; üst üste binmesin diye iki sıra
    const used = [[], []], items = [];
    cfg.presets.forEach(p => items.push({ f: p.freq, n: p.name || stationName(p.freq), pre: true }));
    (st.stations || []).forEach(s => { if (!items.some(i => near(i.f, s.freq))) items.push({ f: s.freq, n: s.name, pre: false }); });
    items.forEach(it => {
      if (!it.n) return;
      const X = x(chOf(it.f)), w = Math.min(14, it.n.length) * 7.5 + 8;
      const row = [0, 1].find(r => used[r].every(([a, b]) => X + w / 2 < a || X - w / 2 > b));
      if (row === undefined) return;
      used[row].push([X - w / 2, X + w / 2]);
      const Y = row ? 168 : 140;
      sv('line', { x1: X, x2: X, y1: 108, y2: Y - 14, stroke: cream, opacity: .22, 'stroke-width': 1 }, dsvg);
      const t = lbl(it.n.toUpperCase().slice(0, 14), X, Y, 12, it.pre ? .95 : .55, 'middle', it.pre ? 700 : 500);
      t.setAttribute('letter-spacing', '1');
      t.classList.add('no-i18n');
    });
    lbl('STM.audio  ·  STEREO FM TUNER', W / 2, H - 14, 11, .35, 'middle', 600).setAttribute('letter-spacing', '3');
    placeNeedles();
  }
  function dialFreq(e) {
    const r = dial.getBoundingClientRect(), W = r.width;
    return fOf(Math.round(Math.max(0, Math.min(1, (e.clientX - r.left - DX0) / (W - 2 * DX0))) * NCH));
  }
  let ddrag = null;
  dial.addEventListener('pointerdown', e => {
    e.preventDefault();
    try { dial.setPointerCapture(e.pointerId); } catch (err) { /* yok */ }
    ddrag = e.pointerId; dial.classList.add('drag'); preview(dialFreq(e));
  });
  dial.addEventListener('pointermove', e => { if (ddrag === e.pointerId) preview(dialFreq(e)); });
  const dEnd = e => { if (ddrag !== e.pointerId) return; ddrag = null; dial.classList.remove('drag'); tune(dialFreq(e)); };
  dial.addEventListener('pointerup', dEnd);
  dial.addEventListener('pointercancel', dEnd);

  function placeNeedles() {
    const f = view != null ? view : st.freq, c = chOf(f);
    $('rNeedle').style.left = (c / NCH * 100) + '%';
    const W = dial.clientWidth || 1180;
    $('vNeedle').style.left = (DX0 + c / NCH * (W - 2 * DX0)) + 'px';
  }

  // ---------------------------------------------------------------- vintage: sinyal ibresi
  const sm = $('sMeter');
  let smNeedle;
  (function drawSMeter() {
    const defs = sv('defs', {}, sm), g = sv('radialGradient', { id: 'fmsmf', cx: '50%', cy: '120%', r: '120%' }, defs);
    [['0', '#fff1c6'], ['.5', '#f0c46e'], ['1', '#6b4313']].forEach(([o, c]) => sv('stop', { offset: o, 'stop-color': c }, g));
    sv('rect', { x: 0, y: 0, width: 234, height: 184, fill: 'url(#fmsmf)' }, sm);
    const PX = 117, PY = 190, R = 128, ink = '#2b1b08';
    const pol = (r, a) => [PX + r * Math.sin(a * Math.PI / 180), PY - r * Math.cos(a * Math.PI / 180)];
    const p0 = pol(R, -44), p1 = pol(R, 44);
    sv('path', { d: 'M' + p0[0] + ' ' + p0[1] + ' A' + R + ' ' + R + ' 0 0 1 ' + p1[0] + ' ' + p1[1], fill: 'none', stroke: ink, 'stroke-width': 1.6 }, sm);
    [0, 10, 20, 30, 40, 50, 60, 70].forEach(v => {
      const a = -44 + 88 * v / 70, q0 = pol(R, a), q1 = pol(R + (v % 20 === 0 ? 10 : 6), a), qt = pol(R + 22, a);
      sv('line', { x1: q0[0], y1: q0[1], x2: q1[0], y2: q1[1], stroke: v >= 50 ? '#b3200f' : ink, 'stroke-width': 1.6 }, sm);
      if (v % 20 === 0) { const t = sv('text', { x: qt[0], y: qt[1] + 4, 'text-anchor': 'middle', fill: ink, 'font-family': 'IBM Plex Mono, monospace', 'font-size': 11, 'font-weight': 600 }, sm); t.textContent = v; }
    });
    const t = sv('text', { x: PX, y: 112, 'text-anchor': 'middle', fill: ink, opacity: .75, 'font-family': 'Space Grotesk, sans-serif', 'font-size': 15, 'font-weight': 700, 'letter-spacing': 3 }, sm);
    t.textContent = 'SIGNAL';
    const u = sv('text', { x: PX, y: 128, 'text-anchor': 'middle', fill: ink, opacity: .5, 'font-family': 'IBM Plex Mono, monospace', 'font-size': 10 }, sm);
    u.textContent = 'dBµV';
    smNeedle = sv('line', { x1: PX, y1: PY, x2: PX, y2: PY - R - 8, stroke: '#140c04', 'stroke-width': 2.2, 'stroke-linecap': 'round' }, sm);
    smNeedle.style.transformOrigin = PX + 'px ' + PY + 'px';
    smNeedle.style.transition = 'transform .6s cubic-bezier(.3,.8,.3,1)';
    sv('rect', { x: 0, y: 140, width: 234, height: 44, fill: '#120d09' }, sm);
    sv('path', { d: 'M0 0 H150 L0 110 Z', fill: '#fff', opacity: .12 }, sm);
  })();

  // ---------------------------------------------------------------- vintage: ayar düğmesi (her 12° = 0,1 MHz)
  const tk = $('tKnob');
  let tkRot;
  (function drawKnob() {
    const C = 88, defs = sv('defs', {}, tk);
    const gb = sv('radialGradient', { id: 'fmkb', cx: '45%', cy: '32%', r: '75%' }, defs);
    [['0', '#5a5a62'], ['1', '#141417']].forEach(([o, c]) => sv('stop', { offset: o, 'stop-color': c }, gb));
    sv('circle', { cx: C, cy: C, r: 84, fill: '#000', opacity: .5 }, tk);
    sv('circle', { cx: C, cy: C, r: 80, fill: 'url(#fmkb)' }, tk);
    tkRot = sv('g', {}, tk);
    for (let i = 0; i < 60; i++) {
      const a = i * 6 * Math.PI / 180;
      sv('line', { x1: C + 72 * Math.sin(a), y1: C - 72 * Math.cos(a), x2: C + 79 * Math.sin(a), y2: C - 79 * Math.cos(a), stroke: 'rgba(255,255,255,.09)', 'stroke-width': 2 }, tkRot);
    }
    sv('circle', { cx: C, cy: C, r: 60, fill: '#1f1f23', stroke: 'rgba(255,255,255,.1)', 'stroke-width': 1 }, tkRot);
    sv('circle', { cx: C, cy: C - 40, r: 9, fill: '#0e0e10', stroke: 'rgba(255,255,255,.12)', 'stroke-width': 1 }, tkRot);    // parmak çukuru
    sv('circle', { cx: C, cy: C - 64, r: 3, fill: '#ffb547' }, tkRot);
  })();
  let kd = null, kAng = 0;
  const kAt = e => { const r = tk.getBoundingClientRect(); return Math.atan2(e.clientX - (r.left + r.width / 2), -(e.clientY - (r.top + r.height / 2))) * 180 / Math.PI; };
  tk.addEventListener('pointerdown', e => {
    e.preventDefault();
    try { tk.setPointerCapture(e.pointerId); } catch (err) { /* yok */ }
    kd = { id: e.pointerId, a: kAt(e), acc: 0, ch: chOf(view != null ? view : st.freq) };
  });
  tk.addEventListener('pointermove', e => {
    if (!kd || kd.id !== e.pointerId) return;
    const a = kAt(e);
    let d = a - kd.a;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    kd.a = a; kd.acc += d; kAng += d;
    tkRot.setAttribute('transform', 'rotate(' + kAng.toFixed(1) + ' 88 88)');
    const steps = Math.trunc(kd.acc / 12);
    if (steps) {
      kd.acc -= steps * 12;
      kd.ch = ((kd.ch + steps) % (NCH + 1) + NCH + 1) % (NCH + 1);
      preview(fOf(kd.ch));
      clearTimeout(kd.t);
      kd.t = setTimeout(() => tune(fOf(kd.ch), true), 350);
    }
  });
  const kEnd = e => { if (!kd || kd.id !== e.pointerId) return; clearTimeout(kd.t); if (view != null) tune(view); kd = null; };
  tk.addEventListener('pointerup', kEnd);
  tk.addEventListener('pointercancel', kEnd);

  // ---------------------------------------------------------------- çizim
  function marquee(el, text) {
    const span = el.querySelector('span');
    if (span.textContent === text) return;
    span.textContent = text;
    el.classList.remove('run');
    requestAnimationFrame(() => {
      const over = span.scrollWidth - el.clientWidth;
      if (over > 4) {
        el.style.setProperty('--shift', -(over + 40) + 'px');
        el.style.setProperty('--dur', Math.max(8, (over + 40) / 40 + 4) + 's');
        el.classList.add('run');
      }
    });
  }
  function renderInfo() {
    const f = view != null ? view : st.freq, here = view == null || near(view, st.freq);
    const rds = here ? st.rds || {} : {};
    const name = (here && rds.ps) || stationName(f);
    const pty = rds.pty ? T(PTY[rds.pty] || '') : '';
    $('stName').textContent = name || fstr(f) + ' MHz';
    $('stSub').textContent = [name ? fstr(f) + ' MHz' : T('FM Radyo'), pty].filter(Boolean).join(' · ');
    marquee($('rt'), rds.rt ? '♪  ' + rds.rt : '');
    $('bigFreq').textContent = fstr(f);
    $('logoFreq').textContent = fstr(f);
    const lg = $('logo'), url = logoFor(name);
    if (url) {
      const im = lg.querySelector('img');
      if (!im || im.getAttribute('src') !== url) { lg.querySelectorAll('img').forEach(x => x.remove()); const n = document.createElement('img'); n.src = url; lg.appendChild(n); }
      $('bgLogo').style.backgroundImage = 'url("' + url + '")';
      $('bgLogo').classList.add('on');
    } else {
      lg.querySelectorAll('img').forEach(x => x.remove());
      $('bgLogo').classList.remove('on');
    }
    const on = st.on && here, lvl = on ? Math.min(5, Math.ceil(st.rssi / 12)) : 0;
    __VIEW.querySelectorAll('#bars i').forEach((b, i) => b.classList.toggle('on', i < lvl));
    $('sigVal').textContent = on ? st.rssi + ' dBµV' : '—';
    $('sigChip').classList.toggle('lit', on);
    $('stChip').classList.toggle('lit', on && st.stereo && !st.mono);
    $('stChip').textContent = on && (st.mono || !st.stereo) ? 'MONO' : 'STEREO';
    $('rdsChip').classList.toggle('lit', on && !!rds.ok);
    $('monoChip').classList.toggle('on', !!st.mono);
    $('playBtn').innerHTML = st.on
      ? '<svg width="34" height="34" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>'
      : '<svg width="34" height="34" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>';
    $('seekDn').classList.toggle('busy', st.busy === 'seek');
    $('seekUp').classList.toggle('busy', st.busy === 'seek');
    // vintage
    $('vFreq').textContent = st.on || view != null ? fstr(f) : '--.-';
    $('vFreq').classList.toggle('off', !st.on);
    $('vPs').textContent = on ? (rds.ps || name || '').toUpperCase() : '';
    marquee($('vRt'), on ? rds.rt || '' : '');
    $('vPty').textContent = on && pty ? pty.toUpperCase() : '';
    $('vPi').textContent = on && rds.pi ? 'PI ' + rds.pi : '';
    $('vCt').textContent = on && rds.ct ? rds.ct : '';
    $('vMono').textContent = st.mono ? 'MONO' : '';
    $('lTuned').classList.toggle('on', on && st.rssi >= 20);
    $('lStereo').classList.toggle('on', on && st.stereo && !st.mono);
    $('lRds').classList.toggle('on', on && !!rds.ok);
    smNeedle.style.transform = 'rotate(' + (-44 + 88 * Math.min(70, on ? st.rssi : 0) / 70).toFixed(1) + 'deg)';
    $('vMonoB').classList.toggle('on', !!st.mono);
    $('vPowB').classList.toggle('on', !!st.on);
    placeNeedles();
    renderPresetsCur();
  }
  function renderNote() {
    const n = $('note');
    const txt = !st.present && !demo ? T('FM alıcı bağlı değil')
      : st.busy === 'scan' ? T('Bant taranıyor… %{p}', { p: Math.round((st.scan_progress || 0) * 100) })
      : st.busy === 'seek' ? T('İstasyon aranıyor…') : '';
    n.hidden = !txt;
    $('noteText').textContent = txt;
    screen.classList.toggle('absent', !st.present && !demo);
    screen.classList.toggle('scanning', st.busy === 'scan');
    $('progBar').style.width = Math.round((st.scan_progress || 0) * 100) + '%';
    $('scanTxt').textContent = st.busy === 'scan' ? T('Durdur') : (st.stations || []).length ? T('Yeniden tara') : T('Bandı tara');
  }

  // ---------------------------------------------------------------- hafızalar
  let editMode = false;
  function renderPresets() {
    const box = $('presets');
    box.textContent = '';
    cfg.presets.forEach((p, i) => {
      const d = document.createElement('div');
      d.className = 'pre';
      d.dataset.f = p.freq;
      const nm = p.name || stationName(p.freq);
      d.innerHTML = '<div class="pl"></div><div class="pn no-i18n"></div><div class="pf"></div>';
      logoTile(d.querySelector('.pl'), nm, p.freq);
      d.querySelector('.pn').textContent = editMode ? '✕  ' + T('Sil') : (nm || fstr(p.freq));
      d.querySelector('.pf').textContent = fstr(p.freq);
      let lt = null;
      d.addEventListener('pointerdown', () => { lt = setTimeout(() => { lt = null; editMode = true; renderPresets(); }, 650); });
      d.addEventListener('pointerup', () => {
        if (lt === null) return;
        clearTimeout(lt); lt = null;
        if (editMode) { cfg.presets.splice(i, 1); savePresets(); if (!cfg.presets.length) editMode = false; renderAll(); }
        else tune(p.freq);
      });
      d.addEventListener('pointercancel', () => { clearTimeout(lt); lt = null; });
      box.appendChild(d);
    });
    if (editMode) {
      const done = document.createElement('div');
      done.className = 'pre add';
      done.innerHTML = '<div class="pl">✓</div><div class="pn"></div>';
      done.querySelector('.pn').textContent = T('Bitti');
      done.addEventListener('click', () => { editMode = false; renderPresets(); });
      box.appendChild(done);
    } else if (cfg.presets.length < 12) {
      const add = document.createElement('div');
      add.className = 'pre add';
      add.innerHTML = '<div class="pl">+</div><div class="pn"></div><div class="pf"></div>';
      add.querySelector('.pn').textContent = T('Hafızaya ekle');
      add.querySelector('.pf').textContent = fstr(st.freq);
      add.addEventListener('click', () => addPreset(st.freq));
      box.appendChild(add);
    }
    // vintage 1–6 tuşları: dokun = git, basılı tut = o tuşa şimdiki istasyonu kaydet
    const vb = $('vPresets');
    vb.textContent = '';
    for (let i = 0; i < 6; i++) {
      const p = cfg.presets[i], w = document.createElement('div');
      w.className = 'pb';
      w.innerHTML = '<button>' + (i + 1) + '</button><span class="kl no-i18n"></span>';
      w.querySelector('.kl').textContent = p ? (p.name || stationName(p.freq) || fstr(p.freq)) : '—';
      if (p) w.dataset.f = p.freq;
      const b = w.querySelector('button');
      let lt = null;
      b.addEventListener('pointerdown', () => { lt = setTimeout(() => { lt = null; storeSlot(i); }, 800); });
      b.addEventListener('pointerup', () => { if (lt === null) return; clearTimeout(lt); lt = null; if (p) tune(p.freq); });
      b.addEventListener('pointercancel', () => { clearTimeout(lt); lt = null; });
      vb.appendChild(w);
    }
    renderPresetsCur();
  }
  function renderPresetsCur() {
    __VIEW.querySelectorAll('#presets .pre[data-f], #vPresets .pb[data-f]').forEach(d => d.classList.toggle('cur', st.on && near(+d.dataset.f, st.freq)));
    const add = __VIEW.querySelector('#presets .pre.add .pf');
    if (add) add.textContent = fstr(st.freq);
  }
  function savePresets() {
    if (demo) return;
    fetch('/api/settings/fm', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ presets: cfg.presets }) }).catch(() => {});
  }
  function addPreset(f) {
    if (cfg.presets.some(p => near(p.freq, f))) return;
    cfg.presets.push({ freq: f, name: (near(f, st.freq) && st.rds && st.rds.ps) || stationName(f) });
    cfg.presets.sort((a, b) => a.freq - b.freq);
    savePresets(); renderAll();
    if (window.showToast) showToast(T('Hafızaya eklendi: {f} MHz', { f: fstr(f) }), 1800);
  }
  function storeSlot(i) {
    const f = st.freq, item = { freq: f, name: (st.rds && st.rds.ps) || stationName(f) };
    cfg.presets = cfg.presets.filter(p => !near(p.freq, f));
    if (i < cfg.presets.length) cfg.presets.splice(i, 0, item); else cfg.presets.push(item);
    cfg.presets = cfg.presets.slice(0, 12);
    savePresets(); renderAll();
    if (window.showToast) showToast(T('{n}. tuşa kaydedildi', { n: i + 1 }), 1600);
  }

  // ---------------------------------------------------------------- istasyon listesi
  function renderList() {
    const box = $('slist'), list = st.stations || [];
    $('sheetTitle').textContent = T('İstasyonlar') + (list.length ? ' (' + list.length + ')' : '');
    box.textContent = '';
    if (!list.length) {
      const e = document.createElement('div');
      e.className = 'empty';
      e.textContent = T('Henüz tarama yapılmadı. "Bandı tara" ile bulunan istasyonlar burada listelenir.');
      box.appendChild(e);
      return;
    }
    list.forEach(s => {
      const r = document.createElement('div');
      r.className = 'srow' + (st.on && near(s.freq, st.freq) ? ' cur' : '');
      r.innerHTML = '<div class="pl"></div><div class="sx"><span class="sn no-i18n"></span><span class="sf"></span></div>' +
        '<span class="bars"><i></i><i></i><i></i><i></i><i></i></span><button class="star"></button>';
      logoTile(r.querySelector('.pl'), s.name, s.freq);
      r.querySelector('.sn').textContent = s.name || T('Adsız istasyon');
      r.querySelector('.sf').textContent = fstr(s.freq) + ' MHz' + (s.pty ? ' · ' + T(PTY[s.pty] || '') : '') + (s.stereo ? ' · ST' : '');
      const lvl = Math.min(5, Math.ceil((s.rssi || 0) / 12));
      r.querySelectorAll('.bars i').forEach((b, i) => b.classList.toggle('on', i < lvl));
      const fav = cfg.presets.some(p => near(p.freq, s.freq)), star = r.querySelector('.star');
      star.classList.toggle('on', fav);
      star.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" fill="' + (fav ? 'currentColor' : 'none') + '" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/></svg>';
      star.addEventListener('click', e => {
        e.stopPropagation();
        if (fav) { cfg.presets = cfg.presets.filter(p => !near(p.freq, s.freq)); savePresets(); renderAll(); } else addPreset(s.freq);
      });
      r.addEventListener('click', () => tune(s.freq));
      box.appendChild(r);
    });
  }

  function renderAll() {
    screen.dataset.layout = cfg.layout === 'vintage' ? 'vintage' : 'modern';
    __VIEW.querySelectorAll('#lookSeg button').forEach(b => b.classList.toggle('active', b.dataset.look === screen.dataset.layout));
    renderNote(); renderInfo(); renderPresets(); drawRuler(); drawDial();
    if (screen.classList.contains('sheet-open')) renderList();
  }

  // ---------------------------------------------------------------- komutlar
  function preview(f) { view = f; renderInfo(); }
  async function cmd(action, body) {
    if (demo) { Demo.act(action, body || {}); return; }
    try {
      const r = await fetch('/api/fm/' + action, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { if (window.showToast) showToast(T(d.error || 'Yapılamadı'), 2600); return; }
      apply(d);
    } catch (e) { /* bağlantı */ }
  }
  function tune(f, keepView) {
    if (!keepView) view = null;
    st.freq = f;
    renderInfo();
    cmd('tune', { freq: f });
  }
  function apply(s) {
    if (!s) return;
    const stationsChanged = JSON.stringify(s.stations || []) !== JSON.stringify(st.stations || []);
    st = Object.assign({}, st, s);
    if (view != null && !kd && rdrag == null && ddrag == null && near(view, st.freq)) view = null;
    renderNote(); renderInfo();
    if (stationsChanged) { drawRuler(); drawDial(); renderPresets(); }
    if (screen.classList.contains('sheet-open')) renderList();
  }

  $('playBtn').addEventListener('click', () => cmd('power', { on: !st.on }));
  $('vPowB').querySelector('button').addEventListener('click', () => cmd('power', { on: !st.on }));
  $('seekDn').addEventListener('click', () => cmd('seek', { up: false }));
  $('seekUp').addEventListener('click', () => cmd('seek', { up: true }));
  $('vSeekDn').addEventListener('click', () => cmd('seek', { up: false }));
  $('vSeekUp').addEventListener('click', () => cmd('seek', { up: true }));
  $('stepDn').addEventListener('click', () => cmd('step', { delta: -1 }));
  $('stepUp').addEventListener('click', () => cmd('step', { delta: 1 }));
  $('monoChip').addEventListener('click', () => cmd('mono', { mono: !st.mono }));
  $('vMonoB').querySelector('button').addEventListener('click', () => cmd('mono', { mono: !st.mono }));

  function sheet(on) { screen.classList.toggle('sheet-open', on); if (on) renderList(); }
  $('listBtn').addEventListener('click', () => sheet(true));
  $('sheetBg').addEventListener('click', () => sheet(false));
  $('sheetDone').addEventListener('click', () => sheet(false));
  $('scanBtn').addEventListener('click', () => cmd(st.busy === 'scan' ? 'scan-stop' : 'scan'));

  __VIEW.querySelector('#lookSeg').addEventListener('click', e => {
    const b = e.target.closest('button[data-look]');
    if (!b || b.dataset.look === cfg.layout) return;
    cfg.layout = b.dataset.look;
    renderAll();
    if (!demo) fetch('/api/settings/fm', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ layout: cfg.layout }) }).catch(() => {});
  });
  $('homeBtn').addEventListener('click', () => { sheet(false); editMode = false; showView('home'); });

  // ---------------------------------------------------------------- canlı durum + ayarlar
  function setCfg(v) {
    if (!v) return;
    cfg = Object.assign({}, cfg, v);
    if (!Array.isArray(cfg.presets)) cfg.presets = [];
    renderAll();
  }
  function load() {
    if (demo) return;
    fetch('/api/fm').then(r => r.json()).then(s => { apply(s); if (!s.present && /[?&]dev=1\b/.test(location.search)) Demo.start(); }).catch(() => {});
  }
  fetch('/api/settings/fm').then(r => r.json()).then(setCfg).catch(() => {});
  Live.on('settings', s => { if (s.section === 'fm' && !demo) setCfg(s.values); });
  Live.on('fm', s => { if (!demo) apply(s); });
  document.addEventListener('langchange', renderAll);
  window.__viewShowCallbacks.fmradio = () => { load(); requestAnimationFrame(renderAll); };

  // ---------------------------------------------------------------- demo (alıcı yokken, ?dev=1)
  const Demo = (function () {
    const S = [[88.4, 'TRT FM', 10, 46], [89.8, 'RADYO D', 10, 38], [92.0, 'KRAL FM', 26, 58], [93.3, 'SUPER FM', 10, 52],
      [95.3, 'POWER TR', 10, 40], [97.4, 'JOY FM', 12, 30], [99.5, 'KRAL POP', 10, 49], [100.0, 'POWER FM', 10, 61],
      [102.4, 'PAL FM', 27, 36], [104.2, 'NTV RDY', 1, 44], [106.6, 'RADYO 7', 9, 33]];
    const RT = ['Tarkan - Kuzu Kuzu', 'Sezen Aksu - Firuze', 'Haberler 5 dakika sonra', 'Barış Manço - Gülpembe', 'Hafta sonu en iyi şarkılar'];
    let timer = null;
    function at(f) { return S.find(s => near(s[0], f)); }
    function sync() {
      const s = at(st.freq);
      st.rssi = s ? s[3] + Math.round(Math.random() * 4 - 2) : Math.round(6 + Math.random() * 6);
      st.stereo = !!s && st.rssi > 30;
      st.rds = s ? { ps: s[1], pty: s[2], pi: (0x7A00 + S.indexOf(s)).toString(16).toUpperCase(), ct: new Date().toTimeString().slice(0, 5),
                     rt: RT[S.indexOf(s) % RT.length], ok: true } : { ps: '', rt: '', pty: 0, pi: null, ct: null, ok: false };
    }
    function start() {
      demo = true;
      st = Object.assign({}, st, { present: true, on: true, stations: S.slice(0, 7).map(s => ({ freq: s[0], name: s[1], pty: s[2], rssi: s[3], stereo: s[3] > 30 })) });
      if (!cfg.presets.length) cfg.presets = [92.0, 100.0, 93.3, 99.5].map(f => ({ freq: f, name: at(f)[1] }));
      st.freq = 100.0; sync(); renderAll();
      clearInterval(timer);
      timer = setInterval(() => { if (st.on && !st.busy) { sync(); renderInfo(); } }, 1500);
    }
    function act(a, b) {
      if (a === 'power') st.on = !!b.on;
      else if (a === 'tune') { st.freq = b.freq; st.on = true; }
      else if (a === 'step') st.freq = fOf((chOf(st.freq) + b.delta + NCH + 1) % (NCH + 1));
      else if (a === 'mono') st.mono = !!b.mono;
      else if (a === 'seek') {
        const list = b.up ? S : S.slice().reverse();
        const nx = list.find(s => b.up ? s[0] > st.freq + 0.05 : s[0] < st.freq - 0.05) || list[0];
        st.busy = 'seek'; renderNote(); renderInfo();
        setTimeout(() => { st.busy = null; st.freq = nx[0]; st.on = true; sync(); renderNote(); renderInfo(); }, 700);
        return;
      } else if (a === 'scan') {
        st.busy = 'scan'; st.scan_progress = 0; st.stations = []; renderNote(); renderList();
        let i = 0;
        const iv = setInterval(() => {
          if (st.busy !== 'scan') { clearInterval(iv); return; }
          const s = S[i++];
          st.stations = st.stations.concat([{ freq: s[0], name: s[1], pty: s[2], rssi: s[3], stereo: s[3] > 30 }]);
          st.scan_progress = (s[0] - BAND_LO) / (BAND_HI - BAND_LO); st.freq = s[0]; sync();
          renderNote(); renderInfo(); renderList(); drawRuler(); drawDial();
          if (i >= S.length) { clearInterval(iv); st.busy = null; st.scan_progress = 0; renderAll(); }
        }, 350);
        return;
      } else if (a === 'scan-stop') { st.busy = null; st.scan_progress = 0; }
      sync(); view = null; renderNote(); renderInfo(); renderPresetsCur();
    }
    return { start, act };
  })();

  window.FmPage = { demo: () => Demo.start() };
  renderAll();
