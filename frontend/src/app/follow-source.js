// ---------------------------------------------------------------- Çalan kaynağın sayfasına geçiş
// Web kumandadan, ESP32 kumandadan, DLNA'dan ya da telefondan (Bluetooth) bir kaynak başlayınca ekran o oynatıcı
// sayfasına geçer: Müzik Çalar / Web Radyo / Bluetooth. Yalnız oynatıcı sayfalarında ya da ana sayfadayken;
// ayarlar, video, bekleme ve uygulamalar açıkken araya girilmez.
// Ana sayfada aynı kaynağı sürdürmek (alt çubuktan oynat / devam) sayfa değiştirmez: yalnız kaynak değişince geçilir.
(function () {
  if (window.REMOTE) return;                        // web kumandanın gömülü sayfaları kendi başına gezinmez
  var PAGE = { music: 'music', radio: 'webradio', bt: 'btmedia' };
  var PLAYERS = ['webradio', 'music', 'btmedia'];
  var playing = { music: null, radio: null, bt: null };   // null: ilk durum henüz gelmedi (açılışta geçiş yapılmaz)
  var last = null;                                  // en son çalmaya başlayan kaynak

  function current() {
    var v = document.body.querySelector('.view.active');
    return v ? v.id.replace(/^view-/, '') : '';
  }

  function update(src, on) {
    var was = playing[src];
    playing[src] = on;
    if (!on) return;
    if (was === null) { last = last || src; return; }    // sayfa yeni açıldı: o an çalan kaynak esas alınır
    if (was) return;
    var prev = last;
    last = src;
    var cur = current(), target = PAGE[src];
    if (cur === target) return;
    var otherPlayer = PLAYERS.indexOf(cur) >= 0;         // başka kaynağın oynatıcı sayfası açık: her zaman geç
    var homeSwitch = cur === 'home' && prev !== src;     // ana sayfa: yalnız kaynak değiştiyse
    if ((otherPlayer || homeSwitch) && window.showView) showView(target);
  }

  Live.on('music', function (s) { update('music', !!(s && s.active && s.state === 'play')); });
  // radyo: kullanıcının isteği (desired); akış kopup yeniden bağlanırken (state play/stop gidip gelir) geçiş olmasın
  Live.on('radio', function (s) { update('radio', !!(s && s.desired)); });
  Live.on('bt', function (s) { update('bt', !!(s && s.streaming)); });
})();
