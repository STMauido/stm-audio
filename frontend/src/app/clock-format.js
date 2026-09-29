/* Saat / tarih biçimi (Ayarlar > Saat): 12-24 saat ve tarih sırası. Tüm ekranlar buradan yazar.
   ClockFmt.parts(d) -> {hh, mm, ss, ampm}; ClockFmt.time(d, withSeconds); ClockFmt.longDate(d); ClockFmt.shortDate(d)
   Ayar değişince 'clockfmt' olayı yayınlanır (ekranlar hemen yeniden çizer). */
(function () {
  var DAYS = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
  var MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  // İngilizce (Ayarlar > Genel Ayarlar > Dil)
  var DAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function en() { return window.I18N && I18N.lang === 'en'; }
  var cfg = { hour_format: '24', date_format: 'dmy' };
  var tz = null;               // sistem zaman dilimi (tarayıcı değişikliği hemen görmeyebilir)
  function pad(n) { return String(n).padStart(2, '0'); }
  // tarihi sistemin zaman dilimindeki duvar saatine çevir
  function wall(d) {
    if (!tz) return d;
    try { return new Date(d.toLocaleString('en-US', { timeZone: tz })); } catch (e) { return d; }
  }
  function parts(d) {
    d = wall(d);
    var h = d.getHours(), ampm = null;
    if (cfg.hour_format === '12') { ampm = en() ? (h < 12 ? 'AM' : 'PM') : h < 12 ? 'ÖÖ' : 'ÖS'; h = h % 12 || 12; }
    return { hh: cfg.hour_format === '12' ? String(h) : pad(h), mm: pad(d.getMinutes()), ss: pad(d.getSeconds()), ampm: ampm };
  }
  function time(d, withSeconds) {
    var p = parts(d);
    return p.hh + ':' + p.mm + (withSeconds ? ':' + p.ss : '') + (p.ampm ? ' ' + p.ampm : '');
  }
  function longDate(d, noYear) {
    d = wall(d);
    var day = (en() ? DAYS_EN : DAYS)[d.getDay()], m = (en() ? MONTHS_EN : MONTHS)[d.getMonth()], y = noYear ? '' : d.getFullYear();
    if (cfg.date_format === 'mdy') return day + ', ' + m + ' ' + d.getDate() + (y ? ', ' + y : '');
    if (cfg.date_format === 'ymd') return day + ', ' + (y ? y + ' ' : '') + m + ' ' + d.getDate();
    return day + ', ' + d.getDate() + ' ' + m + (y ? ' ' + y : '');
  }
  function shortDate(d) {
    d = wall(d);
    var dd = pad(d.getDate()), mo = pad(d.getMonth() + 1), y = d.getFullYear();
    return cfg.date_format === 'mdy' ? mo + '/' + dd + '/' + y : cfg.date_format === 'ymd' ? y + '-' + mo + '-' + dd : dd + '.' + mo + '.' + y;
  }
  function apply(v) {
    Object.assign(cfg, v || {});
    document.dispatchEvent(new CustomEvent('clockfmt', { detail: cfg }));
  }
  fetch('/api/settings/clock').then(function (r) { return r.json(); }).then(apply).catch(function () {});
  Live.on('settings', function (s) { if (s.section === 'clock') apply(s.values); });
  document.addEventListener('langchange', function () { apply(); });   // gün / ay adları yeni dilde yazılsın
  function setTz(t) { if (t && t !== tz) { tz = t; apply(); } }
  fetch('/api/clock').then(function (r) { return r.json(); }).then(function (c) { setTz(c.timezone); }).catch(function () {});
  Live.on('clock', function (c) { setTz(c.timezone); });
  window.ClockFmt = { parts: parts, time: time, longDate: longDate, shortDate: shortDate, DAYS: DAYS, MONTHS: MONTHS,
    get: function () { return Object.assign({}, cfg); } };
})();
