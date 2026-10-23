// ---------------------------------------------------------------- Genel Ayarlar > Görüntü ve TV (backend/display.py)
// Dahili ekran ölçeği, TV (HDMI) kipi / çözünürlüğü / video sesi. TV takılınca / çıkarılınca ekranda kısa bildirim.
(function () {
  function tr(s, p) { return window.T ? T(s, p) : s; }
  var view = document.getElementById('view-screensettings');
  var page = view && view.querySelector('.page[data-page="display"]');
  var st = null;
  function q(id) { return page.querySelector('#' + id); }
  function res(o) { return o && o.width ? o.width + '×' + o.height : ''; }
  function render() {
    if (!page || !st) return;
    var c = st.settings || {}, i = st.internal, t = st.tv;
    // dahili ekran yatay kullanılır: dikey panel (720x1280) 1280x720 gösterilir
    var lw = i ? Math.max(i.width || 0, i.height || 0) : 0, lh = i ? Math.min(i.width || 0, i.height || 0) : 0;
    var autoScale = lw ? Math.min(lw / 1280, lh / 720) : 0;
    q('dpInternal').textContent = i ? (i.name + ' · ' + lw + '×' + lh + (i.scale ? ' · ' + tr('ölçek') + ' ' + String(Math.round(i.scale * 100) / 100).replace('.', ',') : ''))
      : tr(st.ready ? 'Dahili ekran bulunamadı' : 'Ekran bilgisi okunamadı');
    var tvTxt = !t ? tr('Bağlı değil') : (((t.make + ' ' + t.model).trim() || t.name) + (t.enabled ? ' · ' + res(t) + (t.refresh ? ' ' + Math.round(t.refresh) + ' Hz' : '') : ' · ' + tr('kapalı')));
    q('dpTv').textContent = tvTxt;
    q('dpTv').parentNode.classList.toggle('off', !t || !t.enabled);
    [['dpScale', String(c.scale || 'auto')], ['dpMode', c.tv_mode || 'mirror'], ['dpRes', c.tv_res || 'auto'], ['dpAudio', c.tv_audio || 'dac']].forEach(function (x) {
      q(x[0]).querySelectorAll('.t-chip').forEach(function (b) { b.classList.toggle('active', b.dataset.val === x[1]); });
    });
    // elle ölçek: ekrana sığmayacak (arayüzü kesecek) değerler seçilemez
    q('dpScale').querySelectorAll('.t-chip').forEach(function (b) { b.disabled = !!autoScale && b.dataset.val !== 'auto' && +b.dataset.val > autoScale + 0.001; });
    q('dpModeHint').textContent = tr({ off: 'TV\'ye görüntü gönderilmez.', mirror: 'Dokunmatik ekrandaki her şey TV\'de de görünür.',
      video: 'TV ayrı ekran olur; Video\'da açılan film TV\'de tam ekran oynar, dokunmatik ekran kumanda olur. (Videonun TV\'de oynatılması TV bağlıyken tamamlanacak.)' }[c.tv_mode || 'mirror']);
  }
  function put(patch) {
    st && Object.assign(st.settings, patch); render();
    fetch('/api/settings/display', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) }).catch(function () {});
  }
  if (page) {
    [['dpScale', 'scale'], ['dpMode', 'tv_mode'], ['dpRes', 'tv_res'], ['dpAudio', 'tv_audio']].forEach(function (x) {
      q(x[0]).addEventListener('click', function (e) {
        var b = e.target.closest('.t-chip'); if (!b) return;
        var p = {}; p[x[1]] = b.dataset.val; put(p);
      });
    });
    document.addEventListener('settings-page', function (e) { if (e.detail === 'display') load(); });
  }
  function load() { fetch('/api/display').then(function (r) { return r.json(); }).then(function (v) { st = v; render(); }).catch(function () {}); }
  if (window.Live) {
    Live.on('display', function (v) { st = v; render(); });
    // TV takıldı / çıkarıldı: kısa bildirim
    Live.on('display_event', function (e) {
      if (!window.showToast) return;
      var M = { off: 'kapalı', mirror: 'ayna', video: 'yalnız video' };
      showToast(e.plugged ? tr('TV bağlandı') + (e.tv && e.tv.width ? ' · ' + res(e.tv) : '') + ' · ' + tr(M[e.mode] || e.mode) : tr('TV bağlantısı kesildi'), 3200);
    });
  }
  document.addEventListener('langchange', render);
  load();
})();
