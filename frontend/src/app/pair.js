/* Ağdan eşleştirme: telefon / bilgisayar /m sayfasından bağlanmak isteyince cihaz ekranında 4 haneli kod gösterilir
   (backend remote_access.py, Live 'pair'). Kod telefona yazılınca pencere kapanır; "İptal" isteği reddeder. */
(function () {
  var style = document.createElement('style');
  style.textContent =
    '#pair-overlay { position: absolute; inset: 0; z-index: 1300; display: flex; align-items: center; justify-content: center;' +
    '  background: rgba(0,0,0,.72); opacity: 0; pointer-events: none; transition: opacity .25s ease; }' +
    '#pair-overlay.open { opacity: 1; pointer-events: auto; }' +
    '#pair-overlay .pr-card { width: 560px; padding: 36px 40px 30px; border-radius: 28px; background: #16161A; border: 1px solid rgba(255,255,255,.1);' +
    '  box-shadow: 0 30px 80px rgba(0,0,0,.6); text-align: center; font-family: "IBM Plex Sans", system-ui, sans-serif; color: #fff; }' +
    '#pair-overlay .pr-icon { width: 64px; height: 64px; margin: 0 auto 14px; border-radius: 18px; display: flex; align-items: center; justify-content: center;' +
    '  background: rgba(var(--accent-rgb),.15); color: var(--accent); }' +
    '#pair-overlay .pr-title { font: 600 26px "Space Grotesk", sans-serif; }' +
    '#pair-overlay .pr-name { margin-top: 6px; font-size: 18px; color: rgba(255,255,255,.6); }' +
    '#pair-overlay .pr-code { margin: 26px 0 8px; font: 700 84px "Space Grotesk", monospace; letter-spacing: 18px; color: var(--accent); padding-left: 18px; }' +
    '#pair-overlay .pr-note { font-size: 16px; color: rgba(255,255,255,.55); }' +
    '#pair-overlay .pr-btn { margin-top: 26px; width: 100%; padding: 16px 0; border-radius: 14px; border: 1px solid rgba(255,255,255,.12);' +
    '  background: #202026; color: #fff; font-size: 18px; }';
  document.head.appendChild(style);

  var el = document.createElement('div');
  el.id = 'pair-overlay';
  el.innerHTML = '<div class="pr-card">' +
    '<div class="pr-icon"><svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
    '<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/></svg></div>' +
    '<div class="pr-title">Telefon bağlanmak istiyor</div><div class="pr-name"></div>' +
    '<div class="pr-code"></div><div class="pr-note"></div>' +
    '<button class="pr-btn">İptal</button></div>';
  document.body.appendChild(el);
  var nameEl = el.querySelector('.pr-name'), codeEl = el.querySelector('.pr-code'), noteEl = el.querySelector('.pr-note');
  var timer = null, until = 0;

  function tick() {
    var left = Math.max(0, Math.round((until - Date.now()) / 1000));
    noteEl.textContent = 'Bu kodu telefondaki sayfaya yaz · ' + left + ' sn';
    if (left <= 0) close();
  }
  function close() { el.classList.remove('open'); clearInterval(timer); }
  el.querySelector('.pr-btn').addEventListener('click', function (e) {
    e.stopPropagation();
    fetch('/api/pair/cancel', { method: 'POST' }).catch(function () {});
    close();
  });

  Live.on('pair', function (s) {
    if (!s || s.__seen) return;
    s.__seen = true;                                 // Live.on son olayı yeniden verebilir
    if (s.active) {
      nameEl.textContent = s.name || '';
      codeEl.textContent = s.code;
      until = Date.now() + (s.ttl || 120) * 1000;
      if (window.Viz) window.Viz.hide();
      if (window.Saver && window.Saver.hide) window.Saver.hide();
      el.classList.add('open');
      tick(); clearInterval(timer); timer = setInterval(tick, 1000);
    } else {
      close();
      if (s.paired && window.showToast) window.showToast(s.paired + ' bağlandı');
    }
  });
})();
