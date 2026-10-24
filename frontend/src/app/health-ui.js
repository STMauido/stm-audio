// ---------------------------------------------------------------- Sistem > Cihaz Sağlığı sayfası
// Disk, sıcaklık, besleme, disk hataları ve internet tek bakışta: yeşil / sarı / kırmızı (backend/health.py, /api/hardware-health).
// Sayfanın iskeleti views/system-info.html içinde (.page-h); sayfa görünürken 5 sn'de bir tazelenir.
(function () {
  var view = document.getElementById('view-systeminfo');
  var page = view && view.querySelector('.page-h');
  if (!page) return;
  var st = null, timer = null;
  function tr(s, p) { return window.T ? T(s, p) : s; }
  function esc(t) { var e = document.createElement('div'); e.textContent = t == null ? '' : t; return e.innerHTML; }
  function gb(b) { var v = b / 1073741824; return (v >= 100 ? Math.round(v) : v.toFixed(1)).toString().replace('.', ',') + ' GB'; }
  function item(level, label, value, fixed) {
    return '<div class="hl-item ' + level + '"><span class="hl-dot"></span><div class="tx"><b' + (fixed ? ' class="no-i18n"' : '') + '>' + esc(label) + '</b><small class="no-i18n">' + esc(value) + '</small></div></div>';
  }
  function draw() {
    if (!st || !st.at) return;
    var rows = [], worst = '';
    function add(level, label, value, fixed) { rows.push(item(level, label, value, fixed)); if (level === 'bad' || (level === 'warn' && worst !== 'bad')) worst = level; }
    if (st.temp != null) add(st.temp >= 80 ? 'bad' : st.temp >= 72 ? 'warn' : '', tr('İşlemci sıcaklığı'),
      Math.round(st.temp) + ' °C' + (st.temp >= 80 ? ' · ' + tr('çok sıcak') : st.temp >= 72 ? ' · ' + tr('ılık; havalandırmaya bak') : st.throttled_past ? ' · ' + tr('açılıştan beri bir kez yavaşladı') : ''));
    add(st.undervoltage_now ? 'bad' : st.undervoltage_past ? 'warn' : '', tr('Besleme'),
      tr(st.undervoltage_now ? 'Gerilim düşük' : st.undervoltage_past ? 'Açılıştan beri en az bir kez düştü' : 'Yeterli'));
    add(st.online ? '' : 'bad', tr('İnternet'), tr(st.online ? 'Bağlı' : 'Bağlantı yok'));
    add(st.disk_drops ? 'bad' : st.io_errors ? 'warn' : '', tr('Disk hataları'),
      st.disk_drops ? tr('Açılıştan beri {n} kez bağlantı koptu', { n: st.disk_drops }) : st.io_errors ? tr('Açılıştan beri {n} hata kaydı', { n: st.io_errors }) : tr('Yok'));
    (st.disks || []).forEach(function (d) {
      var pct = d.size ? Math.round(100 * d.free / d.size) : 0;
      add(d.readonly && d.kind !== 'usb' ? 'bad' : d.low ? 'bad' : pct < 10 ? 'warn' : '', d.kind === 'internal' ? tr('Dahili hafıza') : d.name,
        d.readonly && d.kind !== 'usb' ? tr('Salt okunur bağlandı') : tr('{a} boş', { a: gb(d.free) }) + ' · %' + pct, d.kind !== 'internal');
    });
    page.querySelector('#hlGrid').innerHTML = rows.join('');
    var sum = page.querySelector('#hlSum');
    sum.className = 'hl-sum ' + worst;
    page.querySelector('#hlSumText').textContent = tr(worst === 'bad' ? 'Dikkat gereken bir sorun var' : worst === 'warn' ? 'Çalışıyor; göz atılacak noktalar var' : 'Her şey yolunda');
  }
  function load() { fetch('/api/hardware-health').then(function (r) { return r.json(); }).then(function (v) { st = v; draw(); }).catch(function () {}); }
  function shown() { return view.classList.contains('active') && page.classList.contains('on'); }   // bölüm seçili (systeminfo.js .on)
  function sync() {
    if (shown()) { if (!timer) { load(); timer = setInterval(load, 5000); } }
    else if (timer) { clearInterval(timer); timer = null; }
  }
  new MutationObserver(sync).observe(page, { attributes: true, attributeFilter: ['class'] });
  new MutationObserver(sync).observe(view, { attributes: true, attributeFilter: ['class'] });
  document.addEventListener('langchange', draw);
})();
