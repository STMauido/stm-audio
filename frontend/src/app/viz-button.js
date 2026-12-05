// ---------------------------------------------------------------- Spektrumu elle açma düğmesi (Web Radyo, Müzik çalar)
// Ayarlar > Spektrum kapalıyken spektrum kendiliğinden açılmaz; o zaman çalar sayfalarının alt düğme sırasında bir "Spektrum"
// düğmesi görünür ve spektrum istenince elle açılır. Ayar açıkken düğme gizlenir, spektrum eskisi gibi kendiliğinden açılır.
(function () {
  var ICON = '<svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 20V12M10 20V6M15 20v-9M20 20V4"/></svg>';
  // sayfa -> düğmenin konacağı yer (sol düğme grubunun sonu)
  var SPOTS = [['view-webradio', 'recBtn'], ['view-music', 'waveBtn']];
  var buttons = [];
  var css = document.createElement('style');
  css.textContent = '.viz-open-btn[hidden] { display: none !important; }';       // .icon-btn'in display kuralı hidden'ı ezmesin
  document.head.appendChild(css);
  function tr(s) { return window.T ? T(s) : s; }

  SPOTS.forEach(function (sp) {
    var view = document.getElementById(sp[0]);
    var after = view && view.querySelector('#' + sp[1]);
    if (!after) return;
    var b = document.createElement('button');
    b.className = 'icon-btn viz-open-btn';
    b.setAttribute('aria-label', 'Spektrum');
    b.innerHTML = ICON;
    b.hidden = true;
    b.addEventListener('click', function () {
      if (!window.Viz) return;
      if (Viz.isOpen()) { Viz.hide(); return; }
      if (!Viz.show('manual') && window.showToast) showToast(tr('Spektrum için önce bir şey çalın'));
    });
    after.after(b);
    buttons.push({ btn: b, screen: view.querySelector('.screen') });
  });

  function apply(enabled) {
    var manual = enabled === false;
    buttons.forEach(function (x) {
      x.btn.hidden = !manual;
      if (x.screen) x.screen.classList.toggle('viz-manual', manual);    // radyoda düğme sırası bir kutucuk genişler
    });
  }
  fetch('/api/settings/spectrum').then(function (r) { return r.json(); }).then(function (v) { apply(v.enabled); }).catch(function () {});
  if (window.Live) Live.on('settings', function (s) { if (s && s.section === 'spectrum' && s.values) apply(s.values.enabled); });
})();
