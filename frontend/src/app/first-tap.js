// ---------------------------------------------------------------- açılıştaki ilk dokunuş
// Cihaz açıldıktan sonra ilk dokunuş sayfaya sağlam geliyor (pointerdown + pointerup) ama Chromium bazen onu tıklamaya çevirmiyor:
// düğmeye iki kez dokunmak gerekiyordu (kayıtla doğrulandı, 2026-12-20). Tarayıcıdan ilk gerçek tıklama gelene kadar, tıklamaya
// dönüşmeyen kısa ve kıpırdamayan dokunuşu burada tamamlarız; ilk gerçek tıklamadan sonra bu kod devreden çıkar.
(function () {
  if (window.REMOTE || !document.documentElement.classList.contains('kiosk')) return;
  var SLOP = 12, MAX_MS = 600, WAIT = 150;                 // WAIT: tarayıcının kendi tıklaması bu kadar beklenir
  var cur = null, made = null, scrolled = -1e9;
  function down(e) {
    if (!e.isTrusted || e.pointerType !== 'touch') return;
    cur = e.isPrimary ? { t: e.target, x: e.clientX, y: e.clientY, at: e.timeStamp, ok: performance.now() - scrolled > 600 } : null;   // kayan listeyi durduran dokunuş sayılmaz
  }
  function move(e) { if (cur && Math.hypot(e.clientX - cur.x, e.clientY - cur.y) > SLOP) cur = null; }
  function cancel() { cur = null; }
  function scroll() { scrolled = performance.now(); if (cur) cur.ok = false; }
  function end(e) {                                        // touchend: sayfa dokunuşu kendisi işlediyse (preventDefault) karışma
    var c = cur; cur = null;
    if (!c || !c.ok || e.timeStamp - c.at > MAX_MS) return;
    setTimeout(function () {
      if (done || e.defaultPrevented || !c.t.isConnected) return;
      var hit = document.elementFromPoint(c.x, c.y);
      if (!hit || (hit !== c.t && !c.t.contains(hit) && !hit.contains(c.t))) return;      // altındaki sayfa değişmiş
      made = { t: performance.now() };
      var f = c.t.closest && c.t.closest('input, textarea, select');
      if (f) f.focus();
      c.t.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, view: window, clientX: c.x, clientY: c.y, detail: 1 }));
    }, WAIT);
  }
  var done = false;
  function click(e) {
    if (!e.isTrusted) return;
    if (made && performance.now() - made.t < 800) { e.stopImmediatePropagation(); e.preventDefault(); }       // geç kalan gerçek tıklama: iki kez çalışmasın
    done = true;
    L.forEach(function (l) { window.removeEventListener(l[0], l[1], true); });
  }
  var L = [['pointerdown', down], ['pointermove', move], ['pointercancel', cancel], ['scroll', scroll], ['touchend', end], ['click', click]];
  L.forEach(function (l) { window.addEventListener(l[0], l[1], { capture: true, passive: l[0] !== 'click' }); });
})();
