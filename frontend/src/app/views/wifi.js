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
  // Kablolu bağlantı (eth0): sol kartın altında bir satır
  const ethRow = document.createElement('div');
  ethRow.className = 'eth-row';
  ethRow.innerHTML = '<span class="eth-icon"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="12" rx="2"/><path d="M8 15v3h8v-3M10 18v3M14 18v3M8 7v3M12 7v3M16 7v3"/></svg></span>' +
    '<span class="eth-text"><span class="eth-name">Kablolu Bağlantı</span><span class="eth-sub"></span></span><span class="eth-dot"></span>';
  $('addNetworkBtn').after(ethRow);
  const ethStyle = document.createElement('style');
  ethStyle.textContent =
    '#view-wifi .eth-row { display: flex; align-items: center; gap: 14px; margin-top: 14px; padding: 14px 16px; border-radius: 14px; align-self: stretch; width: 100%; box-sizing: border-box; text-align: left;' +
    '  border: 1px solid var(--border); background: rgba(255,255,255,.03); }' +
    '#view-wifi .eth-icon { width: 42px; height: 42px; border-radius: 12px; flex: none; display: flex; align-items: center; justify-content: center;' +
    '  background: rgba(255,255,255,.06); color: var(--text-3); }' +
    '#view-wifi .eth-row.on .eth-icon { background: rgba(76,201,160,.18); color: #4cc9a0; }' +
    '#view-wifi .eth-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }' +
    '#view-wifi .eth-name { font-size: 17px; color: var(--text); }' +
    '#view-wifi .eth-sub { font-size: 14px; color: var(--text-3); }' +
    '#view-wifi .eth-dot { width: 10px; height: 10px; border-radius: 50%; background: var(--text-4); flex: none; }' +
    '#view-wifi .eth-row.on .eth-dot { background: #4cc9a0; box-shadow: 0 0 10px #4cc9a0; }';
  document.head.appendChild(ethStyle);
  function renderEthernet() {
    const e = state && state.ethernet;
    if (!e || !e.present) { ethRow.style.display = 'none'; return; }
    ethRow.style.display = '';
    ethRow.classList.toggle('on', !!e.connected);
    ethRow.querySelector('.eth-sub').textContent = e.connected
      ? 'Bağlı · ' + e.ip + (e.speed ? ' · ' + e.speed : '')
      : e.cable ? 'Kablo takılı · adres alınıyor…' : 'Kablo takılı değil';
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
      const status = n.connected ? 'Bağlı' : (n.saved ? 'Kayıtlı · ' : '') + strengthLabel(s);
      row.innerHTML =
        '<div class="device-icon">' + signalIcon(s) + '</div>' +
        '<div class="device-info"><span class="d-name">' + esc(n.ssid) + (n.secured ? ' ' + lockIcon : '') +
        '<span class="d-status">' + status + '</span></span></div>' +
        '<div class="device-actions">' +
        (n.connected
          ? '<button class="device-btn" data-action="disconnect">Bağlantıyı Kes</button>'
          : '<button class="device-btn primary" data-action="connect">Bağlan</button>') +
        '</div>';
      const btn = row.querySelector('button');
      btn.addEventListener('click', () => {
        if (n.connected) doDisconnect(btn);
        else if (n.secured && !n.saved) openPasswordModal(n.ssid);
        else doConnect(n.ssid, null, false, btn);
      });
      listEl.appendChild(row);
    });
  }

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
      if (/Şifre/.test(e.message) && !password) { openPasswordModal(ssid); setModalError(e.message); }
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
