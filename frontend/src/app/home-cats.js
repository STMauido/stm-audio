// ---------------------------------------------------------------- Ana ekran kategorileri
// settings home.categories (Genel Ayarlar > Arayüz > Kategoriler): açıkken kutucukların üstünde iki sekme çıkar —
// "Uygulamalar" (cihazın kendi uygulamaları: Web Radyo, Müzik, FM, AUX, Bluetooth…) ve "Yüklenenler" (web uygulamaları:
// YouTube, Spotify, Deezer…). Sekmeye dokununca (simge görünümünde sağa / sola kaydırınca da) o kategorinin kutucukları
// görünür. Kapalıyken bütün kutucuklar eskisi gibi tek ızgarada. Sıralama (basılı tut + sürükle) her sekmenin içinde çalışır.
(function () {
  var screen = document.querySelector('#view-home .screen');
  var grid = screen && screen.querySelector('.app-grid');
  if (!grid) return;
  var WEB = ['tileYoutube', 'tileYtMusic', 'tileSpotify', 'tileSoundcloud', 'tileDeezer', 'tileAppleMusic', 'tileFizy'];
  var on = false, cat = 'sys';
  var tr = function (s) { return window.T ? T(s) : s; };

  var style = document.createElement('style');
  style.textContent =
    '#view-home .home-cats { position: absolute; top: 112px; left: 0; right: 0; z-index: 3; display: none; justify-content: center; pointer-events: none; }' +
    '#view-home .screen.cats-on .home-cats { display: flex; }' +
    '#view-home .home-cats .hc-in { display: flex; gap: 4px; padding: 5px; border-radius: 30px; pointer-events: auto;' +
    '  background: rgba(0,0,0,.28); border: 1px solid rgba(255,255,255,.1); -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px); }' +
    '#view-home .home-cats button { height: 48px; padding: 0 26px; border: none; border-radius: 24px; background: transparent; cursor: pointer;' +
    '  color: rgba(255,255,255,.62); font: 600 19px "IBM Plex Sans", system-ui, sans-serif; display: flex; align-items: center; gap: 10px;' +
    '  transition: background .2s ease, color .2s ease; }' +
    '#view-home .home-cats button.on { background: rgba(255,255,255,.18); color: #fff; }' +
    '#view-home .home-cats button:active { transform: scale(.96); }' +
    '#view-home .home-cats .hc-n { min-width: 26px; height: 24px; padding: 0 7px; border-radius: 12px; background: rgba(255,255,255,.12);' +
    '  font: 600 13px "IBM Plex Mono", monospace; display: flex; align-items: center; justify-content: center; }' +
    '#view-home .home-cats button.on .hc-n { background: rgba(255,255,255,.22); }' +
    '#view-home .app-tile.cat-out { display: none !important; }' +
    '@keyframes hcInL { from { opacity: 0; transform: translateX(40px); } to { opacity: 1; transform: none; } }' +
    '@keyframes hcInR { from { opacity: 0; transform: translateX(-40px); } to { opacity: 1; transform: none; } }' +
    '#view-home .app-grid.hc-l { animation: hcInL .28s cubic-bezier(.22,.61,.36,1); }' +
    '#view-home .app-grid.hc-r { animation: hcInR .28s cubic-bezier(.22,.61,.36,1); }';
  document.head.appendChild(style);

  var bar = document.createElement('div');
  bar.className = 'home-cats';
  bar.innerHTML = '<div class="hc-in"><button data-c="sys"><span class="hc-t"></span><span class="hc-n"></span></button>' +
    '<button data-c="web"><span class="hc-t"></span><span class="hc-n"></span></button></div>';
  screen.appendChild(bar);

  function catOf(t) { return WEB.indexOf(t.id) >= 0 ? 'web' : 'sys'; }
  function visible(t) { return t.style.display !== 'none'; }          // Ayarlar > Uygulamalar'da gizlenenler sayılmaz
  function labels() {
    bar.querySelector('[data-c=sys] .hc-t').textContent = tr('Uygulamalar');
    bar.querySelector('[data-c=web] .hc-t').textContent = tr('Yüklenenler');
  }
  function apply(dir) {
    var tiles = Array.prototype.slice.call(grid.querySelectorAll('.app-tile'));
    var n = { sys: 0, web: 0 };
    tiles.forEach(function (t) { if (visible(t)) n[catOf(t)]++; });
    if (on && !n[cat]) cat = cat === 'web' ? 'sys' : 'web';           // boş sekmede kalma
    tiles.forEach(function (t) { t.classList.toggle('cat-out', on && catOf(t) !== cat); });
    screen.classList.toggle('cats-on', on);
    bar.querySelectorAll('button').forEach(function (b) {
      b.classList.toggle('on', b.dataset.c === cat);
      b.querySelector('.hc-n').textContent = n[b.dataset.c];
    });
    grid.scrollLeft = 0; grid.scrollTop = 0;
    if (dir) {
      grid.classList.remove('hc-l', 'hc-r');
      void grid.offsetWidth;
      grid.classList.add(dir > 0 ? 'hc-l' : 'hc-r');
    }
    screen.dispatchEvent(new Event('hc-change'));                       // simge görünümünde sıralar yeniden ortalansın (home-style.js)
  }
  grid.addEventListener('animationend', function (e) { if (e.target === grid) grid.classList.remove('hc-l', 'hc-r'); });
  function go(c) {
    if (!on || c === cat || grid.classList.contains('editing')) return;
    var dir = c === 'web' ? 1 : -1;
    cat = c;
    apply(dir);
  }
  bar.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-c]');
    if (b) go(b.dataset.c);
  });

  // simge görünümünde (ızgara dikey kayar) yatay kaydırma sekme değiştirir; kart görünümünde ızgara zaten yatay kayar
  var sx = null, sy = null;
  grid.addEventListener('touchstart', function (e) {
    if (!on || e.touches.length !== 1 || !screen.classList.contains('tiles-icons')) { sx = null; return; }
    sx = e.touches[0].clientX; sy = e.touches[0].clientY;
  }, { passive: true });
  grid.addEventListener('touchend', function (e) {
    if (sx == null) return;
    var t = e.changedTouches[0], dx = t.clientX - sx, dy = Math.abs(t.clientY - sy);
    sx = null;
    if (Math.abs(dx) > 90 && dy < Math.abs(dx) * 0.6) go(dx < 0 ? 'web' : 'sys');
  }, { passive: true });

  // kutucuk eklenince / gizlenince (Ayarlar > Uygulamalar) sayılar ve süzme yenilensin
  // (yalnız kutucuk listesi ya da görünürlüğü gerçekten değişince: ızgaranın kendi stil değişiklikleri döngüye sokmasın)
  var sig = '';
  function signature() {
    return Array.prototype.map.call(grid.querySelectorAll('.app-tile'), function (t) { return t.id + (visible(t) ? '' : '-'); }).join(',');
  }
  new MutationObserver(function () {
    var s = signature();
    if (s === sig) return;
    sig = s;
    if (on) apply();
  }).observe(grid, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });

  // ---- ayar
  var sw = document.querySelector('#view-screensettings #homeCats');
  function set(v) {
    on = !!v;
    if (sw) sw.checked = on;
    apply();
  }
  if (sw) sw.addEventListener('change', function () {
    set(sw.checked);
    fetch('/api/settings/home', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ categories: sw.checked }) })
      .catch(function () {});
  });
  if (window.Live) Live.on('settings', function (s) { if (s.section === 'home' && s.values && 'categories' in s.values) set(s.values.categories); });
  fetch('/api/settings/home').then(function (r) { return r.json(); }).then(function (s) { set(s.categories); }).catch(function () {});
  document.addEventListener('langchange', labels);
  labels();
})();
