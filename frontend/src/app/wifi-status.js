/* Ana sayfa (üst durum çubuğu) ve Ayarlar menüsündeki Wi-Fi bilgisi: /api/wifi/summary.
   Sadece bu iki ekrandan biri açıkken 5 sn'de bir günceller. */
(function () {
  var home = document.getElementById('view-home');
  var menu = document.getElementById('view-settingsmenu');
  var btn = home && home.querySelector('#wifiStatusBtn');
  if (!btn) return;
  var nameEl = btn.querySelector('.status-name');
  var subEl = btn.querySelector('.status-sub');
  var arcs = btn.querySelectorAll('svg path');   // [dış yay, orta yay, iç yay, nokta]
  var menuSub = menu && menu.querySelector('#rowWifi .m-sub');
  var timer = null;

  // dBm -> dolu yay sayısı (0..3)
  function level(dbm) {
    if (dbm == null) return 0;
    return dbm >= -60 ? 3 : dbm >= -70 ? 2 : dbm >= -80 ? 1 : 0;
  }

  function setArcs(n, connected) {
    // yaylar dıştan içe: 3 çizgi için hepsi, 1 çizgi için sadece iç yay dolu
    [0, 1, 2].forEach(function (i) {
      arcs[i].style.opacity = connected && (3 - i) <= n ? '1' : '.25';
    });
    arcs[3].style.opacity = connected ? '1' : '.25';
  }

  // bant rozeti: Wi-Fi simgesinin köşesinde "5G" / "2.4G"
  var bandEl = document.createElement('span');
  bandEl.className = 'wifi-band no-i18n';
  btn.style.position = 'relative';
  btn.appendChild(bandEl);
  var bst = document.createElement('style');
  // rozet sağ kenarından sabitlenir (left + translateX(-100%)): "2.4G" gibi uzun yazı ağ adına doğru değil, simgenin üstüne doğru genişler
  bst.textContent = '#view-home .wifi-band { position: absolute; left: 60px; top: 2px; transform: translateX(-100%); min-width: 26px; height: 20px; padding: 0 5px; white-space: nowrap; letter-spacing: -.3px; border-radius: 10px; display: none; align-items: center; justify-content: center;' +
    ' font: 700 12px "IBM Plex Mono", monospace; background: #2b2b35; color: #C9C9CE; box-shadow: 0 0 0 2px #0e0e12; }' +
    '#view-home .wifi-band.on { display: flex; } #view-home .wifi-band.g5 { background: #2aa893; color: #06221d; }';
  document.head.appendChild(bst);
  function setBand(b) {
    bandEl.classList.toggle('on', !!b);
    bandEl.classList.toggle('g5', b === '5 GHz');
    bandEl.textContent = b === '5 GHz' ? '5G' : b ? '2.4G' : '';
  }
  var wifiSvg = btn.querySelector('svg');
  var wifiSvgHtml = wifiSvg ? wifiSvg.outerHTML : '';
  var ETH_SVG = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="12" rx="2"/><path d="M8 15v3h8v-3M10 18v3M14 18v3M8 7v3M12 7v3M16 7v3"/></svg>';
  var wired = false;
  function setIcon(eth) {
    if (eth === wired) return;
    wired = eth;
    var cur = btn.querySelector('svg');
    if (cur) cur.outerHTML = eth ? ETH_SVG : wifiSvgHtml;
    arcs = btn.querySelectorAll('svg path');
  }

  function render(s) {
    var e = s.ethernet || {};
    // kablolu bağlantı varsa o gösterilir (sistem de kabloyu tercih eder)
    setIcon(!!e.connected);
    setBand(!e.connected && s.connected ? s.band : null);
    if (e.connected) {
      nameEl.textContent = 'Kablolu';
      subEl.textContent = e.ip + (s.connected ? ' · Wi-Fi de bağlı' : '');
      btn.title = 'Kablolu bağlantı' + (e.speed ? ' · ' + e.speed : '');
      if (menuSub) menuSub.textContent = 'Kablolu' + (s.connected ? ' · ' + s.ssid : '');
      return;
    }
    if (s.connected) {
      nameEl.textContent = s.ssid;
      subEl.textContent = s.dbm != null ? s.dbm + ' dBm' : (s.band || 'Bağlı');
      setArcs(level(s.dbm), true);
      btn.title = s.band ? s.ssid + ' · ' + s.band : s.ssid;
    } else {
      nameEl.textContent = s.enabled ? 'Bağlı değil' : 'Wi-Fi kapalı';
      subEl.textContent = s.enabled ? 'Ağ seçin' : '—';
      setArcs(0, false);
    }
    if (menuSub) menuSub.textContent = s.connected ? s.ssid : (s.enabled ? 'Bağlı değil' : 'Kapalı');
  }

  function refresh() {
    fetch('/api/wifi/summary').then(function (r) { return r.json(); }).then(render).catch(function () {
      nameEl.textContent = 'Wi-Fi';
      subEl.textContent = '—';
    });
  }

  function onVisibility() {
    var active = home.classList.contains('active') || (menu && menu.classList.contains('active'));
    if (active && !timer) { refresh(); timer = setInterval(refresh, 5000); }
    if (!active && timer) { clearInterval(timer); timer = null; }
  }
  [home, menu].forEach(function (v) {
    if (v) new MutationObserver(onVisibility).observe(v, { attributes: true, attributeFilter: ['class'] });
  });

  // İlk açılışta sahte "Ev_Modem_5G" görünmesin
  nameEl.textContent = 'Wi-Fi';
  subEl.textContent = '…';
  if (menuSub) menuSub.textContent = '…';
  refresh();
})();
