// ---------------------------------------------------------------- ana ekran arka planı
// Ayar: settings "home".wallpaper ("" = varsayılan renkler, yoksa frontend/wallpapers/<ad>.jpg).
// Seçici: ana ekranda boş bir yere basılı tutunca açılır (kutucuğa basılı tutmak sıralamayı düzenler).
(function () {
  var view = document.getElementById('view-home');
  var screen = view && view.querySelector('.screen');
  if (!screen) return;
  var wall = document.createElement('div'), pick = document.createElement('div'), items = [], current = '';
  wall.id = 'homeWall';
  var ambient = screen.querySelector('.bg-ambient');
  screen.insertBefore(wall, ambient ? ambient.nextSibling : screen.firstChild);
  pick.id = 'homeWallPick';
  view.appendChild(pick);
  var css = document.createElement('style');
  css.textContent =
    // hafif bulanık: kartlar ve yazılar öne çıksın (kenarlar saydamlaşmasın diye katman ekrandan biraz taşar)
    '#homeWall { position: absolute; inset: -24px; z-index: 0; background: #0b0b0d center / cover no-repeat; filter: blur(4px); opacity: 0; transition: opacity .5s ease; }' +
    '#view-home .screen.has-wall #homeWall { opacity: 1; }' +
    '#view-home .screen.has-wall .bg-ambient { display: none; }' +
    // resmin üstünde yazılar okunaklı kalsın: üstte ve altta koyu, ortada açık perde
    '#view-home .screen.has-wall .bg-scrim { background: linear-gradient(180deg, rgba(8,9,12,.62) 0%, rgba(8,9,12,.22) 26%, rgba(8,9,12,.22) 72%, rgba(8,9,12,.55) 100%); }' +
    '#homeWallPick { position: absolute; inset: 0; z-index: 60; display: none; align-items: center; justify-content: center; background: rgba(5,6,10,.74); }' +
    '#homeWallPick.open { display: flex; }' +
    '#homeWallPick .hw-card { color: #fff; padding: 24px 28px 28px; border-radius: 24px; background: #101014; border: 1px solid rgba(255,255,255,.12); box-shadow: 0 30px 90px rgba(0,0,0,.7); }' +
    '#homeWallPick .hw-title { font: 600 26px "Space Grotesk", sans-serif; margin-bottom: 18px; }' +
    '#homeWallPick .hw-grid { display: grid; grid-template-columns: repeat(3, 264px); gap: 16px; }' +
    '#homeWallPick .hw-opt { position: relative; height: 148px; padding: 0; border-radius: 16px; overflow: hidden; border: 3px solid rgba(255,255,255,.10); background: #18181d center / cover no-repeat; color: #fff; }' +
    '#homeWallPick .hw-opt.on { border-color: #6FB1EC; }' +
    '#homeWallPick .hw-opt.def { background: radial-gradient(circle at 24% 20%, rgba(90,170,255,.32), transparent 46%), radial-gradient(circle at 75% 30%, rgba(90,230,180,.22), transparent 48%),' +
    '  radial-gradient(circle at 55% 80%, rgba(160,90,230,.32), transparent 50%), #101116; }' +
    '#homeWallPick .hw-opt span { position: absolute; left: 0; right: 0; bottom: 0; padding: 22px 12px 10px; font: 600 18px "IBM Plex Sans", sans-serif; text-align: left;' +
    '  background: linear-gradient(180deg, transparent, rgba(0,0,0,.7)); }';
  document.head.appendChild(css);

  function esc(t) { var e = document.createElement('div'); e.textContent = t == null ? '' : t; return e.innerHTML; }
  function tr(s, p) { return window.T ? window.T(s, p) : s; }
  function apply(id) {
    current = id || '';
    var it = items.filter(function (x) { return x.id === current; })[0];
    if (!it) { screen.classList.remove('has-wall'); return; }   // varsayılan ya da silinmiş resim
    var img = new Image();
    img.onload = function () {
      if (current !== it.id) return;
      wall.style.backgroundImage = "url('" + it.url + "')";
      screen.classList.add('has-wall');
    };
    img.src = it.url;
  }
  function open() {
    pick.innerHTML = '<div class="hw-card"><div class="hw-title">' + esc(tr('Ana ekran arka planı')) + '</div><div class="hw-grid">' +
      '<button class="hw-opt def' + (current ? '' : ' on') + '" data-id=""><span>' + esc(tr('Varsayılan')) + '</span></button>' +
      items.map(function (x, i) {
        return '<button class="hw-opt' + (x.id === current ? ' on' : '') + '" data-id="' + esc(x.id) + '" style="background-image:url(\'' + esc(x.thumb) + '\')">' +
          '<span>' + esc(tr('Resim {n}', { n: i + 1 })) + '</span></button>';
      }).join('') + '</div></div>';
    pick.classList.add('open');
  }
  pick.addEventListener('click', function (e) {
    var b = e.target.closest('.hw-opt');
    if (b) {
      apply(b.dataset.id);
      fetch('/api/settings/home', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ wallpaper: b.dataset.id }) }).catch(function () {});
    }
    if (b || !e.target.closest('.hw-card')) pick.classList.remove('open');
  });

  // boş alana basılı tut -> seçici (kutucuk, düğme ve üst çubuk hariç; sıralama düzenlenirken de açılmaz)
  var timer = null, xy = null;
  function end() { clearTimeout(timer); timer = null; }
  screen.addEventListener('pointerdown', function (e) {
    end();
    if (e.target.closest('.app-tile, button, a, input, .topbar, #aux-dlg') || screen.querySelector('.app-grid.editing')) return;
    xy = [e.clientX, e.clientY];
    timer = setTimeout(function () { timer = null; open(); }, 650);
  });
  screen.addEventListener('pointermove', function (e) { if (timer && Math.hypot(e.clientX - xy[0], e.clientY - xy[1]) > 14) end(); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (n) { screen.addEventListener(n, end); });

  fetch('/api/wallpapers').then(function (r) { return r.json(); }).then(function (d) {
    items = d.items || [];
    return fetch('/api/settings/home').then(function (r) { return r.json(); });
  }).then(function (v) { apply(v.wallpaper); }).catch(function () {});
  Live.on('settings', function (s) { if (s.section === 'home' && (s.values.wallpaper || '') !== current) apply(s.values.wallpaper); });
  window.HomeWall = { open: open };
})();
