/* Ortak görünüm (v2): kartlarda ince çerçeve çizgisi ve saydamlık yerine opak, hafif kabartmalı yüzeyler.
   Sayfa sayfa açılır: aşağıdaki listeye eklenen ekranlar bu görünümü alır (önce bir sayfada denenir, sonra yayılır).
   Kurallar genel sınıf adlarına göredir (.card, iç kutular, düğmeler, çubuklar); sayfanın kendi stilini ezmek için !important. */
(function () {
  var PAGES = ['systeminfo'];
  var S = '.view.ui2 ';
  var css =
    // yüzeyler: 1 = kart, 2 = kartın içindeki kutu, 3 = düğme
    S + '.screen { --s1a: #1c1c22; --s1b: #15151a; --s2: #23232b; --s3: #2b2b35; --edge: inset 0 1px 0 rgba(255,255,255,.07); }' +
    S + '.bg-scrim { background: rgba(9,9,11,.72) !important; }' +
    S + '.card { background: linear-gradient(180deg, var(--s1a) 0%, var(--s1b) 100%) !important; -webkit-backdrop-filter: none !important; backdrop-filter: none !important;' +
    '  border: 0 !important; border-radius: 24px !important; box-shadow: var(--edge), 0 8px 18px rgba(0,0,0,.38) !important; }' +
    // kartın içindeki kutular: çizgisiz, bir ton açık
    S + '.device-id, ' + S + '.dac-item, ' + S + '.spec-item, ' + S + '.update-row, ' + S + '.ra-dev, ' + S + '.toggle-row, ' + S + '.filter-row, ' + S + '.info-row.boxed {' +
    '  background: var(--s2) !important; border: 0 !important; border-radius: 16px !important; box-shadow: var(--edge) !important; }' +
    S + '.spec-item { padding: 12px 16px !important; }' +
    S + '.spec-grid { gap: 10px !important; }' +
    S + '.ra-url { border: 0 !important; background: color-mix(in srgb, var(--accent) 13%, var(--s2)) !important; box-shadow: var(--edge) !important; border-radius: 16px !important; }' +
    S + '.ra-dev .rm { border: 0 !important; background: rgba(232,93,117,.16) !important; }' +
    S + '.ra-dev .rm.confirm { background: var(--bad, #E85D75) !important; color: #fff !important; }' +
    // ilerleme / doluluk çubukları: çerçevesiz, dolgun
    S + '.meter-track, ' + S + '.pr-track { border: 0 !important; background: rgba(255,255,255,.09) !important; height: 10px !important; }' +
    S + '.meter-fill { box-shadow: 0 0 12px color-mix(in srgb, currentColor 0%, transparent); }' +
    // düğmeler: çizgisiz dolgu
    S + '.action-btn, ' + S + '.power-btn, ' + S + '.check-btn, ' + S + '.home-btn {' +
    '  border: 0 !important; background: var(--s3) !important; box-shadow: var(--edge), 0 6px 16px rgba(0,0,0,.3) !important; -webkit-backdrop-filter: none !important; backdrop-filter: none !important; }' +
    S + '.action-btn:active, ' + S + '.power-btn:active, ' + S + '.check-btn:active { background: #353541 !important; }' +
    S + '.action-btn.danger { background: rgba(232,93,117,.16) !important; }' +
    S + '.action-btn.danger.confirm { background: var(--bad, #E85D75) !important; }' +
    S + '.power-btn.primary, ' + S + '.check-btn.primary { background: var(--accent) !important; }' +
    S + '.home-btn { background: #202027 !important; }' +
    // yazı: kart başlıkları biraz daha belirgin, açıklamalar sakin
    S + '.card-title { letter-spacing: .01em; }' +
    S + '.card-note { color: #8f8f99 !important; }';
  var st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);
  PAGES.forEach(function (id) { var v = document.getElementById('view-' + id); if (v) v.classList.add('ui2'); });
})();
