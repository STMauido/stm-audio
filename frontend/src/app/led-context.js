/* LED halka: cihaz ekranında açık sayfayı arka uca bildirir (backend/leds.py). Kapağı / logosu olmayan sayfalarda
   (FM Radyo, AUX, Video, Bluetooth) halka o sayfanın renklerini alır. Yalnız cihazın kendi ekranı bildirir. */
(function () {
  if (!document.documentElement.classList.contains('kiosk') || !window.showView) return;
  var orig = window.showView, last = null;
  function tell(id) {
    if (id === last) return;
    last = id;
    fetch('/api/leds/view', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ view: id }) }).catch(function () {});
  }
  window.showView = function (id) { orig(id); tell(id); };
  setTimeout(function () { var a = document.querySelector('.view.active'); if (a) tell(a.id.replace('view-', '')); }, 1500);
})();
