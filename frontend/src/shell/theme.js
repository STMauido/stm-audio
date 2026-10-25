  // ---------- tema rengi (Genel Ayarlar > Arayüz > Tema Rengi; settings general.accent) ----------
  // Arayüzdeki vurgu rengi tek yerden gelir: --accent (#RRGGBB) ve --accent-rgb ("r,g,b": rgba(var(--accent-rgb), .3) için).
  // Son seçilen renk tarayıcıda da saklanır: açılışta turuncu görünüp sonra değişmesin.
  (function () {
    var DEF = '#F2A65A';
    var PALETTE = [
      { hex: '#F2A65A', name: 'Turuncu' }, { hex: '#F2C94C', name: 'Sarı' }, { hex: '#5FD08A', name: 'Yeşil' },
      { hex: '#4FD1C5', name: 'Turkuaz' }, { hex: '#6FB1EC', name: 'Mavi' }, { hex: '#B98BF0', name: 'Mor' },
      { hex: '#F07EA8', name: 'Pembe' }, { hex: '#F0716B', name: 'Kırmızı' },
    ];
    var cur = null;
    function apply(hex) {
      if (!/^#[0-9a-f]{6}$/i.test(hex || '')) hex = DEF;
      if (hex === cur) return;
      cur = hex;
      var n = parseInt(hex.slice(1), 16), st = document.documentElement.style;
      st.setProperty('--accent', hex);
      st.setProperty('--accent-rgb', (n >> 16) + ',' + (n >> 8 & 255) + ',' + (n & 255));
      try { localStorage.setItem('mh_accent', hex); } catch (e) {}
      document.dispatchEvent(new Event('accentchange'));
    }
    try { apply(localStorage.getItem('mh_accent')); } catch (e) { apply(DEF); }
    fetch('/api/settings/general').then(function (r) { return r.json(); }).then(function (v) { apply(v.accent); }).catch(function () {});
    Live.on('settings', function (s) { if (s && s.section === 'general' && s.values) apply(s.values.accent); });
    window.Theme = { apply: apply, palette: PALETTE, current: function () { return cur; } };
  })();
