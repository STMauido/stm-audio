// ---------------------------------------------------------------- kapak görünümü (kapağa basılı tut -> seçici)
// Müzik Çalar ve Web Radyo ortak kullanır. plain: düz kapak · stack: arkasında eğik çerçeveler ·
// turntable: dönen plak + pikap kolu · sleeve: kılıftan çıkan plak.
// Süsler kapağın arkasında / önünde iki katmanda durur; seçim settings "music" bölümünde (opts.key) saklanır.
// CoverFx({ view, screen, art, key, bg(), playing(), disabled() }) -> { render() }
(function () {
  var STYLES = [['plain', 'Düz'], ['stack', 'Çerçeveli'], ['turntable', 'Pikap'], ['sleeve', 'Plak']];
  var BACK = '<div class="fx-f1"></div><div class="fx-f2"></div><div class="fx-base"></div><div class="fx-vinyl"></div>';
  var FRONT = '<div class="fx-arm"><i></i></div>';
  var css = document.createElement('style');
  css.textContent =
    '.cover-fx { position: absolute; pointer-events: none; } .cover-fx.back { z-index: 0; } .cover-fx.front { z-index: 2; }' +
    '.cfx-art { z-index: 1; transition: transform .45s cubic-bezier(.22,.61,.36,1), border-radius .45s ease, box-shadow .45s ease; }' +
    '.cover-fx > div { display: none; position: absolute; }' +
    // çerçeveli
    '.cs-stack .fx-f1, .cs-stack .fx-f2 { display: block; inset: 3%; border-radius: 7%; border: 1.4em solid rgba(255,255,255,.5); background: rgba(255,255,255,.12); }' +
    '.cs-stack .fx-f1 { transform: rotate(-10deg) translate(-5%, 2%); } .cs-stack .fx-f2 { transform: rotate(8deg) translate(6%, -1%); }' +
    '.cs-stack .cfx-art { transform: scale(.84); box-shadow: 0 0 0 1.6em rgba(255,255,255,.92), 0 18px 40px rgba(0,0,0,.5) !important; border-color: transparent !important; }' +
    // plak (pikap ve kılıf ortak)
    '.cs-turntable .fx-vinyl, .cs-sleeve .fx-vinyl { display: block; border-radius: 50%; animation: coverSpin 14s linear infinite; animation-play-state: paused;' +
    '  background: conic-gradient(from 20deg, transparent 0 28deg, rgba(255,255,255,.16) 45deg, transparent 62deg 200deg, rgba(255,255,255,.09) 222deg, transparent 240deg),' +
    '  repeating-radial-gradient(circle, #0a0a0c 0 .5em, #1a1a1f .5em .75em); box-shadow: 0 16px 40px rgba(0,0,0,.6), inset 0 0 0 .5em #26262c; }' +
    '.cs-play.cs-turntable .fx-vinyl, .cs-play.cs-sleeve .fx-vinyl { animation-play-state: running; }' +
    // pikap
    // dış kasa: plağın çevresinde sabit duran (dönmeyen) saydam tabla halkası
    '.cs-turntable .fx-base { display: block; inset: -4%; border-radius: 50%; background: radial-gradient(circle, rgba(150,190,235,.10) 60%, rgba(150,190,235,.20) 100%);' +
    '  border: .9em solid rgba(170,205,240,.38); box-shadow: 0 18px 44px rgba(0,0,0,.5), inset 0 0 0 .35em rgba(255,255,255,.07); }' +
    '.cs-turntable .fx-vinyl { inset: 4%; }' +
    '.cs-turntable .cfx-art { border-radius: 50% !important; border-color: transparent !important; transform: scale(.52); animation: coverSpinLabel 14s linear infinite; animation-play-state: paused; }' +
    '.cs-turntable .cfx-art::after { display: none !important; }' +
    '.cs-play.cs-turntable .cfx-art { animation-play-state: running; }' +
    '.cs-turntable .fx-arm { display: block; right: -7%; top: -9%; width: 12%; height: 80%; transform-origin: 50% 9%; transform: rotate(6deg); transition: transform .8s cubic-bezier(.22,.61,.36,1);' +
    '  filter: drop-shadow(0 6px 8px rgba(0,0,0,.5)); }' +
    '.cs-play.cs-turntable .fx-arm { transform: rotate(var(--arm, 24deg)); }' +
    '.cs-turntable .fx-arm::before { content: ""; position: absolute; left: 50%; top: 2%; width: 86%; aspect-ratio: 1; transform: translateX(-50%); border-radius: 50%;' +
    '  background: radial-gradient(circle, #6fa8dc 0 34%, #b9d4ee 36% 62%, #7f93a8 64%); }' +
    '.cs-turntable .fx-arm i { position: absolute; left: 50%; top: 0; width: 13%; height: 92%; transform: translateX(-50%); border-radius: 99px; background: linear-gradient(90deg, #8fa6bd, #dcebf8 45%, #8fa6bd); }' +
    '.cs-turntable .fx-arm::after { content: ""; position: absolute; left: 50%; bottom: 0; width: 46%; height: 12%; transform: translateX(-50%); border-radius: 18% 18% 28% 28%;' +
    '  background: linear-gradient(180deg, #dcebf8, #8fa6bd); }' +
    // kılıftan çıkan plak
    '.cs-sleeve .fx-vinyl { top: 4%; bottom: 4%; left: 22%; width: 92%; }' +
    '.cs-sleeve .cfx-art { box-shadow: 10px 0 26px rgba(0,0,0,.55), 0 18px 40px rgba(0,0,0,.45) !important; }' +
    '@keyframes coverSpin { to { transform: rotate(360deg); } }' +
    '@keyframes coverSpinLabel { from { transform: scale(.52) rotate(0deg); } to { transform: scale(.52) rotate(360deg); } }' +
    // seçici
    '.cover-pick { position: absolute; inset: 0; z-index: 45; display: none; align-items: center; justify-content: center; background: rgba(5,6,10,.72); }' +
    '.cover-pick.open { display: flex; }' +
    '.cover-pick .cp-card { color: #fff; padding: 26px 30px 30px; border-radius: 24px; background: #101014; border: 1px solid rgba(255,255,255,.12); box-shadow: 0 30px 90px rgba(0,0,0,.7); }' +
    '.cover-pick .cp-title { font: 600 26px "Space Grotesk", sans-serif; margin-bottom: 20px; }' +
    '.cover-pick .cp-row { display: flex; gap: 20px; }' +
    '.cover-pick .cp-opt { width: 216px; padding: 16px 0 14px; border-radius: 18px; border: 2px solid rgba(255,255,255,.10); background: #18181d; color: #fff;' +
    '  display: flex; flex-direction: column; align-items: center; gap: 12px; font: 600 20px "IBM Plex Sans", sans-serif; }' +
    '.cover-pick .cp-opt.on { border-color: #6FB1EC; background: #1d2530; }' +
    '.cover-pick .pv-box { width: 184px; height: 150px; position: relative; overflow: hidden; pointer-events: none; }' +
    '.cover-pick .pv { position: absolute; left: 32px; top: 15px; width: 120px; height: 120px; font-size: 1.2px; }' +
    '.cover-pick .pv .cover-fx { inset: 0; }' +
    '.cover-pick .pv-art { position: absolute; inset: 0; border-radius: 8px; border: 1px solid transparent; background: #030616 center / cover no-repeat; }';
  document.head.appendChild(css);

  function esc(t) { var e = document.createElement('div'); e.textContent = t == null ? '' : t; return e.innerHTML; }
  function tr(s) { return window.T ? window.T(s) : s; }

  window.CoverFx = function (o) {
    var screen = o.screen, art = o.art, style = 'plain';
    var back = document.createElement('div'), front = document.createElement('div'), pick = document.createElement('div');
    back.className = 'cover-fx back'; back.innerHTML = BACK;
    front.className = 'cover-fx front'; front.innerHTML = FRONT;
    pick.className = 'cover-pick';
    art.classList.add('cfx-art');
    var scrim = screen.querySelector('.bg-scrim');
    screen.insertBefore(back, scrim ? scrim.nextSibling : screen.firstChild);
    screen.appendChild(front);
    o.view.appendChild(pick);                 // .screen dışında: seçili görünümün kuralları önizlemelere bulaşmasın
    function off() { return !!(o.disabled && o.disabled()); }
    function render() {
      var cur = off() ? 'plain' : style;
      STYLES.forEach(function (c) { screen.classList.toggle('cs-' + c[0], c[0] === cur); });
      screen.classList.toggle('cs-play', !!o.playing());
      if (!art.offsetWidth) return;           // sayfa gizli: ölçülemez
      var x = 0, y = 0;                       // dönüşümden (ölçek / dönme) bağımsız konum
      for (var n = art; n && n !== screen; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; }
      [back, front].forEach(function (l) {
        l.style.left = x + 'px'; l.style.top = y + 'px'; l.style.width = art.offsetWidth + 'px'; l.style.height = art.offsetHeight + 'px';
        l.style.fontSize = (art.offsetWidth / 100) + 'px';
      });
    }
    function set(v, save) {
      if (!STYLES.some(function (c) { return c[0] === v; })) v = 'plain';
      style = v;
      render();
      if (save) {
        var body = {}; body[o.key] = v;
        fetch('/api/settings/music', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(function () {});
      }
    }
    function open() {
      if (off()) return;
      var bg = o.bg();
      pick.innerHTML = '<div class="cp-card"><div class="cp-title">' + esc(tr('Kapak görünümü')) + '</div><div class="cp-row">' +
        STYLES.map(function (c) {
          return '<button class="cp-opt' + (c[0] === style ? ' on' : '') + '" data-style="' + c[0] + '">' +
            '<div class="pv-box"><div class="pv cs-' + c[0] + '"><div class="cover-fx back">' + BACK + '</div><div class="pv-art cfx-art"></div><div class="cover-fx front">' + FRONT + '</div></div></div>' +
            '<span>' + esc(tr(c[1])) + '</span></button>';
        }).join('') + '</div></div>';
      pick.querySelectorAll('.pv-art').forEach(function (e) { e.style.background = bg; });
      pick.classList.add('open');
    }
    pick.addEventListener('click', function (e) {
      var b = e.target.closest('.cp-opt');
      if (b) set(b.dataset.style, true);
      if (b || !e.target.closest('.cp-card')) pick.classList.remove('open');
    });
    var timer = null, xy = null, fired = false;
    function end() { clearTimeout(timer); timer = null; }
    art.addEventListener('pointerdown', function (e) {
      xy = [e.clientX, e.clientY]; fired = false;
      timer = setTimeout(function () { fired = true; open(); }, 600);
    });
    art.addEventListener('pointermove', function (e) { if (timer && xy && Math.hypot(e.clientX - xy[0], e.clientY - xy[1]) > 14) end(); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (n) { art.addEventListener(n, end); });
    art.addEventListener('click', function (e) { if (fired) { e.stopPropagation(); e.preventDefault(); fired = false; } }, true);
    art.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    fetch('/api/settings/music').then(function (r) { return r.json(); }).then(function (v) { set(v[o.key]); }).catch(function () {});
    Live.on('settings', function (s) { if (s.section === 'music') set(s.values[o.key]); });
    // sayfa gizliyken kapak ölçülemez: sayfa açılınca yeniden yerleştir
    new MutationObserver(function () { if (o.view.classList.contains('active')) requestAnimationFrame(render); })
      .observe(o.view, { attributes: true, attributeFilter: ['class'] });
    window.addEventListener('player-layout', function () { requestAnimationFrame(render); });   // çalar düzeni değişti: kapak yer değiştirdi
    return { render: render };
  };
})();
