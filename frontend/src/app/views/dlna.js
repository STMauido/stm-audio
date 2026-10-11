  // Ayarlar > DLNA (backend/dlna.py): alıcıyı aç / kapat, ağda görünen ad, durum ve kısa kullanım bilgisi.
  let st = null, typing = false;
  const nameEl = $('dlnaName'), saveBtn = $('dlnaSave');
  function esc(t) { const e = document.createElement('div'); e.textContent = t == null ? '' : t; return e.innerHTML; }
  function stateText() {
    if (!st) return '—';
    if (!st.enabled) return T('Kapalı');
    if (!st.running) return T('Başlatılamadı');
    return st.state === 'PLAYING' ? T('Çalıyor') : st.state === 'PAUSED_PLAYBACK' ? T('Duraklatıldı') : T('Hazır, bekliyor');
  }
  function render() {
    if (!st) return;
    const name = st.name || 'STM.audio';
    $('dlnaEnabled').checked = !!st.enabled;
    $('nameRow').classList.toggle('dim', !st.enabled);
    $('statusCard').classList.toggle('dim', !st.enabled);
    if (!typing) { nameEl.value = name; saveBtn.disabled = true; }       // ad yazılırken kutuya dokunma
    $('dlnaState').textContent = stateText();
    $('dlnaIp').textContent = st.ip || '—';
    $('dlnaCtl').textContent = st.controller || '—';
    $('dlnaSong').textContent = st.title ? (st.artist ? st.artist + ' – ' : '') + st.title : '—';
    $('dlnaHelp').innerHTML =
      '<p>' + T('<b>Android:</b> BubbleUPnP ya da Hi-Fi Cast gibi bir uygulamada oynatıcı olarak <b>{n}</b> seç, sonra şarkını çal.', { n: esc(name) }) + '</p>' +
      '<p>' + T('<b>Windows:</b> müzik dosyasına sağ tıkla → <b>Cihaza yayınla</b> → <b>{n}</b>.', { n: esc(name) }) + '</p>' +
      '<p>' + T('<b>iPhone / Mac:</b> Denetim Merkezi\'nde ses çıkışı (AirPlay) düğmesine dokun, <b>{n}</b> seç.', { n: esc(name) }) + '</p>' +
      '<p>' + T('Telefon ve bu cihaz aynı Wi-Fi ağında olmalı. Şarkı başlayınca radyo ya da müzik durur; ses, ekolayzır ve spektrum normal çalışır.') + '</p>';
  }
  function load() {
    fetch('/api/dlna').then(r => r.json()).then(s => { st = s; render(); }).catch(() => {});
    fetch('/api/airplay').then(r => r.json()).then(renderAp).catch(() => {});
  }
  // AirPlay (backend/airplay.py): aç / kapat, durum; kurulu değilse kurulum komutu
  let ap = null;
  function renderAp(s) {
    if (s) ap = s;
    if (!ap) return;
    $('apCard').classList.toggle('no-ap', !ap.installed);
    $('apEnabled').checked = !!ap.enabled; $('apEnabled').disabled = !ap.installed;
    $('apState').textContent = !ap.enabled ? T('Kapalı') : !ap.running ? T('Başlatılamadı') : ap.playing ? T('Çalıyor') + (ap.client ? ' · ' + ap.client : '') : T('Hazır, bekliyor');
    $('apSong').textContent = ap.playing && ap.title ? (ap.artist ? ap.artist + ' – ' : '') + ap.title : '—';
  }
  $('apEnabled').addEventListener('change', e => fetch('/api/settings/airplay', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled: e.target.checked }) }).then(() => setTimeout(load, 800)).catch(() => {}));
  Live.on('airplay', s => { if (__VIEW.classList.contains('active')) renderAp(s); else ap = s; });
  function put(v) {
    typing = false;
    fetch('/api/settings/dlna', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(v) }).then(load).catch(() => {});
  }
  $('dlnaEnabled').addEventListener('change', e => put({ enabled: e.target.checked }));
  nameEl.addEventListener('input', () => { typing = true; saveBtn.disabled = !nameEl.value.trim() || nameEl.value.trim() === (st && st.name); });
  saveBtn.addEventListener('click', () => {
    const v = nameEl.value.trim().slice(0, 24);
    nameEl.blur(); if (window.OSK) OSK.close();
    if (v) {
      put({ name: v });
      fetch('/api/settings/airplay', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: v }) }).catch(() => {});   // aynı ad AirPlay'de de
    }
  });
  $('backBtn').addEventListener('click', () => { typing = false; showView('settingsmenu'); });
  $('homeBtn').addEventListener('click', () => { typing = false; showView('home'); });
  Live.on('dlna', s => { st = s; if (__VIEW.classList.contains('active')) render(); });
  document.addEventListener('langchange', () => { render(); renderAp(); });     // kullanım bilgisi JS ile yazılıyor: dil değişince yeniden

  new MutationObserver(() => { if (__VIEW.classList.contains('active')) { typing = false; load(); } }).observe(__VIEW, { attributes: true, attributeFilter: ['class'] });
  load();
