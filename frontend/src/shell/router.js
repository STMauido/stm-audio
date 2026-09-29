  // ---------- kiosk modu (Pi ekranı: http://localhost:8000/?kiosk=1) ----------
  if (/[?&]kiosk=1\b/.test(location.search)) document.documentElement.classList.add('kiosk');
  // uzun basınca tarayıcı menüsü (kopyala / yapıştır / incele) açılmasın; seçimi base.css kapatır
  document.addEventListener('contextmenu', function (e) { e.preventDefault(); }, true);

  // ---------- SPA router ----------
  window.__viewShowCallbacks = {};
  var __currentView = null;

  // Görünmeyen ekranlar display:none olur (CSS). Böylece tarayıcı onları hiç çizmez,
  // animasyonları durur ve işlemci boşa yorulmaz. Geçiş sırasında çıkan ekran
  // .leaving ile görünür kalır ki fade-out animasyonu oynayabilsin.
  var TRANSITION_MS = 340;

  function showView(id) {
    if (!id || id === __currentView) return;
    var next = document.getElementById('view-' + id);
    if (!next) { console.warn('Unknown view:', id); return; }
    document.querySelectorAll('.view.active').forEach(function (v) {
      v.classList.remove('active');
      v.classList.add('leaving');
      clearTimeout(v.__leaveTimer);
      v.__leaveTimer = setTimeout(function () { v.classList.remove('leaving'); }, TRANSITION_MS);
    });
    clearTimeout(next.__leaveTimer);
    next.classList.remove('leaving');
    next.classList.add('entering');   // display:block, henüz opacity 0
    void next.offsetWidth;            // tarayıcı başlangıç halini çizsin, sonra geçiş başlasın
    next.classList.remove('entering');
    next.classList.add('active');
    __currentView = id;
    if (window.__viewShowCallbacks[id]) {
      setTimeout(function () { window.__viewShowCallbacks[id](); }, 340);
    }
  }
  window.showView = showView;
