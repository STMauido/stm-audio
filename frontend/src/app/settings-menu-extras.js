/* Ayarlar menüsü: büyük kutucuklar / simgeler / yazılar ve gerçek bilgiyle alt yazılar
   (tasarımdaki sabit örnek yazıların yerine: bağlı Bluetooth cihazı, depolama birimleri). */
(function () {
  var menu = document.getElementById('view-settingsmenu');
  if (!menu) return;
  var style = document.createElement('style');
  style.textContent =
    '#view-settingsmenu .menu-grid { max-width: 1200px; gap: 18px; }' +
    '#view-settingsmenu .menu-tile { width: 220px; height: 220px; gap: 16px; border-radius: 28px; }' +
    '#view-settingsmenu .m-icon { width: 100px; height: 100px; border-radius: 26px; }' +
    '#view-settingsmenu .m-icon svg { width: 54px; height: 54px; }' +
    // beyaz simgeler açık zeminde silik kalıyordu: tasarım renkleri ~%25 koyu (ana sayfa kutucuklarıyla aynı)
    '#view-settingsmenu .bg-wifi { background: linear-gradient(155deg, #3fb0b0 0%, #1d7373 100%); }' +
    '#view-settingsmenu .bg-bt { background: linear-gradient(155deg, #4a88cc 0%, #264e8f 100%); }' +
    '#view-settingsmenu .bg-screen { background: linear-gradient(155deg, #d48f4c 0%, #b35a2a 100%); }' +
    '#view-settingsmenu .bg-clock { background: linear-gradient(155deg, #8a8a96 0%, #4b4b55 100%); }' +
    '#view-settingsmenu .bg-system { background: linear-gradient(155deg, #6b7386 0%, #353a47 100%); }' +
    '#view-settingsmenu .bg-spectrum { background: linear-gradient(155deg, #d44a8a 0%, #962a63 100%); }' +
    '#view-settingsmenu .bg-storage { background: linear-gradient(155deg, #5a6bc0 0%, #34417a 100%); }' +
    '#view-settingsmenu .bg-apps { background: linear-gradient(155deg, #f0bf45 0%, #a87a0e 100%); }' +       // altın sarısı: Kumanda'nın kırmızısıyla karışmasın
    '#view-settingsmenu .bg-remote { background: linear-gradient(155deg, #e06a5c 0%, #992c21 100%); }' +
    '#view-settingsmenu .bg-audio { background: linear-gradient(155deg, #4cc48a 0%, #1f7f55 100%); }' +      // yeşil: Genel Ayarlar'ın turuncusuyla karışmasın
    '#view-settingsmenu .m-title { font-size: 21px; }' +
    '#view-settingsmenu .m-sub { font-size: 15px; max-width: 196px; }';
  document.head.appendChild(style);

  // LED Halka kutucuğu (tasarımda yok): Ses kutucuğunun kopyası, ondan sonra eklenir
  (function () {
    var audio = menu.querySelector('#rowAudio');
    if (!audio || menu.querySelector('#rowLeds')) return;
    var t = audio.cloneNode(true);
    t.id = 'rowLeds';
    t.querySelector('.m-icon').className = 'm-icon bg-leds';
    t.querySelector('.m-icon').innerHTML = '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M18.7 5.3l-1.8 1.8M7.1 16.9l-1.8 1.8"/></svg>';
    t.querySelector('.m-title').textContent = 'LED Halka';
    t.querySelector('.m-title').removeAttribute('data-i18n-ctx');
    t.querySelector('.m-sub').textContent = 'Renk · Animasyon';
    audio.after(t);
    t.addEventListener('click', function () { showView('leds'); });
  })();
  style.textContent += '#view-settingsmenu .bg-leds { background: linear-gradient(155deg, #b05ad9 0%, #4a3fb0 100%); }';
  // DLNA kutucuğu: LED kutucuğundan sonra; DLNA ayar sayfasını açar (app/views/dlna.js)
  (function () {
    var leds = menu.querySelector('#rowLeds');
    if (!leds || menu.querySelector('#rowDlna')) return;
    var t = leds.cloneNode(true);
    t.id = 'rowDlna';
    t.querySelector('.m-icon').className = 'm-icon bg-dlna';
    t.querySelector('.m-icon').innerHTML = '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/><path d="M8.5 12.5a5 5 0 0 1 7 0M10.6 10.4a2 2 0 0 1 2.8 0" transform="translate(0 -1.5)"/></svg>';
    t.querySelector('.m-title').textContent = 'Ağdan Çalma';
    t.querySelector('.m-sub').textContent = 'DLNA · AirPlay · Spotify';
    leds.after(t);
    t.addEventListener('click', function () { showView('dlna'); });
  })();
  style.textContent += '#view-settingsmenu .bg-dlna { background: linear-gradient(155deg, #3fa7d6 0%, #2a5fa8 100%); }';
  // 11 kutucuk: 6 + 5 iki sıra (5'li dizilimde üçüncü sıra başlığın üstüne taşıyordu)
  style.textContent += '#view-settingsmenu .menu-grid { max-width: 1190px; gap: 16px; }' +
    '#view-settingsmenu .menu-tile { width: 178px; height: 204px; gap: 14px; border-radius: 26px; }' +
    '#view-settingsmenu .m-icon { width: 88px; height: 88px; border-radius: 24px; }' +
    '#view-settingsmenu .m-icon svg { width: 48px; height: 48px; }' +
    '#view-settingsmenu .m-title { font-size: 19px; white-space: nowrap; }' +
    '#view-settingsmenu .m-sub { font-size: 14px; max-width: 162px; }';

  function sub(row, text) {
    var el = menu.querySelector('#' + row + ' .m-sub');
    if (el && text != null) el.textContent = text;
  }
  sub('rowScreen', 'Ekran · Klavye · Dil');
  // Sistem kartı: gerçek uygulama sürümü (tasarımdaki sabit "v1.2.0" yerine); güncelleme varsa belirtilir
  function version(u) {
    if (!u) return;
    sub('rowSystem', u.available ? 'v' + u.current + ' · güncelleme var' : 'v' + u.current);
  }
  fetch('/api/update').then(function (r) { return r.json(); }).then(version).catch(function () {});
  Live.on('update', version);
  sub('rowStorage', 'SSD · USB · Dahili');

  Live.on('bt', function (s) {
    if (!s) return;
    var dev = (s.devices || []).find(function (d) { return d.connected; });
    sub('rowBluetooth', !s.available ? 'Adaptör yok' : !s.powered ? 'Kapalı' : dev ? dev.name : 'Bağlı cihaz yok');
  });
  function storage() {
    fetch('/api/storage').then(function (r) { return r.json(); }).then(function (d) {
      var usb = d.devices.filter(function (x) { return x.kind !== 'ssd' && x.mounted; }).length;
      var ssd = d.devices.some(function (x) { return x.kind === 'ssd'; });
      sub('rowStorage', [ssd ? 'SSD' : null, usb ? usb + ' USB bellek' : null, 'Dahili'].filter(Boolean).join(' · '));
    }).catch(function () {});
  }
  storage();
  Live.on('storage', storage);

  // Büyük kartlar simgenin rengini hafifçe taşır: simgedeki geçişin ilk rengi kartın zeminine düşük yoğunlukta verilir
  // (simgeyle karışmasın diye soluk ve koyu). Renk simgenin kendi kuralından okunur: yeni kutucuk eklenince kendiliğinden.
  style.textContent +=
    '#view-settingsmenu .menu-grid .menu-tile { background: linear-gradient(160deg, rgba(var(--tc, 120,120,130), .24) 0%, rgba(var(--tc, 120,120,130), .08) 70%), #16161b; }' +
    '#view-settingsmenu .menu-grid .menu-tile:hover { background: linear-gradient(160deg, rgba(var(--tc, 120,120,130), .30) 0%, rgba(var(--tc, 120,120,130), .11) 70%), #18181e; }';
  function tint() {
    menu.querySelectorAll('.menu-tile').forEach(function (t) {
      var ic = t.querySelector('.m-icon'), m = ic && /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(getComputedStyle(ic).backgroundImage + getComputedStyle(ic).backgroundColor);
      if (m) t.style.setProperty('--tc', m[1] + ',' + m[2] + ',' + m[3]);
    });
  }
  tint();
  setTimeout(tint, 1500);                 // sonradan eklenen kutucuklar (LED, DLNA) ve stiller yerleşince
})();
