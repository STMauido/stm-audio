  // ---------- sayfalı ekranlarda sağa / sola kaydırma ----------
  // Ekranın her yerinden (kartlar, düğmeler, boş alanlar) kaydırınca sayfa değişir. Parmak yatay kaydı mı,
  // altındaki düğmeye / anahtara basılmış sayılmaz (kaydırma bitince gelen "click" yutulur).
  // PageSwipe(alan, { next, prev, ignore: 'seçici' (sürgüler gibi kendi sürüklemesi olanlar), enabled: () => bool })
  (function () {
    var count = 0;
    var SKIP = 'input[type=range], input[type=text], input[type=search], input[type=password], textarea';
    window.PageSwipe = function (area, opt) {
      var sx = null, sy = null, pid = null, swiping = false, eatClick = 0;
      area.style.touchAction = 'pan-y';                 // yatay hareket sayfaya, dikey hareket listelere
      // Dikey kayan listelerin (ör. ağ listesi) içinde touch-action üst öğeden devralınmaz: liste "auto" kalır, tarayıcı
      // yatay hareketi kendi üstüne alır ve kaydırma sayfaya ulaşmaz. Bu yüzden alandaki tüm öğelere pan-y verilir.
      // Kuralın önceliği sıfırdır (:where): kendi touch-action'ı olan öğeler (sürgüler, grafikler) etkilenmez;
      // "ignore" ile verilen yatay kayan satırlar da serbest bırakılır.
      var cls = 'ps-' + (++count);
      area.classList.add(cls);
      var st = document.createElement('style');
      st.textContent = ':where(.' + cls + ') :where(*) { touch-action: pan-y; }' +
        (opt.ignore ? ' :where(.' + cls + ') :where(' + opt.ignore + ') { touch-action: auto; }' +
          ' :where(.' + cls + ') :where(' + opt.ignore.split(',').map(function (x) { return x.trim() + ' *'; }).join(', ') + ') { touch-action: auto; }' : '');
      document.head.appendChild(st);
      function reset() { sx = null; swiping = false; }
      area.addEventListener('pointerdown', function (e) {
        reset();
        if (e.button > 0 || (opt.enabled && !opt.enabled())) return;
        if (e.target.closest(SKIP) || (opt.ignore && e.target.closest(opt.ignore))) return;
        if (e.clientX > window.innerWidth - (window.MEDIA_EDGE_W || 70)) return;   // sağ kenar: medya paneli
        if (e.clientX < (window.EDGE_BACK_W || 0)) return;                          // sol kenar: kenardan geri (app/edge-back.js)
        sx = e.clientX; sy = e.clientY; pid = e.pointerId;
      }, true);
      area.addEventListener('pointermove', function (e) {
        if (sx === null || e.pointerId !== pid || swiping) return;
        var dx = e.clientX - sx, dy = e.clientY - sy;
        if (Math.abs(dx) > 16 && Math.abs(dx) > Math.abs(dy) * 1.3) swiping = true;
        else if (Math.abs(dy) > 24) reset();            // dikey kaydırma (liste): sayfa değişmez
      }, true);
      area.addEventListener('pointerup', function (e) {
        if (sx === null || e.pointerId !== pid) return;
        var dx = e.clientX - sx, was = swiping;
        reset();
        if (!was) return;                               // kısa dokunuş: normal tıklama
        eatClick = Date.now() + 400;
        if (Math.abs(dx) > 50) (dx < 0 ? opt.next : opt.prev)();
      }, true);
      area.addEventListener('pointercancel', reset, true);
      area.addEventListener('click', function (e) {
        if (Date.now() < eatClick) { eatClick = 0; e.preventDefault(); e.stopPropagation(); }
      }, true);
    };
  })();
