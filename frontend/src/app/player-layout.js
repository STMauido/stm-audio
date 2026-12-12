// ---------------------------------------------------------------- çalar görünümü (Web Radyo + Müzik Çalar düzeni)
// Ayar: settings "music".player_layout — classic: kapak ortada, altında ilerleme çubuğu ve düğmeler (ilk tasarım) ·
// side: solda büyük kapak, sağda bilgi, biçim satırı, düğmeler ve en altta ilerleme çubuğu ·
// text: kapaksız; solda büyük yazı, sağda büyük ses değeri, süre, ilerleme çubuğu ve küçük düğmeler ·
// full: kapak tüm ekranı kaplar; bilgi, düğmeler ve ilerleme çubuğu altta.
// Seçim: Genel Ayarlar > Medya Oynatıcı > Çalar Görünümü kartı. Düzen yalnız CSS ile değişir (sayfaların DOM'u aynı kalır).
(function () {
  var music = document.querySelector('#view-music .screen'), radio = document.querySelector('#view-webradio .screen');
  var css = document.createElement('style');
  var M = '#view-music .lay-side', R = '#view-webradio .lay-side';
  var MC = '#view-music .screen:not(.lay-side):not(.lay-text):not(.lay-full)';
  var MT = '#view-music .lay-text', RT = '#view-webradio .lay-text', MF = '#view-music .lay-full', RF = '#view-webradio .lay-full';
  var SMALL = function (P) {            // küçük düğme sırası (text / full düzenleri)
    return P + ' .transport-center { order: -1; gap: 10px; margin-right: 8px; }' +
      P + ' .transport-center .icon-btn { width: 60px; height: 60px; } ' + P + ' .transport-center .icon-btn svg { width: 40px; height: 40px; }' +
      P + ' .play-big { width: 76px; height: 76px; } ' + P + ' .play-big svg { width: 36px; height: 36px; }' +
      P + ' .side-controls { width: auto; gap: 2px; } ' + P + ' .side-controls.end { gap: 2px; }' +
      P + ' .side-controls .icon-btn { width: 52px; height: 52px; }' +
      P + ' .toggle-btn::after, ' + P + ' #queueBtn::after { display: none; }';
  };
  // tam ekran kapak: düğmeler iki katlı — üstte önceki / oynat / sonraki, altta diğerleri (bilgi kartlarına yer kalsın)
  var STACK = function (P) {
    return P + ' .controls-row { display: grid; grid-template-columns: auto auto; grid-template-rows: auto auto; justify-content: end; justify-items: center; column-gap: 2px; row-gap: 6px; }' +
      P + ' .transport-center { grid-column: 1 / -1; grid-row: 1; order: 0; margin: 0; gap: 18px; }' +
      P + ' .side-controls { grid-column: 1; grid-row: 2; justify-self: end; } ' + P + ' .side-controls.end { grid-column: 2; grid-row: 2; justify-self: start; }';
  };
  css.textContent =
    // ---- Müzik Çalar: .top-row ve .progress "contents" olur; çocukları panelin ızgarasına doğrudan yerleşir
    M + ' .panel { width: 1160px; height: 468px; display: grid; grid-template-columns: 524px auto 1fr auto; grid-template-rows: 1fr auto auto auto; gap: 0; row-gap: 20px; align-items: center; }' +
    M + ' .top-row, ' + M + ' .progress, ' + M + ' .time-row { display: contents; }' +
    M + ' .art { grid-column: 1; grid-row: 1 / -1; width: 468px; height: 468px; }' +
    M + ' .info { grid-column: 2 / -1; grid-row: 1; align-self: start; min-width: 0; gap: 8px; padding-top: 6px; }' +
    M + ' .title { font-size: 46px; }' +
    M + ' .album { font-size: 24px; } ' + M + ' .artist { font-size: 21px; }' +
    M + ' .progress-top { grid-column: 2 / -1; grid-row: 2; display: flex; align-items: center; justify-content: flex-start; gap: 12px; }' +
    M + ' .progress-top:has(span:empty) { visibility: hidden; }' +
    M + ' .progress-top::before { content: ""; width: 34px; height: 34px; flex: none; border-radius: 50%; background: #F5F4F1 center / 62% no-repeat' +
    ' url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 24 24\' fill=\'none\' stroke=\'%230B0B0D\' stroke-width=\'2.4\' stroke-linecap=\'round\'%3E%3Cpath d=\'M2 12h3l2-7 4 14 3-10 2 6h6\'/%3E%3C/svg%3E"); }' +
    M + ' .progress-top > span { font-size: 30px !important; color: var(--text) !important; font-family: "IBM Plex Sans", sans-serif; font-weight: 500; }' +
    M + ' .controls-row { grid-column: 2 / -1; grid-row: 4; width: auto; display: flex; align-items: center; justify-content: flex-start; gap: 14px; margin: 0; }' +
    M + ' .transport-center { order: -1; gap: 18px; margin-right: 10px; }' +
    M + ' .transport-center .icon-btn { width: 68px; height: 68px; } ' + M + ' .transport-center .icon-btn svg { width: 46px; height: 46px; }' +
    M + ' .play-big { width: 88px; height: 88px; } ' + M + ' .play-big svg { width: 42px; height: 42px; }' +
    // oynatma düğmeleri kendi satırında, ortada; yardımcı düğmeler (tekrar, karıştır, sözler, favori, liste) alt satırda
    // 64 px kutucuklar (Web Radyo ile aynı düzen; dokunması kolay)
    M + ' .controls-row { flex-wrap: wrap; row-gap: 22px; column-gap: 0; justify-content: center; }' +
    M + ' .transport-center { flex: 0 0 100%; justify-content: center; margin-right: 0; }' +
    M + ' .side-controls, ' + M + ' .side-controls.end { width: auto; gap: 14px; } ' + M + ' .side-controls.end { margin-left: 14px; }' +
    M + ' .side-controls .icon-btn, ' + M + ' #queueBtn { width: 64px; height: 64px; border-radius: 16px; background: rgba(255,255,255,.06); }' +
    M + ' .side-controls .icon-btn:active { background: rgba(255,255,255,.18); }' +
    M + ' .side-controls .toggle-btn.active { background: color-mix(in srgb, var(--accent) 20%, transparent); }' +   // açık: turuncu zemin kalsın
    M + ' .side-controls .icon-btn svg { width: 30px; height: 30px; }' +
    M + ' .toggle-btn::after, ' + M + ' #queueBtn::after { display: none; }' +          // düğme altı yazılar bu düzende yok
    M + ' #timeElapsed { grid-column: 2; grid-row: 3; padding-right: 16px; } ' + M + ' #timeTotal { grid-column: 4; grid-row: 3; padding-left: 16px; }' +   // süre çubuğu düğmelerin üstünde
    M + ' .track { grid-column: 3; grid-row: 3; }' +
    M + ' #timeElapsed, ' + M + ' #timeTotal, ' + M + ' .track { margin-top: 18px; }' +   // plakadan biraz aşağıda
    // ---- Müzik Çalar klasik düzen: solda kapak / plak, sağda yazılar ve altında kalite plakası; altta çubuk ve ortada toplu düğmeler.
    // (Tasarımdaki dikey sıra 720 px'e sığmıyordu: plak üst çubuğa taşıyor, plaka yazılardan kopuk, düğmeler iki uca dağılıyordu.)
    MC + ' .panel { display: grid; grid-template-columns: 300px minmax(0, 1fr); column-gap: 60px; row-gap: 12px; width: 980px; align-items: center; }' +
    MC + ' .top-row, ' + MC + ' .progress { display: contents; }' +
    MC + ' .art { grid-column: 1; grid-row: 1 / span 2; width: 300px; height: 300px; }' +
    MC + ' .info { grid-column: 2; grid-row: 1; align-self: end; min-width: 0; gap: 8px; }' +
    MC + ' .title { font-size: 44px; line-height: 1.12; }' +   // uzun başlık kayan yazı olur (music.js mq)
    MC + ' .album { font-size: 21px; } ' + MC + ' .artist { font-size: 18px; }' +
    MC + ' .progress-top { grid-column: 2; grid-row: 2; align-self: start; justify-content: flex-start; margin-top: 6px; }' +
    MC + ' .track { grid-column: 1 / -1; grid-row: 3; margin-top: 54px; }' +                 // üstündeki ses dalgasına (~46 px) yer
    MC + ' .time-row { grid-column: 1 / -1; grid-row: 4; }' +
    MC + ' .controls-row { grid-column: 1 / -1; grid-row: 5; width: auto; justify-content: center; gap: 34px; margin-top: 2px; }' +
    MC + ' .side-controls { width: auto; gap: 10px; }' +
    // ---- Web Radyo klasik düzen: pikap kolu üst çubuğa yapışıyordu; kapak, yazılar ve düğmeler biraz aşağıda (alttaki favori şeridine yer kalır)
    '#view-webradio .screen:not(.lay-side):not(.lay-text):not(.lay-full) .center { padding-top: 68px; }' +   // ortalı: içerik 34 px iner
    // ---- Web Radyo
    R + ' .panel { width: 1160px; display: grid; grid-template-columns: 452px 1fr; grid-template-rows: 1fr auto; gap: 0; row-gap: 18px; align-items: center; }' +
    R + ' .top-row { display: contents; }' +
    R + ' .art { grid-column: 1; grid-row: 1 / -1; width: 396px; height: 396px; }' +
    R + ' .info-col { grid-column: 2; grid-row: 1; min-width: 0; }' +
    R + ' .title { font-size: 46px; }' +
    R + ' .controls-row { grid-column: 2; grid-row: 2; width: auto; justify-content: flex-start; gap: 14px; margin: 0; }' +
    R + ' .transport-center { order: -1; gap: 18px; margin-right: 10px; }' +
    R + ' .transport-center .icon-btn { width: 68px; height: 68px; } ' + R + ' .transport-center .icon-btn svg { width: 46px; height: 46px; }' +
    R + ' .play-big { width: 88px; height: 88px; } ' + R + ' .play-big svg { width: 42px; height: 42px; }' +
    R + ' .side-controls { width: auto; gap: 4px; }' +
    // Web Radyo (yan düzen): yazılar biraz yukarıda; oynatma düğmeleri kendi satırında, alttaki yedi düğmenin ortasında;
    // yardımcı düğmeler (uyku, dalga, kayıt, geçmiş, sanatçı, favori, liste) alt satırda, dokunması kolay 64 px kutucuklar
    R + ' .panel { row-gap: 14px; }' +
    R + ' .info-col { align-self: end; margin-bottom: 4px; width: auto; }' +           // yazılar sağ kenara kadar genişlesin
    R + ' .live-row { width: 520px; max-width: 100%; }' +                                // canlı satırı düğmelerle hizalı kalsın
    R + ' .controls-row { flex-wrap: wrap; row-gap: 22px; column-gap: 0; width: 532px; }' +
    '#view-webradio .lay-side.viz-manual .controls-row { width: 610px; }' +          // spektrum düğmesi görünürken (app/viz-button.js) bir kutucuk geniş
    R + ' .transport-center { flex: 0 0 100%; justify-content: center; margin-right: 0; }' +
    R + ' .side-controls { gap: 14px; } ' + R + ' .side-controls.end { margin-left: 14px; }' +
    R + ' .side-controls .icon-btn { width: 64px; height: 64px; border-radius: 16px; background: rgba(255,255,255,.06); }' +
    R + ' .side-controls .icon-btn:active { background: rgba(255,255,255,.18); }' +
    R + ' .side-controls .icon-btn svg { width: 30px; height: 30px; }' +
    // ==== Büyük Yazı (text): kapak yok; sol sütun yazı, sağ sütun ses + süre + çubuk + düğmeler
    '.lay-vol { display: none; }' +
    MT + ' .cover-fx, ' + MT + ' #musicCd, ' + RT + ' .cover-fx, ' + MF + ' .cover-fx, ' + MF + ' #musicCd { display: none !important; }' +
    MT + ' .art, ' + RT + ' .art, ' + MF + ' .art { display: none; }' +
    MT + ' .panel { width: 1170px; display: grid; grid-template-columns: minmax(0, 1fr) 470px; grid-template-rows: auto auto auto auto; column-gap: 56px; row-gap: 18px; align-items: center; }' +
    MT + ' .top-row, ' + MT + ' .progress { display: contents; }' +
    MT + ' .info { grid-column: 1; grid-row: 1 / span 3; gap: 12px; min-width: 0; }' +
    MT + ' .title { font-size: 68px; line-height: 1.06; } ' + MT + ' .album { font-size: 34px; } ' + MT + ' .artist { font-size: 28px; }' +
    MT + ' .progress-top { grid-column: 1; grid-row: 4; justify-content: flex-start; }' +
    MT + ' .progress-top > span { font-size: 26px !important; color: var(--text-2) !important; }' +
    MT + ' .lay-vol, ' + RT + ' .lay-vol { display: block; grid-column: 2; grid-row: 1; text-align: right; font: 700 104px/1 "Space Grotesk", sans-serif; letter-spacing: -.02em; white-space: nowrap; }' +
    '.lay-vol small { font: 500 30px "IBM Plex Sans", sans-serif; color: var(--text-2); margin-left: 8px; letter-spacing: 0; }' +
    MT + ' .time-row { grid-column: 2; grid-row: 2; justify-content: flex-end; gap: 12px; font-size: 40px; color: var(--text); }' +
    MT + ' #timeElapsed::after { content: " /"; color: var(--text-3); }' +
    MT + ' .track { grid-column: 2; grid-row: 3; height: 10px; }' +
    MT + ' .controls-row { grid-column: 2; grid-row: 4; width: auto; justify-content: flex-end; gap: 6px; margin: 0; }' + SMALL(MT) +
    // Web Radyo
    RT + ' .panel { width: 1170px; display: grid; grid-template-columns: minmax(0, 1fr) 470px; grid-template-rows: auto auto auto; column-gap: 56px; row-gap: 20px; align-items: center; }' +
    RT + ' .top-row, ' + RT + ' .info-col { display: contents; }' +
    RT + ' .info { grid-column: 1; grid-row: 1 / span 3; gap: 12px; min-width: 0; }' +
    RT + ' .title { font-size: 68px; line-height: 1.06; } ' + RT + ' .album { font-size: 32px; } ' + RT + ' .artist { font-size: 26px; }' +
    RT + ' .live-row { grid-column: 2; grid-row: 2; } ' + RT + ' .live-elapsed { font-size: 34px; color: var(--text); }' +
    RT + ' .controls-row { grid-column: 2; grid-row: 3; width: auto; justify-content: flex-end; gap: 6px; margin: 0; }' + SMALL(RT) +
    // ==== Tam Ekran Kapak (full): kapak arka planda net; bilgi + düğmeler + çubuk altta
    MF + ' .bg-ambient { inset: 0; filter: none; transform: none; opacity: 1; }' +
    MF + ' .bg-scrim { background: linear-gradient(180deg, rgba(8,8,10,.30) 0%, rgba(8,8,10,.10) 38%, rgba(8,8,10,.55) 68%, rgba(8,8,10,.92) 100%); }' +
    MF + ' .center { align-items: flex-end; }' +
    MF + ' .panel { width: 1190px; display: grid; grid-template-columns: minmax(0, 1fr) auto; grid-template-rows: auto auto auto; column-gap: 36px; row-gap: 10px; align-items: end; padding-bottom: 4px; }' +
    MF + ' .top-row, ' + MF + ' .progress { display: contents; }' +
    MF + ' .info { grid-column: 1; grid-row: 1; gap: 4px; min-width: 0; text-shadow: 0 2px 10px rgba(0,0,0,.6); }' +
    MF + ' .title { font-size: 42px; } ' + MF + ' .album { font-size: 22px; } ' + MF + ' .artist { font-size: 19px; color: var(--text-2); }' +
    MF + ' .fmt-row { margin-top: 4px; } ' + MF + ' .progress-top { display: none; }' +
    MF + ' .controls-row { grid-column: 2; grid-row: 1; width: auto; justify-content: flex-end; gap: 6px; margin: 0; }' + SMALL(MF) + STACK(MF) +
    MF + ' .track { grid-column: 1 / -1; grid-row: 2; height: 6px; } ' + MF + ' .time-row { grid-column: 1 / -1; grid-row: 3; }' +
    // nefes payı: "ŞİMDİ ÇALIYOR" başlığa yapışmasın; çubuğun üstündeki ses dalgası (~46 px) biçim kartlarının arkasına girmesin
    MF + ' .eyebrow { margin-bottom: 8px; } ' + MF + ' .title { line-height: 1.12; } ' + MF + ' .info { gap: 6px; }' +
    MF + ' .fmt-row { margin-top: 8px; } ' + MF + ' .track { margin-top: 52px; }' +
    // Web Radyo: logo küçük kare olarak solda kalır (logolar tam ekrana büyütülünce bozuluyor), arka plan logonun bulanığı
    RF + ' .bg-scrim { background: linear-gradient(180deg, rgba(8,8,10,.35) 0%, rgba(8,8,10,.30) 45%, rgba(8,8,10,.86) 100%); }' +
    // arka plan (logo) daha net: az bulanık, taşma payı küçük (çoğu logo 100 px, tamamen net olunca pikselleşiyor)
    RF + ' .bg-ambient { inset: -20px; filter: blur(8px) saturate(1.15); transform: none; }' +
    RF + ' .center { align-items: flex-end; }' +
    RF + ' .panel { width: 1190px; display: grid; grid-template-columns: 150px minmax(0, 1fr) auto; grid-template-rows: auto auto; column-gap: 28px; row-gap: 10px; align-items: center; padding-bottom: 6px; }' +
    RF + ' .top-row, ' + RF + ' .info-col { display: contents; }' +
    RF + ' .art { grid-column: 1; grid-row: 1 / span 2; width: 150px; height: 150px; }' +
    RF + ' .info { grid-column: 2; grid-row: 1; gap: 4px; min-width: 0; } ' + RF + ' .title { font-size: 42px; } ' + RF + ' .album { font-size: 22px; } ' + RF + ' .artist { font-size: 19px; }' +
    RF + ' .live-row { grid-column: 2; grid-row: 2; }' +
    RF + ' .controls-row { grid-column: 3; grid-row: 1 / span 2; width: auto; justify-content: flex-end; gap: 6px; margin: 0; }' + SMALL(RF) + STACK(RF) +
    // ---- ayar kartı
    '#layoutCard .lo-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; margin-top: 6px; }' +
    '#layoutCard .lo-opt { padding: 10px 12px 10px; border-radius: 16px; border: 2px solid rgba(255,255,255,.10); background: #18181d; color: #fff;' +
    '  display: flex; flex-direction: column; align-items: center; gap: 8px; font: 600 18px "IBM Plex Sans", sans-serif; cursor: pointer; }' +
    '#layoutCard .lo-opt.on { border-color: #6FB1EC; background: #1d2530; }' +
    '#layoutCard .lo-pv { width: 100%; max-width: 236px; }';
  document.head.appendChild(css);

  var LAYOUTS = ['classic', 'side', 'text', 'full'];
  var current = 'classic';
  // büyük ses değeri (text düzeni): Live 'volume' + ses göstergesinin birimi (yüzde | dB)
  var vol = null, unit = 'percent', volEls = [];
  [music, radio].forEach(function (s) {
    var panel = s && s.querySelector('.panel');
    if (!panel) return;
    var el = document.createElement('div'); el.className = 'lay-vol no-i18n';
    panel.appendChild(el); volEls.push(el);
  });
  function drawVol() {
    var t = !vol || vol.volume == null ? '—' : vol.muted ? '<small style="margin:0;font-size:44px">' + (window.T ? T('Sessiz') : 'Sessiz') + '</small>'
      : unit === 'db' ? (vol.volume - 100).toFixed(1).replace('-', '−') + '<small>dB</small>' : vol.volume + '<small>%</small>';
    volEls.forEach(function (e) { e.innerHTML = t; });
  }
  Live.on('volume', function (s) { vol = s; drawVol(); });
  // 'volume' olayı yalnız ses değişince gelir: açılıştaki değer radyo durumundan alınır
  Live.on('radio', function (s) { if (s && s.volume != null && (!vol || vol.volume !== s.volume || !!vol.muted !== !!s.muted)) { vol = { volume: s.volume, muted: s.muted }; drawVol(); } });
  fetch('/api/settings/volume').then(function (r) { return r.json(); }).then(function (v) { unit = v.popup_unit; drawVol(); }).catch(function () {});
  function apply(v) {
    current = LAYOUTS.indexOf(v) >= 0 ? v : 'classic';
    [music, radio].forEach(function (s) { if (s) LAYOUTS.forEach(function (l) { if (l !== 'classic') s.classList.toggle('lay-' + l, current === l); }); });
    document.querySelectorAll('#layoutCard .lo-opt').forEach(function (b) { b.classList.toggle('on', b.dataset.layout === current); });
    // kapak süsleri ve CD görseli kapağın yerine göre konumlanır: düzen değişince yeniden yerleşsinler
    window.dispatchEvent(new Event('player-layout'));
  }

  // küçük tel kafes önizlemeler
  function pv(kind) {
    var a = 'rgba(255,255,255,.85)', b = 'rgba(255,255,255,.35)', s = '<svg class="lo-pv" viewBox="0 0 160 90"><rect width="160" height="90" rx="8" fill="#0d0d11"/>';
    if (kind === 'side') s += '<rect x="10" y="14" width="58" height="58" rx="5" fill="#6FB1EC"/><rect x="80" y="16" width="56" height="8" rx="3" fill="' + a + '"/><rect x="80" y="29" width="40" height="5" rx="2.5" fill="' + b + '"/>' +
      '<rect x="80" y="39" width="30" height="5" rx="2.5" fill="' + b + '"/><circle cx="87" cy="57" r="4" fill="' + b + '"/><circle cx="102" cy="57" r="7" fill="none" stroke="' + a + '" stroke-width="1.6"/><circle cx="117" cy="57" r="4" fill="' + b + '"/>' +
      '<rect x="80" y="70" width="70" height="3" rx="1.5" fill="' + b + '"/><rect x="80" y="70" width="26" height="3" rx="1.5" fill="' + a + '"/>';
    else if (kind === 'text') s += '<rect x="12" y="18" width="62" height="11" rx="3" fill="' + a + '"/><rect x="12" y="35" width="46" height="6" rx="3" fill="' + b + '"/><rect x="12" y="46" width="36" height="6" rx="3" fill="' + b + '"/>' +
      '<rect x="98" y="14" width="50" height="16" rx="4" fill="#6FB1EC"/><rect x="108" y="37" width="40" height="6" rx="3" fill="' + a + '"/><rect x="92" y="50" width="56" height="3" rx="1.5" fill="' + b + '"/><rect x="92" y="50" width="22" height="3" rx="1.5" fill="' + a + '"/>' +
      '<circle cx="112" cy="68" r="3.5" fill="' + b + '"/><circle cx="126" cy="68" r="6" fill="none" stroke="' + a + '" stroke-width="1.5"/><circle cx="140" cy="68" r="3.5" fill="' + b + '"/>';
    else if (kind === 'full') s += '<rect width="160" height="90" rx="8" fill="#3d6f9c"/><rect y="40" width="160" height="50" fill="url(#lofade)"/><defs><linearGradient id="lofade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0d0d11" stop-opacity="0"/><stop offset="1" stop-color="#0d0d11"/></linearGradient></defs>' +
      '<rect x="12" y="56" width="50" height="8" rx="3" fill="' + a + '"/><rect x="12" y="68" width="34" height="4" rx="2" fill="' + b + '"/><circle cx="116" cy="64" r="3.5" fill="' + b + '"/><circle cx="130" cy="64" r="6" fill="none" stroke="' + a + '" stroke-width="1.5"/><circle cx="144" cy="64" r="3.5" fill="' + b + '"/>' +
      '<rect x="12" y="80" width="136" height="3" rx="1.5" fill="' + b + '"/><rect x="12" y="80" width="48" height="3" rx="1.5" fill="' + a + '"/>';
    else s += '<rect x="26" y="9" width="38" height="38" rx="5" fill="#6FB1EC"/><rect x="74" y="14" width="56" height="8" rx="3" fill="' + a + '"/><rect x="74" y="27" width="40" height="5" rx="2.5" fill="' + b + '"/>' +
      '<rect x="74" y="37" width="30" height="5" rx="2.5" fill="' + b + '"/><rect x="26" y="55" width="108" height="3" rx="1.5" fill="' + b + '"/><rect x="26" y="55" width="40" height="3" rx="1.5" fill="' + a + '"/>' +
      '<circle cx="62" cy="74" r="4" fill="' + b + '"/><circle cx="80" cy="74" r="7" fill="none" stroke="' + a + '" stroke-width="1.6"/><circle cx="98" cy="74" r="4" fill="' + b + '"/>';
    return s + '</svg>';
  }
  var page = document.querySelector('#view-screensettings .page[data-page="music"]');      // Genel Ayarlar > Medya Oynatıcı (en üstte, tam genişlik)
  if (page && !document.getElementById('layoutCard')) {
    var card = document.createElement('div');
    card.className = 'card wide';
    card.id = 'layoutCard';
    card.innerHTML = '<div class="card-title">Çalar Görünümü</div><div class="card-note">Web Radyo ve Müzik Çalar sayfalarının düzeni.</div>' +
      '<div class="lo-row"><button class="lo-opt" data-layout="classic">' + pv('classic') + '<span>Klasik</span></button>' +
      '<button class="lo-opt" data-layout="side">' + pv('side') + '<span>Büyük Kapak</span></button>' +
      '<button class="lo-opt" data-layout="text">' + pv('text') + '<span>Büyük Yazı</span></button>' +
      '<button class="lo-opt" data-layout="full">' + pv('full') + '<span>Tam Ekran Kapak</span></button></div>';
    page.insertBefore(card, page.firstChild);
    card.addEventListener('click', function (e) {
      var b = e.target.closest('.lo-opt');
      if (!b) return;
      apply(b.dataset.layout);
      fetch('/api/settings/music', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ player_layout: b.dataset.layout }) }).catch(function () {});
    });
  }
  fetch('/api/settings/music').then(function (r) { return r.json(); }).then(function (v) { apply(v.player_layout); }).catch(function () {});
  Live.on('settings', function (s) {
    if (s.section === 'music' && s.values.player_layout !== current) apply(s.values.player_layout);
    if (s.section === 'volume') { unit = s.values.popup_unit; drawVol(); }
  });
})();
