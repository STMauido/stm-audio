// ---------------------------------------------------------------- Spektrum: ses seviyesine hafif tepki (deneme özelliği)
// Spektrum sesin DAC'tan önceki kopyasını okur: ses düğmesi onu etkilemez. Bu dosya, ayar açıkken (settings spectrum.volume_follow)
// her "levels" olayını ses seviyesine bağlı bir çarpanla ölçekler: en kısıkta %45, en açıkta %125 (karekök eğrisi: günlük
// dinleme aralığında, %5–%40 seste, fark belirgin olsun); sessize alınınca
// yumuşakça %0'a iner, ses açılınca geri gelir. Ritim ve şekil yine tamamen müzikten gelir. Bütün temalar etkilenir
// (çubuklar, ibreler, alev, yunus...) çünkü hepsi aynı olayı dinler.
// Kaldırmak için: bu dosyayı sil (Live.filter kancası kullanılmazsa etkisizdir); isteğe bağlı olarak settings_store'daki
// "volume_follow", spectrum-settings sayfasındaki satır (bu dosya ekler) ve web kumandadaki anahtar satırı da silinir.
(function () {
  if (!window.Live || !Live.filter) return;
  var MIN = 0.45, MAX = 1.25;
  var on = true, vol = null, muted = false, k = 1, lastT = 0;
  function target() {
    if (muted) return 0;
    if (vol == null) return 1;
    return MIN + (MAX - MIN) * Math.sqrt(Math.max(0, Math.min(1, vol / 100)));
  }
  Live.on('volume', function (s) { if (s) { if (typeof s.volume === 'number') vol = s.volume; muted = !!s.muted; } });
  Live.on('radio', function (s) { if (s && typeof s.volume === 'number' && s.volume >= 0) { vol = s.muted ? vol : s.volume; muted = !!s.muted; } });
  Live.filter('levels', function (s) {
    if (!on || !s) { k = 1; return s; }
    var now = performance.now(), dt = lastT ? Math.min(0.2, (now - lastT) / 1000) : 0.025; lastT = now;
    k += (target() - k) * Math.min(1, dt * 4);                 // ~0,25 sn zaman sabiti: ses değişince yumuşak geçiş
    if (Math.abs(k - 1) < 0.002) return s;
    var out = {}, key;
    for (key in s) out[key] = s[key];
    if (s.bands) out.bands = s.bands.map(function (v) { return v * k; });
    if (s.wave) out.wave = s.wave.map(function (v) { return v * k; });
    var db = k > 0.001 ? 20 * Math.log(k) / Math.LN10 : -60;    // ibreli göstergeler dBFS değerlerini kullanır
    ['l', 'r', 'pl', 'pr'].forEach(function (n) { if (typeof s[n] === 'number') out[n] = Math.max(-90, s[n] + db); });
    return out;
  });
  function apply(v) { on = !v || v.volume_follow !== false; }
  fetch('/api/settings/spectrum').then(function (r) { return r.json(); }).then(apply).catch(function () {});
  Live.on('settings', function (s) { if (s.section === 'spectrum') apply(s.values); });

  // Ayarlar > Spektrum > Zamanlama kartının altına anahtar satırı
  var card = document.querySelector('#view-spectrum .timing-card');
  if (!card) return;
  var row = document.createElement('div');
  row.className = 'bar-toggle-row vf-row';
  row.innerHTML = '<div class="bar-toggle-text"><span class="tt-name">Ses seviyesine tepki</span><span class="tt-sub">Ses açıldıkça çubuklar hafifçe uzar; sessizde söner</span></div>' +
    '<label class="switch"><input type="checkbox" id="volFollowSwitch" checked><span class="track"></span><span class="thumb"></span></label>';
  card.appendChild(row);
  var css = document.createElement('style');
  css.textContent = '#view-spectrum .timing-card .vf-row { margin-top: 18px; }';
  document.head.appendChild(css);
  // "Ana sayfada açılsın": kapalıyken spektrum ana sayfada kendiliğinden açılmaz (çalar sayfalarında açılmaya devam eder)
  var hrow = document.createElement('div');
  hrow.className = 'bar-toggle-row vf-row';
  hrow.innerHTML = '<div class="bar-toggle-text"><span class="tt-name">Ana sayfada açılsın</span><span class="tt-sub">Kapalıyken yalnız radyo / müzik sayfalarında açılır</span></div>' +
    '<label class="switch"><input type="checkbox" id="homeAutoSwitch" checked><span class="track"></span><span class="thumb"></span></label>';
  card.appendChild(hrow);
  var hinput = hrow.querySelector('input');
  function hsync(v) { hinput.checked = !v || v.home_auto !== false; }
  fetch('/api/settings/spectrum').then(function (r) { return r.json(); }).then(hsync).catch(function () {});
  Live.on('settings', function (s) { if (s.section === 'spectrum') hsync(s.values); });
  hinput.addEventListener('change', function () {
    fetch('/api/settings/spectrum', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ home_auto: hinput.checked }) }).catch(function () {});
  });
  var input = row.querySelector('input');
  function sync(v) { input.checked = !v || v.volume_follow !== false; }
  fetch('/api/settings/spectrum').then(function (r) { return r.json(); }).then(sync).catch(function () {});
  Live.on('settings', function (s) { if (s.section === 'spectrum') sync(s.values); });
  input.addEventListener('change', function () {
    fetch('/api/settings/spectrum', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ volume_follow: input.checked }) }).catch(function () {});
  });
})();
