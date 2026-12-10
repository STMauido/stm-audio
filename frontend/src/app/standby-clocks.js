/* Bekleme ekranı saat stilleri (Genel Ayarlar > Ekran > Bekleme Ekranı > Saat Stili; settings screen.standby_clock_style).
   StandbyClocks.mount(el, id, { size, showTime, showDate }) -> { update(date), destroy() }
   update() saniyede bir çağrılır; her stil yalnız değişen yeri çizer. Hem bekleme ekranı hem ayar sayfasındaki canlı
   önizlemeler bunu kullanır. size: Ayarlar'daki "Saat Boyutu" (px, varsayılan 208) — klasikte yazı boyutu, diğerlerinde
   size / 208 oranında büyütme.
   İnce ve Nixie rakamları kendi çizdiğimiz SVG çizgileri, VFD yedi bölmeli: cihazda olmayabilecek yazı tiplerine bağlı değil. */
(function () {
  function pad(n) { return String(n).padStart(2, '0'); }
  function parts(d) {
    return window.ClockFmt ? ClockFmt.parts(d) : { hh: pad(d.getHours()), mm: pad(d.getMinutes()), ss: pad(d.getSeconds()), ampm: null };
  }
  function dateTxt(d) { return window.ClockFmt ? ClockFmt.longDate(d, true) : d.toDateString(); }
  function tr(s) { return window.T ? T(s) : s; }
  function h12(p) { return (+p.hh) % 12; }                 // 0..11 (12 saat düzeninde "12" -> 0)
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }

  // ---------------------------------------------------------------- çizgi rakamlar (60 x 100 kutu)
  var STROKE = [
    'M30 4C12 4 6 22 6 50C6 78 12 96 30 96C48 96 54 78 54 50C54 22 48 4 30 4Z',
    'M18 18L34 5L34 96',
    'M8 25C8 11 18 4 30 4C44 4 52 13 52 26C52 43 40 53 8 96L54 96',
    'M8 13C14 7 22 4 30 4C44 4 52 12 52 25C52 38 42 47 26 47C44 47 54 57 54 71C54 87 43 96 29 96C19 96 11 92 6 85',
    'M42 96L42 4L4 68L56 68',
    'M50 4L14 4L10 46C16 41 23 39 30 39C45 39 54 51 54 66C54 84 43 96 29 96C19 96 11 92 6 85',
    'M48 10C43 6 37 4 31 4C14 4 6 24 6 52C6 80 15 96 31 96C45 96 54 85 54 69C54 54 45 43 31 43C19 43 10 50 6 60',
    'M6 4L54 4L22 96',
    'M30 47C17 47 10 39 10 26C10 13 18 4 30 4C42 4 50 13 50 26C50 39 43 47 30 47C15 47 6 57 6 71C6 86 16 96 30 96C44 96 54 86 54 71C54 57 45 47 30 47Z',
    'M54 40C50 50 41 57 29 57C15 57 6 46 6 31C6 15 16 4 30 4C46 4 54 18 54 46C54 76 46 96 28 96C21 96 15 94 11 90',
  ];
  // ---------------------------------------------------------------- yedi bölmeli rakamlar (60 x 100 kutu)
  var SEG = (function () {
    var t = 9, g = 1.6, h = t / 2;
    function hz(y) { var x0 = h + g, x1 = 60 - h - g; return [[x0, y], [x0 + h, y - h], [x1 - h, y - h], [x1, y], [x1 - h, y + h], [x0 + h, y + h]]; }
    function vt(x, y0, y1) { y0 += g; y1 -= g; return [[x, y0], [x + h, y0 + h], [x + h, y1 - h], [x, y1], [x - h, y1 - h], [x - h, y0 + h]]; }
    var s = { a: hz(h), g: hz(50), d: hz(100 - h), f: vt(h, h, 50), b: vt(60 - h, h, 50), e: vt(h, 50, 100 - h), c: vt(60 - h, 50, 100 - h) };
    Object.keys(s).forEach(function (k) { s[k] = s[k].map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' '); });
    return s;
  })();
  var SEG_ON = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgedc', 'abc', 'abcdefg', 'abfgcd'];
  function segSvg(cls) {
    return '<svg class="' + cls + '" viewBox="-4 -2 68 104">' + 'abcdefg'.split('').map(function (k) {
      return '<polygon data-s="' + k + '" points="' + SEG[k] + '"/>';
    }).join('') + '</svg>';
  }
  function segSet(svg, ch) {
    var on = ch === ' ' || ch == null ? '' : SEG_ON[+ch] || '';
    svg.querySelectorAll('polygon').forEach(function (p) { p.classList.toggle('on', on.indexOf(p.getAttribute('data-s')) >= 0); });
  }

  var CSS =
    '.sbc { display: flex; flex-direction: column; align-items: center; justify-content: center; color: #F5F4F1; }' +
    '.sbc-date { font: 500 19px "IBM Plex Mono", monospace; letter-spacing: .16em; text-transform: uppercase; color: #6A6A72; white-space: nowrap; }' +
    // klasik
    '.sbc-classic .c-t { font: 300 208px/1 "Space Grotesk", sans-serif; letter-spacing: -.02em; font-variant-numeric: tabular-nums; }' +
    '.sbc-classic .colon { display: inline-block; animation: sbcBlink 2s steps(1) infinite; color: #6A6A72; }' +
    '@keyframes sbcBlink { 0%, 49% { opacity: 1; } 50%, 100% { opacity: .25; } }' +
    '.sbc-classic .c-div { width: 46px; height: 1px; background: #3A3A40; margin: 22px 0 18px; }' +
    // analog
    '.sbc-analog svg { width: 430px; height: 430px; display: block; }' +
    '.sbc-analog .sec { transform-box: view-box; transform-origin: 200px 200px; animation: sbcSpin 60s linear infinite; }' +
    '@keyframes sbcSpin { to { transform: rotate(360deg); } }' +
    '.sbc-analog .sbc-date { margin-top: 26px; }' +
    // flip
    '.sbc-flip .fl-row { display: flex; align-items: center; gap: 14px; }' +
    '.sbc-flip .fl { position: relative; width: 150px; height: 220px; perspective: 700px; font: 600 186px/220px "Space Grotesk", sans-serif; color: #EDEDEF; text-align: center; }' +
    '.sbc-flip .fl-h { position: absolute; left: 0; right: 0; height: 110px; overflow: hidden; background: linear-gradient(180deg, #232328, #1b1b1f); }' +
    '.sbc-flip .fl-h b { position: absolute; left: 0; right: 0; height: 220px; font-weight: 600; }' +
    '.sbc-flip .u { top: 0; border-radius: 14px 14px 0 0; border-bottom: 1px solid #000; }' +
    '.sbc-flip .u b { top: 0; }' +
    '.sbc-flip .l { top: 110px; border-radius: 0 0 14px 14px; background: linear-gradient(180deg, #1a1a1e, #141417); border-top: 1px solid #2a2a30; }' +
    '.sbc-flip .l b { top: -110px; }' +
    '.sbc-flip .flap-u { transform-origin: 50% 100%; animation: sbcFlipU .28s ease-in forwards; z-index: 2; backface-visibility: hidden; }' +
    '.sbc-flip .flap-l { transform-origin: 50% 0; transform: rotateX(90deg); animation: sbcFlipL .28s ease-out .28s forwards; z-index: 2; backface-visibility: hidden; }' +
    '@keyframes sbcFlipU { to { transform: rotateX(-90deg); } }' +
    '@keyframes sbcFlipL { to { transform: rotateX(0deg); } }' +
    '.sbc-flip .fl-col { display: flex; flex-direction: column; gap: 34px; padding: 0 6px; }' +
    '.sbc-flip .fl-col i { width: 16px; height: 16px; border-radius: 50%; background: #3a3a40; }' +
    '.sbc-flip .fl-ap { font: 600 22px "Space Grotesk", sans-serif; color: #6A6A72; align-self: flex-end; margin-left: 6px; }' +
    '.sbc-flip .sbc-date { margin-top: 34px; }' +
    // ince
    '.sbc-thin .th-row { display: flex; align-items: center; gap: 22px; }' +
    '.sbc-thin svg.dg { width: 132px; height: 220px; overflow: visible; }' +
    '.sbc-thin svg.dg path { fill: none; stroke: #F5F4F1; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }' +
    '.sbc-thin .mm svg.dg path { stroke: rgba(var(--accent-rgb, 91,155,217), .9); }' +
    '.sbc-thin .th-grp { display: flex; gap: 18px; }' +
    '.sbc-thin .th-sep { width: 1px; height: 150px; background: rgba(255,255,255,.18); margin: 0 16px; }' +
    '.sbc-thin .th-ap { font: 500 20px "IBM Plex Mono", monospace; color: #6A6A72; align-self: flex-end; }' +
    '.sbc-thin .sbc-date { margin-top: 40px; letter-spacing: .4em; font-size: 16px; }' +
    // dikey kalın
    '.sbc-vertical { flex-direction: row; gap: 46px; }' +
    '.sbc-vertical .v-t { font: 700 250px/.8 "Space Grotesk", sans-serif; letter-spacing: -.05em; text-align: right; font-variant-numeric: tabular-nums; }' +
    '.sbc-vertical .v-t div + div { margin-top: 26px; color: rgb(var(--accent-rgb, 91,155,217)); }' +
    '.sbc-vertical .v-side { display: flex; gap: 18px; height: 430px; align-items: stretch; }' +
    '.sbc-vertical .v-bar { width: 4px; border-radius: 2px; background: rgb(var(--accent-rgb, 91,155,217)); }' +
    '.sbc-vertical .v-txt { writing-mode: vertical-rl; transform: rotate(180deg); display: flex; flex-direction: column; justify-content: space-between; white-space: nowrap; }' +
    '.sbc-vertical .v-day { font: 700 46px "Space Grotesk", sans-serif; text-transform: uppercase; letter-spacing: .04em; }' +
    '.sbc-vertical .v-dt { font: 500 18px "IBM Plex Mono", monospace; letter-spacing: .2em; text-transform: uppercase; color: #6A6A72; }' +
    // VFD
    '.sbc-vfd .vf-panel { position: relative; padding: 34px 48px 28px; border-radius: 22px; overflow: hidden;' +
    '  background: linear-gradient(180deg, #071816, #030a09); border: 1px solid rgba(94,247,230,.12);' +
    '  box-shadow: inset 0 0 40px rgba(0,0,0,.9), 0 0 60px rgba(94,247,230,.05); }' +
    '.sbc-vfd .vf-panel::after { content: ""; position: absolute; inset: 0; pointer-events: none;' +
    '  background: repeating-linear-gradient(0deg, rgba(0,0,0,.28) 0 1px, transparent 1px 3px), linear-gradient(170deg, rgba(255,255,255,.05), transparent 40%); }' +
    '.sbc-vfd .vf-tags { display: flex; gap: 18px; font: 600 15px "IBM Plex Mono", monospace; letter-spacing: .14em; margin-bottom: 14px; }' +
    '.sbc-vfd .vf-tags span { color: #0f3532; } .sbc-vfd .vf-tags span.on { color: #5EF7E6; text-shadow: 0 0 8px rgba(94,247,230,.7); }' +
    '.sbc-vfd .vf-row { display: flex; align-items: flex-end; gap: 16px; }' +
    '.sbc-vfd svg.sg { width: 120px; height: 200px; transform: skewX(-7deg); }' +
    '.sbc-vfd svg.sg.s { width: 48px; height: 80px; margin-left: 8px; }' +
    '.sbc-vfd polygon { fill: #0d2a28; } .sbc-vfd polygon.on { fill: #5EF7E6; filter: drop-shadow(0 0 5px rgba(94,247,230,.75)); }' +
    '.sbc-vfd .vf-col { display: flex; flex-direction: column; gap: 46px; padding: 0 4px 46px; }' +
    '.sbc-vfd .vf-col i { width: 15px; height: 15px; border-radius: 50%; background: #5EF7E6; box-shadow: 0 0 8px rgba(94,247,230,.8); transform: skewX(-7deg); }' +
    '.sbc-vfd .vf-date { margin-top: 18px; font: 500 22px "IBM Plex Mono", monospace; letter-spacing: .3em; text-transform: uppercase; color: #5EF7E6; opacity: .85; text-shadow: 0 0 8px rgba(94,247,230,.55); white-space: nowrap; }' +
    // nixie
    '.sbc-nixie .nx-row { display: flex; align-items: flex-end; gap: 18px; }' +
    '.sbc-nixie .nx-tube { position: relative; width: 136px; height: 250px; border-radius: 64px 64px 16px 16px;' +
    '  background: linear-gradient(90deg, rgba(255,255,255,.08), rgba(255,255,255,.015) 28%, rgba(255,255,255,.01) 64%, rgba(255,255,255,.07) 86%, rgba(255,255,255,.12));' +
    '  border: 1px solid rgba(255,255,255,.14); box-shadow: 0 30px 50px -20px rgba(255,120,40,.35); }' +
    '.sbc-nixie .nx-tube::before { content: ""; position: absolute; left: 16px; right: 16px; top: 22px; bottom: 30px; border-radius: 40px 40px 6px 6px; opacity: .35;' +
    '  background: radial-gradient(circle, rgba(255,255,255,.18) 1px, transparent 1.6px) 0 0 / 7px 7px; }' +
    '.sbc-nixie .nx-tube::after { content: ""; position: absolute; left: 50%; top: -9px; width: 14px; height: 12px; margin-left: -7px; border-radius: 6px 6px 2px 2px; background: rgba(255,255,255,.12); }' +
    '.sbc-nixie .nx-base { position: absolute; left: -4px; right: -4px; bottom: -14px; height: 22px; border-radius: 4px; background: linear-gradient(180deg, #2b2b2e, #111113); border-top: 1px solid #3a3a3e; }' +
    '.sbc-nixie svg { position: absolute; left: 30px; top: 46px; width: 76px; height: 150px; overflow: visible; }' +
    '.sbc-nixie svg path { fill: none; stroke-linecap: round; stroke-linejoin: round; }' +
    '.sbc-nixie svg .ghost { stroke: rgba(150,110,80,.16); stroke-width: 1.6; }' +
    '.sbc-nixie svg .lit { stroke: #FFC46B; stroke-width: 2.6; filter: drop-shadow(0 0 3px #FF7A1A) drop-shadow(0 0 10px rgba(255,110,20,.8)); }' +
    '.sbc-nixie .nx-dots { display: flex; flex-direction: column; gap: 50px; padding: 0 6px 80px; }' +
    '.sbc-nixie .nx-dots i { width: 12px; height: 12px; border-radius: 50%; background: #FFB347; box-shadow: 0 0 6px #FF7A1A, 0 0 16px rgba(255,110,20,.8); }' +
    '.sbc-nixie .sbc-date { margin-top: 44px; color: #B07A45; }' +
    // VU saat
    '.sbc-vu .vu-row { display: flex; gap: 30px; }' +
    '.sbc-vu .vu { position: relative; width: 440px; height: 290px; border-radius: 18px; padding: 14px; background: linear-gradient(180deg, #232326, #141416);' +
    '  box-shadow: 0 20px 50px rgba(0,0,0,.6), inset 0 1px 0 rgba(255,255,255,.06); }' +
    '.sbc-vu .vu svg { width: 100%; height: 100%; display: block; border-radius: 8px; }' +
    '.sbc-vu .ndl { transform-box: view-box; transform-origin: 206px 330px; transition: transform .9s cubic-bezier(.3,1.45,.5,1); }' +
    '.sbc-vu .vu-dig { margin-top: 26px; font: 500 30px "IBM Plex Mono", monospace; letter-spacing: .12em; color: #CFC3A3; }' +
    '.sbc-vu .sbc-date { margin-top: 8px; }' +
    // kelime saati
    '.sbc-word .wd { position: relative; padding: 26px 34px; }' +
    '.sbc-word .wd-row { display: flex; }' +
    '.sbc-word .wd-row span { width: 42px; height: 40px; display: grid; place-items: center; font: 500 25px "IBM Plex Mono", monospace; color: rgba(255,255,255,.1); transition: color .8s ease, text-shadow .8s ease; }' +
    '.sbc-word .wd-row span.on { color: #fff; text-shadow: 0 0 12px rgba(var(--accent-rgb, 91,155,217), .9), 0 0 2px #fff; }' +
    '.sbc-word .wd-dot { position: absolute; width: 9px; height: 9px; border-radius: 50%; background: rgba(255,255,255,.1); transition: background .6s; }' +
    '.sbc-word .wd-dot.on { background: #fff; box-shadow: 0 0 8px rgba(var(--accent-rgb, 91,155,217), .9); }' +
    '.sbc-word .sbc-date { margin-top: 10px; }';

  var cssDone = false;
  function ensureCss() {
    if (cssDone) return;
    cssDone = true;
    var st = document.createElement('style');
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  // ================================================================ stiller
  var S = {};

  S.classic = { name: 'Klasik', build: function (root, o) {
    root.innerHTML = '<div class="c-t"></div><div class="c-div"></div><div class="sbc-date"></div>';
    var t = root.querySelector('.c-t'), d = root.querySelector('.sbc-date');
    t.style.fontSize = o.size + 'px';
    d.style.fontSize = Math.max(15, Math.round(o.size * 0.095)) + 'px';
    if (!o.showTime) { t.style.display = 'none'; root.querySelector('.c-div').style.display = 'none'; }
    var last = '';
    return function (now, p) {
      var k = p.hh + p.mm + (p.ampm || '');
      if (k !== last) { last = k; t.innerHTML = p.hh + '<span class="colon">:</span>' + p.mm + (p.ampm ? '<span style="font-size:.35em;margin-left:.25em">' + p.ampm + '</span>' : ''); }
      d.textContent = dateTxt(now);
    };
  }, scale: false };

  S.analog = { name: 'Analog', build: function (root) {
    var ticks = '';
    for (var i = 0; i < 60; i++) {
      var big = i % 5 === 0, a = i * 6 * Math.PI / 180, r0 = big ? 150 : 163, r1 = 173;
      ticks += '<line x1="' + (200 + r0 * Math.sin(a)).toFixed(1) + '" y1="' + (200 - r0 * Math.cos(a)).toFixed(1) + '" x2="' + (200 + r1 * Math.sin(a)).toFixed(1) +
        '" y2="' + (200 - r1 * Math.cos(a)).toFixed(1) + '" stroke="rgba(255,255,255,' + (big ? (i % 15 === 0 ? '.95' : '.7') : '.25') + ')" stroke-width="' + (big ? (i % 15 === 0 ? 6 : 4) : 2) + '" stroke-linecap="round"/>';
    }
    root.innerHTML = '<svg viewBox="0 0 400 400">' +
      '<defs><radialGradient id="sbcFace" cx="50%" cy="40%" r="60%"><stop offset="0" stop-color="#1c1d21"/><stop offset="1" stop-color="#08080a"/></radialGradient></defs>' +
      '<circle cx="200" cy="200" r="194" fill="url(#sbcFace)" stroke="rgba(255,255,255,.09)" stroke-width="2"/>' + ticks +
      '<text x="200" y="128" text-anchor="middle" font-family="Space Grotesk" font-weight="600" font-size="15" letter-spacing="3" fill="rgba(255,255,255,.35)">STM.audio</text>' +
      '<rect x="268" y="186" width="44" height="28" rx="4" fill="#0c0c0e" stroke="rgba(255,255,255,.15)"/>' +
      '<text class="an-day" x="290" y="206" text-anchor="middle" font-family="IBM Plex Mono" font-weight="500" font-size="17" fill="#e8e8ea"></text>' +
      '<g class="hr"><path d="M194 210 L195.5 98 Q200 90 204.5 98 L206 210 Z" fill="#f2f2f4"/></g>' +
      '<g class="mn"><path d="M196.5 214 L197.5 52 Q200 46 202.5 52 L203.5 214 Z" fill="#f2f2f4"/></g>' +
      '<g class="sec"><line x1="200" y1="236" x2="200" y2="38" stroke="rgb(var(--accent-rgb, 91,155,217))" stroke-width="2.4" stroke-linecap="round"/>' +
      '<circle cx="200" cy="200" r="9" fill="rgb(var(--accent-rgb, 91,155,217))"/></g>' +
      '<circle cx="200" cy="200" r="3.5" fill="#0a0a0c"/></svg><div class="sbc-date"></div>';
    var hr = root.querySelector('.hr'), mn = root.querySelector('.mn'), sec = root.querySelector('.sec'), day = root.querySelector('.an-day'), d = root.querySelector('.sbc-date');
    var synced = -1;
    return function (now, p) {
      var m = +p.mm, s = +p.ss;
      hr.setAttribute('transform', 'rotate(' + ((h12(p) + m / 60) * 30).toFixed(2) + ' 200 200)');
      mn.setAttribute('transform', 'rotate(' + ((m + s / 60) * 6).toFixed(2) + ' 200 200)');
      if (synced !== m) { synced = m; sec.style.animationDelay = -(s + now.getMilliseconds() / 1000) + 's'; }   // akıcı saniye ibresi: CSS döndürür
      day.textContent = now.getDate();
      d.textContent = dateTxt(now);
    };
  } };

  S.flip = { name: 'Flip', build: function (root) {
    function card() { return '<div class="fl"><div class="fl-h u"><b></b></div><div class="fl-h l"><b></b></div></div>'; }
    root.innerHTML = '<div class="fl-row">' + card() + card() + '<div class="fl-col"><i></i><i></i></div>' + card() + card() + '<div class="fl-ap"></div></div><div class="sbc-date"></div>';
    var cards = Array.prototype.slice.call(root.querySelectorAll('.fl')), d = root.querySelector('.sbc-date'), ap = root.querySelector('.fl-ap');
    var cur = ['', '', '', ''];
    function setCard(c, v, animate) {
      var u = c.querySelector('.u b'), l = c.querySelector('.l b');
      if (!animate) { u.textContent = v; l.textContent = v; return; }
      var old = u.textContent;
      u.textContent = v;                                     // arkadaki üst yarı yeni rakam; alt yarı kapak inene kadar eski
      var fu = el('div', 'fl-h u flap-u', '<b>' + old + '</b>'), fl = el('div', 'fl-h l flap-l', '<b>' + v + '</b>');
      c.appendChild(fu); c.appendChild(fl);
      setTimeout(function () { l.textContent = v; fu.remove(); fl.remove(); }, 600);
    }
    return function (now, p) {
      var hh = p.hh.length < 2 ? ' ' + p.hh : p.hh, v = [hh[0], hh[1], p.mm[0], p.mm[1]];
      v.forEach(function (x, i) { if (x !== cur[i]) { setCard(cards[i], x === ' ' ? '' : x, cur[i] !== ''); cur[i] = x; } });
      ap.textContent = p.ampm || '';
      d.textContent = dateTxt(now);
    };
  } };

  S.thin = { name: 'İnce', build: function (root) {
    function dg() { return '<svg class="dg" viewBox="0 0 60 100"><path/></svg>'; }
    root.innerHTML = '<div class="th-row"><div class="th-grp hh">' + dg() + dg() + '</div><div class="th-sep"></div><div class="th-grp mm">' + dg() + dg() + '</div><div class="th-ap"></div></div><div class="sbc-date"></div>';
    var ps = root.querySelectorAll('path'), d = root.querySelector('.sbc-date'), ap = root.querySelector('.th-ap'), last = '';
    return function (now, p) {
      var hh = pad(p.hh), k = hh + p.mm;
      if (k !== last) {
        last = k;
        k.split('').forEach(function (c, i) { ps[i].setAttribute('d', STROKE[+c]); });
        ps[0].parentNode.style.visibility = p.ampm && hh[0] === '0' ? 'hidden' : '';     // 12 saatte baştaki 0 gösterilmez
      }
      ap.textContent = p.ampm || '';
      d.textContent = dateTxt(now);
    };
  } };

  S.vertical = { name: 'Dikey', build: function (root) {
    root.innerHTML = '<div class="v-t"><div class="v-h"></div><div class="v-m"></div></div>' +
      '<div class="v-side"><div class="v-bar"></div><div class="v-txt"><div class="v-day"></div><div class="v-dt"></div></div></div>';
    var h = root.querySelector('.v-h'), m = root.querySelector('.v-m'), day = root.querySelector('.v-day'), dt = root.querySelector('.v-dt');
    return function (now, p) {
      h.textContent = p.hh; m.textContent = p.mm;
      var full = dateTxt(now), i = full.indexOf(',');
      day.textContent = i > 0 ? full.slice(0, i) : full;
      dt.textContent = (i > 0 ? full.slice(i + 1).trim() : '') + (p.ampm ? '  ·  ' + p.ampm : '');
    };
  } };

  S.vfd = { name: 'VFD Ekran', build: function (root) {
    root.innerHTML = '<div class="vf-panel"><div class="vf-tags"><span class="t24">24H</span><span class="tam">AM</span><span class="tpm">PM</span><span class="on">CLOCK</span></div>' +
      '<div class="vf-row">' + segSvg('sg') + segSvg('sg') + '<div class="vf-col"><i></i><i></i></div>' + segSvg('sg') + segSvg('sg') + segSvg('sg s') + segSvg('sg s') + '</div>' +
      '<div class="vf-date"></div></div>';
    var sg = root.querySelectorAll('svg.sg'), d = root.querySelector('.vf-date');
    var t24 = root.querySelector('.t24'), tam = root.querySelector('.tam'), tpm = root.querySelector('.tpm');
    return function (now, p) {
      var hh = p.hh.length < 2 ? ' ' + p.hh : p.hh, v = (hh + p.mm + p.ss).split('');
      v.forEach(function (c, i) { segSet(sg[i], c); });
      t24.classList.toggle('on', !p.ampm);
      tam.classList.toggle('on', !!p.ampm && /^(AM|ÖÖ)$/.test(p.ampm));
      tpm.classList.toggle('on', !!p.ampm && /^(PM|ÖS)$/.test(p.ampm));
      d.textContent = dateTxt(now);
    };
  } };

  S.nixie = { name: 'Nixie Tüp', build: function (root) {
    var ghosts = STROKE.map(function (x) { return '<path class="ghost" d="' + x + '"/>'; }).join('');
    function tube() { return '<div class="nx-tube"><svg viewBox="0 0 60 100">' + ghosts + '<path class="lit"/></svg><div class="nx-base"></div></div>'; }
    root.innerHTML = '<div class="nx-row">' + tube() + tube() + '<div class="nx-dots"><i></i><i></i></div>' + tube() + tube() + '</div><div class="sbc-date"></div>';
    var lit = root.querySelectorAll('path.lit'), d = root.querySelector('.sbc-date'), last = '';
    return function (now, p) {
      var k = pad(p.hh) + p.mm;
      if (k !== last) { last = k; k.split('').forEach(function (c, i) { lit[i].setAttribute('d', STROKE[+c]); }); }
      d.textContent = dateTxt(now) + (p.ampm ? '  ·  ' + p.ampm : '');
    };
  } };

  var VU_A = 43;
  S.vu = { name: 'İbreli VU', build: function (root) {
    // pivot (206, 330) yüzün altında; yay -VU_A°..+VU_A°, yarıçap 226
    function meter(label, max, major, minor, redFrom) {
      var cx = 206, cy = 330, R = 226, A = VU_A, s = '';
      function pt(r, deg) { var a = deg * Math.PI / 180; return [(cx + r * Math.sin(a)).toFixed(1), (cy - r * Math.cos(a)).toFixed(1)]; }
      function ang(v) { return -A + v / max * 2 * A; }
      var a0 = pt(R, ang(redFrom)), a1 = pt(R, A);
      s += '<path d="M' + pt(R, -A).join(' ') + ' A' + R + ' ' + R + ' 0 0 1 ' + a1.join(' ') + '" fill="none" stroke="#2a2418" stroke-width="2"/>';
      s += '<path d="M' + a0.join(' ') + ' A' + R + ' ' + R + ' 0 0 1 ' + a1.join(' ') + '" fill="none" stroke="#B3261E" stroke-width="9"/>';
      for (var v = 0; v <= max; v += minor) {
        var big = v % major === 0, p0 = pt(R, ang(v)), p1 = pt(R + (big ? 16 : 9), ang(v));
        s += '<line x1="' + p0[0] + '" y1="' + p0[1] + '" x2="' + p1[0] + '" y2="' + p1[1] + '" stroke="' + (v >= redFrom ? '#B3261E' : '#2a2418') + '" stroke-width="' + (big ? 2.6 : 1.4) + '"/>';
        if (big) { var t = pt(R + 30, ang(v)); s += '<text x="' + t[0] + '" y="' + (+t[1] + 6) + '" text-anchor="middle" font-family="IBM Plex Sans" font-weight="600" font-size="19" fill="' + (v >= redFrom ? '#B3261E' : '#2a2418') + '">' + v + '</text>'; }
      }
      return '<div class="vu"><svg viewBox="0 0 412 262">' +
        '<defs><radialGradient id="sbcVu' + max + '" cx="50%" cy="85%" r="90%"><stop offset="0" stop-color="#F2E2B6"/><stop offset=".7" stop-color="#D9C38F"/><stop offset="1" stop-color="#A88F5C"/></radialGradient></defs>' +
        '<rect width="412" height="262" fill="url(#sbcVu' + max + ')"/>' + s +
        '<text x="206" y="178" text-anchor="middle" font-family="IBM Plex Sans" font-weight="600" font-size="22" letter-spacing="5" fill="#2a2418">' + label + '</text>' +
        '<g class="ndl"><line x1="206" y1="330" x2="206" y2="84" stroke="#141210" stroke-width="2.6" stroke-linecap="round"/></g>' +
        '<rect y="214" width="412" height="48" fill="#1a1a1c"/><circle cx="206" cy="238" r="5" fill="#333"/>' +
        '<text x="22" y="244" font-family="IBM Plex Mono" font-size="13" letter-spacing="2" fill="#6a6a72">STM.audio</text></svg></div>';
    }
    root.innerHTML = '<div class="vu-row">' + meter(tr('SAAT'), 12, 3, 1, 10) + meter(tr('DAKİKA'), 60, 15, 5, 50) + '</div><div class="vu-dig"></div><div class="sbc-date"></div>';
    var n = root.querySelectorAll('.ndl'), dig = root.querySelector('.vu-dig'), d = root.querySelector('.sbc-date');
    return function (now, p) {
      var h = h12(p) + +p.mm / 60, m = +p.mm + +p.ss / 60;
      n[0].style.transform = 'rotate(' + (-VU_A + h / 12 * 2 * VU_A).toFixed(2) + 'deg)';
      n[1].style.transform = 'rotate(' + (-VU_A + m / 60 * 2 * VU_A).toFixed(2) + 'deg)';
      dig.textContent = p.hh + ':' + p.mm + (p.ampm ? ' ' + p.ampm : '');
      d.textContent = dateTxt(now);
    };
  } };

  // kelime saati: Türkçe cümle, 5 dakikalık adımlar; köşedeki noktalar aradaki dakikalar (0-4)
  var HN = ['ON İKİ', 'BİR', 'İKİ', 'ÜÇ', 'DÖRT', 'BEŞ', 'ALTI', 'YEDİ', 'SEKİZ', 'DOKUZ', 'ON', 'ON BİR'];
  var HA = ['ON İKİYİ', 'BİRİ', 'İKİYİ', 'ÜÇÜ', 'DÖRDÜ', 'BEŞİ', 'ALTIYI', 'YEDİYİ', 'SEKİZİ', 'DOKUZU', 'ONU', 'ON BİRİ'];
  var HD = ['ON İKİYE', 'BİRE', 'İKİYE', 'ÜÇE', 'DÖRDE', 'BEŞE', 'ALTIYA', 'YEDİYE', 'SEKİZE', 'DOKUZA', 'ONA', 'ON BİRE'];
  var W = 20, FILL = 'AEIKLMNORSTUYZÇ';
  var WORD = (function () {                                  // sabit harf ızgarası: tokenler sırayla yerleştirilir
    var tokens = ['SAAT'].concat(HN.map(function (x, i) { return 'n' + i; }), HA.map(function (x, i) { return 'a' + i; }), HD.map(function (x, i) { return 'd' + i; }),
      ['YİRMİ', 'BEŞm', 'ONm', 'ÇEYREK', 'BUÇUK', 'GEÇİYOR', 'VAR']);
    function text(t) { return t[0] === 'n' && /^n\d/.test(t) ? HN[+t.slice(1)] : t[0] === 'a' && /^a\d/.test(t) ? HA[+t.slice(1)] : t[0] === 'd' && /^d\d/.test(t) ? HD[+t.slice(1)] : t.replace(/m$/, ''); }
    var rows = [], row = [], seed = 7;
    function rnd() { seed = (seed * 9301 + 49297) % 233280; return FILL[Math.floor(seed / 233280 * FILL.length)]; }
    function flush() { while (row.length < W) row.push({ c: rnd() }); rows.push(row); row = []; }
    tokens.forEach(function (t) {
      var s = text(t);
      if (row.length && row.length + 1 + s.length > W) flush();
      if (row.length) row.push({ c: rnd() });
      s.split('').forEach(function (ch) { row.push(ch === ' ' ? { c: rnd(), tok: t, gap: true } : { c: ch, tok: t }); });
    });
    if (row.length) flush();
    return rows;
  })();
  function wordTokens(p) {
    var h = h12(p), m = +p.mm, m5 = Math.floor(m / 5) * 5, nx = (h + 1) % 12;
    if (m5 === 0) return ['SAAT', 'n' + h];
    if (m5 === 30) return ['n' + h, 'BUÇUK'];
    var w = { 5: ['BEŞm'], 10: ['ONm'], 15: ['ÇEYREK'], 20: ['YİRMİ'], 25: ['YİRMİ', 'BEŞm'] };
    if (m5 < 30) return ['a' + h].concat(w[m5], ['GEÇİYOR']);
    return ['d' + nx].concat(w[60 - m5], ['VAR']);
  }
  S.word = { name: 'Kelime Saati', build: function (root) {
    root.innerHTML = '<div class="wd">' + WORD.map(function (r) {
      return '<div class="wd-row">' + r.map(function (c) { return '<span' + (c.tok && !c.gap ? ' data-t="' + c.tok + '"' : '') + '>' + c.c + '</span>'; }).join('') + '</div>';
    }).join('') + '<i class="wd-dot" style="left:8px;top:8px"></i><i class="wd-dot" style="right:8px;top:8px"></i><i class="wd-dot" style="right:8px;bottom:8px"></i><i class="wd-dot" style="left:8px;bottom:8px"></i></div><div class="sbc-date"></div>';
    var spans = root.querySelectorAll('span[data-t]'), dots = root.querySelectorAll('.wd-dot'), d = root.querySelector('.sbc-date'), last = '';
    return function (now, p) {
      var k = p.hh + p.mm;
      if (k !== last) {
        last = k;
        var on = wordTokens(p);
        spans.forEach(function (s) { s.classList.toggle('on', on.indexOf(s.getAttribute('data-t')) >= 0); });
        dots.forEach(function (x, i) { x.classList.toggle('on', i < +p.mm % 5); });
      }
      d.textContent = dateTxt(now);
    };
  } };

  var ORDER = ['classic', 'analog', 'flip', 'thin', 'vertical', 'vfd', 'nixie', 'vu', 'word'];

  function mount(host, id, o) {
    ensureCss();
    o = Object.assign({ size: 208, showTime: true, showDate: true }, o || {});
    var def = S[id] || S.classic;
    host.innerHTML = '';
    var root = el('div', 'sbc sbc-' + (S[id] ? id : 'classic'));
    host.appendChild(root);
    var upd = def.build(root, o);
    if (def.scale !== false) root.style.zoom = Math.max(0.5, Math.min(1.35, (+o.size || 208) / 208)).toFixed(3);
    var dateEl = root.querySelector('.sbc-date, .vf-date, .v-txt');
    if (dateEl && !o.showDate) dateEl.style.display = 'none';
    function update(now) { now = now || new Date(); upd(now, parts(now)); }
    update();
    return { update: update, destroy: function () { host.innerHTML = ''; } };
  }

  window.StandbyClocks = { mount: mount, ORDER: ORDER, name: function (id) { return tr((S[id] || S.classic).name); } };
})();
