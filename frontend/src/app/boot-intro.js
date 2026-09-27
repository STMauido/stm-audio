/* Açılış girişi: arayüz ilk açıldığında STM.audio logosu (icons/brand/stm-audio-boot.svg) CANLI oynar —
   Plymouth ve arka plandaki sabit görselle (tools/make_splash.py: aynı boyut ve konum) kesintisiz devam eder:
   sabit logo -> çubuklar dans etmeye, parıltı geçmeye başlar -> ~2,5 sn sonra ana ekrana yumuşak geçiş.
   Yalnız cihaz açılırken (tarayıcı yeni başladığında) oynar; sayfa yenilemelerinde oynamaz (sessionStorage).
   Dokununca hemen geçilir. */
(function () {
  var KEY = 'mh_intro_done';
  try { if (sessionStorage.getItem(KEY)) return; sessionStorage.setItem(KEY, '1'); } catch (e) { return; }

  var LOGO_W = 420, LOGO_CY = 300, BAR_CY = 580, BAR_W = 360, BAR_H = 5;   // make_splash.py ile aynı
  var FREEZE_MS = 2950;                  // sabit görselin anı: canlı oynatma buradan devam eder
  var SHOW_MS = 2600, FADE_MS = 700;

  var ov = document.createElement('div');
  ov.id = 'boot-intro';
  ov.style.cssText = 'position:fixed;inset:0;z-index:5000;background:#000;transition:opacity ' + FADE_MS + 'ms ease;';
  ov.innerHTML =
    '<div class="bi-logo" style="position:absolute;left:' + (640 - LOGO_W / 2) + 'px;top:' + (LOGO_CY - LOGO_W / 2) + 'px;width:' + LOGO_W + 'px;height:' + LOGO_W + 'px"></div>' +
    '<div style="position:absolute;left:' + (640 - BAR_W / 2) + 'px;top:' + (BAR_CY - BAR_H / 2) + 'px;width:' + BAR_W + 'px;height:' + BAR_H + 'px;' +
    'border-radius:' + (BAR_H / 2) + 'px;background:rgba(255,255,255,.92);transition:opacity .6s ease" class="bi-bar"></div>';
  document.body.appendChild(ov);

  var done = false;
  function finish() {
    if (done) return;
    done = true;
    ov.style.opacity = '0';
    setTimeout(function () { ov.remove(); }, FADE_MS + 50);
  }
  // dokununca hemen geç (dokunuş alttaki düğmeye geçmesin)
  ['pointerdown', 'touchstart', 'mousedown', 'click'].forEach(function (ev) {
    ov.addEventListener(ev, function (e) { e.preventDefault(); e.stopPropagation(); finish(); }, { passive: false });
  });

  fetch('/icons/brand/stm-audio-boot.svg').then(function (r) { return r.text(); }).then(function (svg) {
    if (done) return;
    var box = ov.querySelector('.bi-logo');
    box.innerHTML = svg;
    var el = box.querySelector('svg');
    el.setAttribute('width', LOGO_W); el.setAttribute('height', LOGO_W);
    // sabit görseldeki anından devam et: kart ve yazı hazır, çubuklar ve parıltı oynamaya başlar
    if (document.getAnimations) document.getAnimations().forEach(function (a) {
      if (box.contains(a.effect && a.effect.target)) a.currentTime = FREEZE_MS;
    });
    setTimeout(function () { ov.querySelector('.bi-bar').style.opacity = '0'; }, 300);   // yükleme bitti
    setTimeout(finish, SHOW_MS);
  }).catch(finish);
  setTimeout(finish, 6000);              // her ihtimale karşı
})();
