// ---------------------------------------------------------------- Müzik Çalar: dalgalı ilerleme çubuğu
// Çalınmış kısmın üstünde müziğe göre kabaran yumuşak dalgalar (bas / alt orta / orta / tiz: backend/levels.py,
// Live 'levels'); renkler çalan şarkının kapağından alınır (kapak yoksa ya da renksizse tema rengi). Duraklatınca dalgalar
// yavaşça yatışır. Çubuğun ucunda kapak renginde yuvarlak tutamak. Seviyeler yalnız sayfa açıkken ve çalarken istenir.
(function () {
  var view = document.getElementById('view-music');
  var track = view && view.querySelector('#progressTrack');
  if (!track) return;
  var fill = track.querySelector('#progressFill');
  var css = document.createElement('style');
  css.textContent =
    '#view-music #progressTrack .fill { background: rgb(var(--wv0, 247,246,243)); box-shadow: 0 0 12px rgba(var(--wv0, 247,246,243),.5); }' +
    '#view-music .wv-cv { position: absolute; left: 0; bottom: 4px; width: 100%; height: 46px; pointer-events: none; }' +
    '#view-music .wv-knob { position: absolute; top: 50%; left: 0; width: 30px; height: 30px; margin: -15px 0 0 -15px; border-radius: 50%; pointer-events: none;' +
    '  background: rgb(var(--wv0, 247,246,243)); border: 4px solid #fff; box-shadow: 0 2px 12px rgba(0,0,0,.45); transition: left .2s linear, opacity .3s ease; }' +
    '#view-music .no-song .wv-knob { opacity: 0; }';
  document.head.appendChild(css);
  var cv = document.createElement('canvas'); cv.className = 'wv-cv';
  var knob = document.createElement('div'); knob.className = 'wv-knob';
  track.appendChild(cv); track.appendChild(knob);
  var g = cv.getContext('2d');

  // ---- renkler: kapaktan 3 canlı ton (r,g,b dizileri)
  var cols = null, coverFor;
  function accent() {
    var v = getComputedStyle(document.documentElement).getPropertyValue('--accent-rgb').trim() || '242,166,90';
    return v.split(',').map(Number);
  }
  function lift(c, min) {                                   // çok koyu tonu aç: zeminde görünsün
    var l = .299 * c[0] + .587 * c[1] + .114 * c[2];
    if (l >= min) return c;
    var k = Math.min(1, (min - l) / (255 - l));
    return c.map(function (x) { return Math.round(x + (255 - x) * k); });
  }
  function pick(img) {
    var c = document.createElement('canvas'); c.width = c.height = 36;
    var x = c.getContext('2d'); x.drawImage(img, 0, 0, 36, 36);
    var d = x.getImageData(0, 0, 36, 36).data, B = {};
    for (var i = 0; i < d.length; i += 4) {
      var r = d[i], gg = d[i + 1], b = d[i + 2], mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
      var s = mx ? (mx - mn) / mx : 0, v = mx / 255;
      if (s < .22 || v < .2) continue;
      var h = 0, dd = mx - mn;
      if (dd) h = mx === r ? ((gg - b) / dd + 6) % 6 : mx === gg ? (b - r) / dd + 2 : (r - gg) / dd + 4;
      var k = Math.floor(h * 2), w = s * v;                 // 12 renk kovası, canlı ve parlak pikseller ağır basar
      var o = B[k] || (B[k] = { w: 0, r: 0, g: 0, b: 0 });
      o.w += w; o.r += r * w; o.g += gg * w; o.b += b * w;
    }
    var list = Object.keys(B).map(function (k) { var o = B[k]; return { w: o.w, c: [o.r / o.w, o.g / o.w, o.b / o.w].map(Math.round) }; })
      .sort(function (a, b) { return b.w - a.w; });
    if (!list.length || list[0].w < 4) return null;          // renksiz (siyah-beyaz) kapak
    var out = list.slice(0, 3).map(function (o) { return lift(o.c, 95); });
    while (out.length < 3) out.push(lift(out[0].map(function (v) { return Math.round(v * .7 + 255 * .3); }), 95));
    return out;
  }
  function setCols(c) {
    cols = c || [accent(), lift(accent().map(function (v) { return Math.round(v * .6 + 255 * .4); }), 120), [210, 212, 220]];
    track.style.setProperty('--wv0', cols[0].join(','));
  }
  function loadCover(file) {
    if (coverFor === file) return;
    coverFor = file;
    if (!file) return setCols(null);
    var img = new Image();
    img.onload = function () { if (coverFor === file) { var c = null; try { c = pick(img); } catch (e) {} setCols(c); } };
    img.onerror = function () { if (coverFor === file) setCols(null); };
    img.src = '/api/music/cover?file=' + encodeURIComponent(file);
  }
  setCols(null);
  document.addEventListener('accentchange', function () { if (!coverFor) setCols(null); else { var f = coverFor; coverFor = undefined; loadCover(f); } });

  // ---- müzik seviyeleri: 4 bant grubu, yumuşatılmış
  var playing = false, lv = [0, 0, 0, 0], tgt = [0, 0, 0, 0], lastLv = 0, ping = 0;
  var GROUPS = [[0, 10], [10, 24], [24, 40], [40, 64]];
  Live.on('levels', function (s) {
    var b = s && s.bands; if (!b || !b.length) return;
    for (var i = 0; i < 4; i++) {
      var a = GROUPS[i][0], z = Math.min(GROUPS[i][1], b.length), m = 0;
      for (var j = a; j < z; j++) m += b[j];
      tgt[i] = z > a ? Math.min(1, m / (z - a) * 1.6) : 0;
    }
    lastLv = Date.now();
  });
  Live.on('music', function (s) {
    playing = !!(s && s.active && s.state === 'play');
    loadCover(s && s.song ? s.song.file : null);
    wake();
  });

  // ---- çizim: her katman 3 yumuşak tepe; tepeler yavaşça kayar, yükseklikleri bantları izler
  var LAYERS = [
    { band: 0, a: .92, ci: 0, bumps: [[.18, 70], [.55, 95], [.86, 60]], sp: .23 },
    { band: 1, a: .55, ci: 1, bumps: [[.32, 60], [.68, 80], [.95, 50]], sp: .31 },
    { band: 2, a: .5, ci: 2, bumps: [[.1, 45], [.45, 65], [.75, 55]], sp: .41 },
    { band: 3, a: .35, ci: 3, bumps: [[.25, 40], [.6, 45], [.9, 38]], sp: .53 },
  ];
  var raf = null, lastT = 0, energy = 0;
  function frame(now) {
    raf = null;
    var on = view.classList.contains('active');
    if (!on) return;
    if (now - lastT < 33) { raf = requestAnimationFrame(frame); return; }       // ~30 kare/sn yeter
    lastT = now;
    var W = track.clientWidth, H = 46;
    if (cv.width !== W) { cv.width = W; cv.height = H; }
    var pct = parseFloat(fill.style.width) || 0, px = W * pct / 100;
    knob.style.left = pct + '%';
    var fresh = playing && Date.now() - lastLv < 1500, t = now / 1000;
    for (var i = 0; i < 4; i++) {
      var want = playing ? (fresh ? tgt[i] : .35 + .25 * Math.sin(t * (.7 + i * .3) + i)) : 0;
      lv[i] += (want - lv[i]) * (want > lv[i] ? .35 : .08);                       // hızlı kabar, yavaş in
    }
    energy = lv[0] + lv[1] + lv[2] + lv[3];
    if (playing && Date.now() - ping > 3000) { ping = Date.now(); fetch('/api/viz', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"on":true}' }).catch(function () {}); }
    g.clearRect(0, 0, W, H);
    if (px > 8 && energy > .004) {
      g.save(); g.beginPath(); g.rect(0, 0, px, H); g.clip();
      LAYERS.forEach(function (L, li) {
        var c = li === 3 ? [235, 236, 242] : cols[L.ci] || cols[0], amp = H * .6 * Math.min(1, .15 + lv[L.band] * .9);
        g.beginPath(); g.moveTo(0, H);
        for (var x = 0; x <= px; x += 3) {
          var y = 0;
          L.bumps.forEach(function (bp, k) {
            var cx = px * (bp[0] + .05 * Math.sin(t * L.sp + k * 2.1)), sg = Math.min(bp[1], px * .09 + 10) * (.8 + .3 * Math.sin(t * .4 + k));
            var hh = amp * (.55 + .45 * Math.sin(t * (L.sp * 2.3) + k * 1.7 + li));
            y += hh * Math.exp(-(x - cx) * (x - cx) / (2 * sg * sg));
          });
          var win = Math.min(1, x / 40) * Math.min(1, (px - x) / 28);               // uçlarda yere insin
          var top = H - 3; g.lineTo(x, H - top * Math.tanh(y * Math.max(0, win) / top));   // yumuşak tavan: düzleşmez
        }
        g.lineTo(px, H); g.closePath();
        g.fillStyle = 'rgba(' + c.join(',') + ',' + L.a + ')';
        g.fill();
      });
      g.restore();
    }
    if (playing || energy > .004) raf = requestAnimationFrame(frame);
  }
  function wake() { if (!raf && view.classList.contains('active')) raf = requestAnimationFrame(frame); }
  new MutationObserver(wake).observe(view, { attributes: true, attributeFilter: ['class'] });
  setInterval(function () { if (!raf && view.classList.contains('active')) { knob.style.left = (parseFloat(fill.style.width) || 0) + '%'; } }, 500);
  window.MusicWave = { test: function (p) { playing = p; wake(); } };      // geliştirme: sessiz deneme
  wake();
})();
