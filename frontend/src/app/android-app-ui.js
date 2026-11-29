// ---------------------------------------------------------------- Sistem > Telefon > Android Uygulaması (backend/android_app.py)
// Karekod GitHub'daki son APK'nın doğrudan indirme adresini taşır: telefonla okutulunca APK telefona iner.
// Cihaz APK'yı indirmez; yalnız son sürümün adını / adresini sorar. Altında elle yazılabilecek adres durur.
(function () {
  var view = document.getElementById('view-systeminfo');
  var page = view && view.querySelector('.page-3');
  if (!page) return;
  function tr(s, p) { return window.T ? T(s, p) : s; }
  function esc(t) { var e = document.createElement('div'); e.textContent = t == null ? '' : t; return e.innerHTML; }
  var css = document.createElement('style');
  css.textContent =
    '#view-systeminfo .aa-row { display: flex; gap: 26px; align-items: center; margin-top: 16px; }' +
    '#view-systeminfo .aa-qr { width: 200px; height: 200px; border-radius: 16px; background: #fff; flex: none; display: block; }' +
    '#view-systeminfo .aa-qr.off { visibility: hidden; }' +
    '#view-systeminfo .aa-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 12px; font-size: 16px; color: var(--text-2); line-height: 1.45; }' +
    '#view-systeminfo .aa-ver { font-size: 18px; font-weight: 600; color: var(--text); }' +
    '#view-systeminfo .aa-ver span { font-weight: 400; color: var(--text-3); font-size: 15px; margin-left: 8px; }' +
    '#view-systeminfo .aa-card .ra-url { font-size: 17px; word-break: break-all; }' +
    '#view-systeminfo .aa-err { color: #F5B43C; font-size: 14px; }' +
    '#view-systeminfo .aa-head { display: flex; align-items: center; gap: 16px; } #view-systeminfo .aa-head > div { flex: 1; min-width: 0; }' +
    '#view-systeminfo .aa-chk { flex: none; font-size: 15px; padding: 11px 18px; border-radius: 12px; }' +
    '#view-systeminfo .aa-msg { font-size: 14px; color: var(--text-3); }' +
    '#view-systeminfo .aa-msg.new { color: #4ECB71; }';
  document.head.appendChild(css);
  var card = document.createElement('div');
  card.className = 'card ra-card aa-card';
  card.innerHTML = '<div class="aa-head"><div><div class="card-title">Android Uygulaması</div>' +
    '<div class="card-note" style="margin-bottom:0">Telefonun kamerasıyla karekodu okutun: uygulama (APK) telefona iner.</div></div>' +
    '<button class="check-btn aa-chk">Sürümü denetle</button></div>' +
    '<div class="aa-row"><img class="aa-qr off" alt=""><div class="aa-info"></div></div>';
  var qr = card.querySelector('.aa-qr'), infoEl = card.querySelector('.aa-info'), chk = card.querySelector('.aa-chk');
  var msg = '', msgNew = false;
  // Telefondan Kontrol kartının hemen altına (öbür kartlar yerleştikten sonra)
  setTimeout(function () {
    var first = page.querySelector('.card');
    if (first) first.after(card); else page.appendChild(card);
  }, 0);

  function mb(n) { return n ? (n / 1048576).toFixed(1).replace('.', ',') + ' MB' : ''; }
  function short(u) { return String(u || '').replace(/^https?:\/\//, ''); }
  var last = '';
  function render(d) {
    var addr = short('https://github.com/' + d.repo + '/releases/latest');
    var loc = window.I18N && I18N.locale ? I18N.locale() : 'tr-TR';
    var day = d.date ? new Date(d.date + 'T12:00:00').toLocaleDateString(loc, { day: 'numeric', month: 'long', year: 'numeric' }) : '';
    var meta = [mb(d.size), day].filter(Boolean).join(' · ');
    infoEl.innerHTML =
      (d.version ? '<div class="aa-ver no-i18n">STM.audio ' + esc(d.version) + (meta ? '<span>' + esc(meta) + '</span>' : '') + '</div>' : '') +
      '<div>' + esc(tr('Karekod okutulamazsa telefonun tarayıcısında bu adresi açın:')) + '</div>' +
      '<div class="ra-url no-i18n">' + esc(addr) + '</div>' +
      '<div>' + esc(tr('Kurulumda telefon "bilinmeyen uygulama" izni isteyebilir; tarayıcıya bu izni bir kez verin.')) + '</div>' +
      (msg ? '<div class="aa-msg' + (msgNew ? ' new' : '') + '">' + esc(msg) + '</div>' : '') +
      (d.ok ? '' : '<div class="aa-err">' + esc(tr('GitHub\'a ulaşılamadı; karekod sürüm sayfasını açar.')) + '</div>');
    if (d.url !== last) { last = d.url; qr.src = '/api/android-app/qr?u=' + encodeURIComponent(d.url); }
    qr.classList.remove('off');
  }
  var busy = false, shown = '';
  // check: "Sürümü denetle" düğmesi; sunucu saklanan bilgiyi bırakıp GitHub'a hemen sorar
  function load(check) {
    if (busy) return;
    busy = true;
    if (check) { chk.disabled = true; chk.textContent = tr('Denetleniyor…'); }
    fetch('/api/android-app' + (check ? '?refresh=1' : '')).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d) return;
        if (check) {
          msgNew = !!(d.ok && shown && d.version && d.version !== shown);
          msg = !d.ok ? '' : msgNew ? tr('Yeni sürüm bulundu: {a}', { a: d.version }) : tr('En son sürüm bu');
        }
        if (d.version) shown = d.version;
        render(d);
      })
      .catch(function () {})
      .then(function () { busy = false; chk.disabled = false; chk.textContent = tr('Sürümü denetle'); });
  }
  chk.addEventListener('click', function () { load(true); });
  // sayfa her görününce (sunucu yanıtı bir gün saklar; hemen bakmak için "Sürümü denetle")
  if (window.IntersectionObserver) {
    new IntersectionObserver(function (en) { if (en.some(function (e) { return e.isIntersecting; })) load(); }).observe(card);
  } else load();
})();
