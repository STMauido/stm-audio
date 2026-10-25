  // WiFi ekranı: NetworkManager'a bağlı gerçek mantık (/api/wifi/*).
  const screenEl = $('screen');
  const statusName = $('statusName');
  const statusDetail = $('statusDetail');
  // hangi bantta bağlı: ağ adının altında "5 GHz" / "2.4 GHz" etiketi
  const bandChip = document.createElement('span');
  bandChip.className = 'band-chip no-i18n';
  bandChip.style.display = 'none';
  statusDetail.insertAdjacentElement('afterend', bandChip);
  (function () { const st = document.createElement('style'); st.textContent = '#view-wifi .band-chip { align-self: center; margin-top: 10px; padding: 6px 16px; border-radius: 999px; font: 600 17px "IBM Plex Mono", monospace; background: #2b2b35; color: #C9C9CE; } #view-wifi .band-chip.g5 { background: rgba(63,197,176,.18); color: #5fe0cb; }'; document.head.appendChild(st); })();
  const ipVal = $('ipVal');
  const ipMethod = $('ipMethod');
  const speedVal = $('speedVal');
  const infoRows = __VIEW.querySelectorAll('.info-row');
  const listEl = $('networkList');
  const scanBtn = $('scanBtn');
  const wifiEnable = $('wifiEnable');

  let state = null;       // son /status
  let nets = [];          // son ağ listesi
  let busy = false;       // bağlanma vb. sürerken otomatik yenileme yapma
  let pollTimer = null;

  // ------------------------------------------------------------ yardımcılar
  async function api(path, body) {
    const opts = body === undefined ? {} : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    };
    const r = await fetch('/api/wifi/' + path, opts);
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || data.detail || ('Hata ' + r.status));
    return data;
  }

  function bars(signal) { return signal >= 67 ? 3 : signal >= 34 ? 2 : 1; }
  function signalIcon(strength) {
    const b = [1, 2, 3].map(i =>
      '<rect x="' + (1 + (i - 1) * 6) + '" y="' + (11 - i * 3.3) + '" width="4" height="' + (i * 3.3 + 2) +
      '" rx="1" fill="currentColor" opacity="' + (i <= strength ? '1' : '.25') + '"/>').join('');
    return '<svg width="18" height="14" viewBox="0 0 19 14">' + b + '</svg>';
  }
  const lockIcon = '<svg class="lock-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>';
  function strengthLabel(s) { return s === 3 ? 'Güçlü sinyal' : s === 2 ? 'Orta sinyal' : 'Zayıf sinyal'; }
  function esc(t) { const d = document.createElement('div'); d.textContent = t; return d.innerHTML; }

  let detailTimer = null;
  function showError(msg) {
    clearTimeout(detailTimer);
    statusDetail.textContent = msg;
    statusDetail.classList.add('error');
    detailTimer = setTimeout(() => { statusDetail.classList.remove('error'); renderStatus(); }, 6000);
  }

  // ------------------------------------------------------------ çizim
  // ---- iki bölüm: 1) Wi-Fi  2) Kablolu bağlantı — soldaki listeden seçilir (Genel Ayarlar ile aynı düzen)
  const layoutEl = __VIEW.querySelector('.layout');
  const wfTrack = document.createElement('div');
  wfTrack.className = 'wf-track';
  const wfPage1 = document.createElement('div'), wfPage2 = document.createElement('div');
  wfPage1.className = wfPage2.className = 'wf-page';
  while (layoutEl.firstChild) wfPage1.appendChild(layoutEl.firstChild);
  wfTrack.appendChild(wfPage1); wfTrack.appendChild(wfPage2);
  layoutEl.appendChild(wfTrack);
  const ETH_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="12" rx="2"/><path d="M8 7v3M12 7v3M16 7v3M12 15v6M8 21h8"/></svg>';
  wfPage2.innerHTML =
    '<div class="card eth-card" id="ethCard"><div class="ec-left">' +
      '<div class="ec-head"><div class="ec-icon">' + ETH_ICON + '</div><div><div class="ec-type">Kablolu Bağlantı</div><div class="ec-name no-i18n">Ethernet</div></div></div>' +
      '<span class="ec-status"><span class="dot"></span><span id="ethStatus"></span></span>' +
      '<div class="ec-big"><b class="no-i18n" id="ethSpeed">—</b><span id="ethSpeedLbl">bağlantı hızı</span></div>' +
    '</div><div class="ec-right">' +
      '<div class="ec-row"><span class="k">IP Adresi</span><span class="v no-i18n" id="ethIp">—</span></div>' +
      '<div class="ec-row"><span class="k">Ağ Geçidi</span><span class="v no-i18n" id="ethGw">—</span></div>' +
      '<div class="ec-row"><span class="k">MAC Adresi</span><span class="v no-i18n" id="ethMac">—</span></div>' +
      '<div class="ec-note" id="ethNote"></div>' +
    '</div></div>';
  const WIFI_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 8.8a15 15 0 0 1 20 0"/><path d="M5 12.5a10 10 0 0 1 14 0"/><path d="M8.5 16.1a5 5 0 0 1 7 0"/><circle cx="12" cy="19.5" r="1.2" fill="currentColor"/></svg>';
  const wfNav = document.createElement('nav');
  wfNav.className = 'side-nav';
  wfNav.innerHTML = '<button class="sn-btn" data-i="0">' + WIFI_ICON + '<span class="no-i18n">Wi-Fi</span></button>' +
    '<button class="sn-btn" data-i="1">' + ETH_ICON + '<span>Kablolu</span></button>';
  layoutEl.before(wfNav);
  wfNav.addEventListener('click', e => { const b = e.target.closest('.sn-btn'); if (b) goWfPage(+b.dataset.i); });
  const wfSub = document.createElement('span');
  wfSub.className = 'wf-sub';
  (__VIEW.querySelector('.header-text') || __VIEW.querySelector('.header')).appendChild(wfSub);
  const ethStyle = document.createElement('style');
  ethStyle.textContent =
    '#view-wifi .layout { display: block; overflow: hidden; margin: 88px 0 0 236px; }' +
    '#view-wifi .wf-track { position: relative; height: 100%; }' +
    '#view-wifi .wf-page { position: absolute; inset: 0; min-width: 0; display: flex; gap: 22px; box-sizing: border-box; opacity: 0; visibility: hidden; transform: translateY(14px);' +
    '  transition: opacity .22s ease, transform .3s cubic-bezier(.22,.61,.36,1), visibility 0s linear .3s; }' +
    '#view-wifi .wf-page.on { opacity: 1; visibility: visible; transform: none; transition: opacity .22s ease, transform .3s cubic-bezier(.22,.61,.36,1), visibility 0s; }' +
    '#view-wifi .side-nav { position: absolute; z-index: 2; left: 44px; top: 114px; bottom: 24px; width: 214px; display: flex; flex-direction: column; gap: 6px; }' +
    '#view-wifi .sn-btn { display: flex; align-items: center; gap: 14px; height: 60px; padding: 0 16px; border-radius: 14px; border: 1px solid transparent; background: transparent;' +
    '  color: var(--text-2, #C9C9CE); font: 500 18px "IBM Plex Sans", system-ui, sans-serif; text-align: left; cursor: pointer; flex: none; transition: background .2s ease, color .2s ease, border-color .2s ease; }' +
    '#view-wifi .sn-btn svg { width: 24px; height: 24px; flex: none; color: var(--text-3, #8C8C93); }' +
    '#view-wifi .sn-btn:active { transform: scale(.98); }' +
    '#view-wifi .sn-btn.active { background: rgba(var(--accent-rgb),.12); border-color: rgba(var(--accent-rgb),.35); color: var(--text, #F5F4F1); }' +
    '#view-wifi .sn-btn.active svg { color: var(--accent); }' +
    '#view-wifi .home-btn { width: 54px; height: 54px; border-radius: 14px; } #view-wifi .home-btn svg { width: 24px; height: 24px; }' +
    '#view-wifi .h-title { font-size: 28px; margin: 0; }' +
    '#view-wifi .wf-sub { font-size: 16px; color: var(--text-3, #8C8C93); }' +
    '#view-wifi .header-text { display: flex; flex-direction: column; gap: 3px; }' +
    // Wi-Fi bölümü: üstte sabit Wi-Fi kartı (üst sıra: ağ + aç/kapa; alt sıra: bilgiler + düğmeler), altında ağlar; yalnız ağ listesi kayar
    '#view-wifi .wf-page:first-child { flex-direction: column; gap: 18px; }' +
    '#view-wifi .status-card { width: auto !important; flex: none; align-items: stretch; text-align: left; gap: 0; padding: 22px 26px; }' +
    '#view-wifi .st-top { display: flex; align-items: center; gap: 22px; }' +
    '#view-wifi .status-card .wifi-orb { width: 84px; height: 84px; margin: 0; flex: none; }' +
    '#view-wifi .status-card .wifi-orb .core { width: 76px; height: 76px; }' +
    '#view-wifi .st-main { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; }' +
    '#view-wifi .st-main .status-name { font-size: 28px; margin: 0 0 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }' +
    '#view-wifi .st-main .status-detail { margin: 0; font-size: 17px; }' +
    '#view-wifi .st-main .band-chip { align-self: flex-start; margin-top: 8px; font-size: 15px; padding: 4px 12px; }' +
    '#view-wifi .st-top .status-toprow { width: auto; margin: 0; gap: 16px; padding: 12px 16px 12px 20px; border-radius: 16px; background: var(--panel-2, #17171B); border: 1px solid var(--border, #3A3A42); }' +
    '#view-wifi .st-top .status-toprow .label { font-size: 18px; color: var(--text, #F5F4F1); }' +
    '#view-wifi .st-top .switch { width: 58px; height: 32px; } #view-wifi .st-top .switch .thumb { width: 26px; height: 26px; top: 3px; left: 3px; }' +
    '#view-wifi .st-top .switch input:checked ~ .thumb { transform: translateX(26px); }' +
    '#view-wifi .st-bottom { display: flex; align-items: center; gap: 30px; margin-top: 20px; padding-top: 18px; border-top: 1px solid rgba(255,255,255,.07); }' +
    '#view-wifi .st-bottom .info-row { width: auto; flex: none; padding: 0; border: 0; gap: 6px; }' +
    '#view-wifi .st-bottom .info-row .val { font-size: 19px; }' +
    '#view-wifi .st-actions { margin-left: auto; display: flex; gap: 12px; }' +
    '#view-wifi .st-actions button { height: 50px; padding: 0 20px; margin: 0; width: auto; border-radius: 14px; font: 500 16px "IBM Plex Sans", sans-serif;' +
    '  border: 1px solid var(--border, #3A3A42); background: var(--panel-2, #17171B); color: var(--text-2, #C9C9CE); cursor: pointer; }' +
    '#view-wifi .st-actions button:active { transform: scale(.96); border-color: var(--accent); }' +
    '#view-wifi .screen:not(.wf-conn) #ipEditBtn { display: none; }' +             // bağlı değilken IP ayarı yok
    '#view-wifi .devices-card { flex: 1; min-height: 0; }' +
    '#view-wifi .devices-card .device-list { flex: 1; min-height: 0; overflow-y: auto; }' +
    '#view-wifi .eth-card { flex: 1; display: grid; grid-template-columns: 370px minmax(0, 1fr); column-gap: 40px; padding: 30px 34px; }' +
    '#view-wifi .ec-left { display: flex; flex-direction: column; gap: 18px; min-width: 0; }' +
    '#view-wifi .ec-head { display: flex; align-items: center; gap: 20px; }' +
    '#view-wifi .ec-icon { width: 84px; height: 84px; border-radius: 22px; flex: none; display: grid; place-items: center; background: #2b2b35; color: #8C8C93; }' +
    '#view-wifi .ec-icon svg { width: 42px; height: 42px; }' +
    '#view-wifi .eth-card.on .ec-icon { background: linear-gradient(155deg, #3fc5b0, #1d7c70); color: #fff; }' +
    '#view-wifi .ec-type { font: 17px "IBM Plex Mono", monospace; letter-spacing: .08em; text-transform: uppercase; color: #8C8C93; }' +
    '#view-wifi .ec-name { font-size: 28px; margin-top: 4px; }' +
    '#view-wifi .ec-status { align-self: flex-start; display: inline-flex; align-items: center; gap: 9px; padding: 8px 16px; border-radius: 999px; background: #2b2b35; color: #C9C9CE; font: 17px "IBM Plex Mono", monospace; }' +
    '#view-wifi .ec-status .dot { width: 9px; height: 9px; border-radius: 50%; background: #6a6a74; }' +
    '#view-wifi .eth-card.on .ec-status { background: rgba(63,197,138,.16); color: #4fd39a; } #view-wifi .eth-card.on .ec-status .dot { background: #4fd39a; }' +
    '#view-wifi .eth-card.cable .ec-status { background: rgba(var(--accent-rgb),.16); color: var(--accent); } #view-wifi .eth-card.cable .ec-status .dot { background: var(--accent); }' +
    '#view-wifi .ec-big { margin-top: auto; display: flex; align-items: baseline; gap: 12px; }' +
    '#view-wifi .ec-big b { font: 600 64px/1 "Space Grotesk", sans-serif; } #view-wifi .ec-big span { font-size: 22px; color: #8C8C93; }' +
    '#view-wifi .ec-right { display: flex; flex-direction: column; justify-content: center; min-width: 0; }' +
    '#view-wifi .ec-row { display: flex; justify-content: space-between; align-items: center; gap: 16px; padding: 17px 0; border-bottom: 1px solid rgba(255,255,255,.07); }' +
    '#view-wifi .ec-row .k { font-size: 20px; color: #9a9aa4; } #view-wifi .ec-row .v { font: 21px "IBM Plex Mono", monospace; }' +
    '#view-wifi .ec-note { font-size: 18px; line-height: 1.5; color: #8C8C93; padding-top: 20px; }';
  document.head.appendChild(ethStyle);
  let wfPage = 0;
  function goWfPage(n) {
    wfPage = Math.max(0, Math.min(1, n));
    [wfPage1, wfPage2].forEach((p, i) => p.classList.toggle('on', i === wfPage));
    wfNav.querySelectorAll('.sn-btn').forEach((b, i) => b.classList.toggle('active', i === wfPage));
    const t = wfPage ? 'Kablolu' : 'Wi-Fi';
    if (wfSub.dataset.k !== t) { wfSub.dataset.k = t; wfSub.textContent = t; }
  }
  new MutationObserver(() => { if (__VIEW.classList.contains('active')) goWfPage(0); }).observe(__VIEW, { attributes: true, attributeFilter: ['class'] });
  goWfPage(0);
  (function () { const h = __VIEW.querySelector('.h-title'); if (h) h.textContent = 'Ağ Bağlantıları'; })();
  function setTxt(id, t) { const el = $(id); if (el.dataset.k !== t) { el.dataset.k = t; el.textContent = t; } }
  function renderEthernet() {
    const e = (state && state.ethernet) || {}, card = $('ethCard');
    card.classList.toggle('on', !!e.connected);
    card.classList.toggle('cable', !!e.cable && !e.connected);
    setTxt('ethStatus', !e.present ? 'Ağ kartı yok' : e.connected ? 'Bağlı' : e.cable ? 'Kablo takılı · adres bekleniyor' : 'Kablo takılı değil');
    $('ethSpeed').textContent = e.speed || '';
    card.querySelector('.ec-big').style.visibility = e.speed ? '' : 'hidden';      // kablo yokken hız gösterilmez
    $('ethIp').textContent = e.ip || '—';
    $('ethGw').textContent = e.gateway || '—';
    $('ethMac').textContent = e.mac || '—';
    setTxt('ethNote', e.connected ? 'Kablo bağlıyken internet kablodan kullanılır; Wi-Fi yedekte kalır.'
      : 'Ağ kablosunu taktığında birkaç saniye içinde kendiliğinden bağlanır. Büyük dosyaları bilgisayardan kopyalarken kablo Wi-Fi\'dan çok daha hızlıdır.');
  }
  // Wi-Fi sayfası açıkken kablo takılıp çıkarılırsa 5 sn içinde görünsün
  setInterval(() => {
    if (!__VIEW.classList.contains('active')) return;
    fetch('/api/wifi/summary').then(r => r.json()).then(d => { if (state) { state.ethernet = d.ethernet; renderEthernet(); } }).catch(() => {});
  }, 5000);

  function renderStatus() {
    if (!state) return;
    renderEthernet();
    wifiEnable.checked = state.enabled;
    screenEl.classList.toggle('wifi-off', !state.enabled);
    if (statusDetail.classList.contains('error')) return;
    screenEl.classList.toggle('wf-conn', !!state.connected);
    if (state.connected) {
      statusName.textContent = state.ssid || state.connection;
      statusDetail.textContent = 'Bağlı · ' + strengthLabel(bars(state.signal || 0));
      bandChip.textContent = state.band || '';
      bandChip.style.display = state.band ? '' : 'none';
      bandChip.classList.toggle('g5', state.band === '5 GHz');
      ipVal.textContent = state.ip || '—';
      ipMethod.textContent = state.method === 'manual' ? 'Sabit' : 'Otomatik';
      ipMethod.classList.toggle('manual', state.method === 'manual');
      speedVal.textContent = (state.link_mbps ? state.link_mbps + ' Mbps' : state.rate ? state.rate.replace('Mbit/s', 'Mbps') : '—') +
        (state.channel ? ' · ' + T('kanal {n}', { n: state.channel }) : '');
      infoRows.forEach(r => r.style.display = '');
    } else {
      statusName.textContent = state.enabled ? 'Bağlı Değil' : 'Wi-Fi Kapalı';
      statusDetail.textContent = state.enabled ? 'Bir ağ seçin' : 'Açmak için anahtarı kullanın';
      infoRows.forEach(r => r.style.display = 'none');
      bandChip.style.display = 'none';
    }
  }

  function renderList() {
    if (swipe || swipeOpen) return;                           // bir satır "Unut" için açık: otomatik yenileme onu kapatmasın
    listEl.innerHTML = '';
    if (!nets.length) {
      listEl.innerHTML = '<div class="device-row"><div class="device-info"><span class="d-name">' +
        (state && !state.enabled ? 'Wi-Fi kapalı' : 'Ağ bulunamadı · Tara\'ya dokunun') + '</span></div></div>';
      return;
    }
    nets.forEach(n => {
      const s = bars(n.signal);
      const row = document.createElement('div');
      row.className = 'device-row' + (n.connected ? ' connected' : '');
      const away = n.in_range === false;                       // kayıtlı ama kapsama dışında
      const status = n.connected ? 'Bağlı' : away ? 'Kayıtlı · kapsama dışında' : (n.saved ? 'Kayıtlı · ' : '') + strengthLabel(s);
      row.innerHTML =
        '<div class="device-icon">' + signalIcon(s) + '</div>' +
        '<div class="device-info"><span class="d-name">' + esc(n.ssid) + (n.secured ? ' ' + lockIcon : '') +
        '<span class="d-status">' + status + '</span></span></div>' +
        '<div class="device-actions">' +
        (n.connected
          ? '<button class="device-btn" data-action="disconnect">Bağlantıyı Kes</button>'
          : away ? '' : '<button class="device-btn primary" data-action="connect">Bağlan</button>') +
        '</div>';
      const btn = row.querySelector('button');
      if (btn) btn.addEventListener('click', () => {
        if (swipeAte) return;                                  // satır kaydırıldı: dokunuş sayılmasın
        if (n.connected) doDisconnect(btn);
        else if (n.secured && !n.saved) openPasswordModal(n.ssid);
        else doConnect(n.ssid, null, false, btn);
      });
      if (away) row.classList.add('away');
      if (n.saved) {                                           // kayıtlı ağ: sola kaydırınca arkasından "Unut" çıkar
        const wrap = document.createElement('div');
        wrap.className = 'wf-swipe';
        wrap.dataset.ssid = n.ssid;
        wrap.innerHTML = '<button class="wf-forget">Unut</button>';
        wrap.appendChild(row);
        listEl.appendChild(wrap);
        return;
      }
      listEl.appendChild(row);
    });
  }

  // ------------------------------------------------------------ kayıtlı ağı unut (satırı sola kaydır)
  // Düğme satırın arkasında durur; yanlışlıkla basılmasın diye ancak satır sola çekilince görünür. Unutulan ağın şifresi
  // ve IP ayarı silinir (sabit IP yüzünden bağlanamayan ağı sıfırdan kurmak için). Başka yere dokununca satır kapanır.
  const FORGET_W = 132;
  let swipe = null, swipeOpen = null, swipeAte = false;
  (function () {
    const st = document.createElement('style');
    st.textContent =
      '#view-wifi .wf-swipe { position: relative; flex: none; border-radius: 14px; overflow: hidden; touch-action: pan-y; }' +
      '#view-wifi .wf-swipe * { touch-action: pan-y; }' +
      '#view-wifi .wf-swipe .device-row { position: relative; z-index: 1; transition: transform .2s ease; will-change: transform; }' +
      '#view-wifi .wf-swipe.drag .device-row { transition: none; }' +
      '#view-wifi .wf-forget { position: absolute; top: 0; right: 0; bottom: 0; width: ' + FORGET_W + 'px; border: none; border-radius: 0 14px 14px 0; background: #E5484D; color: #fff;' +
      '  font: 600 18px "IBM Plex Sans", sans-serif; visibility: hidden; }' +
      '#view-wifi .wf-swipe.open .wf-forget, #view-wifi .wf-swipe.drag .wf-forget { visibility: visible; }' +
      '#view-wifi .wf-forget:disabled { opacity: .5; }' +
      '#view-wifi .device-row.away { opacity: .6; }' +
      '#view-wifi .wf-hint { font-size: 14px; color: #8C8C93; padding: 10px 4px 0; flex: none; }';
    document.head.appendChild(st);
    const hint = document.createElement('div');
    hint.className = 'wf-hint';
    hint.textContent = 'Kayıtlı ağı unutmak için satırını sola kaydırın.';
    listEl.after(hint);
  })();
  function swipeSet(wrap, x, open) {
    wrap.querySelector('.device-row').style.transform = x ? 'translateX(' + x + 'px)' : '';
    wrap.classList.toggle('open', !!open);
  }
  function swipeClose() { if (swipeOpen) { swipeSet(swipeOpen, 0, false); swipeOpen = null; } }
  listEl.addEventListener('pointerdown', e => {
    const wrap = e.target.closest('.wf-swipe');
    if (swipeOpen && swipeOpen !== wrap) swipeClose();
    if (!wrap || e.target.closest('.wf-forget')) return;
    swipe = { wrap, id: e.pointerId, x0: e.clientX, y0: e.clientY, base: swipeOpen === wrap ? -FORGET_W : 0, on: false, x: 0 };
  });
  listEl.addEventListener('pointermove', e => {
    if (!swipe || e.pointerId !== swipe.id) return;
    const dx = e.clientX - swipe.x0, dy = e.clientY - swipe.y0;
    if (!swipe.on) {
      if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) { swipe = null; return; }     // dikey: liste kayıyor
      if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
      swipe.on = true; swipe.wrap.classList.add('drag');
      try { listEl.setPointerCapture(e.pointerId); } catch (err) { /* yok */ }
    }
    swipe.x = Math.max(-FORGET_W, Math.min(0, swipe.base + dx));
    swipe.wrap.querySelector('.device-row').style.transform = 'translateX(' + swipe.x + 'px)';
  });
  function swipeEnd(e) {
    if (!swipe || (e && e.pointerId !== swipe.id)) return;
    const s = swipe; swipe = null;
    if (!s.on) return;
    s.wrap.classList.remove('drag');
    const open = s.x < -FORGET_W / 2;
    swipeSet(s.wrap, open ? -FORGET_W : 0, open);
    swipeOpen = open ? s.wrap : null;
    swipeAte = true; setTimeout(() => { swipeAte = false; }, 350);                         // kaydırmanın sonundaki "click" yutulsun
  }
  listEl.addEventListener('pointerup', swipeEnd);
  listEl.addEventListener('pointercancel', swipeEnd);
  listEl.addEventListener('scroll', swipeClose, { passive: true });
  listEl.addEventListener('click', e => {
    const b = e.target.closest('.wf-forget');
    if (!b) return;
    const ssid = b.parentNode.dataset.ssid;
    b.disabled = true;
    api('forget', { ssid }).then(s => { state = s; swipeOpen = null; renderStatus(); if (window.showToast) showToast(T('{a} unutuldu', { a: ssid }), 3000); return refreshNetworks(false); })
      .catch(err => { b.disabled = false; showError(err.message); });
  });

  // ------------------------------------------------------------ veri
  async function refreshStatus() {
    try { state = await api('status'); renderStatus(); }
    catch (e) { showError(e.message); }
  }
  async function refreshNetworks(rescan) {
    try {
      const r = await api('networks' + (rescan ? '?rescan=true' : ''));
      nets = r.networks;
      renderList();
      if (rescan && !r.rescanned) showError('Yeni tarama yapılamadı (izin gerekli) · son sonuçlar gösteriliyor');
    } catch (e) { showError(e.message); }
  }
  async function refreshAll(rescan) { await refreshStatus(); await refreshNetworks(rescan); }

  function setBusyButton(btn, text) {
    if (!btn) return () => {};
    const old = btn.textContent;
    btn.textContent = text;
    btn.disabled = true;
    return () => { btn.textContent = old; btn.disabled = false; };
  }

  // ------------------------------------------------------------ işlemler
  async function doConnect(ssid, password, hidden, btn) {
    busy = true;
    const restore = setBusyButton(btn, 'Bağlanıyor…');
    statusDetail.classList.remove('error');
    statusDetail.textContent = ssid + ' ağına bağlanılıyor…';
    try {
      state = await api('connect', { ssid, password: password || null, hidden: !!hidden });
      renderStatus();
      await refreshNetworks(false);
      return true;
    } catch (e) {
      restore();
      // Kayıtlı ağın şifresi değişmişse şifre iste
      if (/[Şş]ifre/.test(e.message) && !password) { openPasswordModal(ssid); setModalError(e.message); }
      else if (password !== null && pwModal.classList.contains('open')) setModalError(e.message);
      else showError(e.message);
      return false;
    } finally { busy = false; }
  }

  async function doDisconnect(btn) {
    busy = true;
    const restore = setBusyButton(btn, 'Kesiliyor…');
    try { state = await api('disconnect'); renderStatus(); await refreshNetworks(false); }
    catch (e) { restore(); showError(e.message); }
    finally { busy = false; }
  }

  wifiEnable.addEventListener('change', async () => {
    const want = wifiEnable.checked;
    busy = true;
    try { state = await api('enable', { enabled: want }); renderStatus(); await refreshNetworks(false); }
    catch (e) { wifiEnable.checked = !want; showError(e.message); }
    finally { busy = false; }
  });

  scanBtn.addEventListener('click', async function () {
    if (this.classList.contains('scanning')) return;
    this.classList.add('scanning');
    this.lastChild.textContent = ' Taranıyor…';
    await refreshNetworks(true);
    this.classList.remove('scanning');
    this.lastChild.textContent = ' Tara';
  });

  // ------------------------------------------------------------ şifre / ağ ekle penceresi
  const pwModal = $('pwModal');
  const pwInput = $('pwInput');
  const ssidField = $('ssidField');
  const ssidInput = $('ssidInput');
  const pwConnect = $('pwConnect');
  let pendingSsid = null;   // null = "Diğer Ağ Ekle" (gizli ağ)

  function setModalError(msg) { $('pwError').textContent = msg || ''; }

  function openPasswordModal(ssid) {
    pendingSsid = ssid;
    const adding = ssid === null;
    $('modalNetworkName').textContent = adding ? 'Ağ Ekle' : ssid;
    $('modalSub').textContent = adding ? 'Gizli ya da listede olmayan ağ' : 'Şifre gerekli';
    ssidField.hidden = !adding;
    ssidInput.value = '';
    pwInput.value = '';
    pwInput.type = 'password';
    pwInput.placeholder = adding ? 'Ağ şifresi (açık ağsa boş bırak)' : 'Ağ şifresi';
    setModalError('');
    pwModal.classList.add('open');
    setTimeout(() => (adding ? ssidInput : pwInput).focus(), 150);
  }
  function closePasswordModal() {
    pwModal.classList.remove('open');
    pendingSsid = null;
    if (window.OSK) window.OSK.close();
  }

  async function submitPassword() {
    const adding = pendingSsid === null;
    const ssid = adding ? ssidInput.value.trim() : pendingSsid;
    const pw = pwInput.value;
    if (!ssid) { setModalError('Ağ adını yazın'); return; }
    if (!adding && pw.length < 8) { setModalError('WiFi şifresi en az 8 karakter olmalı'); return; }
    setModalError('');
    const restore = setBusyButton(pwConnect, 'Bağlanıyor…');
    const ok = await doConnect(ssid, pw || '', adding);
    restore();
    if (ok) closePasswordModal();
  }

  $('pwCancel').addEventListener('click', closePasswordModal);
  pwConnect.addEventListener('click', submitPassword);
  pwInput.addEventListener('keydown', e => { if (e.key === 'Enter') submitPassword(); });
  ssidInput.addEventListener('keydown', e => { if (e.key === 'Enter') pwInput.focus(); });
  $('pwToggle').addEventListener('click', () => { pwInput.type = pwInput.type === 'password' ? 'text' : 'password'; });
  $('addNetworkBtn').addEventListener('click', () => openPasswordModal(null));

  // ------------------------------------------------------------ IP ayarları penceresi
  const ipModal = $('ipModal');
  const ipGrid = $('ipGrid');
  const ipFields = { address: $('ipAddress'), prefix: $('ipPrefix'), gateway: $('ipGateway'), dns: $('ipDns') };
  const ipSave = $('ipSave');
  let ipMode = 'auto';

  function setIpMode(mode) {
    ipMode = mode;
    __VIEW.querySelectorAll('#ipModeSeg button').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
    ipGrid.classList.toggle('disabled', mode === 'auto');
    $('ipNote').textContent = mode === 'auto'
      ? 'IP adresi modemden otomatik alınır. Modem her seferinde farklı adres verebilir.'
      : 'Cihaz her zaman bu adresi kullanır. Modemin dağıttığı aralıkla çakışmayan bir adres seçin.';
    if (mode === 'auto' && window.OSK) window.OSK.close();
  }

  function openIpModal() {
    if (!state || !state.connected) { showError('Önce bir WiFi ağına bağlanın'); return; }
    $('ipModalSub').textContent = state.ssid || state.connection;
    ipFields.address.value = state.ip || '';
    ipFields.prefix.value = state.prefix || 24;
    ipFields.gateway.value = state.gateway || '';
    ipFields.dns.value = (state.dns || []).join(' ');
    $('ipError').textContent = '';
    setIpMode(state.method === 'manual' ? 'manual' : 'auto');
    ipModal.classList.add('open');
  }
  function closeIpModal() { ipModal.classList.remove('open'); if (window.OSK) window.OSK.close(); }

  async function saveIp() {
    const body = { mode: ipMode };
    if (ipMode === 'manual') {
      body.address = ipFields.address.value.trim();
      body.prefix = parseInt(ipFields.prefix.value, 10) || 24;
      body.gateway = ipFields.gateway.value.trim();
      body.dns = ipFields.dns.value.split(/[\s,]+/).filter(Boolean);
    }
    $('ipError').textContent = '';
    if (window.OSK) window.OSK.close();
    busy = true;
    const restore = setBusyButton(ipSave, 'Uygulanıyor…');
    try {
      state = await api('ip', body);
      renderStatus();
      closeIpModal();
    } catch (e) {
      $('ipError').textContent = e.message;
    } finally { restore(); busy = false; }
  }

  __VIEW.querySelectorAll('#ipModeSeg button').forEach(b => b.addEventListener('click', () => setIpMode(b.dataset.mode)));
  $('ipEditBtn').addEventListener('click', openIpModal);
  $('ipCancel').addEventListener('click', closeIpModal);
  ipSave.addEventListener('click', saveIp);
  Object.values(ipFields).forEach((f, i, all) => f.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    if (all[i + 1]) setTimeout(() => all[i + 1].focus(), 0); else saveIp();
  }));

  // ------------------------------------------------------------ sayfa açık/kapalı
  function onVisibility() {
    const active = __VIEW.classList.contains('active');
    if (active && !pollTimer) {
      refreshAll(false);
      pollTimer = setInterval(() => { if (!busy) refreshStatus(); }, 5000);
    } else if (!active && pollTimer) {
      clearInterval(pollTimer); pollTimer = null;
      pwModal.classList.remove('open'); ipModal.classList.remove('open');
    }
  }
  new MutationObserver(onVisibility).observe(__VIEW, { attributes: true, attributeFilter: ['class'] });

  // Başlangıçta sahte verileri gösterme
  listEl.innerHTML = '';
  statusDetail.textContent = 'Yükleniyor…';

  $('backBtn').addEventListener('click', () => showView('settingsmenu'));
  $('homeBtn').addEventListener('click', () => showView('home'));
