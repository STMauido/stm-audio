/* Ortak görünüm (v2): ayar sayfalarında ince çerçeve çizgisi ve saydamlık yerine opak, hafif kabartmalı yüzeyler.
   Üç kademe: kart (en koyu) > kartın içindeki kutu (bir ton açık) > düğme / seçenek (bir ton daha açık).
   Kurallar genel sınıf adlarına göredir ve her sayfa için "#view-<id> .sınıf" olarak üretilir: sayfanın kendi temel
   kuralıyla aynı öncelikte ama sonra geldiği için onu ezer; ".active" gibi durum kuralları (daha yüksek öncelik)
   aynen çalışır — seçili öğenin renkli çerçevesi ve dolgusu kaybolmaz. Çerçeve kalınlığı korunur (yerleşim kaymaz),
   yalnız rengi saydam olur. */
(function () {
  var PAGES = ['settingsmenu', 'systeminfo', 'audiosettings', 'spectrum', 'leds', 'dlna', 'storage', 'wifi', 'bluetooth', 'screensettings',
    'volumepopup', 'keyboard', 'clocksettings', 'apps', 'remote', 'aux', 'disc'];
  var CARD = ['.card', '.menu-tile', '.modal-card', '.gd-card', '.nd-card', '.dock'];
  var BOX = ['.device-id', '.dac-item', '.spec-item', '.update-row', '.ra-dev', '.filter-row', '.toggle-row', '.hub-item', '.enable-row',
    '.when-row', '.device-row', '.always-on-row', '.sync-row', '.tz-row', '.app-row', '.protocol-row', '.hex-row', '.fn-cell', '.mode-tile',
    '.bright-preview', '.kb-preview', '.input-seg', '.seg', '.usb-row', '.eth-row', '.add-network-btn', '.other-network-btn', '.wired-row'];
  var BTN = ['.action-btn', '.power-btn', '.check-btn', '.home-btn', '.preset-chip', '.gain-btn', '.reset-btn', '.step-btn', '.hub-arrow',
    '.peq-tab', '.t-btn', '.ps-b', '.t-chip', '.gear-btn', '.btn', '.chip', '.step button', '.eject-btn', '.scan-btn', '.device-btn',
    '.modal-btn', '.ip-edit-btn', '.theme-chip', '.app-btn', '.nav-arrow', '.edit-btn', '.sc-btn', '.size-chip', '.shape-chip', '.opt-chip',
    '.sig-pill', '.drv'];
  var INPUT = ['.nd-input', '.pw-field input', '.ip-field input', '.field input', '.name-input'];
  var TRACK = ['.meter-track', '.pr-track', '.cap-track', '.progress-track'];
  var EDGE = 'inset 0 1px 0 rgba(255,255,255,.07)';
  var css = '';
  function rule(p, list, body) { css += list.map(function (c) { return p + c; }).join(', ') + ' { ' + body + ' }\n'; }
  PAGES.forEach(function (id) {
    var v = document.getElementById('view-' + id);
    if (!v) return;
    v.classList.add('ui2');
    var p = '#view-' + id + ' ';
    rule(p, ['.bg-scrim'], 'background: rgba(9,9,11,.72);');
    rule(p, CARD, 'background: linear-gradient(180deg, #1c1c22 0%, #15151a 100%); -webkit-backdrop-filter: none; backdrop-filter: none;' +
      ' border-color: transparent; box-shadow: ' + EDGE + ', 0 8px 18px rgba(0,0,0,.38);');
    rule(p, ['.card'], 'border-radius: 24px;');
    rule(p, BOX, 'background: #23232b; border-color: transparent; box-shadow: ' + EDGE + '; -webkit-backdrop-filter: none; backdrop-filter: none;');
    rule(p, BTN, 'background: #2b2b35; border-color: transparent; box-shadow: ' + EDGE + '; -webkit-backdrop-filter: none; backdrop-filter: none;');
    rule(p, ['.home-btn'], 'background: #202027; box-shadow: ' + EDGE + ', 0 6px 16px rgba(0,0,0,.3);');
    rule(p, INPUT, 'background: #0d0d11; border-color: rgba(255,255,255,.09); box-shadow: inset 0 2px 6px rgba(0,0,0,.45);');
    rule(p, TRACK, 'border-color: transparent; background: rgba(255,255,255,.09);');
    rule(p, ['.meter-track', '.pr-track'], 'height: 10px;');
    rule(p, ['.card-note'], 'color: #8f8f99;');
    // kırmızı (tehlikeli) düğmeler: çizgi yerine kırmızı tonlu dolgu
    rule(p, ['.action-btn.danger', '.app-btn.danger', '.btn.danger', '.device-btn.danger', '.ra-dev .rm'], 'background: rgba(232,93,117,.16); border-color: transparent;');
  });
  // Sistem sayfasına özel küçük düzeltmeler
  css += '#view-systeminfo .spec-item { padding: 12px 16px; border-radius: 16px; } #view-systeminfo .spec-grid { gap: 10px; }' +
    '#view-systeminfo .ra-url { border-color: transparent; background: color-mix(in srgb, var(--accent) 13%, #23232b); box-shadow: ' + EDGE + '; border-radius: 16px; }';
  // Genel Ayarlar başka ekran barındırdığı için kendi kuralları @scope içinde (düşük öncelik): seçili seçenek dolgusu
  // yukarıdaki düğme kuralının altında kalıyordu; burada açıkça geri verilir.
  css += '#view-screensettings .t-chip.active, #view-screensettings .pb-btns .t-chip.pb-main { background: #F5F4F1; color: #0B0B0D; }';
  // Genel Ayarlar > Dil: dil seçenekleri sayfanın ortasında büyük kartlar (büyük bayrak üstte, ad altta); seçili kart vurgu çerçeveli
  css += '#view-screensettings .lang-row { flex: 1; justify-content: center; align-items: center; gap: 28px; margin: 0; padding-bottom: 30px; }' +
    '#view-screensettings .t-chip.lang-chip { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; width: 280px; height: 280px; min-width: 0;' +
    '  padding: 0; border-radius: 28px; border: 2px solid transparent; background: linear-gradient(180deg, #26262e 0%, #1d1d24 100%); color: #C9C9CE;' +
    '  font: 600 28px "Space Grotesk", sans-serif; box-shadow: inset 0 1px 0 rgba(255,255,255,.07), 0 10px 24px rgba(0,0,0,.35); }' +
    '#view-screensettings .lang-chip .lang-flag { width: 150px; height: 150px; filter: drop-shadow(0 8px 12px rgba(0,0,0,.5)); }' +
    '#view-screensettings .t-chip.lang-chip:active { transform: scale(.97); }' +
    '#view-screensettings .t-chip.lang-chip.active { border-color: var(--accent, #F2A65A); color: #F5F4F1;' +
    '  background: linear-gradient(180deg, color-mix(in srgb, var(--accent, #F2A65A) 16%, #26262e) 0%, color-mix(in srgb, var(--accent, #F2A65A) 6%, #1d1d24) 100%); }' +
    // seçili kartın köşesinde onay işareti
    '#view-screensettings .lang-chip.active::after { content: ""; position: absolute; top: 16px; right: 16px; width: 34px; height: 34px; border-radius: 50%; background: var(--accent, #F2A65A)' +
    '  url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 24 24\' fill=\'none\' stroke=\'%2317130d\' stroke-width=\'3\' stroke-linecap=\'round\' stroke-linejoin=\'round\'%3E%3Cpath d=\'M5 12.5l4.5 4.500L19 7.500\'/%3E%3C/svg%3E") center / 20px no-repeat; }' +
    '#view-screensettings .page[data-page="language"] > .card { display: flex; flex-direction: column; }';
  css += '#view-keyboard .toggle-row { border-radius: 14px; padding-left: 14px; padding-right: 14px; margin-bottom: 8px; }';
  var st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);
})();
