  // Ayarlar > DLNA (backend/dlna.py): alıcıyı aç / kapat, ağda görünen ad, durum ve kısa kullanım bilgisi.
  let st = null, typing = false, ap = null, sp = null;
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
    const net = '<p>' + T('Telefon ve bu cihaz aynı Wi-Fi ağında olmalı. Şarkı başlayınca radyo ya da müzik durur; ses, ekolayzır ve spektrum normal çalışır.') + '</p>';
    $('dlnaHelp').innerHTML =
      '<p>' + T('<b>Android:</b> BubbleUPnP ya da Hi-Fi Cast gibi bir uygulamada oynatıcı olarak <b>{n}</b> seç, sonra şarkını çal.', { n: esc(name) }) + '</p>' +
      '<p>' + T('<b>Windows:</b> müzik dosyasına sağ tıkla → <b>Cihaza yayınla</b> → <b>{n}</b>.', { n: esc(name) }) + '</p>' + net;
    $('apHelp').innerHTML =
      '<p>' + T('<b>iPhone / Mac:</b> Denetim Merkezi\'nde ses çıkışı (AirPlay) düğmesine dokun, <b>{n}</b> seç.', { n: esc(name) }) + '</p>' +
      '<p>' + T('Müzik uygulamalarının içindeki AirPlay düğmesi de aynı listeyi açar; ses düzeyi telefondan ayarlanır.') + '</p>' + net;
    $('spHelp').innerHTML =
      '<p>' + T('<b>Spotify:</b> çalan şarkının altındaki cihaz simgesine dokun, <b>{n}</b> seç.', { n: esc(name) }) + '</p>' +
      '<p>' + T('Bir kez bağlandıktan sonra cihaz, hesabının cihaz listesinde başka ağdayken de görünür. Ekrandaki Spotify uygulamasından bağımsız çalışır.') + '</p>' + net;
    $('apName').textContent = $('spName').textContent = name;
    hub();
  }
  // bölümler: DLNA / AirPlay / Spotify Connect — soldaki listeden seçilir (Genel Ayarlar ile aynı düzen; satırda alıcının durumu)
  const scr = __VIEW.querySelector('.screen') || __VIEW, TITLES = { dlna: 'DLNA', airplay: 'AirPlay', spotify: 'Spotify Connect' };
  function page(p) {
    if (!TITLES[p]) p = 'dlna';
    scr.dataset.pg = p;
    $('pageSub').textContent = TITLES[p];
    $('sideNav').querySelectorAll('.sn-btn').forEach(b => b.classList.toggle('active', b.dataset.go === p));
  }
  $('sideNav').addEventListener('click', e => { const b = e.target.closest('.sn-btn'); if (b) { typing = false; if (window.OSK) OSK.close(); page(b.dataset.go); } });
  function chip(id, on, text) { const e = $(id); e.textContent = text; e.classList.toggle('on', !!on); }
  function hub() {
    if (st) chip('hubDlna', st.enabled && st.running, stateText());
    if (ap) chip('hubAp', ap.installed && ap.enabled && ap.running, !ap.installed ? T('Kurulu değil.') : $('apState').textContent);
    if (sp) chip('hubSp', sp.installed && sp.enabled && sp.running, !sp.installed ? T('Kurulu değil.') : $('spState').textContent);
  }
  __VIEW.querySelectorAll('.hub-tile').forEach(b => b.addEventListener('click', () => page(b.dataset.go)));
  function load() {
    fetch('/api/dlna').then(r => r.json()).then(s => { st = s; render(); }).catch(() => {});
    fetch('/api/airplay').then(r => r.json()).then(renderAp).catch(() => {});
    fetch('/api/spconnect').then(r => r.json()).then(renderSp).catch(() => {});
  }
  // AirPlay (backend/airplay.py): aç / kapat, durum; kurulu değilse kurulum komutu
  function renderAp(s) {
    if (s) ap = s;
    if (!ap) return;
    $('apCard').classList.toggle('no-ap', !ap.installed);
    $('apEnabled').checked = !!ap.enabled; $('apEnabled').disabled = !ap.installed;
    $('apState').textContent = !ap.enabled ? T('Kapalı') : !ap.running ? T('Başlatılamadı') : ap.playing ? T('Çalıyor') : T('Hazır, bekliyor');
    $('apSong').textContent = ap.playing && ap.title ? (ap.artist ? ap.artist + ' – ' : '') + ap.title : '—';
    $('apClient').textContent = ap.playing && ap.client ? ap.client : '—';
    hub();
  }
  $('apEnabled').addEventListener('change', e => fetch('/api/settings/airplay', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled: e.target.checked }) }).then(() => setTimeout(load, 800)).catch(() => {}));
  Live.on('airplay', s => { if (__VIEW.classList.contains('active')) renderAp(s); else ap = s; });
  // Spotify Connect (backend/spconnect.py): aç / kapat, durum; kurulu değilse "Kur" düğmesi (root gerekmez)
  function renderSp(s) {
    if (s) sp = s;
    if (!sp) return;
    $('spCard').classList.toggle('no-ap', !sp.installed);
    $('spEnabled').checked = !!sp.enabled; $('spEnabled').disabled = !sp.installed;
    $('spInstallText').textContent = sp.installing ? T('İndiriliyor…') : sp.error ? T(sp.error) : T('Kurulu değil.');
    $('spInstallBtn').disabled = !!sp.installing;
    $('spState').textContent = !sp.enabled ? T('Kapalı') : !sp.running ? T('Başlatılamadı') : sp.playing ? T('Çalıyor') : sp.paused ? T('Duraklatıldı') : sp.active ? T('Bağlı') : T('Hazır, bekliyor');
    $('spSong').textContent = sp.title ? (sp.artist ? sp.artist + ' – ' : '') + sp.title : '—';
    $('spUser').textContent = sp.user || '—';
    hub();
  }
  $('spEnabled').addEventListener('change', e => fetch('/api/settings/spconnect', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled: e.target.checked }) }).then(() => setTimeout(load, 800)).catch(() => {}));
  $('spInstallBtn').addEventListener('click', () => fetch('/api/spconnect/install', { method: 'POST' }).catch(() => {}));
  Live.on('spconnect', s => { if (__VIEW.classList.contains('active')) renderSp(s); else sp = s; });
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
      fetch('/api/settings/spconnect', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: v }) }).catch(() => {});   // ve Spotify Connect'te
    }
  });
  $('backBtn').addEventListener('click', () => { typing = false; if (window.OSK) OSK.close(); showView('settingsmenu'); });
  $('homeBtn').addEventListener('click', () => { typing = false; showView('home'); });
  Live.on('dlna', s => { st = s; if (__VIEW.classList.contains('active')) render(); });
  document.addEventListener('langchange', () => { render(); renderAp(); renderSp(); page(scr.dataset.pg); });     // kullanım bilgisi JS ile yazılıyor: dil değişince yeniden

  new MutationObserver(() => { if (__VIEW.classList.contains('active')) { typing = false; page('dlna'); load(); } }).observe(__VIEW, { attributes: true, attributeFilter: ['class'] });
  load();
