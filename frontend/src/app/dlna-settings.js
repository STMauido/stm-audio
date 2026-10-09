// ---------------------------------------------------------------- DLNA ayar kartı (Ayarlar > DLNA)
// Aç / kapat, ağda görünen ad, durum (IP, bağlı kumanda, çalan şarkı) ve kısa kullanım bilgisi. backend/dlna.py
(function () {
  var dlg = document.createElement('div'), st = null, editing = false;
  dlg.id = 'dlnaDlg';
  document.body.appendChild(dlg);
  var css = document.createElement('style');
  css.textContent =
    '#dlnaDlg { position: fixed; inset: 0; z-index: 900; display: none; align-items: flex-start; justify-content: center; padding-top: 28px; background: rgba(5,6,10,.78); }' +
    '#dlnaDlg.open { display: flex; }' +
    '#dlnaDlg .dl-card { width: 1100px; color: #fff; padding: 22px 28px 26px; border-radius: 24px; background: #101014; border: 1px solid rgba(255,255,255,.12); box-shadow: 0 30px 90px rgba(0,0,0,.7); }' +
    '#dlnaDlg .dl-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 16px; }' +
    '#dlnaDlg .dl-title { font: 600 28px "Space Grotesk", sans-serif; }' +
    '#dlnaDlg .dl-sub { font-size: 16px; color: #8C8C93; margin-top: 2px; }' +
    '#dlnaDlg .dl-close { width: 56px; height: 56px; border-radius: 16px; border: 1px solid rgba(255,255,255,.12); background: #1b1b21; color: #fff; display: flex; align-items: center; justify-content: center; }' +
    '#dlnaDlg .dl-body { display: flex; gap: 20px; }' +
    '#dlnaDlg .dl-col { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 16px; }' +
    '#dlnaDlg .dl-sec { padding: 14px 16px 16px; border-radius: 16px; background: #17171c; border: 1px solid rgba(255,255,255,.07); }' +
    '#dlnaDlg .dl-lab { font: 500 14px "IBM Plex Mono", ui-monospace, monospace; letter-spacing: .08em; text-transform: uppercase; color: #9a9aa3; margin-bottom: 10px; }' +
    '#dlnaDlg .dl-chips { display: flex; gap: 10px; }' +
    '#dlnaDlg .dl-chip { flex: 1; height: 56px; border-radius: 13px; border: 1px solid rgba(255,255,255,.12); background: #22222a; color: #fff; font: 600 19px "IBM Plex Sans", sans-serif; }' +
    '#dlnaDlg .dl-chip.on { background: #6FB1EC; border-color: #6FB1EC; color: #0b1118; }' +
    '#dlnaDlg .dl-name { display: flex; gap: 10px; }' +
    '#dlnaDlg .dl-name input { flex: 1; min-width: 0; height: 56px; padding: 0 16px; border-radius: 13px; border: 1px solid rgba(255,255,255,.16); background: #0E0E11; color: #fff; font: 500 21px "IBM Plex Sans", sans-serif; }' +
    '#dlnaDlg .dl-name button { width: 130px; height: 56px; border-radius: 13px; border: none; background: #6FB1EC; color: #0b1118; font: 600 19px "IBM Plex Sans", sans-serif; }' +
    '#dlnaDlg .dl-name button:disabled { opacity: .35; }' +
    '#dlnaDlg .dl-row { display: flex; justify-content: space-between; gap: 16px; padding: 7px 0; font-size: 19px; border-bottom: 1px solid rgba(255,255,255,.06); }' +
    '#dlnaDlg .dl-row:last-child { border-bottom: none; }' +
    '#dlnaDlg .dl-row span:first-child { color: #9a9aa3; flex: none; }' +
    '#dlnaDlg .dl-row span:last-child { text-align: right; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
    '#dlnaDlg .dl-help { font-size: 17px; line-height: 1.45; color: #c9c9d0; }' +
    '#dlnaDlg .dl-help b { color: #fff; font-weight: 600; }' +
    '#dlnaDlg .dl-help p { margin: 0 0 9px; } #dlnaDlg .dl-help p:last-child { margin-bottom: 0; }';
  document.head.appendChild(css);

  function esc(t) { var e = document.createElement('div'); e.textContent = t == null ? '' : t; return e.innerHTML; }
  function tr(s, p) { return window.T ? window.T(s, p) : s; }
  function stateText() {
    if (!st) return '…';
    if (!st.enabled) return tr('Kapalı');
    if (!st.running) return tr('Başlatılamadı');
    return st.state === 'PLAYING' ? tr('Çalıyor') : st.state === 'PAUSED_PLAYBACK' ? tr('Duraklatıldı') : tr('Hazır, bekliyor');
  }
  function rows() {
    return '<div class="dl-row"><span>' + esc(tr('Durum')) + '</span><span>' + esc(stateText()) + '</span></div>' +
      '<div class="dl-row"><span>' + esc(tr('Cihaz adresi')) + '</span><span class="no-i18n">' + esc(st && st.ip ? st.ip : '—') + '</span></div>' +
      '<div class="dl-row"><span>' + esc(tr('Son kumanda')) + '</span><span class="no-i18n">' + esc(st && st.controller ? st.controller : '—') + '</span></div>' +
      '<div class="dl-row"><span>' + esc(tr('Çalan')) + '</span><span class="no-i18n">' + esc(st && st.title ? (st.artist ? st.artist + ' – ' : '') + st.title : '—') + '</span></div>';
  }
  function draw() {
    var on = !!(st && st.enabled), name = st && st.name ? st.name : 'STM.audio';
    dlg.innerHTML = '<div class="dl-card"><div class="dl-head"><div><div class="dl-title">DLNA</div>' +
      '<div class="dl-sub">' + esc(tr('Aynı ağdaki telefon ya da bilgisayardan bu cihaza müzik gönder.')) + '</div></div>' +
      '<button class="dl-close" aria-label="Kapat"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg></button></div>' +
      '<div class="dl-body"><div class="dl-col">' +
      '<div class="dl-sec"><div class="dl-lab">' + esc(tr('DLNA alıcısı')) + '</div><div class="dl-chips">' +
      '<button class="dl-chip' + (on ? ' on' : '') + '" data-on="1">' + esc(tr('Açık')) + '</button><button class="dl-chip' + (on ? '' : ' on') + '" data-on="0">' + esc(tr('Kapalı')) + '</button></div></div>' +
      '<div class="dl-sec"><div class="dl-lab">' + esc(tr('Ağda görünen ad')) + '</div><div class="dl-name">' +
      '<input type="text" maxlength="24" autocomplete="off" value="' + esc(name) + '"><button class="dl-save" disabled>' + esc(tr('Kaydet')) + '</button></div></div>' +
      '<div class="dl-sec dl-status">' + rows() + '</div>' +
      '</div><div class="dl-col"><div class="dl-sec dl-help"><div class="dl-lab">' + esc(tr('Nasıl kullanılır')) + '</div>' +
      '<p>' + tr('<b>Android:</b> BubbleUPnP ya da Hi-Fi Cast gibi bir uygulamada oynatıcı olarak <b>{n}</b> seç, sonra şarkını çal.', { n: esc(name) }) + '</p>' +
      '<p>' + tr('<b>Windows:</b> müzik dosyasına sağ tıkla → <b>Cihaza yayınla</b> → <b>{n}</b>.', { n: esc(name) }) + '</p>' +
      '<p>' + tr('<b>iPhone:</b> mconnect gibi bir DLNA uygulaması gerekir.') + '</p>' +
      '<p>' + tr('Telefon ve bu cihaz aynı Wi-Fi ağında olmalı. Şarkı başlayınca radyo ya da müzik durur; ses, ekolayzır ve spektrum normal çalışır.') + '</p>' +
      '</div></div></div></div>';
    editing = false;
  }
  function refresh() {            // ad yazılırken kartı baştan çizme: yalnız durum satırları güncellenir
    if (!dlg.classList.contains('open')) return;
    if (editing) { var b = dlg.querySelector('.dl-status'); if (b) b.innerHTML = rows(); } else draw();
  }
  function put(v) {
    return fetch('/api/settings/dlna', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(v) })
      .then(function () { return fetch('/api/dlna'); }).then(function (r) { return r.json(); }).then(function (s) { st = s; editing = false; refresh(); })
      .catch(function () {});
  }
  function close() { var i = dlg.querySelector('input'); if (i) i.blur(); if (window.OSK) OSK.close(); dlg.classList.remove('open'); }
  dlg.addEventListener('input', function (e) {
    if (e.target.tagName !== 'INPUT') return;
    editing = true;
    dlg.querySelector('.dl-save').disabled = !e.target.value.trim() || e.target.value.trim() === (st && st.name);
  });
  dlg.addEventListener('focusin', function (e) { if (e.target.tagName === 'INPUT') editing = true; });
  dlg.addEventListener('click', function (e) {
    var c = e.target.closest('.dl-chip');
    if (c) return void put({ enabled: c.dataset.on === '1' });
    if (e.target.closest('.dl-save')) {
      var i = dlg.querySelector('input'), v = i.value.trim().slice(0, 24);
      i.blur(); if (window.OSK) OSK.close();
      if (v) put({ name: v });
      return;
    }
    if (e.target.closest('.dl-close') || e.target === dlg) close();
  });
  Live.on('dlna', function (s) { st = s; refresh(); });
  window.DlnaSettings = {
    open: function () {
      dlg.classList.add('open'); draw();
      fetch('/api/dlna').then(function (r) { return r.json(); }).then(function (s) { st = s; refresh(); }).catch(function () {});
    }
  };
})();
