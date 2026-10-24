// ---------------------------------------------------------------- Genel Ayarlar > Müzik Çalma sayfası
// Şarkılar arası yumuşak geçiş, ses düzeyi eşitleme ve şarkıları ölçme işi (backend/playback.py, settings "playback").
// Sayfanın iskeleti views/screen-settings.html içinde (data-page="music").
(function () {
  var view = document.getElementById('view-screensettings');
  var page = view && view.querySelector('.page[data-page="music"]');
  if (!page) return;
  function q(id) { return page.querySelector('#' + id); }
  function tr(s, p) { return window.T ? T(s, p) : s; }
  function toast(m) { if (window.showToast) showToast(m, 3200); }
  var st = null, sure = null, shown = false, XF = [0, 2, 4, 6, 8, 10];
  q('xfChips').innerHTML = XF.map(function (v) { return '<button class="t-chip' + (v ? ' no-i18n' : '') + '" data-v="' + v + '">' + (v ? v + ' sn' : 'Kapalı') + '</button>'; }).join('');
  function render() {
    if (!st) return;
    Array.prototype.forEach.call(q('xfChips').children, function (c) { c.classList.toggle('active', +c.dataset.v === st.crossfade_s); });
    q('normOn').checked = !!st.normalize;
    q('autoMeasure').checked = st.auto_measure !== false;
    q('autoMeasure').closest('.always-on-row').classList.toggle('off', !st.normalize);
    q('normCount').textContent = st.total == null ? '…' : st.measured + ' / ' + st.total;
    var j = st.job;
    q('pbJob').classList.toggle('on', !!j);
    if (j) {
      q('jobBar').style.width = (j.total ? Math.round(100 * j.done / j.total) : 0) + '%';
      q('jobText').textContent = tr(j.mode === 'scan' ? (j.auto ? 'Kendiliğinden ölçülüyor' : 'Ölçülüyor') : 'Siliniyor') + ' ' + j.done + ' / ' + j.total + (j.file ? ' · ' + j.file : '');
    }
    var scan = q('scanBtn'), clear = q('clearBtn');
    scan.textContent = tr(j ? 'Durdur' : 'Şarkıları ölç');
    scan.disabled = !j && st.total != null && st.measured >= st.total;
    clear.textContent = tr(sure ? 'Emin misin?' : 'Ölçümleri sil');
    clear.disabled = !!j || !st.measured;
  }
  function put(v) {
    fetch('/api/settings/playback', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(v) })
      .then(function (r) { return r.json(); }).then(function (s) { st = Object.assign(st || {}, s); render(); }).catch(function () {});
  }
  function act(a) {
    fetch('/api/playback/' + a, { method: 'POST' })
      .then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || 'Hata'); st = d; render(); }); })
      .catch(function (e) { toast(tr(e.message)); });
  }
  q('xfChips').addEventListener('click', function (e) { var c = e.target.closest('.t-chip'); if (c) put({ crossfade_s: +c.dataset.v }); });
  q('normOn').addEventListener('change', function (e) {
    put({ normalize: e.target.checked });
    if (e.target.checked && st && st.total && !st.measured) toast(tr('Etkili olması için önce "Şarkıları ölç"e dokun'));
  });
  q('autoMeasure').addEventListener('change', function (e) { put({ auto_measure: e.target.checked }); });
  q('scanBtn').addEventListener('click', function () { act(st && st.job ? 'stop' : 'scan'); });
  q('clearBtn').addEventListener('click', function () {
    if (!sure) { sure = setTimeout(function () { sure = null; render(); }, 5000); render(); return; }     // iki dokunuşla onay
    clearTimeout(sure); sure = null; act('clear');
  });
  Live.on('playback', function (s) {
    var was = st && st.job;
    st = s;
    if (was && !s.job && s.result && shown) {
      var r = s.result, n = r.done - r.failed;
      toast(r.mode === 'scan' ? tr('{n} şarkı ölçüldü', { n: n }) + (r.failed ? ' · ' + tr('{n} şarkı ölçülemedi', { n: r.failed }) : '') : tr('Ölçümler silindi'));
    }
    if (shown) render();
  });
  document.addEventListener('settings-page', function (e) {                // sayfa görünür olunca tazele (şarkı sayımı burada yapılır)
    shown = e.detail === 'music';
    if (shown) { clearTimeout(sure); sure = null; fetch('/api/playback').then(function (r) { return r.json(); }).then(function (s) { st = s; render(); }).catch(function () {}); }
  });
  document.addEventListener('langchange', render);
})();
