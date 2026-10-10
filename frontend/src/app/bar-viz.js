/* Çubuk spektrumları (kaynak: ~/reference/green-spectrum.html, blue-spectrum.html): Canvas 2D.
   Spektrum göstergesinin "neon-green" (Yeşil Damla: sıvı damlalı çubuklar + parçacık bulutu) ve "neon-blue"
   (Mavi Neon: neon çubuklar + yıldızlı gökyüzü + kayan ızgara) temaları (app/viz.js).
   Ses arka uçtan gelir (Live 'levels': 64 bant). Çizim sınıfları kaynak dosyalardan olduğu gibi alındı.
   BarViz.create(kutu, 'green' | 'blue', {sens, scale}) -> {feed(levels), step(now), snapshot(w, h), destroy()} */
(function () {
  const RENDER = { scale: 1 };              // çizim çözünürlüğü çarpanı (create() ayarlar)
  const VIZ = {
    green: {
    bars: 44,
    attack: 0.6, decay: 0.14,
    peakHold: 24, peakFall: 0.0035,   // frame / frame başına düşüş
    headLift: 1,                      // damla başının tepe çizgisine göre konumu
    neckMin: 0.38,                    // en çok uzadığında boyun inceliği (çubuk genişliğinin oranı)
    glow: 10,                         // 0 = gölge/parlama kapalı (en hızlı)
    maxParticles: 700,
    spawnRate: 2.2,                   // çubuk başına parçacık yoğunluğu
    ambient: 1.6,                     // arka plan parçacık yoğunluğu
    hueFrom: 68, hueTo: 195,          // sol sarı-yeşil → sağ cyan
    },
    blue: {
    bars: 40,
    attack: 0.5, decay: 0.1,
    glow: 16,
    gridSpeed: 0.35,
    reflection: 0.28,
    stars: 160,
    },
  };
  const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
  function resample(src, n) {
    const out = new Float32Array(n), L = src.length;
    if (!L) return out;
    for (let i = 0; i < n; i++) {
      const p = (n > 1 ? i / (n - 1) : 0) * (L - 1);
      const a = Math.floor(p), b = Math.min(L - 1, a + 1), f = p - a;
      out[i] = src[a] * (1 - f) + src[b] * f;
    }
    return out;
  }
  function fitCanvas(c) {
    const r = c.getBoundingClientRect();
    const w = Math.max(1, Math.round((r.width || 1280) * RENDER.scale)), h = Math.max(1, Math.round((r.height || 720) * RENDER.scale));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  }
  function mulberry32(a) {
    return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }
  class Smoother {
    constructor(n, a, d) { this.v = new Float32Array(n); this.a = a; this.d = d; }
    step(t, dt) {
      const k = dt * 60, ka = 1 - Math.pow(1 - this.a, k), kd = 1 - Math.pow(1 - this.d, k);
      for (let i = 0; i < this.v.length; i++) {
        const x = t[i], v = this.v[i];
        this.v[i] = v + (x - v) * (x > v ? ka : kd);
      }
      return this.v;
    }
  }
  function pillPath(g, x, y, w, h, r) {
    r = Math.min(r, w / 2, h);
    g.beginPath(); g.moveTo(x, y + h); g.lineTo(x, y + r);
    g.arcTo(x, y, x + r, y, r); g.arcTo(x + w, y, x + w, y + r, r);
    g.lineTo(x + w, y + h); g.closePath();
  }

class ParticleSpectrum {
  constructor(canvas, opts = {}) {
    this.c = canvas; this.g = canvas.getContext('2d');
    this.o = { ...VIZ.green, ...opts }; this.n = this.o.bars;
    this.sm = new Smoother(this.n, this.o.attack, this.o.decay);
    this.peak = new Float32Array(this.n); this.hold = new Float32Array(this.n);
    this.v = new Float32Array(this.n); this.parts = [];
    this.resize();
  }
  resize() {
    fitCanvas(this.c);
    const W = this.W = this.c.width, H = this.H = this.c.height;
    this.S = H / 300;
    this.x0 = W * 0.04; this.x1 = W * 0.96;
    this.base = H * 0.975; this.topY = H * 0.10;      // çubuklar ekranın en altından başlar (kaynakta 0.88: altta boşluk kalıyordu)
    this.slot = (this.x1 - this.x0) / this.n; this.bw = this.slot * 0.55;
    this.parts.length = 0;
    // çubuk başına sabit renkler (gövde: tabandan tepe çizgisine tek geçiş; damla: düz renk)
    this.barGr = []; this.dropCol = [];
    for (let i = 0; i < this.n; i++) {
      const h = this.hue(i / (this.n - 1)) * 0.55 + 85 * 0.45;
      const gr = this.g.createLinearGradient(0, this.topY, 0, this.base);
      gr.addColorStop(0, `hsl(${h - 4},95%,62%)`); gr.addColorStop(1, `hsl(${h - 18},100%,58%)`);
      this.barGr.push(gr); this.dropCol.push(`hsl(${h + 10},88%,43%)`);
    }
  }
  hue(t) { return this.o.hueFrom + (this.o.hueTo - this.o.hueFrom) * t; }
  spawn(x, y, vx, vy, life, ambient) {
    if (this.parts.length >= this.o.maxParticles) return;
    const t = clamp01((x - this.x0) / (this.x1 - this.x0));
    const big = Math.random() < 0.07;
    this.parts.push({
      x, y, vx, vy, life, max: life,
      r: (0.6 + Math.random() * 1.4) * this.S * (big ? 1.9 : 1),
      h: this.hue(t) + (Math.random() * 24 - 12),
      l: 55 + Math.random() * 25,
      a: ambient ? 0.35 + Math.random() * 0.4 : 0.6 + Math.random() * 0.4,
      tw: Math.random() * 6.28, ts: 2 + Math.random() * 6,
    });
  }
  update(bands, dt) {
    const o = this.o, n = this.n, k = dt * 60, S = this.S;
    const v = this.v = this.sm.step(resample(bands, n), dt);
    const span = this.base - this.topY;
    for (let i = 0; i < n; i++) {
      if (v[i] >= this.peak[i]) { this.peak[i] = v[i]; this.hold[i] = o.peakHold; }
      else if (this.hold[i] > 0) this.hold[i] -= k;
      else this.peak[i] = Math.max(v[i], this.peak[i] - o.peakFall * k);
    }
    // çubuk tepelerinden yükselen parçacıklar
    for (let i = 0; i < n; i++) {
      const lvl = v[i]; if (lvl < 0.05) continue;
      const exp = lvl * lvl * o.spawnRate * k * 0.35;
      let cnt = Math.floor(exp) + (Math.random() < exp % 1 ? 1 : 0);
      const cx = this.x0 + (i + 0.5) * this.slot, cy = this.base - lvl * span;
      while (cnt--) this.spawn(
        cx + (Math.random() - 0.5) * this.slot * 2, cy - Math.random() * 8 * S,
        (Math.random() - 0.5) * 0.9 * S, -(0.3 + Math.random() * 1.6) * S * (0.4 + lvl),
        0.8 + Math.random() * 1.8, false);
    }
    // ortam parçacıkları (yıldız bulutu)
    const ae = o.ambient * k; let ac = Math.floor(ae) + (Math.random() < ae % 1 ? 1 : 0);
    while (ac--) this.spawn(
      this.x0 + Math.random() * (this.x1 - this.x0), this.topY * 0.4 + Math.random() * (this.base - this.topY) * 0.9,
      (Math.random() - 0.5) * 0.2 * S, -(0.05 + Math.random() * 0.25) * S,
      1.5 + Math.random() * 2.5, true);
    // hareket
    const damp = Math.pow(0.985, k), P = this.parts;
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i];
      p.x += p.vx * k; p.y += p.vy * k; p.vy *= damp; p.vx *= damp; p.life -= dt; p.tw += p.ts * dt;
      if (p.life <= 0 || p.y < -10) { P[i] = P[P.length - 1]; P.pop(); }
    }
  }
  render() {
    const g = this.g, W = this.W, H = this.H, n = this.n, o = this.o, v = this.v;
    const span = this.base - this.topY, glow = o.glow * this.S, bw = this.bw;
    g.globalCompositeOperation = 'source-over'; g.shadowBlur = 0;
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);

    // parçacıklar
    g.globalCompositeOperation = 'lighter';
    // Her parçacığa ayrı renk + ayrı dolgu (700 dolgu / kare) Pi'de kareyi yarıya indiriyordu: parçacıklar 10 renk x 4
    // saydamlık kovasına ayrılır, her kova tek yolda toplanıp bir kez doldurulur (en fazla 40 dolgu / kare).
    const HB = 10, AB = 4, paths = this.pp || (this.pp = new Array(HB * AB));
    for (let i = 0; i < HB * AB; i++) paths[i] = null;
    const h0 = o.hueFrom - 12, hSpan = (o.hueTo - o.hueFrom) + 24;
    for (const p of this.parts) {
      const fade = Math.min(1, p.life / p.max * 2, (p.max - p.life) * 4);
      const a = fade * p.a * (0.55 + 0.45 * Math.sin(p.tw));
      if (a <= 0.04) continue;
      const hb = Math.max(0, Math.min(HB - 1, Math.floor((p.h - h0) / hSpan * HB)));
      const ab = Math.min(AB - 1, Math.floor(a * AB));
      const path = paths[hb * AB + ab] || (paths[hb * AB + ab] = new Path2D());
      path.moveTo(p.x + p.r, p.y); path.arc(p.x, p.y, p.r, 0, 6.2832);
    }
    for (let i = 0; i < HB * AB; i++) {
      if (!paths[i]) continue;
      const hb = Math.floor(i / AB), ab = i % AB;
      g.fillStyle = `hsla(${Math.round(h0 + (hb + 0.5) / HB * hSpan)},100%,66%,${((ab + 0.6) / AB).toFixed(2)})`;
      g.fill(paths[i]);
    }

    // çubuklar + yukarı uzayan sıvı damla tepeler
    g.globalCompositeOperation = 'source-over';
    const r = bw / 2;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1), h = this.hue(t) * 0.55 + 85 * 0.45; // çubuklar biraz daha yeşil
      const x = this.x0 + i * this.slot + (this.slot - bw) / 2, cx = x + r;
      const bh = Math.max(bw, v[i] * span), yb = this.base - bh;          // çubuk tepesi
      const hy = Math.min(yb + r, this.base - this.peak[i] * span - r * o.headLift); // damla başı merkezi
      const gap = yb + r - hy;                                             // ne kadar uzadı
      // parlama: gölge bulanıklığı (shadowBlur) Pi'de çok pahalıydı; yerine çubuğun arkasında yarı saydam, biraz geniş bir gövde
      if (glow > 0) {
        g.fillStyle = `hsla(${h},100%,50%,.16)`;
        pillPath(g, x - glow * 0.3, yb - glow * 0.3, bw + glow * 0.6, bh + glow * 0.3, r + glow * 0.3); g.fill();
      }

      // damla: çubuk tepesinden incelen boyun + yuvarlak baş (çubuğun arkasında)
      if (gap > 0.5) {
        const nw = bw * Math.max(o.neckMin, 0.85 - gap / (span * 0.25));
        const mid = hy + gap * 0.55;
        g.fillStyle = this.dropCol[i];
        g.beginPath();
        g.moveTo(x, yb + r);
        g.bezierCurveTo(x, yb + r - gap * 0.2, cx - nw / 2, mid + gap * 0.15, cx - nw / 2, mid);
        g.bezierCurveTo(cx - nw / 2, hy + r * 1.1, cx - r, hy + r * 0.9, cx - r, hy);
        g.arc(cx, hy, r, Math.PI, 0, false);
        g.bezierCurveTo(cx + r, hy + r * 0.9, cx + nw / 2, hy + r * 1.1, cx + nw / 2, mid);
        g.bezierCurveTo(cx + nw / 2, mid + gap * 0.15, x + bw, yb + r - gap * 0.2, x + bw, yb + r);
        g.closePath(); g.fill();
      }

      // çubuk gövdesi
      g.fillStyle = this.barGr[i]; pillPath(g, x, yb, bw, bh, r); g.fill();

      // alt yuvarlak taban
      g.fillStyle = `hsl(${h - 22},100%,62%)`;
      g.beginPath(); g.arc(cx, this.base - r * 0.3, r * 1.12, 0, 6.2832); g.fill();

      // damla başında ıslak parlama
      g.shadowBlur = 0;
      if (gap > r) {
        g.fillStyle = 'rgba(255,255,255,.35)';
        g.beginPath(); g.ellipse(cx - r * 0.35, hy - r * 0.35, r * 0.18, r * 0.28, -0.5, 0, 6.2832); g.fill();
      }
    }
    g.shadowBlur = 0;
  }
}

class NeonGridSpectrum {
  constructor(canvas, opts = {}) {
    this.c = canvas; this.g = canvas.getContext('2d');
    this.o = { ...VIZ.blue, ...opts }; this.n = this.o.bars;
    this.sm = new Smoother(this.n, this.o.attack, this.o.decay);
    this.v = new Float32Array(this.n);
    this.bg = document.createElement('canvas');
    this.phase = 0; this.bass = 0;
    this.resize();
  }
  resize() {
    fitCanvas(this.c);
    const W = this.W = this.c.width, H = this.H = this.c.height;
    this.S = H / 300;
    this.hz = H * 0.80; this.topY = H * 0.12;
    this.x0 = W * 0.09; this.x1 = W * 0.86;
    this.slot = (this.x1 - this.x0) / this.n;
    const g = this.g;
    this.barGrad = g.createLinearGradient(0, this.topY, 0, this.hz);
    this.barGrad.addColorStop(0, '#e8fdff');
    this.barGrad.addColorStop(0.22, '#86e6ff');
    this.barGrad.addColorStop(0.6, '#1d9dff');
    this.barGrad.addColorStop(1, '#0b3fbf');
    const reflH = (this.hz - this.topY) * this.o.reflection;
    this.reflGrad = g.createLinearGradient(0, this.hz, 0, this.hz + reflH);
    this.reflGrad.addColorStop(0, 'rgba(40,170,255,.45)');
    this.reflGrad.addColorStop(1, 'rgba(40,170,255,0)');
    this.renderBg();
  }
  renderBg() {
    const W = this.W, H = this.H, hz = this.hz, S = this.S, rnd = mulberry32(7);
    const bg = this.bg; bg.width = W; bg.height = H;
    const g = bg.getContext('2d');
    // gökyüzü
    const sky = g.createLinearGradient(0, 0, 0, hz);
    sky.addColorStop(0, '#01030c'); sky.addColorStop(0.55, '#041236'); sky.addColorStop(1, '#0b2d80');
    g.fillStyle = sky; g.fillRect(0, 0, W, hz);
    // nebula
    g.globalCompositeOperation = 'lighter';
    const blob = (x, y, r, col) => {
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
    };
    for (let i = 0; i < 14; i++)
      blob(W * (0.76 + rnd() * 0.16), H * (0.18 + rnd() * 0.3), H * (0.08 + rnd() * 0.25),
        i % 3 ? 'rgba(50,110,255,.13)' : 'rgba(170,205,255,.10)');
    blob(W * 0.83, H * 0.3, H * 0.06, 'rgba(220,235,255,.25)');
    for (let i = 0; i < 6; i++)
      blob(W * (0.1 + rnd() * 0.3), H * (0.15 + rnd() * 0.3), H * (0.1 + rnd() * 0.2), 'rgba(40,80,220,.07)');
    // yıldızlar
    for (let i = 0; i < this.o.stars; i++) {
      g.fillStyle = `rgba(200,225,255,${0.25 + rnd() * 0.65})`;
      g.beginPath(); g.arc(rnd() * W, rnd() * hz * 0.95, (0.4 + rnd() * 1.1) * S, 0, 6.2832); g.fill();
    }
    g.globalCompositeOperation = 'source-over';
    // zemin
    const fl = g.createLinearGradient(0, hz, 0, H);
    fl.addColorStop(0, '#05164a'); fl.addColorStop(1, '#000312');
    g.fillStyle = fl; g.fillRect(0, hz, W, H - hz);
    // tel-kafes dağlar
    const ridge = (xa, xb, edgeLeft) => {
      const pts = [], step = W * 0.012;
      for (let x = xa; x <= xb + 0.1; x += step) {
        const e = edgeLeft ? 1 - (x - xa) / (xb - xa) : (x - xa) / (xb - xa);
        pts.push([x, hz - H * (0.015 + e * 0.11 * (0.5 + rnd() * 0.5))]);
      }
      pts[0][1] = edgeLeft ? pts[0][1] : hz; pts[pts.length - 1][1] = edgeLeft ? hz : pts[pts.length - 1][1];
      g.beginPath(); g.moveTo(pts[0][0], hz);
      pts.forEach(p => g.lineTo(p[0], p[1])); g.lineTo(pts[pts.length - 1][0], hz); g.closePath();
      const mg = g.createLinearGradient(0, hz - H * 0.13, 0, hz);
      mg.addColorStop(0, '#0a2a70'); mg.addColorStop(1, '#020a26');
      g.fillStyle = mg; g.fill();
      g.strokeStyle = 'rgba(80,190,255,.32)'; g.lineWidth = Math.max(1, 0.7 * S);
      for (let i = 0; i < pts.length; i++) {
        g.beginPath(); g.moveTo(pts[i][0], pts[i][1]);
        g.lineTo(pts[i][0] + (i % 2 ? 1 : -1) * W * 0.008, hz); g.stroke();
      }
      g.strokeStyle = 'rgba(110,215,255,.85)'; g.lineWidth = Math.max(1, 1.1 * S);
      g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.stroke();
    };
    ridge(0, W * 0.15, true);
    ridge(W * 0.84, W, false);
  }
  update(bands, dt) {
    const v = this.v = this.sm.step(resample(bands, this.n), dt);
    const b = (v[0] + v[1] + v[2] + v[3]) / 4;
    this.bass += (b - this.bass) * Math.min(1, dt * 8);
    this.phase = (this.phase + dt * this.o.gridSpeed * (1 + this.bass * 1.5)) % 1;
  }
  render() {
    const g = this.g, W = this.W, H = this.H, hz = this.hz, S = this.S, n = this.n, v = this.v;
    const span = hz - this.topY, gap = Math.max(1, this.slot * 0.12), bw = this.slot - gap;
    g.globalCompositeOperation = 'source-over'; g.shadowBlur = 0; g.globalAlpha = 1;
    g.drawImage(this.bg, 0, 0);

    // çubuk yolu (bir kez kur, birkaç kez kullan)
    const path = new Path2D();
    for (let i = 0; i < n; i++) {
      const bh = Math.max(1.5 * S, v[i] * span);
      path.rect(this.x0 + i * this.slot + gap / 2, hz - bh, bw, bh);
    }

    // yansıma (Pi'de dönüşümlü Path2D dolgusu pahalıydı: çubukların ters kopyası doğrudan dikdörtgenlerle)
    if (this.o.reflection > 0) {
      g.fillStyle = this.reflGrad; g.beginPath();
      for (let i = 0; i < n; i++) g.rect(this.x0 + i * this.slot + gap / 2, hz, bw, Math.max(1.5 * S, v[i] * span) * this.o.reflection);
      g.fill();
    }

    // ızgara zemin
    g.save(); g.beginPath(); g.rect(0, hz, W, H - hz); g.clip();
    g.globalCompositeOperation = 'lighter';
    const depth = H - hz, cx = W / 2, glowA = 0.35 + 0.45 * this.bass;
    const line = (x1, y1, x2, y2, a) => {
      g.strokeStyle = `rgba(40,180,255,${a * 0.25})`; g.lineWidth = 3 * S;
      g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
      g.strokeStyle = `rgba(90,215,255,${a})`; g.lineWidth = Math.max(1, S);
      g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    };
    for (let i = 0; i < 11; i++) {
      const d = i + (1 - this.phase) + 0.001;
      const y = hz + depth / (d * 1.4);
      if (y > H + 4) continue;
      line(0, y, W, y, glowA * Math.min(1, 1.6 / d) * Math.min(1, (11 - d) / 3));
    }
    // dikey çizgiler: hepsi aynı renkte — tek yolda toplanıp iki vuruşta çizilir (37 x 2 ayrı vuruş yerine)
    g.beginPath();
    for (let k = -18; k <= 18; k++) { g.moveTo(cx + k * W * 0.006, hz); g.lineTo(cx + k * W * 0.11, H); }
    g.strokeStyle = `rgba(40,180,255,${glowA * 0.2})`; g.lineWidth = 3 * S; g.stroke();
    g.strokeStyle = `rgba(90,215,255,${glowA * 0.8})`; g.lineWidth = Math.max(1, S); g.stroke();
    g.restore();

    // ufuk çizgisi
    g.globalCompositeOperation = 'lighter';
    const hg = g.createLinearGradient(0, 0, W, 0);
    hg.addColorStop(0, 'rgba(60,190,255,0)'); hg.addColorStop(0.5, `rgba(120,225,255,${0.6 + 0.4 * this.bass})`);
    hg.addColorStop(1, 'rgba(60,190,255,0)');
    g.fillStyle = hg; g.fillRect(0, hz - 1.5 * S, W, 3 * S);

    // çubuklar: parlama + gövde
    g.globalCompositeOperation = 'source-over';
    // parlama: gölge bulanıklığı (shadowBlur) Pi'de kare hızını yarıya indiriyordu; yerine çubukların çevresinde iki kat yarı saydam hale
    if (this.o.glow > 0) {
      const e = this.o.glow * S * 0.22;
      g.globalCompositeOperation = 'lighter';
      for (let k = 2; k >= 1; k--) {
        g.fillStyle = k === 2 ? 'rgba(30,150,255,.10)' : 'rgba(40,190,255,.16)'; g.beginPath();
        for (let i = 0; i < n; i++) {
          const bh = Math.max(1.5 * S, v[i] * span);
          g.rect(this.x0 + i * this.slot + gap / 2 - e * k, hz - bh - e * k, bw + 2 * e * k, bh + e * k);
        }
        g.fill();
      }
      g.globalCompositeOperation = 'source-over';
    }
    g.globalAlpha = 0.93; g.fillStyle = this.barGrad; g.fill(path);
    g.globalAlpha = 1;

    // parlak tepe + iç ışık şeridi
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < n; i++) {
      const bh = Math.max(1.5 * S, v[i] * span), x = this.x0 + i * this.slot + gap / 2, y = hz - bh;
      g.fillStyle = 'rgba(255,255,255,.10)'; g.fillRect(x + bw * 0.14, y, bw * 0.2, bh);
      g.fillStyle = 'rgba(210,250,255,.85)'; g.fillRect(x, y, bw, Math.max(1, 1.3 * S));
    }
    g.globalCompositeOperation = 'source-over';
  }
}

  const SRC_BANDS = 64;
  function create(box, kind, opts) {
    opts = opts || {};
    // Pi'de akıcı kalsın diye 0,75 çözünürlükte çizilir, CSS ile ekrana yayılır (ölçüm: Yeşil Damla tam çözünürlükte ~38, 0,75'te ~53 kare/sn)
    RENDER.scale = opts.scale || 0.75;
    const c = document.createElement('canvas');
    c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
    box.appendChild(c);
    const viz = kind === 'blue' ? new NeonGridSpectrum(c, opts.viz) : new ParticleSpectrum(c, opts.viz);
    const bands = new Float32Array(SRC_BANDS);
    let sens = opts.sens || 0.85, alive = true, raf = null, last = 0, lastFeed = 0;
    function feed(s) {
      const b = s && s.bands;
      if (!b || !b.length || !s.src) return;
      lastFeed = performance.now();
      const r = resample(b, SRC_BANDS);
      for (let i = 0; i < SRC_BANDS; i++) bands[i] = clamp01(r[i] * sens);
    }
    function frame(now) {
      raf = alive ? requestAnimationFrame(frame) : null;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60; last = now;
      if (now - lastFeed > 1500) for (let i = 0; i < SRC_BANDS; i++) bands[i] *= 0.9;      // veri kesildi: çubuklar yavaşça iner
      viz.update(bands, dt); viz.render();
    }
    raf = requestAnimationFrame(frame);
    return {
      feed: feed, viz: viz,
      step: function (now) { frame(now); },                    // test / önizleme (arka plan sekmesinde rAF durur)
      snapshot: function (w, h) {
        const s = document.createElement('canvas'); s.width = w || 854; s.height = h || 480;
        s.getContext('2d').drawImage(c, 0, 0, s.width, s.height);
        return s.toDataURL('image/jpeg', 0.86);
      },
      destroy: function () { alive = false; if (raf) cancelAnimationFrame(raf); raf = null; box.innerHTML = ''; },
    };
  }
  window.BarViz = { create: create };
})();
