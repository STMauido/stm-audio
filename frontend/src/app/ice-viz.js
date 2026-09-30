/* Buz Kristali görselleştiricisi (kaynak: ~/reference/buz-kristali.html): 8 mod, canvas üzerinde.
   Spektrum göstergesinin temalarından biri olarak açılır (app/viz.js, tema adı "ice-<mod>").
   Ses tarayıcıdan değil arka uçtan gelir (Live 'levels', backend/levels.py): 64 bant (0..1, 40 Hz – 16 kHz, log) ve
   128 noktalık dalga biçimi. Çizim kodu tarayıcının AnalyserNode verisini (512 kutu, 0..255) beklediği için bantlar
   o biçime çevrilir: kutu i ≈ i × 43 Hz.
   Ayarlar (settings "spectrum"): ice_palette (ice | aurora | amethyst | lava | rainbow), ice_sens (hassasiyet),
   ice_auto (20 sn'de bir sonraki moda geç).
   IceViz.create(canvas, {mode, palette, sens, auto, onMode}) -> {feed(levels), setOptions(o), setMode(id), destroy()} */
(function () {
  var MODES = [
    { id: 'kristal', name: 'Kristal' }, { id: 'duman', name: 'Duman' }, { id: 'halka', name: 'Dalga Halkaları' },
    { id: 'sarkit', name: 'Sarkıtlar' }, { id: 'tunel', name: 'Kar Tüneli' }, { id: 'yildirim', name: 'Yıldırım' },
    { id: 'aurora', name: 'Aurora' }, { id: 'kure', name: 'Küre' },
  ];
  var PALETTES = { ice: 0, aurora: -65, amethyst: 70, lava: -190, rainbow: 'rainbow' };
  var BINS = 512, WAVE = 1024, BIN_HZ = 44100 / 1024, F_LO = 40, F_HI = 16000, N_BANDS = 64;
  var FRAME_MS = 1000 / 40;           // en fazla 40 kare/sn (seviyeler de 40/sn gelir)
  var FRAME_MAX = 1000 / 24;          // çizim ağırsa kare hızı buna kadar düşer (Pi boğulmasın)
  var TAU = Math.PI * 2;
  function rnd(a, b) { return a + Math.random() * (b - a); }

  // bant (log ölçek) -> AnalyserNode kutusu eşlemesi: her kutu için iki komşu bant ve ağırlık
  var BIN_MAP = [];
  (function () {
    var span = Math.log(F_HI / F_LO);
    for (var i = 0; i < BINS; i++) {
      var hz = Math.max(F_LO, i * BIN_HZ);
      var pos = Math.min(N_BANDS - 1, Math.max(0, Math.log(hz / F_LO) / span * N_BANDS - 0.5));
      var a = Math.floor(pos);
      BIN_MAP.push([a, Math.min(N_BANDS - 1, a + 1), pos - a, i * BIN_HZ > F_HI ? Math.max(0, 1 - (i * BIN_HZ - F_HI) / 4000) : 1]);
    }
  })();

  function create(cv, opts) {
    opts = opts || {};
    var ctx = cv.getContext('2d');
    var buf = document.createElement('canvas'), bctx = buf.getContext('2d');
    var W = cv.width = buf.width = 1280, H = cv.height = buf.height = 720;
    var palShift = 0, rainbow = false, rainbowT = 0, k = 1.2, cur = 0, alive = true, raf = null, last = 0;
    var cost = 0, interval = FRAME_MS;   // çizim süresi (üstel ortalama) ve buna göre kareler arası süre
    var autoOn = false, autoT = null;
    var f = new Uint8Array(BINS), w = new Uint8Array(WAVE), active = false, lastFeed = 0;
    ctx.fillStyle = '#02060f'; ctx.fillRect(0, 0, W, H);

    function hue(h) { return ((h + palShift + (rainbow ? rainbowT : 0)) % 360 + 360) % 360; }
    function fade(a) {
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = 'rgba(2,6,15,' + a + ')';
      ctx.fillRect(0, 0, W, H);
    }
    // önceki kareyi büyütüp döndürerek tekrar çizer: MilkDrop tarzı akış izi
    function feedback(scale, rot, alpha, dx, dy) {
      dx = dx || 0; dy = dy || 0;
      bctx.globalCompositeOperation = 'copy'; bctx.drawImage(cv, 0, 0);
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#02060f'; ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = alpha;
      ctx.translate(W / 2 + dx, H / 2 + dy);
      ctx.rotate(rot); ctx.scale(scale, scale);
      ctx.drawImage(buf, -W / 2, -H / 2);
      ctx.restore();
    }
    function blob(x, y, r, h, l, a) {
      var g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'hsla(' + hue(h) + ',95%,' + l + '%,' + a + ')');
      g.addColorStop(1, 'hsla(' + hue(h) + ',95%,' + l + '%,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    }

    // ---------- Mod 1: Kristal ----------
    var SH = 110;
    var shards = Array.from({ length: SH }, function (_, i) {
      return { a: (i / SH) * TAU + rnd(-0.04, 0.04), bin: 2 + Math.floor(Math.pow(Math.random(), 1.6) * 180),
        len: rnd(0.35, 1), w: rnd(0.02, 0.07), r0: rnd(0.02, 0.12), light: rnd(55, 88), v: 0 };
    });
    var inner = Array.from({ length: 36 }, function (_, i) { return { a: (i / 36) * TAU, bin: 1 + i % 8, len: rnd(0.4, 1), w: rnd(0.06, 0.14), v: 0 }; });
    var sparks = [];
    function shard(cx, cy, ang, r0, r1, wd, alpha, light) {
      var x0 = cx + Math.cos(ang) * r0, y0 = cy + Math.sin(ang) * r0;
      var xt = cx + Math.cos(ang) * r1, yt = cy + Math.sin(ang) * r1;
      var px = Math.cos(ang + Math.PI / 2) * wd, py = Math.sin(ang + Math.PI / 2) * wd;
      var mx = cx + Math.cos(ang) * (r0 + (r1 - r0) * 0.35), my = cy + Math.sin(ang) * (r0 + (r1 - r0) * 0.35);
      var g = ctx.createLinearGradient(x0, y0, xt, yt);
      g.addColorStop(0, 'hsla(' + hue(212) + ',95%,' + light + '%,' + (alpha * 0.15) + ')');
      g.addColorStop(0.4, 'hsla(' + hue(205) + ',100%,' + light + '%,' + alpha + ')');
      g.addColorStop(1, 'hsla(' + hue(195) + ',100%,95%,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(mx + px, my + py); ctx.lineTo(xt, yt); ctx.lineTo(mx - px * 0.6, my - py * 0.6); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'hsla(' + hue(195) + ',100%,90%,' + (alpha * 0.35) + ')'; ctx.lineWidth = 0.7; ctx.stroke();
    }
    function drawCrystal(A) {
      fade(0.22 + 0.2 * (1 - A.mid));
      var cx = A.cx, cy = A.cy, R = A.R;
      var bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 1.6);
      bg.addColorStop(0, 'hsla(' + hue(215) + ',70%,51%,' + (0.08 + A.bass * 0.18 + A.flash * 0.2) + ')');
      bg.addColorStop(0.5, 'hsla(' + hue(220) + ',82%,22%,' + (0.05 + A.mid * 0.08) + ')');
      bg.addColorStop(1, 'rgba(2,6,15,0)');
      ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
      if (A.beat) for (var i = 0; i < 26; i++) sparks.push({ a: rnd(0, TAU), r: rnd(0.05, 0.15), s: rnd(0.004, 0.018) * (1 + A.bass), life: 1 });
      ctx.globalCompositeOperation = 'lighter';
      var zoom = 1 + A.bass * 0.18 + A.flash * 0.08;
      shards.forEach(function (s) {
        s.v += (f[s.bin] / 255 * k - s.v) * 0.3;
        var r0 = R * s.r0 * zoom, r1 = r0 + R * s.len * (0.18 + s.v * 0.95) * zoom;
        shard(cx, cy, s.a + A.rot, r0, r1, R * s.w * (0.5 + s.v), 0.25 + s.v * 0.7, s.light);
      });
      inner.forEach(function (s) {
        s.v += (f[s.bin] / 255 * k - s.v) * 0.25;
        shard(cx, cy, s.a - A.rot * 1.7, 0, R * (0.1 + s.len * 0.3 * s.v) * zoom, R * s.w * 0.4, 0.3 + s.v * 0.5, 80);
      });
      for (var j = sparks.length - 1; j >= 0; j--) {
        var p = sparks[j]; p.r += p.s; p.life -= 0.018;
        if (p.life <= 0) { sparks.splice(j, 1); continue; }
        ctx.fillStyle = 'hsla(' + hue(195) + ',100%,88%,' + p.life + ')';
        ctx.beginPath(); ctx.arc(cx + Math.cos(p.a + A.rot) * R * p.r, cy + Math.sin(p.a + A.rot) * R * p.r, 1 + A.high * 2.5, 0, TAU); ctx.fill();
      }
      var core = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * (0.12 + A.bass * 0.12));
      core.addColorStop(0, 'rgba(230,248,255,' + (0.5 + A.flash * 0.5) + ')');
      core.addColorStop(1, 'hsla(' + hue(207) + ',100%,62%,0)');
      ctx.fillStyle = core; ctx.beginPath(); ctx.arc(cx, cy, R * 0.3, 0, TAU); ctx.fill();
    }

    // ---------- Mod 2: Buz Dumanı (akışkan, MilkDrop tarzı) ----------
    var smoke = Array.from({ length: 28 }, function (_, i) { return { bin: 1 + Math.floor(Math.pow(i / 28, 1.8) * 160), ph: rnd(0, TAU), sp: rnd(0.2, 0.6), v: 0 }; });
    function drawSmoke(A) {
      var cx = A.cx, cy = A.cy, R = A.R, t = A.t;
      feedback(1.018 + A.bass * 0.035, 0.003 + A.mid * 0.012, 0.94 - A.high * 0.03, Math.sin(t * 0.4) * 1.5, Math.cos(t * 0.3) * 1.5);
      ctx.globalCompositeOperation = 'lighter';
      smoke.forEach(function (s) {
        s.v += (f[s.bin] / 255 * k - s.v) * 0.2;
        var a = t * s.sp + s.ph, r = R * (0.08 + s.v * 0.55);
        blob(cx + Math.cos(a) * r * 1.3, cy + Math.sin(a * 1.3) * r * 0.8, R * (0.05 + s.v * 0.12), 205 + s.v * 15, 45 + s.v * 40, 0.05 + s.v * 0.2);
      });
      // dalga çizgisi: akışla birlikte parlak ipliklere dönüşür
      ctx.strokeStyle = 'hsla(' + hue(195) + ',100%,88%,' + (0.35 + A.mid * 0.5) + ')'; ctx.lineWidth = 1.2 + A.bass * 1.5;
      ctx.beginPath();
      var n = 128, step = Math.floor(w.length / n);
      for (var i = 0; i <= n; i++) {
        var v = (w[Math.min(i * step, w.length - 1)] - 128) / 128 * k;
        var x = W * 0.1 + (W * 0.8) * i / n, y = cy + v * R * 0.45;
        if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      }
      ctx.stroke();
      if (A.beat) blob(cx + rnd(-R, R) * 0.6, cy + rnd(-R, R) * 0.4, R * rnd(0.05, 0.1), 30, 60, 0.5);   // sıcak vurgu
      if (A.flash > 0.5) blob(cx, cy, R * 0.9, 205, 75, A.flash * 0.08);
    }

    // ---------- Mod 3: Dalga Halkaları ----------
    function drawRings(A) {
      var cx = A.cx, cy = A.cy, R = A.R, t = A.t;
      feedback(1.025 + A.bass * 0.03, -0.004 - A.mid * 0.006, 0.9);
      ctx.globalCompositeOperation = 'lighter';
      var n = 180, step = Math.floor(w.length / n);
      for (var ring = 0; ring < 2; ring++) {
        ctx.beginPath();
        for (var i = 0; i <= n; i++) {
          var j = i % n, a = j / n * TAU + (ring ? -t * 0.5 : t * 0.3);
          var v = ring ? f[2 + Math.floor((j < n / 2 ? j : n - j) * 1.2)] / 255 * k : (w[j * step] - 128) / 128 * k;
          var r = R * (ring ? 0.18 + v * 0.22 : 0.3 + v * 0.3) * (1 + A.bass * 0.15);
          var x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
          if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        }
        ctx.closePath();
        ctx.strokeStyle = 'hsla(' + hue(ring ? 190 : 210) + ',100%,' + (ring ? 80 : 65) + '%,' + (0.5 + A.mid * 0.5) + ')';
        ctx.lineWidth = ring ? 1.5 : 2 + A.bass * 3;
        ctx.stroke();
      }
      blob(cx, cy, R * (0.15 + A.bass * 0.1), 200, 85, 0.15 + A.flash * 0.4);
    }

    // ---------- Mod 4: Buz Sarkıtları ----------
    var cols = 48, colV = new Float32Array(cols), colPeak = new Float32Array(cols);
    function drawIcicles(A) {
      fade(0.35);
      var gw = W / (cols * 2);
      ctx.globalCompositeOperation = 'lighter';
      for (var i = 0; i < cols; i++) {
        var bin = 1 + Math.floor(Math.pow(i / cols, 1.7) * 200);
        colV[i] += (Math.min(1.2, f[bin] / 255 * k) - colV[i]) * 0.35;
        colPeak[i] = Math.max(colPeak[i] - 0.006, colV[i]);
        var len = colV[i] * H * 0.46;
        for (var sd = -1; sd <= 1; sd += 2) {
          var x = W / 2 + sd * (i + 0.5) * gw;
          // yukarıdan sarkan buz
          var g = ctx.createLinearGradient(0, 0, 0, len);
          g.addColorStop(0, 'hsla(' + hue(210) + ',90%,' + (40 + colV[i] * 30) + '%,0.9)');
          g.addColorStop(1, 'hsla(' + hue(190) + ',100%,92%,0.9)');
          ctx.fillStyle = g;
          ctx.beginPath(); ctx.moveTo(x - gw * 0.42, 0); ctx.lineTo(x + gw * 0.42, 0); ctx.lineTo(x, len); ctx.closePath(); ctx.fill();
          // alttan yükselen yansıma
          var g2 = ctx.createLinearGradient(0, H, 0, H - len * 0.6);
          g2.addColorStop(0, 'hsla(' + hue(215) + ',90%,35%,0.5)');
          g2.addColorStop(1, 'hsla(' + hue(195) + ',100%,85%,0.25)');
          ctx.fillStyle = g2;
          ctx.beginPath(); ctx.moveTo(x - gw * 0.42, H); ctx.lineTo(x + gw * 0.42, H); ctx.lineTo(x, H - len * 0.6); ctx.closePath(); ctx.fill();
          // tepe damlası
          ctx.fillStyle = 'hsla(' + hue(190) + ',100%,92%,' + (0.4 + colPeak[i] * 0.6) + ')';
          ctx.beginPath(); ctx.arc(x, colPeak[i] * H * 0.46 + 4, 1.6, 0, TAU); ctx.fill();
        }
      }
      blob(W / 2, A.cy, Math.max(W, H) * 0.35, 205, 60, 0.04 + A.bass * 0.06 + A.flash * 0.1);
    }

    // ---------- Mod 5: Kar Tüneli ----------
    var flakes = Array.from({ length: 420 }, function () { return { x: rnd(-1, 1), y: rnd(-1, 1), z: rnd(0.05, 1), pz: 1 }; });
    function drawTunnel(A) {
      var cx = A.cx, cy = A.cy, R = A.R;
      fade(0.28);
      ctx.globalCompositeOperation = 'lighter';
      var speed = 0.004 + A.bass * 0.035 * k + A.flash * 0.02;
      var tw = Math.sin(A.t * 0.2) * 0.3;
      flakes.forEach(function (p) {
        p.pz = p.z; p.z -= speed;
        if (p.z < 0.02) { p.x = rnd(-1, 1); p.y = rnd(-1, 1); p.z = 1; p.pz = 1; return; }
        var cs = Math.cos(tw * (1 - p.z)), sn = Math.sin(tw * (1 - p.z));
        var rx = p.x * cs - p.y * sn, ry = p.x * sn + p.y * cs;
        var sx = cx + rx / p.z * R * 0.35, sy = cy + ry / p.z * R * 0.35;
        var px = cx + rx / p.pz * R * 0.35, py = cy + ry / p.pz * R * 0.35;
        var l = 1 - p.z;
        ctx.strokeStyle = 'hsla(' + hue(200 + p.x * 15) + ',100%,' + (60 + l * 35) + '%,' + l + ')';
        ctx.lineWidth = 0.6 + l * (1.5 + A.high * 2);
        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(sx, sy); ctx.stroke();
      });
      blob(cx, cy, R * (0.2 + A.bass * 0.2), 210, 55, 0.12 + A.flash * 0.3);
    }

    // ---------- Mod 6: Buz Yıldırımı ----------
    var bolts = [];
    function bolt(x1, y1, x2, y2, disp, out) {
      if (disp < 3) { out.push([x1, y1, x2, y2]); return; }
      var mx = (x1 + x2) / 2 + rnd(-disp, disp), my = (y1 + y2) / 2 + rnd(-disp, disp) * 0.4;
      bolt(x1, y1, mx, my, disp / 2, out); bolt(mx, my, x2, y2, disp / 2, out);
      if (Math.random() < 0.18) bolt(mx, my, mx + rnd(-disp, disp) * 2, my + rnd(disp * 0.5, disp * 2), disp / 2, out);
    }
    function drawLightning(A) {
      var cx = A.cx, cy = A.cy, R = A.R, t = A.t;
      feedback(1.004, 0.0008, 0.82, 0, -0.3);
      ctx.globalCompositeOperation = 'lighter';
      // arka planda dönen bulutlar
      for (var i = 0; i < 6; i++) {
        var v = f[2 + i * 12] / 255 * k, a = t * 0.15 + i;
        blob(cx + Math.cos(a) * R * 0.9, cy * 0.6 + Math.sin(a * 0.7) * R * 0.3, R * 0.35, 215, 25 + v * 20, 0.01 + v * 0.015);
      }
      if (A.beat || (A.high > 0.55 && Math.random() < 0.08)) {
        var segs = [], x = rnd(W * 0.15, W * 0.85);
        bolt(x, -10, x + rnd(-R, R) * 0.5, rnd(H * 0.55, H * 0.95), R * 0.35, segs);
        bolts.push({ segs: segs, life: 1 });
      }
      for (var b = bolts.length - 1; b >= 0; b--) {
        var bo = bolts[b]; bo.life -= 0.06;
        if (bo.life <= 0) { bolts.splice(b, 1); continue; }
        [[7, 0.12, 60], [2.5, 0.35, 75], [1, 1, 95]].forEach(function (st) {
          ctx.strokeStyle = 'hsla(' + hue(200) + ',100%,' + st[2] + '%,' + (st[1] * bo.life) + ')'; ctx.lineWidth = st[0];
          ctx.beginPath(); bo.segs.forEach(function (s) { ctx.moveTo(s[0], s[1]); ctx.lineTo(s[2], s[3]); }); ctx.stroke();
        });
      }
      if (A.flash > 0.3) { ctx.fillStyle = 'hsla(' + hue(205) + ',80%,70%,' + (A.flash * 0.08) + ')'; ctx.fillRect(0, 0, W, H); }
      // alt kısımda buzlu zemin çizgisi
      ctx.strokeStyle = 'hsla(' + hue(195) + ',100%,80%,' + (0.2 + A.mid * 0.4) + ')'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(0, H * 0.93); ctx.lineTo(W, H * 0.93); ctx.stroke();
    }

    // ---------- Mod 7: Aurora ----------
    var stars = Array.from({ length: 160 }, function () {
      return { x: Math.random(), y: Math.pow(Math.random(), 1.5) * 0.7, s: rnd(0.4, 1.4), ph: rnd(0, TAU), bin: 90 + Math.floor(Math.random() * 150) };
    });
    var ridge = Array.from({ length: 41 }, function (_, i) { return 0.8 + 0.07 * Math.sin(i * 0.9) + 0.05 * Math.sin(i * 2.3 + 1) + Math.random() * 0.03; });
    var curtains = [
      { h: 165, off: 0, sp: 0.35, amp: 0.06, y: 0.5, bin0: 2, span: 40, a: 0.3 },
      { h: 195, off: 2, sp: 0.25, amp: 0.08, y: 0.42, bin0: 20, span: 80, a: 0.22 },
      { h: 250, off: 4, sp: 0.18, amp: 0.05, y: 0.34, bin0: 60, span: 120, a: 0.16 },
    ];
    var auroraV = curtains.map(function () { return new Float32Array(160); });
    function drawAurora(A) {
      var t = A.t;
      ctx.globalCompositeOperation = 'source-over';
      var sky = ctx.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, '#01030a'); sky.addColorStop(0.7, 'hsl(' + hue(215) + ',60%,7%)'); sky.addColorStop(1, '#02060f');
      ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'lighter';
      stars.forEach(function (s) {
        var tw = 0.3 + 0.7 * Math.abs(Math.sin(t * 1.5 + s.ph)) * (0.5 + f[s.bin] / 255 * k);
        ctx.fillStyle = 'rgba(220,240,255,' + (Math.min(1, tw) * 0.8) + ')';
        ctx.fillRect(s.x * W, s.y * H, s.s + A.high, s.s + A.high);
      });
      var step = Math.max(3, W / 120);                // perde sütunu (~11 px): Pi'de hafif, görünüm aynı
      curtains.forEach(function (c, ci) {
        var vv = auroraV[ci], ncol = Math.ceil(W / step);
        var g = ctx.createLinearGradient(0, 0, 0, -1);
        g.addColorStop(0, 'hsla(' + hue(c.h) + ',100%,70%,0)');
        g.addColorStop(0.06, 'hsla(' + hue(c.h) + ',100%,72%,' + c.a + ')');
        g.addColorStop(0.35, 'hsla(' + hue(c.h + 20) + ',100%,60%,' + (c.a * 0.45) + ')');
        g.addColorStop(1, 'hsla(' + hue(c.h + 50) + ',100%,55%,0)');
        for (var i = 0; i < ncol && i < vv.length; i++) {
          var x = i * step, u = x / W;
          var bin = c.bin0 + Math.floor(Math.abs(Math.sin(u * 3 + c.off)) * c.span);
          vv[i] += (f[bin] / 255 * k - vv[i]) * 0.15;
          var base = H * (c.y + Math.sin(u * 5 + t * c.sp + c.off) * c.amp + Math.sin(u * 13 - t * c.sp * 1.7) * c.amp * 0.3);
          var h = H * (0.08 + vv[i] * 0.4 + A.bass * 0.08);
          ctx.save(); ctx.translate(x, base); ctx.scale(1, h);
          ctx.fillStyle = g; ctx.fillRect(0, -1, step + 1, 1.02);
          ctx.restore();
          // perdenin aşağı sarkan ince ışık uzantısı
          ctx.fillStyle = 'hsla(' + hue(c.h) + ',100%,75%,' + (c.a * vv[i] * 0.25) + ')';
          ctx.fillRect(x, base, step + 1, H * 0.06 * vv[i]);
        }
      });
      if (A.flash > 0.4) { ctx.fillStyle = 'hsla(' + hue(170) + ',100%,60%,' + (A.flash * 0.05) + ')'; ctx.fillRect(0, 0, W, H); }
      // dağ silueti + donmuş göl
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#02060f';
      ctx.beginPath(); ctx.moveTo(0, H);
      ridge.forEach(function (r, i) { ctx.lineTo(i / (ridge.length - 1) * W, r * H); });
      ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'hsla(' + hue(190) + ',80%,70%,0.25)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(0, H * 0.93); ctx.lineTo(W, H * 0.93); ctx.stroke();
    }

    // ---------- Mod 8: 3D Buz Küresi (noktalar ve komşuluklar ilk açılışta bir kez hesaplanır) ----------
    var SP = 700, sphere = null, links = null, proj = new Float32Array(SP * 3);
    function buildSphere() {
      sphere = [];
      for (var i = 0; i < SP; i++) {
        var y = 1 - (i / (SP - 1)) * 2, r = Math.sqrt(1 - y * y), th = i * 2.39996323;
        sphere.push({ x: Math.cos(th) * r, y: y, z: Math.sin(th) * r, bin: 2 + Math.floor(Math.pow(Math.abs(y), 0.8) * 150 + (th % 7) * 3) % 200, v: 0 });
      }
      links = [];
      for (var a = 0; a < SP; a++) {
        var d = [];
        for (var b = a + 1; b < SP; b++) {
          var p = sphere[a], q = sphere[b], dd = (p.x - q.x) * (p.x - q.x) + (p.y - q.y) * (p.y - q.y) + (p.z - q.z) * (p.z - q.z);
          if (dd < 0.03) d.push(b);
        }
        d.slice(0, 3).forEach(function (j) { links.push(a, j); });
      }
    }
    function drawSphere(A) {
      if (!sphere) buildSphere();
      var cx = A.cx, cy = A.cy, R = A.R, t = A.t;
      feedback(1.012 + A.bass * 0.02, 0.002, 0.72);
      ctx.globalCompositeOperation = 'lighter';
      var ay = t * 0.35 + A.rot * 2, ax = Math.sin(t * 0.21) * 0.5;
      var cyr = Math.cos(ay), syr = Math.sin(ay), cxr = Math.cos(ax), sxr = Math.sin(ax);
      var base = R * 0.42 * (1 + A.bass * 0.12 + A.flash * 0.05), D = R * 1.8;
      for (var i = 0; i < SP; i++) {
        var p = sphere[i];
        p.v += (f[p.bin] / 255 * k - p.v) * 0.3;
        var r = base * (1 + p.v * 0.38);
        var x = p.x * r, y = p.y * r, z = p.z * r;
        var x1 = x * cyr + z * syr, z1 = -x * syr + z * cyr;
        var y2 = y * cxr - z1 * sxr, z2 = y * sxr + z1 * cxr;
        var s = D / (D - z2);
        proj[i * 3] = cx + x1 * s; proj[i * 3 + 1] = cy + y2 * s; proj[i * 3 + 2] = (z2 / base + 1) / 2;   // 0 arka, 1 ön
      }
      ctx.lineWidth = 0.8;
      for (var l = 0; l < links.length; l += 2) {
        var a = links[l] * 3, b = links[l + 1] * 3, d = (proj[a + 2] + proj[b + 2]) / 2;
        ctx.strokeStyle = 'hsla(' + hue(205) + ',100%,' + (50 + d * 35) + '%,' + (0.05 + d * 0.3 + A.mid * 0.15) + ')';
        ctx.beginPath(); ctx.moveTo(proj[a], proj[a + 1]); ctx.lineTo(proj[b], proj[b + 1]); ctx.stroke();
      }
      for (var n = 0; n < SP; n++) {
        var dd = proj[n * 3 + 2], v = sphere[n].v;
        ctx.fillStyle = 'hsla(' + hue(195 - v * 20) + ',100%,' + (60 + dd * 35) + '%,' + (0.15 + dd * 0.75) + ')';
        var sz = 0.6 + dd * 1.6 + v * 1.5 + A.high;
        ctx.fillRect(proj[n * 3] - sz / 2, proj[n * 3 + 1] - sz / 2, sz, sz);
      }
      blob(cx, cy, base * 0.9, 210, 60, 0.1 + A.bass * 0.15 + A.flash * 0.2);
    }

    var DRAW = { kristal: drawCrystal, duman: drawSmoke, halka: drawRings, sarkit: drawIcicles, tunel: drawTunnel,
      yildirim: drawLightning, aurora: drawAurora, kure: drawSphere };

    // ---------------------------------------------------------------- ses verisi
    function feed(lv) {
      var bands = lv && lv.bands, wave = lv && lv.wave;
      active = !!(lv && lv.src && bands && bands.length);
      if (!active) return;
      lastFeed = performance.now();
      for (var i = 0; i < BINS; i++) {
        var m = BIN_MAP[i], v = (bands[m[0]] * (1 - m[2]) + bands[m[1]] * m[2]) * m[3];
        f[i] = Math.max(0, Math.min(255, v * 255));
      }
      if (wave && wave.length) {
        var n = wave.length;
        for (var j = 0; j < WAVE; j++) {
          var pos = j / WAVE * (n - 1), a = Math.floor(pos), fr = pos - a;
          var s = wave[a] * (1 - fr) + wave[Math.min(n - 1, a + 1)] * fr;
          w[j] = Math.max(0, Math.min(255, 128 + s * 2.2 * 127));     // müzik seviyesi ~ -12 dBFS: görünür genlik
        }
      }
    }
    var idleF = new Uint8Array(BINS), idleW = new Uint8Array(WAVE);

    // ---------------------------------------------------------------- döngü
    var rot = 0, bassAvg = 0, flash = 0, t0 = performance.now();
    function avg(arr, a, b) { var s = 0; for (var i = a; i < b; i++) s += arr[i]; return s / (b - a) / 255; }
    function frame(now) {
      raf = alive ? requestAnimationFrame(frame) : null;
      if (now - last < interval - 2) return;
      last = now;
      var c0 = performance.now();
      var t = (now - t0) / 1000, F = f, Wv = w;
      var live = active && performance.now() - lastFeed < 500;   // ses gelmeye devam ediyor mu (gerçek saat)
      if (!live) {                                    // ses yok (sessizlik / duraklatma): yavaş boşta animasyon
        for (var i = 0; i < BINS; i++) idleF[i] = 40 + 30 * Math.sin(t * 1.3 + i * 0.09) * Math.sin(t * 0.7 + i * 0.03);
        for (var j = 0; j < WAVE; j++) idleW[j] = 128 + 22 * Math.sin(t * 2 + j * 0.02) * Math.sin(t * 0.5 + j * 0.005);
        F = idleF; Wv = idleW;
      }
      var saveF = f, saveW = w; f = F; w = Wv;
      var bass = Math.min(1, avg(f, 1, 8) * k), mid = Math.min(1, avg(f, 8, 80) * k), high = Math.min(1, avg(f, 80, 240) * k * 1.6);
      var beat = live && bass > bassAvg * 1.18 && bass > 0.45;
      bassAvg = bassAvg * 0.94 + bass * 0.06;
      if (beat) flash = 1;
      flash *= 0.9;
      rot += 0.0012 + mid * 0.006;
      rainbowT = (t * 12) % 360;
      var A = { bass: bass, mid: mid, high: high, beat: beat, flash: flash, rot: rot, t: t, cx: W / 2, cy: H / 2, R: Math.min(W, H) * 0.5 };
      try { DRAW[MODES[cur].id](A); } catch (e) { /* bir karede hata: sonraki kare yeniden dener */ }
      ctx.globalCompositeOperation = 'source-over';
      f = saveF; w = saveW;
      // uyarlanabilir kare hızı: çizim karenin %70'inden uzun sürüyorsa aralığı aç, hafifse yeniden 40/sn
      cost = cost * 0.9 + (performance.now() - c0) * 0.1;
      interval = Math.max(FRAME_MS, Math.min(FRAME_MAX, cost / 0.7));
      if (opts.onLevels) opts.onLevels(bass, mid, high);
    }

    function setMode(id) {
      var i = MODES.findIndex(function (m) { return m.id === id; });
      cur = i < 0 ? 0 : i;
      ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = '#02060f'; ctx.fillRect(0, 0, W, H);
      cost = 0; interval = FRAME_MS;
      resetAuto();
    }
    function resetAuto() {
      clearInterval(autoT); autoT = null;
      if (autoOn) autoT = setInterval(function () {
        cur = (cur + 1) % MODES.length;
        ctx.fillStyle = '#02060f'; ctx.fillRect(0, 0, W, H);
        if (opts.onMode) opts.onMode(MODES[cur].id);
      }, 20000);
    }
    function setOptions(o) {
      o = o || {};
      if (o.palette != null) { var p = PALETTES[o.palette]; rainbow = p === 'rainbow'; palShift = rainbow || p == null ? 0 : p; }
      if (o.sens != null) k = Math.max(0.5, Math.min(2.5, +o.sens || 1.2));
      if (o.auto != null && !!o.auto !== autoOn) { autoOn = !!o.auto; resetAuto(); }
    }
    setOptions(opts);
    setMode(opts.mode || 'kristal');
    raf = requestAnimationFrame(frame);
    return {
      feed: feed, setOptions: setOptions, setMode: setMode,
      step: function (now) { last = 0; frame(now); },           // test / önizleme: bir kare çiz (arka plan sekmesinde rAF durur)
      destroy: function () { alive = false; if (raf) cancelAnimationFrame(raf); raf = null; clearInterval(autoT); },
    };
  }

  window.IceViz = { create: create, MODES: MODES, PALETTES: Object.keys(PALETTES) };
})();
