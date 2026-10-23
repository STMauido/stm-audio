// ---------------------------------------------------------------- CD / DVD takılınca ve çıkarılırken ekranda sürücü animasyonu
// Görsel: /icons/disc-tray.svg (satır içine konur: "open" sınıfı tepsiyi dışarı kaydırır, kaldırılınca tepsi içeri girer ve
// disk içeride döner). Takılınca: tepsi açık -> içeri kayar, "Disk takıldı" + okunan bilgi (Ses CD'si · 12 parça ...).
// Çıkarılırken (ekrandaki Çıkar ya da sürücünün kendi düğmesi): disk dönerken tepsi dışarı kayar, "Diski alabilirsiniz".
// Kart birkaç saniye sonra kendiliğinden kapanır; dokununca hemen kapanır. Olaylar: backend/disc.py
// (Live 'disc_inserted', 'disc', 'disc_eject').
(function () {
  function tr(s, p) { return window.T ? T(s, p) : s; }
  var st = document.createElement('style');
  st.textContent =
    '#disc-anim { position: absolute; inset: 0; z-index: 955; display: none; align-items: center; justify-content: center;' +
    '  background: rgba(6,6,9,.55); font-family: "IBM Plex Sans", system-ui, sans-serif; color: #F5F4F1; opacity: 0; transition: opacity .3s ease; }' +
    '#disc-anim.on { display: flex; } #disc-anim.show { opacity: 1; }' +
    '#disc-anim .da-card { width: 520px; padding: 26px 30px 28px; border-radius: 28px; background: rgba(20,24,28,.94); border: 1px solid rgba(127,214,227,.18);' +
    '  box-shadow: 0 30px 80px rgba(0,0,0,.6); display: flex; flex-direction: column; align-items: center; text-align: center; transform: scale(.94); transition: transform .35s cubic-bezier(.22,.61,.36,1); }' +
    '#disc-anim.show .da-card { transform: scale(1); }' +
    '#disc-anim .da-svg { width: 400px; height: 242px; margin: -6px 0 6px; }' +
    '#disc-anim .da-svg svg { width: 100%; height: 100%; display: block; overflow: visible; }' +
    '#disc-anim h3 { margin: 0; font: 600 26px "Space Grotesk", sans-serif; }' +
    '#disc-anim p { margin: 8px 0 0; min-height: 22px; font-size: 18px; color: #9fd9e3; }';
  document.head.appendChild(st);
  var el = document.createElement('div');
  el.id = 'disc-anim';
  el.innerHTML = '<div class="da-card"><div class="da-svg"></div><h3></h3><p class="no-i18n"></p></div>';
  document.body.appendChild(el);
  var box = el.querySelector('.da-svg'), h3 = el.querySelector('h3'), sub = el.querySelector('p');
  var svgText = null, hideT = 0, mode = null, wantInfo = false;
  fetch('/icons/disc-tray.svg').then(function (r) { return r.ok ? r.text() : null; }).then(function (t) { svgText = t; }).catch(function () {});

  function svg() { return box.querySelector('svg'); }
  function mount(open) {
    // her gösterimde yeniden konur: animasyon baştan başlasın, kendi kendine dönen döngü ("auto") kapalı
    box.innerHTML = svgText || '';
    var s = svg();
    if (s) { s.classList.remove('auto'); s.classList.toggle('open', !!open); }
  }
  function show(ms) {
    clearTimeout(hideT);
    el.classList.add('on');
    requestAnimationFrame(function () { el.classList.add('show'); });
    hideT = setTimeout(hide, ms || 5000);
  }
  function hide() {
    clearTimeout(hideT); wantInfo = false; mode = null;
    el.classList.remove('show');
    setTimeout(function () { if (!el.classList.contains('show')) { el.classList.remove('on'); box.innerHTML = ''; } }, 320);
  }
  el.addEventListener('pointerdown', function (e) { e.stopPropagation(); hide(); });

  function describe(d) {
    var c = d && d.disc;
    if (!c) return '';
    if (c.kind === 'audio') return tr('Ses CD\'si') + (c.tracks ? ' · ' + tr('{n} parça', { n: c.tracks.length }) : '') + (c.album && c.album !== c.label ? ' · ' + c.album : '');
    if (c.kind === 'blank') return tr('Boş disk');
    if (c.kind === 'data') {
      var parts = [c.label || tr('Veri diski')];
      if (c.audio) parts.push(tr('{n} şarkı', { n: c.audio }));
      if (c.video) parts.push(tr('{n} video', { n: c.video }));
      return parts.join(' · ');
    }
    return '';
  }

  // takıldı: tepsi açık başlar, kısa süre sonra içeri kayar (disk içeride döner)
  function inserted() {
    mode = 'in'; wantInfo = true;
    mount(true);
    h3.textContent = tr('Disk takıldı');
    sub.textContent = tr('Okunuyor…');
    show(6500);
    setTimeout(function () { var s = svg(); if (s && mode === 'in') s.classList.remove('open'); }, 450);
  }
  // çıkarılıyor: disk içeride dönerken tepsi dışarı kayar
  function ejecting(stage) {
    if (stage === 'start') {
      mode = 'out'; wantInfo = false;
      mount(false);
      h3.textContent = tr('Disk çıkarılıyor…');
      sub.textContent = '';
      show(9000);
      setTimeout(function () { var s = svg(); if (s && mode === 'out') s.classList.add('open'); }, 500);
    } else if (stage === 'done') {
      if (mode !== 'out') { mode = 'out'; mount(false); setTimeout(function () { var s = svg(); if (s) s.classList.add('open'); }, 300); }
      h3.textContent = tr('Diski alabilirsiniz');
      sub.textContent = '';
      show(4500);
    } else if (stage === 'error') {
      h3.textContent = tr('Disk çıkarılamadı');
      var s = svg(); if (s) s.classList.remove('open');
      show(3500);
    }
  }
  if (window.Live) {
    Live.on('disc_inserted', inserted);
    Live.on('disc_eject', function (e) { ejecting(e && e.stage); });
    Live.on('disc', function (d) {
      if (!wantInfo || mode !== 'in') return;
      var t = describe(d);
      if (t) { sub.textContent = t; wantInfo = false; show(4500); }
    });
  }
  window.DiscAnim = { inserted: inserted, eject: ejecting, hide: function () { if (el.classList.contains('on')) hide(); } };         // deneme / başka yerden
})();
