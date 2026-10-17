  // AUX girişi sayfası (ana ekrandaki AUX 1 / AUX 2 kutucukları). Ses kartı (TLV320AIC3104 ADC) takılınca
  // girişin sesi buraya gelecek: şimdilik sayfa, ayarlar (kazanç / AGC / denge — settings "aux") ve
  // seviye göstergesi hazır; "Demo" göstergeyi sahte bir sinyalle oynatır. Ad / ikon: home.js (AuxDlg).
  const METER_MIN = -60;                            // gösterge alt sınırı (dBFS)
  const SCALE = [-60, -40, -30, -20, -10, -6, -3, 0];
  const ICONS = { aux: 'aux_cable.svg', tv: 'aux_tv.svg', pc: 'aux_pc.svg', mobile: 'aux_mobile.svg' };
  const iconSvg = {};
  let cfg = { names: ['', ''], icons: ['aux', 'aux'], gain: [0, 0], agc: [false, false], balance: [0, 0] };
  let input = 1, status = { present: false, signal: [false, false] }, demo = false;

  const style = document.createElement('style');
  style.textContent = '#view-aux .meter .fill { display: none; }';
  document.head.appendChild(style);

  function name(n) { return (cfg.names[n - 1] || '').trim() || 'AUX ' + n; }
  function icon(n) { return ICONS[cfg.icons && cfg.icons[n - 1]] ? cfg.icons[n - 1] : 'aux'; }
  function num(v, d) { return (v > 0 ? '+' : '') + v.toFixed(d).replace('.', ','); }

  Object.keys(ICONS).forEach(k => fetch('/icons/home/' + ICONS[k]).then(r => r.ok ? r.text() : '')
    .then(t => { iconSvg[k] = t.replace(/^﻿?<\?xml[^>]*>\s*/, ''); render(); }).catch(() => {}));

  // ---------------------------------------------------------------- çizim
  $('scale').innerHTML = SCALE.map(db => '<span style="left:' + ((db - METER_MIN) / -METER_MIN * 100) + '%">' +
    (db === 0 ? '0' : '−' + Math.abs(db)) + '</span>').join('');

  function render() {
    const i = input - 1, nm = name(input);
    $('title').textContent = nm;
    $('devName').textContent = nm;
    const kind = T('AUX {n} · Hat girişi', { n: input });
    $('sub').textContent = kind;
    $('devKind').textContent = kind;
    $('devNum').textContent = input;
    const badge = $('devBadge'), ic = icon(input);
    if (iconSvg[ic] && badge.dataset.icon !== ic) {
      badge.querySelectorAll('svg').forEach(s => s.remove());
      badge.insertAdjacentHTML('afterbegin', iconSvg[ic]);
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
    $('balVal').textContent = bal === 0 ? T('Orta') : (bal < 0 ? 'L ' : 'R ') + Math.abs(bal * 10) + '%';
    renderStatus();
  }
  function renderStatus() {
    const pill = $('sigPill'), sig = demo || (status.present && status.signal[input - 1]);
    pill.classList.toggle('on', !!sig);
    pill.classList.toggle('wait', !status.present && !demo);
    $('sigText').textContent = demo ? T('Demo sinyali') : !status.present ? T('Ses kartı bekleniyor') : sig ? T('Sinyal var') : T('Sinyal yok');
    $('demoBtn').classList.toggle('on', demo);
  }

  // ---------------------------------------------------------------- seviye göstergesi
  const meters = Array.from(__VIEW.querySelectorAll('.meter')).map(m => ({
    fill: m.querySelector('.fill-bg'), peak: m.querySelector('.peak'), db: m.querySelector('.db'), hold: METER_MIN, holdT: 0,
  }));
  let clipUntil = 0;
  function pos(db) { return Math.max(0, Math.min(1, (db - METER_MIN) / -METER_MIN)); }
  function setLevels(l, r, now) {
    [l, r].forEach((db, k) => {
      const m = meters[k], p = pos(db);
      m.fill.style.clipPath = 'inset(0 ' + ((1 - p) * 100).toFixed(2) + '% 0 0)';
      if (db >= m.hold || now - m.holdT > 1500) { m.hold = db; m.holdT = now; }
      const hp = pos(m.hold);
      m.peak.style.left = 'calc(' + (hp * 100).toFixed(2) + '% - 4px)';
      m.peak.style.opacity = hp > 0 ? '1' : '0';
      m.db.textContent = db <= METER_MIN ? '−∞ dB' : (db >= 0 ? '0,0' : '−' + Math.abs(db).toFixed(1).replace('.', ',')) + ' dB';
      if (db > -0.5) clipUntil = now + 1200;
    });
    $('clipLed').classList.toggle('on', now < clipUntil);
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
    if (!on) setLevels(METER_MIN, METER_MIN, performance.now());
  }
  $('demoBtn').addEventListener('click', () => setDemo(!demo));
  if (!/[?&]dev=1\b/.test(location.search)) $('demoBtn').style.display = 'none';     // demo yalnız geliştirmede (?dev=1)

  // ---------------------------------------------------------------- ayarlar
  let saveTimer = null;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      fetch('/api/settings/aux', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gain: cfg.gain, agc: cfg.agc, balance: cfg.balance }) }).catch(() => {});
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

  function setCfg(v) {
    if (!v) return;
    cfg = Object.assign({}, cfg, v);
    ['gain', 'agc', 'balance'].forEach(k => { if (!Array.isArray(cfg[k])) cfg[k] = [cfg[k], cfg[k]]; });
    render();
  }
  fetch('/api/settings/aux').then(r => r.json()).then(setCfg).catch(() => {});
  Live.on('settings', s => { if (s.section === 'aux') setCfg(s.values); });
  function loadStatus() {
    fetch('/api/aux/status').then(r => r.json()).then(s => { status = s; renderStatus(); }).catch(() => {});
  }

  // ---------------------------------------------------------------- gezinme
  __VIEW.querySelector('#inputSeg').addEventListener('click', e => {
    const b = e.target.closest('button[data-n]');
    if (b) { input = +b.dataset.n; render(); }
  });
  $('editBtn').addEventListener('click', () => { if (window.AuxDlg) AuxDlg.open(input); });
  $('eqBtn').addEventListener('click', () => showView('audiosettings'));
  $('vizBtn').addEventListener('click', () => { if (window.Viz) Viz.show(); });
  $('homeBtn').addEventListener('click', () => showView('home'));
  window.__viewShowCallbacks.aux = () => { loadStatus(); if (demo && !raf) raf = requestAnimationFrame(frame); };

  window.AuxPage = { open(n) { input = n === 2 ? 2 : 1; render(); loadStatus(); showView('aux'); } };
  render();
