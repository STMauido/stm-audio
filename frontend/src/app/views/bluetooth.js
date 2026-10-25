  // Bluetooth ayarları: aç/kapa, keşfedilebilir, cihaz adı, eşleşmiş/bulunan cihazlar (/api/bt, Live 'bt').
  const screenEl = $('screen');
  const statusCard = __VIEW.querySelector('.status-card');
  const statusName = $('statusName');
  const statusDetail = $('statusDetail');
  const btOrb = $('btOrb');
  const btEnable = $('btEnable');
  const discoverable = $('discoverable');
  const pairedListEl = $('pairedList');
  const availableListEl = $('availableList');
  const scanBtn = $('scanBtn');
  const nameVal = __VIEW.querySelector('.device-name-row .val');

  const ICONS = {
    phone: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 18h2"/></svg>',
    computer: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M2 20h20"/></svg>',
    audio: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2" width="14" height="20" rx="3"/><circle cx="12" cy="15" r="3.5"/><circle cx="12" cy="7" r="1"/></svg>',
  };
  const TRASH = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>';
  function iconFor(d) {
    const i = d.icon || '';
    if (i.startsWith('phone')) return ICONS.phone;
    if (i.startsWith('computer')) return ICONS.computer;
    if (i.startsWith('audio')) return ICONS.audio;
    return d.audio ? ICONS.phone : ICONS.computer;
  }
  function esc(t) { const e = document.createElement('div'); e.textContent = t == null ? '' : t; return e.innerHTML; }

  let bt = null;
  let audioOut = null;            // ses çıkışı durumu (/api/audio .output): dac | bt
  let busy = {};                 // adres -> işlem sürüyor ("Bağlanıyor…" gösterimi)
  let messageTimer = null;
  let armedRemove = null;        // "Unut" ilk dokunuşta kurulur, 3 sn içinde ikinci dokunuş siler

  async function api(path, body, method) {
    const r = await fetch('/api/bt/' + path, {
      method: method || 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || ('Hata ' + r.status));
    return d;
  }
  function showError(msg) {
    clearTimeout(messageTimer);
    statusDetail.textContent = '⚠ ' + msg;
    messageTimer = setTimeout(() => { messageTimer = null; render(); }, 5000);
  }

  // ------------------------------------------------------------ çizim
  function deviceRow(d, kind) {
    const row = document.createElement('div');
    row.className = 'device-row' + (d.connected ? ' connected' : '');
    const working = busy[d.address];
    // ses alıcısı (hoparlör / kulaklık / alıcı aparat) bağlıyken: sesi DAC yerine buna gönder
    const out = audioOut || {}, sending = d.connected && d.sink && out.current === 'bt';
    const status = working || (sending ? 'Bağlı · ses bu cihaza gidiyor' : d.connected ? (bt.streaming ? 'Bağlı · ses çalıyor' : 'Bağlı')
      : kind === 'paired' ? 'Eşleşmiş' : 'Eşleştirilebilir');
    let actions;
    if (kind === 'paired') {
      actions = (d.connected && d.sink ? '<button class="device-btn ' + (sending ? '' : 'primary') + '" data-out="' + (sending ? 'dac' : 'bt') + '">' +
          (sending ? 'DAC\'a dön' : 'Sesi buraya gönder') + '</button>' : '') +
        '<button class="device-btn ' + (d.connected ? '' : 'primary') + '" data-action="' +
        (d.connected ? 'disconnect' : 'connect') + '"' + (working ? ' disabled' : '') + '>' + (d.connected ? 'Kes' : 'Bağlan') + '</button>' +
        (armedRemove === d.address
          ? '<button class="device-btn danger" data-action="remove" style="color:#E36;border-color:#E36;">Unut?</button>'
          : '<button class="icon-only-btn" data-action="remove" aria-label="Unut" title="Unut">' + TRASH + '</button>');
    } else {
      actions = '<button class="device-btn primary" data-action="connect"' + (working ? ' disabled' : '') + '>Eşleştir</button>';
    }
    row.innerHTML = '<div class="device-icon">' + iconFor(d) + '</div>' +
      '<div class="device-info"><span class="d-name">' + esc(d.name) + '</span><span class="d-status">' + status + '</span></div>' +
      '<div class="device-actions">' + actions + '</div>';
    row.querySelectorAll('[data-action]').forEach(b => b.addEventListener('click', () => deviceAction(d, b.dataset.action)));
    row.querySelectorAll('[data-out]').forEach(b => b.addEventListener('click', () => {
      b.disabled = true;
      fetch('/api/audio/output', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ output: b.dataset.out }) })
        .then(r => r.json().then(v => { if (!r.ok) throw new Error(v.error || 'Hata'); return v; }))
        .then(v => { audioOut = v.output; render(); if (window.showToast) showToast(T(audioOut.current === 'bt' ? 'Ses Bluetooth hoparlöre gidiyor' : 'Ses DAC çıkışında')); })
        .catch(e => { b.disabled = false; if (window.showToast) showToast(T(e.message)); });
    }));
    return row;
  }

  function emptyRow(text) {
    const e = document.createElement('div');
    e.style.cssText = 'text-align:center;color:var(--text-4);font-size:17px;padding:22px 0;';
    e.textContent = text;
    return e;
  }

  // ---- bağlı hoparlörün / alıcı modülün kendi ses düzeyi (AVRCP mutlak ses; destekleyen alıcıda görünür)
  const spk = document.createElement('div');
  spk.className = 'spk-vol';
  spk.innerHTML = '<div class="spk-head"><span class="spk-t">Alıcı sesi</span><span class="spk-n no-i18n"></span><b class="spk-v no-i18n"></b></div>' +
    '<input type="range" min="0" max="100" step="1" class="spk-r" aria-label="Alıcı sesi">';
  const spkR = spk.querySelector('.spk-r');
  $('nowPlayingLink').after(spk);
  const spkStyle = document.createElement('style');
  spkStyle.textContent =
    '#view-bluetooth .spk-vol { display: none; align-self: stretch; text-align: left; margin: 0 0 18px; padding: 14px 16px; border-radius: 14px; background: var(--panel-2, #17171B); border: 1px solid var(--border, #3A3A42); }' +
    '#view-bluetooth .spk-vol.on { display: block; }' +
    '#view-bluetooth .spk-head { display: flex; align-items: baseline; gap: 8px; }' +
    '#view-bluetooth .spk-t { font-size: 17px; color: var(--text, #F5F4F1); } #view-bluetooth .spk-n { flex: 1; min-width: 0; font-size: 14px; color: var(--text-3, #8C8C93); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
    '#view-bluetooth .spk-v { font: 600 17px "IBM Plex Mono", monospace; color: var(--accent); }' +
    '#view-bluetooth .spk-r { width: 100%; height: 44px; margin: 4px 0 0; accent-color: var(--accent); }';
  document.head.appendChild(spkStyle);
  let spkDrag = false, spkAt = 0, spkTimer = null;
  function spkSend(final) {
    clearTimeout(spkTimer);
    const go = () => { spkAt = Date.now(); api('speaker_volume', { pct: +spkR.value }).catch(() => {}); };
    if (final || Date.now() - spkAt > 150) go(); else spkTimer = setTimeout(go, 150);       // sürüklerken saniyede birkaç kez
  }
  spkR.addEventListener('input', () => { spkDrag = true; spk.querySelector('.spk-v').textContent = spkR.value + '%'; spkSend(false); });
  spkR.addEventListener('change', () => { spkDrag = false; spkSend(true); });
  function renderSpk() {
    const v = bt && bt.powered && bt.speaker_volume;
    spk.classList.toggle('on', !!v);
    if (!v) return;
    spk.querySelector('.spk-n').textContent = v.name || '';
    if (!spkDrag) { spkR.value = v.pct; spk.querySelector('.spk-v').textContent = v.pct + '%'; }   // modülün kendi düğmesi çevrilince de güncellenir
  }

  function render() {
    if (!bt) return;
    renderSpk();
    const on = bt.available && bt.powered;
    btEnable.checked = on;
    btEnable.disabled = !bt.available;
    discoverable.checked = on && bt.discoverable;
    discoverable.disabled = !on;
    screenEl.classList.toggle('bt-off', !on);
    btOrb.classList.toggle('discoverable', on && bt.discoverable);
    if (document.activeElement !== nameVal.querySelector('input')) nameVal.textContent = bt.alias || '—';

    const connected = bt.devices.find(d => d.connected);
    statusCard.classList.toggle('has-connection', !!(connected && connected.audio));
    if (!messageTimer) {
      if (!bt.available) { statusName.textContent = 'Adaptör Yok'; statusDetail.textContent = bt.error || 'USB Bluetooth adaptörünü takın'; }
      else if (!on) { statusName.textContent = 'Kapalı'; statusDetail.textContent = 'Açmak için anahtarı kullanın'; }
      else if (connected) { statusName.textContent = connected.name; statusDetail.textContent = bt.streaming ? 'Bağlı · ses akışı alınıyor' : 'Bağlı'; }
      else {
        statusName.textContent = 'Bağlı Değil';
        statusDetail.textContent = bt.discoverable ? 'Telefonunuzdan "' + bt.alias + '" cihazına bağlanın' : 'Yeni cihaz için "Keşfedilebilir"i açın';
      }
    }

    pairedListEl.innerHTML = '';
    const paired = bt.devices.filter(d => d.paired);
    if (paired.length) paired.forEach(d => pairedListEl.appendChild(deviceRow(d, 'paired')));
    else pairedListEl.appendChild(emptyRow('Henüz eşleşmiş cihaz yok'));

    availableListEl.innerHTML = '';
    const available = bt.devices.filter(d => !d.paired);
    if (available.length) available.forEach(d => availableListEl.appendChild(deviceRow(d, 'available')));
    else availableListEl.appendChild(emptyRow(bt.discovering ? 'Aranıyor…' : 'Yakında cihaz bulunamadı — Tara\'ya basın'));

    scanBtn.classList.toggle('scanning', !!bt.discovering);
    scanBtn.lastChild.textContent = bt.discovering ? ' Taranıyor…' : ' Tara';
  }

  // ------------------------------------------------------------ işlemler
  async function deviceAction(d, action) {
    if (action === 'remove' && armedRemove !== d.address) {
      armedRemove = d.address;
      render();
      setTimeout(() => { if (armedRemove === d.address) { armedRemove = null; render(); } }, 3000);
      return;
    }
    armedRemove = null;
    busy[d.address] = action === 'connect' ? (d.paired ? 'Bağlanıyor…' : 'Eşleştiriliyor…') : action === 'disconnect' ? 'Kesiliyor…' : 'Siliniyor…';
    render();
    try { bt = await api('device/' + encodeURIComponent(d.address) + '/' + action); }
    catch (e) { showError(e.message); }
    finally { delete busy[d.address]; render(); }
  }

  btEnable.addEventListener('change', () => api('power', { on: btEnable.checked }).then(s => { bt = s; render(); })
    .catch(e => { btEnable.checked = !btEnable.checked; showError(e.message); }));
  discoverable.addEventListener('change', () => api('discoverable', { on: discoverable.checked }).then(s => { bt = s; render(); })
    .catch(e => { discoverable.checked = !discoverable.checked; showError(e.message); }));
  scanBtn.addEventListener('click', () => { if (!bt || !bt.discovering) api('scan', { on: true }).then(s => { bt = s; render(); }).catch(e => showError(e.message)); });

  // Cihaz adı: dokun, yaz (ekran klavyesi), Enter ile kaydet
  nameVal.style.cursor = 'pointer';
  nameVal.title = 'Değiştirmek için dokunun';
  nameVal.addEventListener('click', () => {
    if (nameVal.querySelector('input')) return;
    const input = document.createElement('input');
    input.type = 'text';
    input.value = bt ? bt.alias : '';
    input.maxLength = 40;
    input.setAttribute('autocapitalize', 'off');
    input.style.cssText = 'width:100%;font:inherit;color:inherit;background:var(--panel-2);border:1px solid var(--blue);border-radius:8px;padding:6px 8px;outline:none;';
    nameVal.textContent = '';
    nameVal.appendChild(input);
    input.focus();
    input.select();
    const done = save => {
      const name = input.value.trim();
      input.remove();
      if (save && name && bt && name !== bt.alias) api('alias', { name }, 'PUT').then(s => { bt = s; render(); }).catch(e => showError(e.message));
      render();
    };
    input.addEventListener('keydown', e => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); });
    input.addEventListener('blur', () => setTimeout(() => { if (input.isConnected) done(true); }, 0));
  });

  Live.on('bt', s => { bt = s; render(); });
  Live.on('audio', s => { audioOut = s && s.output; if (bt) render(); });
  fetch('/api/audio').then(r => r.json()).then(s => { audioOut = s.output; if (bt) render(); }).catch(() => {});
  new MutationObserver(() => {
    if (__VIEW.classList.contains('active')) fetch('/api/bt').then(r => r.json()).then(s => { bt = s; render(); }).catch(() => {});
  }).observe(__VIEW, { attributes: true, attributeFilter: ['class'] });

  $('backBtn').addEventListener('click', () => showView('settingsmenu'));
  $('homeBtn').addEventListener('click', () => showView('home'));
  $('nowPlayingLink').addEventListener('click', () => showView('btmedia'));
