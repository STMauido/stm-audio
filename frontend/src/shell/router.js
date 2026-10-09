  // ---------- kiosk modu (Pi ekranı: http://localhost:8000/?kiosk=1) ----------
  if (/[?&]kiosk=1\b/.test(location.search)) document.documentElement.classList.add('kiosk');
  // ---------- uzaktan mod (telefon / bilgisayar tarayıcısı: /r/ sayfası bu arayüzü /?remote=1 ile iframe'de açar) ----------
  // Cihaza özgü davranışlar kapalı: bekleme ekranı, ekran koruyucu, kendiliğinden açılan spektrum, kumanda (IR) tuşları.
  if (/[?&]remote=1\b/.test(location.search)) { document.documentElement.classList.add('remote'); window.REMOTE = true; }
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
    if (window.REMOTE && id === 'video') {            // video cihazın ekranında oynar; tarayıcıda açılırsa ses sisteme gitmez
      if (window.showToast) window.showToast(window.T ? window.T('Video yalnızca cihazın ekranından oynatılır') : 'Video yalnızca cihazın ekranından oynatılır');
      return;
    }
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
