/* Bekleme modu: backend "standby" olayına göre bekleme ekranına geçer / ana sayfaya döner.
   (Girme: butonu 3 sn basılı tut. Çıkma: butona kısa bas ya da bekleme ekranına dokun.) */
(function () {
  var active = false;
  Live.on('standby', function (s) {
    if (s.active === active) return;
    active = s.active;
    if (active) {
      if (window.OSK) window.OSK.close();
      showView('standby');
    } else {
      showView('home');
    }
  });
})();
