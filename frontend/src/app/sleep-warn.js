// ---------------------------------------------------------------- Uyku zamanlayıcısı: son 10 saniye uyarısı (her sayfada)
// Süre dolmadan 10 sn önce ortada büyük bir geri sayım çıkar: "Uyku moduna geçiliyor" + İptal / 15 dk daha.
// Süre dolunca ses 10 sn'de kısılır ve cihaz beklemeye geçer (backend/sleep_timer.py); o aşamada düğmeler gizlenir.
// Uygulama penceresi (YouTube, Spotify...) açıksa aynı uyarıyı orada backend/webapps.py SLEEP_JS gösterir.
(function () {
  function tr(s, p) { return window.T ? T(s, p) : s; }
  var WARN_S = 10;
  var st = document.createElement('style');
  st.textContent =
    '#sleep-warn { position: absolute; inset: 0; z-index: 960; display: none; align-items: center; justify-content: center;' +
    '  background: rgba(6,6,9,.55); font-family: "IBM Plex Sans", system-ui, sans-serif; color: #F5F4F1; }' +
    '#sleep-warn.on { display: flex; animation: swIn .3s ease; }' +
    '@keyframes swIn { from { opacity: 0; } to { opacity: 1; } }' +
    '#sleep-warn .sw-card { width: 560px; padding: 30px 34px 28px; border-radius: 28px; background: rgba(24,24,30,.94); border: 1px solid rgba(255,255,255,.1);' +
    '  box-shadow: 0 30px 80px rgba(0,0,0,.6); display: flex; flex-direction: column; align-items: center; gap: 6px; text-align: center; }' +
    '#sleep-warn .sw-ring { position: relative; width: 150px; height: 150px; margin-bottom: 10px; }' +
    '#sleep-warn .sw-ring svg { position: absolute; inset: 0; width: 100%; height: 100%; transform: rotate(-90deg); }' +
    '#sleep-warn .sw-ring .bg { stroke: rgba(255,255,255,.1); } #sleep-warn .sw-ring .fg { stroke: #9b8cff; transition: stroke-dashoffset 1s linear; }' +
    '#sleep-warn .sw-num { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font: 600 64px/1 "Space Grotesk", sans-serif; }' +
    '#sleep-warn .sw-num svg { width: 58px; height: 58px; color: #9b8cff; }' +
    '#sleep-warn h3 { margin: 0; font: 600 26px "Space Grotesk", sans-serif; }' +
    '#sleep-warn p { margin: 0; font-size: 17px; color: #a6a6b0; }' +
    '#sleep-warn .sw-btns { display: flex; gap: 12px; margin-top: 20px; width: 100%; }' +
    '#sleep-warn .sw-btns button { flex: 1; height: 60px; border-radius: 16px; border: 0; font: 600 19px "IBM Plex Sans", sans-serif; cursor: pointer; }' +
    '#sleep-warn .sw-cancel { background: #2c2c34; color: #F5F4F1; } #sleep-warn .sw-more { background: #9b8cff; color: #120e2a; }' +
    '#sleep-warn.going .sw-btns { visibility: hidden; }';
  document.head.appendChild(st);
  var C = 2 * Math.PI * 66;
  var el = document.createElement('div');
  el.id = 'sleep-warn';
  el.innerHTML = '<div class="sw-card"><div class="sw-ring"><svg viewBox="0 0 150 150"><circle class="bg" cx="75" cy="75" r="66" fill="none" stroke-width="8"/>' +
    '<circle class="fg" cx="75" cy="75" r="66" fill="none" stroke-width="8" stroke-linecap="round" stroke-dasharray="' + C.toFixed(1) + '"/></svg><div class="sw-num"></div></div>' +
    '<h3></h3><p></p><div class="sw-btns"><button class="sw-cancel"></button><button class="sw-more"></button></div></div>';
  document.body.appendChild(el);
  var num = el.querySelector('.sw-num'), fg = el.querySelector('.fg'), MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
  var endsAt = null, tick = null, shownFor = null;

  function post(m) {
    return fetch('/api/sleep', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ minutes: m }) }).catch(function () {});
  }
  // dokunuş alttaki sayfaya geçmesin; karar düğmeye basınca
  ['pointerdown', 'touchstart', 'mousedown'].forEach(function (ev) { el.addEventListener(ev, function (e) { e.stopPropagation(); }, { passive: true }); });
  el.querySelector('.sw-cancel').addEventListener('click', function () { hide(); post(0); });
  el.querySelector('.sw-more').addEventListener('click', function () { hide(); post(15); });

  function hide() { el.classList.remove('on', 'going'); shownFor = null; }
  function render() {
    if (!endsAt) { hide(); return; }
    var left = endsAt - Date.now() / 1000;
    if (left > WARN_S + 0.3) { hide(); return; }
    if (shownFor !== endsAt) {                              // yeni bir uyarı: yazılar (dil değişmiş olabilir)
      shownFor = endsAt;
      el.querySelector('.sw-cancel').textContent = tr('İptal');
      el.querySelector('.sw-more').textContent = tr('15 dk daha');
    }
    var going = left <= 0;
    el.classList.add('on'); el.classList.toggle('going', going);
    el.querySelector('h3').textContent = tr(going ? 'Uyku moduna geçiliyor…' : 'Uyku moduna geçiliyor');
    el.querySelector('p').textContent = going ? tr('Ses kısılıyor') : tr('Ses kısılacak ve cihaz beklemeye geçecek');
    if (going) num.innerHTML = MOON; else num.textContent = Math.ceil(left);
    fg.style.strokeDashoffset = (C * (1 - Math.max(0, Math.min(1, left / WARN_S)))).toFixed(1);
  }
  function apply(s) {
    endsAt = s && s.ends_at || null;
    clearInterval(tick); tick = null;
    if (endsAt) tick = setInterval(render, 250);
    render();
  }
  if (window.Live) {
    Live.on('sleep', apply);
    Live.on('standby', function (s) { if (s && s.active) apply(null); });
  }
  fetch('/api/sleep').then(function (r) { return r.json(); }).then(apply).catch(function () {});
  window.SleepWarn = { apply: apply };            // deneme / ileride başka yerden
})();
