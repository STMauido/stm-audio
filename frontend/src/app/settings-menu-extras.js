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
    '#view-settingsmenu .bg-apps { background: linear-gradient(155deg, #e0653f 0%, #a8330f 100%); }' +
    '#view-settingsmenu .bg-remote { background: linear-gradient(155deg, #e06a5c 0%, #992c21 100%); }' +
    '#view-settingsmenu .bg-audio { background: linear-gradient(155deg, #d99a4f 0%, #b0602a 100%); }' +
    '#view-settingsmenu .m-title { font-size: 21px; }' +
    '#view-settingsmenu .m-sub { font-size: 15px; max-width: 196px; }';
  document.head.appendChild(style);

  function sub(row, text) {
    var el = menu.querySelector('#' + row + ' .m-sub');
    if (el && text != null) el.textContent = text;
  }
  sub('rowScreen', 'Ekran · Klavye · Oynatma');
  // Sistem kartı: gerçek uygulama sürümü (tasarımdaki sabit "v1.2.0" yerine); güncelleme varsa belirtilir
  function version(u) {
    if (!u) return;
    sub('rowSystem', u.available ? 'v' + u.current + ' · güncelleme var' : 'v' + u.current);
  }
  fetch('/api/update').then(function (r) { return r.json(); }).then(version).catch(function () {});
  Live.on('update', version);
  sub('rowStorage', 'M.2 SSD · USB · Dahili');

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
})();
