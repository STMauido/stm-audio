  // Ayarlar > LED Halka (backend/leds.py): renk modu, sabit / yedek renk, parlaklık, davranış ve donanım ayarları.
  // Önizleme halkası: sayfa açıkken /api/leds/preview ile istenen "leds" olaylarındaki kareleri çizer (LED takılı olmasa da).
  const SW = ['#F2A65A', '#FF5A36', '#FF2D55', '#FF4FD8', '#A77BF3', '#4F8BFF', '#23B4FF', '#14FFDD', '#3FC58A', '#B6F23A', '#FFD23A', '#FFFFFF'];
  let cfg = null, keepT = null;
  const ringSvg = $('ringSvg');
  $('swatches').innerHTML = SW.map(c => '<button class="sw" data-c="' + c + '" style="background:' + c + '"></button>').join('');

  function put(patch) {
    cfg = Object.assign(cfg || {}, patch);
    render();
    fetch('/api/settings/leds', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) })
      .then(r => r.json()).then(v => { cfg = v; render(); }).catch(() => {});
  }
  function hsvHex(h) {                                   // tam doygun, tam parlak ton
    const f = n => { const k = (n + h / 60) % 6; return Math.round(255 * (1 - Math.max(0, Math.min(k, 4 - k, 1)))); };
    return '#' + [f(5), f(3), f(1)].map(v => v.toString(16).padStart(2, '0')).join('');
  }
  function render() {
    if (!cfg) return;
    $('enabled').checked = !!cfg.enabled;
    ['colorCard', 'behCard'].forEach(id => Array.from($(id).children).forEach((el, i) => { if (i) el.classList.toggle('dim', !cfg.enabled); }));
    $('testBtn').classList.remove('dim');
    __VIEW.querySelectorAll('#mode .chip').forEach(c => c.classList.toggle('on', c.dataset.val === cfg.mode));
    __VIEW.querySelectorAll('#standby .chip').forEach(c => c.classList.toggle('on', c.dataset.val === cfg.standby));
    __VIEW.querySelectorAll('#order .chip').forEach(c => c.classList.toggle('on', c.dataset.val === cfg.order));
    __VIEW.querySelectorAll('#swatches .sw').forEach(s => s.classList.toggle('on', s.dataset.c.toLowerCase() === String(cfg.color).toLowerCase()));
    const lbl = cfg.mode !== 'fixed' ? 'Kapakta canlı renk yoksa kullanılacak renk' : 'Renk';
    if ($('colorLabel').dataset.k !== lbl) { $('colorLabel').dataset.k = lbl; $('colorLabel').textContent = lbl; }
    if (document.activeElement !== $('brightness')) $('brightness').value = cfg.brightness;
    $('brightnessV').textContent = cfg.brightness + '%';
    $('volume_arc').checked = !!cfg.volume_arc; $('mute_red').checked = !!cfg.mute_red; $('reverse').checked = !!cfg.reverse;
    $('countV').textContent = cfg.count; $('offsetV').textContent = cfg.offset;
  }
  const SRC = { app: 'Uygulama rengi', ambient: 'Kapak renkleri', cover: 'Kapak rengi', fixed: 'Sabit renk', fallback: 'Yedek renk' };
  function drawRing(s) {
    if (!s) return;
    const cols = s.colors || [], n = cols.length || 1, R = 84, size = Math.max(4, Math.min(11, 2 * Math.PI * R / n * 0.42));
    // 1. LED altta solda, saat yönünde (düğmenin ses yayı gibi): 225° başlangıç
    ringSvg.innerHTML = cols.map((c, i) => {
      const a = (225 - i * 360 / n) * Math.PI / 180;
      return '<circle cx="' + (R * Math.cos(a)).toFixed(1) + '" cy="' + (-R * Math.sin(a)).toFixed(1) + '" r="' + size.toFixed(1) + '" fill="' + c +
        '" stroke="rgba(255,255,255,.12)" stroke-width=".6" style="filter:drop-shadow(0 0 5px ' + c + ')"/>';
    }).join('');
    const nm = !cfg || !cfg.enabled ? 'Kapalı' : SRC[s.source] || '';
    if ($('srcName').dataset.k !== nm) { $('srcName').dataset.k = nm; $('srcName').textContent = nm; }
    $('srcHex').textContent = (s.color || '').toUpperCase();
    $('screen').style.setProperty('--led', s.color || 'var(--accent)');
    const d = $('drv'), txt = s.driver ? 'Sürücü hazır' : 'Sürücü yok';
    if (d.dataset.k !== txt) { d.dataset.k = txt; d.textContent = txt; }
    d.classList.toggle('bad', !s.driver);
  }
  function keepPreview() {
    fetch('/api/leds/preview', { method: 'POST' }).then(r => r.json()).then(s => { if (!cfg) cfg = s.settings; render(); drawRing(s); }).catch(() => {});
  }
  Live.on('leds', drawRing);
  Live.on('settings', s => { if (s.section === 'leds') { cfg = s.values; render(); } });

  $('enabled').addEventListener('change', e => put({ enabled: e.target.checked }));
  ['volume_arc', 'mute_red', 'reverse'].forEach(k => $(k).addEventListener('change', e => put({ [k]: e.target.checked })));
  ['mode', 'standby', 'order'].forEach(k => $(k).addEventListener('click', e => { const c = e.target.closest('.chip'); if (c) put({ [k]: c.dataset.val }); }));
  $('swatches').addEventListener('click', e => { const s = e.target.closest('.sw'); if (s) put({ color: s.dataset.c }); });
  $('hueRange').addEventListener('input', e => { cfg.color = hsvHex(+e.target.value); render(); });
  $('hueRange').addEventListener('change', e => put({ color: hsvHex(+e.target.value) }));
  $('brightness').addEventListener('input', e => { $('brightnessV').textContent = e.target.value + '%'; });
  $('brightness').addEventListener('change', e => put({ brightness: +e.target.value }));
  __VIEW.querySelectorAll('.step').forEach(st => st.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || !cfg) return;
    const k = st.dataset.key, v = Math.max(+st.dataset.min, Math.min(+st.dataset.max, (+cfg[k] || 0) + (+b.dataset.d)));
    put({ [k]: k === 'offset' ? ((v % cfg.count) + cfg.count) % cfg.count : v });
  }));
  $('testBtn').addEventListener('click', () => fetch('/api/leds/test', { method: 'POST' }).catch(() => {}));

  // sayfa açıkken önizleme karelerini iste (10 sn'de bir yenilenir); kapanınca yayın kendiliğinden durur
  new MutationObserver(() => {
    clearInterval(keepT);
    if (__VIEW.classList.contains('active')) {
      fetch('/api/settings/leds').then(r => r.json()).then(v => { cfg = v; render(); }).catch(() => {});
      keepPreview(); keepT = setInterval(keepPreview, 10000);
    }
  }).observe(__VIEW, { attributes: true, attributeFilter: ['class'] });

  // ---- bölümler: soldaki listeden seçilir (Genel Ayarlar ile aynı düzen)
  const pages = Array.from($('pager').querySelectorAll('.page'));
  const NAV_ICON = {
    color: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2"/>',
    behavior: '<path d="M11 5L6 9H3v6h3l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
    hardware: '<rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6" rx="1"/><path d="M9 2v2M15 2v2M9 20v2M15 20v2M2 9h2M2 15h2M20 9h2M20 15h2"/>',
  };
  $('sideNav').innerHTML = pages.map((p, i) => '<button class="sn-btn" data-i="' + i + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    (NAV_ICON[p.dataset.page] || '') + '</svg><span>' + p.dataset.title + '</span></button>').join('');
  const navBtns = Array.from($('sideNav').children);
  $('sideNav').addEventListener('click', e => { const b = e.target.closest('.sn-btn'); if (b) goToPage(+b.dataset.i); });
  function goToPage(n) {
    pages.forEach((p, i) => p.classList.toggle('on', i === n));
    navBtns.forEach((b, i) => b.classList.toggle('active', i === n));
    $('pageSub').textContent = pages[n].dataset.title;
  }
  goToPage(0);
  new MutationObserver(() => { if (__VIEW.classList.contains('active')) goToPage(0); }).observe(__VIEW, { attributes: true, attributeFilter: ['class'] });
  $('backBtn').addEventListener('click', () => showView('settingsmenu'));
  $('homeBtn').addEventListener('click', () => showView('home'));
