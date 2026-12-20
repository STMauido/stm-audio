/* Çubuk spektrumları (kaynak: ~/reference/green-spectrum.html, blue-spectrum.html): Canvas 2D.
   Spektrum göstergesinin "neon-green" (Yeşil Damla: sıvı damlalı çubuklar + parçacık bulutu), "neon-blue"
   (Mavi Neon: neon çubuklar + yıldızlı gökyüzü + kayan ızgara) ve "dolphin" (Yunus: su altı, ince camsı çubuklar +
   aralarından sıçrayan yunuslar; kaynak: dolphin-spectrum.html), "meadow" (Çayır: gece çayırı, spektrumla uzayan çimenler, ateş
   böcekleri; meadow-spectrum.html), "ocean" (Okyanus: ufka akan dalga satırları, ay; ocean-spectrum.html) ve "rain-glass"
   (Yağmurlu Cam: buğulu camın ardında ışıklar, cama vuran damlalar; rain-glass-spectrum.html) ve "drop-peak" (Düşen Peak:
   üstten inen çubuklar, çubuk geri çekilince ucundaki peak kopup düşer; drop-peak-spectrum.html) ve "silver" (Gümüş Çubuk:
   geniş, açık mavi-beyaz çubuklar, altları koyulaşan gölge, üstte süzülüp yavaşça inen tepe çizgileri), "terrain" (Yeşil Dağlar: lacivert gece, yarı saydam zümrüt dağlar, ışıldayan noktalar), "dotmatrix" (Nokta Matris) ve "abyss" (Derin Su) temaları (app/viz.js).
   Ses arka uçtan gelir (Live 'levels': 64 bant). Çizim sınıfları kaynak dosyalardan olduğu gibi alındı.
   BarViz.create(kutu, 'green' | 'blue' | 'dolphin' | 'meadow' | 'ocean' | 'rain-glass' | 'drop-peak' | 'silver', {sens, scale}) -> {feed(levels), step(now), snapshot(w, h), destroy()} */
(function () {
  const RENDER = { scale: 1 };              // çizim çözünürlüğü çarpanı (create() ayarlar)
  const VIZ = {
    green: {
    bars: 56,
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
    bars: 60,
    attack: 0.5, decay: 0.1,
    glow: 16,
    gridSpeed: 0.35,
    reflection: 0.28,
    stars: 160,
    },
    dolphin: {
    bars: 128,
    barWidth: 0.62,        // çubuk genişliği (aralığın oranı)
    attack: 0.55, decay: 0.12,
    peakHold: 16, peakFall: 0.005,
    barAlpha: 0.85,        // çubuk opaklığı — düşürürsen arkadaki yunuslar daha çok görünür
    glow: 8,               // 0 = parlama kapalı (en hızlı)
    dolphinAlpha: 0.45,    // yunusların görünürlüğü ("hafif" görünüm)
    dolphinGlow: 0,        // yunus parlaması (gölge bulanıklığı) Pi'de pahalı: kapalı, ince kenar çizgisi yeterli
    maxDolphins: 2,
    spawnMin: 4, spawnMax: 9,   // sn — yunuslar arası süre
    kickThreshold: 0.05,   // bu kadar sert bas vuruşunda erken sıçrar
    swimChance: 0.3,       // sıçramak yerine çubukların arkasında yüzme olasılığı
    rays: 6,               // ışık huzmesi sayısı
    plankton: 90,
    bubbleRate: 0.06, maxBubbles: 120,
    },
    meadow: {
    bands: 64,
    attack: 0.4, decay: 0.08,
    horizon: 0.6,          // ufuk çizgisi (üstten oran)
    frontBlades: 220,      // spektrumla uzayan ön çimen sayısı
    backBlades: 260,       // puslu arka çimenler
    minH: 0.10, maxH: 0.66,  // ön çimen boyu: sessizken / en uzun (önceden 0.55)
    wind: 0.35,            // sürekli rüzgâr salınımı
    seedHeads: 0.12,       // tohum başaklı çimen oranı
    kickThreshold: 0.04,   // bu kadar sert bas → rüzgâr hamlesi
    ambientFlies: 18, maxFlies: 70,
    flyRate: 14,           // tizlerde saniyede doğan ateş böceği
    moonX: 0.78, moonY: 0.22,
    seed: 4,
    },
    ocean: {
    bands: 64,
    attack: 0.5, decay: 0.12,
    horizon: 0.42,         // ufuk çizgisi (üstten oran)
    rows: 38,              // dalga satırı sayısı (Pi'de kasarsa 28)
    stepTime: 0.07,        // sn — spektrum ne sıklıkla bir satır geriye (ufka) akar
    farDepth: 28,          // en uzak satırın derinliği (büyüdükçe satırlar ufka daha çok sıkışır)
    waveHeight: 0.42,      // dalga yüksekliği
    moonX: 0.62, moonY: 0.17,
    seed: 9,
    },
    rain: {
    bars: 48,
    attack: 0.5, decay: 0.1,
    palette: [32, -30, -75, -170], // soldan sağa ışık tonları (hue, kısa yol için eksi): amber → pembe → mor → camgöbeği
    blur: 14,              // arka plan bulanıklığı (büyüdükçe daha bulanık)
    bokeh: 28,             // arka plandaki bokeh daire sayısı
    fog: 0.035,            // cam buğusu
    lens: 7,               // damla içindeki görüntünün ne kadar geniş alanı topladığı
    maxSmall: 450, maxBig: 55,
    rainRate: 6,           // saniyede cama çarpan damla (müzik seviyesiyle artar)
    slideRadius: 10,      // bu yarıçapı geçen damla kendiliğinden kayar (S birimi)
    maxRadius: 16,
    kickThreshold: 0.04, kickSlide: 0.05,   // bas vuruşunda damlaların kayma olasılığı
    },
    'drop-peak': {
    bars: 56,
    barWidth: 0.68,        // çubuk genişliği (aralığın oranı)
    attack: 0.55, decay: 0.16,
    maxLen: 0.9,           // çubuğun inebileceği en uzun mesafe (ekran yüksekliği oranı; kaynakta 0.72)
    hueFrom: 200, hueTo: 320,   // soldan sağa renk: mavi → mor → pembe
    glow: 8,               // 0 = parlama kapalı; Pi'de shadowBlur yerine arkada geniş şerit çizilir
    capHeight: 3,          // peak kalınlığı
    capGap: 2,             // peak ile çubuk ucu arası boşluk
    release: 0.08,         // çubuk ucu bu kadar geri çekilince peak kopar
    cooldown: 0.35,        // sn — aynı çubuktan iki kopma arası en az süre
    minRelease: 0.12,      // çok kısa çubukların peak'i koparılmaz
    startSpeed: 0.6,       // kopunca ilk düşüş hızı
    gravity: 0.016,        // düşüş ivmesi (büyüdükçe daha hızlı düşer)
    trail: 0.06,           // düşen peak'in arkasındaki iz uzunluğu
    fadeSpeed: 3,          // ekranın altına yaklaşınca sönme hızı
    maxDrops: 400,
    },
    silver: {
    bars: 64,
    barWidth: 0.74,        // çubuk genişliği (aralığın oranı)
    attack: 0.5, decay: 0.12,
    maxH: 0.84,            // en uzun çubuk (ekran yüksekliğinin oranı)
    floor: 0.95,           // çubukların oturduğu çizgi (üstten oran): ekranın altına yakın
    peakHold: 0.45,        // sn — tepe çizgisi inmeden önce bekler
    peakFall: 0.35,        // tepe çizgisinin iniş hızı (yükseklik / sn)
    capHeight: 3, capGap: 4,
    shade: 0.42,           // çubuğun alt kısmındaki koyu gölgenin boyu (çubuk boyunun oranı)
    },
    terrain: {
    bands: 72, smooth: 2,
    sharp: 1.6, contrast: 2.2, wide: 6,   // sivrilik: bandın çevresindeki (±wide) ortalamadan farkı büyütülür, tepeler ayrışır, vadiler derinleşir
    height: 0.86,
    attack: 0.5, decay: 0.10,
    lag: [0, 0.07, 0.15],  // dağ katmanları: öndeki anlık, arkadakiler bu kadar (sn) geriden gelir
    step: 0.030,           // her katmanın sağa kayması (genişliğin oranı)
    echoes: 3,             // en arkadaki ince iz çizgileri
    hue: 146, stars: 150, sparks: 90,
    dropBreak: 0.22,       // alttaki iki ışık bu açıklığı geçince (yarı genişliğin oranı) aradaki boyun kopar
    },
    dotmatrix: {
    cols: 44, rows: 30,    // sütun / sütun başına nokta (dikeyde sık: ekranı doldurur)
    fMin: 20, fMax: 20000,
    attack: 0.6, decay: 0.10,
    peakHold: 26, peakFall: 0.004,
    ghost: 0.07, glow: 10,
    colors: [[0, [214, 80, 230], [110, 80, 255]], [.45, [150, 90, 255], [90, 110, 255]], [.62, [120, 200, 240], [90, 170, 255]], [1, [80, 225, 225], [120, 230, 240]]],
    },
    silk: {
    lines: 8,              // kurdele başına ince çizgi (4 kurdele; Pi'de kasarsa 6)
    points: 72, bands: 48,
    attack: 0.6, decay: 0.14,   // hızlı tepki: vuruşta hemen açılır, çabuk toplanır
    x0: 0.04, cy: 0.5,     // yatayda kenar boşluğu (oran), dalganın dikey ortası
    height: 0.44,          // en büyük dalga yüksekliği (ekran yüksekliğinin oranı)
    idle: 0.12,            // sessizken bile hafif dalgalanma
    spread: 2.4,           // çizgiler arası faz yayılımı (büyüdükçe yüzey daha geniş açılır)
    fan: 0.42,             // çizgilerin dikeyde yelpaze gibi açılması (ses arttıkça, bas vuruşunda daha çok)
    speed: 0.7,            // akış hızı (orta sesler hızlandırır)
    bassKick: 1.1, midKick: 2.2, trebleRipple: 0.22,   // bas: boy + açılma, orta: akış hızı + vuruş, tiz: ince titreşim
    lineWidth: 0.55, lineAlpha: 0.55, glowWidth: 3.2, glowAlpha: 0.07, fillAlpha: 0.22,
    },
    abyss: {
    bars: 128, areaH: 0.62, barW: 0.42,
    attack: 0.55, decay: 0.12,
    peakHold: 22, peakFall: 0.0045,
    sparks: 380, bubbles: 70,
    logoW: 0.66, logoY: 0.42, bassGlow: 1,   // yazı genişliği (ekran oranı), dikey konum, basta parlama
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
    this.base = H * 0.975; this.topY = H * 0.08;      // çubuklar ekranın en altından başlar (kaynakta 0.88: altta boşluk kalıyordu); tavan başlığın hemen altı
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
    this.hz = H * 0.80; this.topY = H * 0.08;       // tavan: başlığın hemen altı (önceden 0.12)
    this.x0 = W * 0.025; this.x1 = W * 0.975;          // çubuklar ekranı enine doldurur (önceden 0.09–0.86: yanlarda boşluk)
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

class DolphinSpectrum {
  constructor(canvas, opts = {}) {
    this.c = canvas; this.g = canvas.getContext('2d');
    this.o = { ...VIZ.dolphin, ...opts }; this.n = this.o.bars;
    this.sm = new Smoother(this.n, this.o.attack, this.o.decay);
    this.v = new Float32Array(this.n);
    this.peak = new Float32Array(this.n); this.hold = new Float32Array(this.n);
    this.t = 0; this.bass = 0; this.prevBass = 0;
    this.dolphins = []; this.drops = []; this.bubbles = []; this.plankton = [];
    this.nextSpawn = 1.5; this.sinceSpawn = 0;
    this.resize();
  }
  resize() {
    fitCanvas(this.c);
    const W = this.W = this.c.width, H = this.H = this.c.height;
    this.S = H / 300;
    this.x0 = W * 0.02; this.x1 = W * 0.98;
    this.base = H * 0.97; this.topY = H * 0.08;     // tavan: başlığın hemen altı (önceden 0.14)
    this.slot = (this.x1 - this.x0) / this.n; this.bw = Math.max(1, this.slot * this.o.barWidth);
    const g = this.g;
    this.barGrad = g.createLinearGradient(0, this.topY, 0, this.base);
    this.barGrad.addColorStop(0, 'rgba(200,250,255,.95)');
    this.barGrad.addColorStop(0.25, 'rgba(70,215,240,.9)');
    this.barGrad.addColorStop(0.7, 'rgba(14,120,170,.8)');
    this.barGrad.addColorStop(1, 'rgba(4,50,85,.75)');
    this.bg = g.createLinearGradient(0, 0, 0, H);
    this.bg.addColorStop(0, '#05304d'); this.bg.addColorStop(0.45, '#031c33'); this.bg.addColorStop(1, '#010812');
    this.plankton = Array.from({ length: this.o.plankton }, () => ({
      x: Math.random() * W, y: Math.random() * H, r: (0.4 + Math.random() * 1.2) * this.S,
      vx: (Math.random() - 0.5) * 0.15, vy: (Math.random() - 0.5) * 0.08, ph: Math.random() * 6.28,
    }));
    this.dolphins.length = 0; this.drops.length = 0; this.bubbles.length = 0;
  }
  surfaceY(x) {
    const i = Math.max(0, Math.min(this.n - 1, ((x - this.x0) / this.slot) | 0));
    return this.base - this.v[i] * (this.base - this.topY);
  }

  /* ---------- yunus üretimi ---------- */
  spawn(kind) {
    const W = this.W, H = this.H, o = this.o, dir = Math.random() < 0.5 ? 1 : -1;
    if (kind === 'leap') {
      const span = W * (0.22 + Math.random() * 0.22);
      const x0 = dir > 0 ? W * 0.05 + Math.random() * (W * 0.9 - span) : W * 0.95 - Math.random() * (W * 0.9 - span);
      this.dolphins.push({
        kind, dir, x0, span, s: 0, dur: 2.2 + Math.random() * 1.2,
        yS: H * 1.05, yA: H * (0.05 + Math.random() * 0.2),
        L: H * (0.32 + Math.random() * 0.12), a: o.dolphinAlpha, tail: Math.random() * 6, out: false,
      });
    } else {
      const L = H * (0.18 + Math.random() * 0.1);
      this.dolphins.push({
        kind, dir, s: 0, dur: 9 + Math.random() * 5, L,
        yB: H * (0.72 + Math.random() * 0.14), amp: H * (0.02 + Math.random() * 0.03),
        a: o.dolphinAlpha * 0.6, tail: Math.random() * 6,
      });
    }
    this.sinceSpawn = 0;
    this.nextSpawn = o.spawnMin + Math.random() * (o.spawnMax - o.spawnMin);
  }
  // s (0..1) için konum + yön
  pose(d) {
    if (d.kind === 'leap') {
      const s = d.s;
      const x = d.x0 + d.dir * d.span * s;
      const y = d.yS + (d.yA - d.yS) * 4 * s * (1 - s);
      const ang = Math.atan2((d.yA - d.yS) * 4 * (1 - 2 * s), d.dir * d.span);
      return { x, y, ang };
    }
    const W = this.W, s = d.s, ph = s * Math.PI * 4;
    const sx = d.dir > 0 ? -d.L : W + d.L, ex = d.dir > 0 ? W + d.L : -d.L;
    const x = sx + (ex - sx) * s, y = d.yB + Math.sin(ph) * d.amp;
    const ang = Math.atan2(Math.cos(ph) * d.amp * Math.PI * 4, ex - sx);
    return { x, y, ang };
  }
  splash(x, y, power) {
    const S = this.S, cnt = 10 + (power * 14 | 0);
    for (let i = 0; i < cnt && this.drops.length < 300; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.6;
      const sp = (1.5 + Math.random() * 3.5) * S * (0.6 + power);
      this.drops.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.6 + Math.random() * 0.6, max: 1.2, r: (0.6 + Math.random() * 1.4) * S });
    }
  }

  update(bands, dt) {
    const o = this.o, n = this.n, k = dt * 60, S = this.S, W = this.W, H = this.H;
    const v = this.v = this.sm.step(resample(bands, n), dt);
    for (let i = 0; i < n; i++) {
      if (v[i] >= this.peak[i]) { this.peak[i] = v[i]; this.hold[i] = o.peakHold; }
      else if (this.hold[i] > 0) this.hold[i] -= k;
      else this.peak[i] = Math.max(v[i], this.peak[i] - o.peakFall * k);
    }
    this.t += dt;
    this.prevBass = this.bass;
    let b = 0; for (let i = 0; i < 6; i++) b += v[i]; b /= 6;
    this.bass += (b - this.bass) * Math.min(1, dt * 12);

    // yunus zamanlaması: süre dolunca ya da sert bas vuruşunda
    this.sinceSpawn += dt;
    const kick = this.bass - this.prevBass > o.kickThreshold * dt * 60 && this.sinceSpawn > o.spawnMin * 0.6;
    if (this.dolphins.length < o.maxDolphins && (this.sinceSpawn > this.nextSpawn || kick))
      this.spawn(Math.random() < o.swimChance ? 'swim' : 'leap');

    for (let i = this.dolphins.length - 1; i >= 0; i--) {
      const d = this.dolphins[i];
      d.s += dt / d.dur; d.tail += dt * (d.kind === 'leap' ? 9 : 6);
      if (d.s >= 1) { this.dolphins.splice(i, 1); continue; }
      if (d.kind === 'leap') {
        const p = this.pose(d);
        const nx = p.x + Math.cos(p.ang) * d.L * 0.5, ny = p.y + Math.sin(p.ang) * d.L * 0.5;
        const above = ny < this.surfaceY(nx);
        if (above !== d.out) { d.out = above; this.splash(nx, this.surfaceY(nx), above ? 1 : 0.7); }
      }
    }
    // damlalar
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const p = this.drops[i];
      p.vy += 0.12 * S * k; p.x += p.vx * k; p.y += p.vy * k; p.life -= dt;
      if (p.life <= 0 || p.y > H) { this.drops[i] = this.drops[this.drops.length - 1]; this.drops.pop(); }
    }
    // kabarcıklar: yüksek çubuklardan
    for (let i = 0; i < n; i += 3) {
      if (Math.random() < v[i] * v[i] * o.bubbleRate * k && this.bubbles.length < o.maxBubbles) {
        const x = this.x0 + (i + 0.5) * this.slot, y = this.base - v[i] * (this.base - this.topY);
        this.bubbles.push({ x, y, r: (0.8 + Math.random() * 1.8) * S, vy: -(0.4 + Math.random() * 0.8) * S, ph: Math.random() * 6.28, life: 2 + Math.random() * 2 });
      }
    }
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const p = this.bubbles[i];
      p.ph += dt * 4; p.x += Math.sin(p.ph) * 0.3 * S * k; p.y += p.vy * k; p.life -= dt;
      if (p.life <= 0 || p.y < -5) { this.bubbles[i] = this.bubbles[this.bubbles.length - 1]; this.bubbles.pop(); }
    }
    for (const p of this.plankton) {
      p.x += p.vx * S * k; p.y += p.vy * S * k; p.ph += dt;
      if (p.x < 0) p.x += W; if (p.x > W) p.x -= W; if (p.y < 0) p.y += H; if (p.y > H) p.y -= H;
    }
  }

  /* ---------- yunus silüeti (yerel koordinat: kuyruk -0.5 … burun +0.5) ---------- */
  drawDolphin(d) {
    const g = this.g, p = this.pose(d);
    const fade = Math.min(1, d.s * 8, (1 - d.s) * 8);
    const a = d.a * fade; if (a < 0.01) return;
    const flipY = Math.cos(p.ang) < 0 ? -1 : 1;
    g.save();
    g.translate(p.x, p.y); g.rotate(p.ang); g.scale(d.L, d.L * flipY);
    const ta = Math.sin(d.tail) * 0.28, cs = Math.cos(ta), sn = Math.sin(ta);
    const R = (x, y) => { const dx = x + 0.4; return [-0.4 + dx * cs - y * sn, dx * sn + y * cs]; };
    const q = (cx, cy, x, y, rot) => {
      if (rot) { const c = R(cx, cy), e = R(x, y); g.quadraticCurveTo(c[0], c[1], e[0], e[1]); }
      else g.quadraticCurveTo(cx, cy, x, y);
    };
    g.beginPath();
    g.moveTo(0.52, 0.025);
    q(0.47, 0.0, 0.40, -0.015);       // gaga üstü
    q(0.36, -0.085, 0.24, -0.105);    // alın
    q(0.12, -0.13, 0.04, -0.125);     // sırt
    q(-0.02, -0.17, -0.11, -0.26);    // sırt yüzgeci ön kenar
    q(-0.09, -0.17, -0.14, -0.11);    // sırt yüzgeci arka kenar
    q(-0.28, -0.07, -0.40, -0.022);   // kuyruk sapı
    q(-0.47, -0.03, -0.58, -0.12, true);  // üst kuyruk kanadı
    q(-0.54, -0.04, -0.53, 0.0, true);    // kuyruk çentiği
    q(-0.54, 0.04, -0.58, 0.12, true);    // alt kuyruk kanadı
    q(-0.47, 0.03, -0.40, 0.025, true);
    q(-0.22, 0.10, 0.06, 0.105);      // karın
    q(0.04, 0.16, -0.03, 0.22);       // göğüs yüzgeci
    q(0.09, 0.17, 0.15, 0.10);
    q(0.32, 0.09, 0.42, 0.045);       // çene
    q(0.48, 0.035, 0.52, 0.025);
    g.closePath();
    const gr = g.createLinearGradient(0, -0.15, 0, 0.12);
    gr.addColorStop(0, `rgba(120,185,215,${a})`);
    gr.addColorStop(1, `rgba(215,240,255,${a})`);
    if (this.o.dolphinGlow > 0) { g.shadowColor = `rgba(120,220,255,${a})`; g.shadowBlur = this.o.dolphinGlow * this.S; }
    g.fillStyle = gr; g.fill();
    g.shadowBlur = 0;
    g.lineWidth = 1.2 / d.L; g.strokeStyle = `rgba(210,245,255,${a * 0.7})`; g.stroke();
    g.restore();
  }

  render() {
    const g = this.g, W = this.W, H = this.H, S = this.S, n = this.n, v = this.v, o = this.o;
    const span = this.base - this.topY, bw = this.bw, t = this.t;
    g.globalCompositeOperation = 'source-over'; g.shadowBlur = 0; g.globalAlpha = 1;
    g.fillStyle = this.bg; g.fillRect(0, 0, W, H);

    // ışık huzmeleri
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < o.rays; i++) {
      const cx = W * (0.1 + i / o.rays * 0.9) + Math.sin(t * 0.13 + i * 1.7) * W * 0.05;
      const wTop = W * 0.02, wBot = W * (0.08 + 0.04 * Math.sin(i * 2.3));
      const a = (0.05 + 0.04 * Math.sin(t * 0.4 + i * 2.1)) * (0.7 + this.bass * 0.6);
      const rg = g.createLinearGradient(0, 0, 0, H * 0.9);
      rg.addColorStop(0, `rgba(140,220,255,${a})`); rg.addColorStop(1, 'rgba(140,220,255,0)');
      g.fillStyle = rg; g.beginPath();
      g.moveTo(cx - wTop, 0); g.lineTo(cx + wTop, 0);
      g.lineTo(cx + wBot + W * 0.08, H * 0.9); g.lineTo(cx - wBot + W * 0.08, H * 0.9); g.closePath(); g.fill();
    }
    // plankton
    for (const p of this.plankton) {
      g.fillStyle = `rgba(170,230,255,${0.15 + 0.15 * Math.sin(p.ph * 2)})`;
      g.beginPath(); g.arc(p.x, p.y, p.r, 0, 6.2832); g.fill();
    }
    g.globalCompositeOperation = 'source-over';

    // yunuslar (çubukların arkasında)
    for (const d of this.dolphins) this.drawDolphin(d);

    // çubuklar
    const path = new Path2D();
    for (let i = 0; i < n; i++) {
      const bh = Math.max(1.5 * S, v[i] * span), x = this.x0 + i * this.slot + (this.slot - bw) / 2;
      path.rect(x, this.base - bh, bw, bh);
    }
    // parlama: gölge bulanıklığı (shadowBlur) Pi'de pahalı; yerine çubukların çevresinde yarı saydam hale
    if (o.glow > 0) {
      const e = o.glow * S * 0.25;
      g.globalCompositeOperation = 'lighter'; g.fillStyle = 'rgba(50,190,240,.13)'; g.beginPath();
      for (let i = 0; i < n; i++) {
        const bh = Math.max(1.5 * S, v[i] * span), x = this.x0 + i * this.slot + (this.slot - bw) / 2;
        g.rect(x - e, this.base - bh - e, bw + 2 * e, bh + e);
      }
      g.fill(); g.globalCompositeOperation = 'source-over';
    }
    g.globalAlpha = o.barAlpha; g.fillStyle = this.barGrad; g.fill(path);
    g.globalAlpha = 1;

    // tepe parlaklıkları + tepe noktaları
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = 'rgba(220,252,255,.8)';
    for (let i = 0; i < n; i++) {
      const x = this.x0 + i * this.slot + (this.slot - bw) / 2;
      const y = this.base - Math.max(1.5 * S, v[i] * span);
      g.fillRect(x, y, bw, Math.max(1, S));
      const py = this.base - this.peak[i] * span - 3 * S;
      g.fillRect(x, py, bw, Math.max(1, 0.9 * S));
    }
    // kabarcıklar
    g.strokeStyle = 'rgba(190,240,255,.5)'; g.lineWidth = Math.max(1, 0.6 * S);
    for (const p of this.bubbles) {
      g.globalAlpha = Math.min(1, p.life);
      g.beginPath(); g.arc(p.x, p.y, p.r, 0, 6.2832); g.stroke();
    }
    // su damlaları
    for (const p of this.drops) {
      g.globalAlpha = Math.min(1, p.life * 2) * 0.8;
      g.fillStyle = 'rgba(200,245,255,1)';
      g.beginPath(); g.arc(p.x, p.y, p.r, 0, 6.2832); g.fill();
    }
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  }
}

class MeadowSpectrum {
  constructor(canvas, opts = {}) {
    this.c = canvas; this.g = canvas.getContext('2d');
    this.o = { ...VIZ.meadow, ...opts }; this.n = this.o.bands;
    this.sm = new Smoother(this.n, this.o.attack, this.o.decay);
    this.v = new Float32Array(this.n);
    this.t = 0; this.bass = 0; this.prevBass = 0; this.treble = 0; this.level = 0; this.gust = 0;
    this.flies = [];
    this.glow = (() => {
      const c = document.createElement('canvas'); c.width = c.height = 64;
      const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,255,210,1)'); gr.addColorStop(0.12, 'rgba(230,255,120,.9)');
      gr.addColorStop(0.35, 'rgba(190,255,80,.28)'); gr.addColorStop(1, 'rgba(160,255,60,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return c;
    })();
    this.resize();
  }
  resize() {
    fitCanvas(this.c);
    const W = this.W = this.c.width, H = this.H = this.c.height, S = this.S = H / 300;
    const hz = this.hz = H * this.o.horizon, rnd = mulberry32(this.o.seed), g = this.g;
    this.sky = g.createLinearGradient(0, 0, 0, hz);
    this.sky.addColorStop(0, '#0a0b26'); this.sky.addColorStop(0.45, '#2b1c48');
    this.sky.addColorStop(0.8, '#a8506a'); this.sky.addColorStop(1, '#f0995a');
    this.field = g.createLinearGradient(0, hz, 0, H);
    this.field.addColorStop(0, '#2a1a30'); this.field.addColorStop(0.4, '#120c18'); this.field.addColorStop(1, '#050408');
    this.stars = Array.from({ length: 90 }, () => ({ x: rnd() * W, y: Math.pow(rnd(), 2) * hz * 0.6, r: (0.3 + rnd() * 0.8) * S, ph: rnd() * 6.28 }));
    // uzak tepeler + ağaç hattı
    const hill = (base, amp, f1, f2, ph) => Array.from({ length: 81 }, (_, i) => {
      const x = i / 80 * W; return [x, base - amp * (0.6 * Math.sin(i / 80 * f1 + ph) + 0.4 * Math.sin(i / 80 * f2 + ph * 2))];
    });
    this.hills = [
      { pts: hill(hz - H * 0.04, H * 0.05, 5, 13, 1.1), col: 'rgba(110,60,110,.55)' },
      { pts: hill(hz - H * 0.01, H * 0.035, 7, 17, 2.7), col: 'rgba(60,32,70,.85)' },
    ];
    this.treeline = [];
    for (let x = -W * 0.02; x < W * 1.02; x += W * (0.006 + rnd() * 0.012)) {
      const dense = 0.5 + 0.5 * Math.sin(x / W * 9 + 1.3);
      if (rnd() > 0.35 + dense * 0.6) continue;
      this.treeline.push({ x, r: H * (0.012 + rnd() * 0.022) * (0.6 + dense), h: H * (0.02 + rnd() * 0.05) * (0.5 + dense) });
    }
    // çimen yaprakları: arka (sakin) + ön (spektrum)
    const blades = (count, layer) => Array.from({ length: count }, (_, i) => {
      const xn = (i + rnd() * 0.9) / count;
      return { xn, band: Math.min(this.n - 1, xn * this.n | 0), hm: 0.55 + rnd() * 0.6, w: (0.8 + rnd() * 1.4) * S * (layer ? 1.4 : 0.9),
               lean: (rnd() - 0.5) * 0.35, ph: rnd() * 6.28, seed: rnd() < this.o.seedHeads, layer };
    });
    this.back = blades(this.o.backBlades, 0);
    this.front = blades(this.o.frontBlades, 1);
    this.flies.length = 0;
    for (let i = 0; i < this.o.ambientFlies; i++) this.addFly(rnd() * W, hz + rnd() * (H - hz), true);
  }
  addFly(x, y, ambient) {
    if (this.flies.length >= this.o.maxFlies) return;
    this.flies.push({ x, y, ax: Math.random() * 100, ay: Math.random() * 100, sp: 0.4 + Math.random() * 0.8,
      blink: Math.random() * 6, rate: 0.6 + Math.random() * 1.4, life: ambient ? 1e9 : 4 + Math.random() * 5, max: 9,
      size: (0.7 + Math.random() * 0.8) * this.S, rise: ambient ? 0 : -(0.15 + Math.random() * 0.3) * this.S });
  }
  update(bands, dt) {
    const o = this.o, n = this.n, k = dt * 60, W = this.W, H = this.H, S = this.S;
    const v = this.v = this.sm.step(resample(bands, n), dt);
    let s = 0, b = 0, tr = 0;
    for (let i = 0; i < n; i++) s += v[i];
    for (let i = 0; i < 6; i++) b += v[i];
    for (let i = n * 0.65 | 0; i < n; i++) tr += v[i];
    this.level += (s / n - this.level) * Math.min(1, dt * 4);
    this.prevBass = this.bass; this.bass += (b / 6 - this.bass) * Math.min(1, dt * 12);
    this.treble += (tr / (n - (n * 0.65 | 0)) - this.treble) * Math.min(1, dt * 8);
    // bas vuruşu → rüzgâr hamlesi
    if (this.bass - this.prevBass > o.kickThreshold * k) this.gust = Math.min(1.5, this.gust + 0.6);
    this.gust *= Math.pow(0.97, k);
    this.t += dt;
    // tizlerde uzun çimen uçlarından ateş böceği
    const exp = this.treble * this.treble * o.flyRate * dt;
    let cnt = Math.floor(exp) + (Math.random() < exp % 1 ? 1 : 0);
    while (cnt--) {
      const bl = this.front[Math.random() * this.front.length | 0];
      const h = this.bladeH(bl);
      this.addFly(bl.xn * W, H - h, false);
    }
    for (let i = this.flies.length - 1; i >= 0; i--) {
      const f = this.flies[i];
      f.ax += dt * f.sp; f.ay += dt * f.sp * 1.3; f.blink += dt * f.rate; f.life -= dt;
      f.x += (Math.sin(f.ax * 1.7) + Math.sin(f.ax * 0.6 + 2)) * 0.35 * S * k + this.gust * 0.6 * S * k;
      f.y += (Math.cos(f.ay * 1.3) * 0.3 * S + f.rise) * k;
      if (f.x < -20) f.x += W + 40; if (f.x > W + 20) f.x -= W + 40;
      if (f.y > H) f.y = H - 5;
      if (f.life <= 0 || f.y < this.hz * 0.4) { this.flies[i] = this.flies[this.flies.length - 1]; this.flies.pop(); }
    }
  }
  bladeH(bl) {
    const H = this.H;
    if (bl.layer === 0) return H * (0.08 + 0.05 * bl.hm + this.level * 0.06);
    return H * (this.o.minH + this.v[bl.band] * this.o.maxH) * bl.hm;
  }
  bladePath(p, bl, dx) {
    const W = this.W, H = this.H, t = this.t;
    const x = bl.xn * W + dx, h = this.bladeH(bl);
    const wind = Math.sin(bl.xn * 7 + t * 1.1) * 0.5 + Math.sin(bl.xn * 19 - t * 1.9 + bl.ph) * 0.25;
    const bend = (bl.lean + wind * this.o.wind + this.gust * 0.5) * h * 0.45;
    const w = bl.w, tipX = x + bend, tipY = H - h;
    p.moveTo(x - w, H + 2);
    p.quadraticCurveTo(x - w * 0.6 + bend * 0.15, H - h * 0.55, tipX, tipY);
    p.quadraticCurveTo(x + w * 0.6 + bend * 0.2, H - h * 0.5, x + w, H + 2);
    p.closePath();
    return [tipX, tipY];
  }
  render() {
    const g = this.g, W = this.W, H = this.H, S = this.S, hz = this.hz, t = this.t, o = this.o;
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    g.fillStyle = this.sky; g.fillRect(0, 0, W, hz + 2);
    for (const st of this.stars) {
      g.fillStyle = `rgba(255,240,255,${0.25 + 0.3 * Math.sin(t * 1.3 + st.ph)})`;
      g.fillRect(st.x, st.y, st.r * 1.5, st.r * 1.5);
    }
    // ay
    const mx = W * o.moonX, my = H * o.moonY, mr = H * 0.06;
    g.globalCompositeOperation = 'lighter';
    const halo = g.createRadialGradient(mx, my, mr * 0.8, mx, my, mr * 6);
    halo.addColorStop(0, 'rgba(255,230,210,.22)'); halo.addColorStop(1, 'rgba(255,200,200,0)');
    g.fillStyle = halo; g.fillRect(mx - mr * 6, my - mr * 6, mr * 12, mr * 12);
    g.globalCompositeOperation = 'source-over';
    const moon = g.createRadialGradient(mx - mr * 0.3, my - mr * 0.3, 0, mx, my, mr);
    moon.addColorStop(0, '#fff6ea'); moon.addColorStop(1, '#f1d2c0');
    g.fillStyle = moon; g.beginPath(); g.arc(mx, my, mr, 0, 6.2832); g.fill();
    g.fillStyle = 'rgba(200,170,170,.25)';
    g.beginPath(); g.arc(mx + mr * 0.25, my + mr * 0.1, mr * 0.22, 0, 6.2832); g.fill();
    g.beginPath(); g.arc(mx - mr * 0.3, my + mr * 0.35, mr * 0.13, 0, 6.2832); g.fill();
    // ufuk ışıması
    g.globalCompositeOperation = 'lighter';
    const sun = g.createRadialGradient(W * 0.3, hz, 0, W * 0.3, hz, W * 0.5);
    sun.addColorStop(0, `rgba(255,150,80,${0.25 + this.level * 0.15})`); sun.addColorStop(1, 'rgba(255,120,80,0)');
    g.fillStyle = sun; g.fillRect(0, hz - W * 0.5, W, W * 0.5);
    g.globalCompositeOperation = 'source-over';
    // tepeler + ağaçlar
    for (const hl of this.hills) {
      g.fillStyle = hl.col; g.beginPath(); g.moveTo(0, hz + 2);
      for (const p of hl.pts) g.lineTo(p[0], p[1]); g.lineTo(W, hz + 2); g.closePath(); g.fill();
    }
    g.fillStyle = '#1c1124'; g.beginPath();
    for (const tr of this.treeline) {              // her ağaç: üst üste binen taç kümeleri
      const blobs = [[0, 1, 1], [-0.65, 0.62, 0.78], [0.62, 0.55, 0.72], [-0.25, 0.3, 0.85], [0.3, 0.25, 0.8]];
      for (const [dx, dy, rr] of blobs) {
        const cx = tr.x + dx * tr.r, cy = hz - tr.h * dy, r = tr.r * rr;
        g.moveTo(cx + r, cy); g.arc(cx, cy, r, 0, 6.2832);
      }
      g.rect(tr.x - tr.r * 0.9, hz - tr.h * 0.3, tr.r * 1.8, tr.h * 0.3 + 2);
    }
    g.fill();
    // çayır zemini + sis
    g.fillStyle = this.field; g.fillRect(0, hz, W, H - hz);
    const mist = g.createLinearGradient(0, hz - H * 0.02, 0, hz + H * 0.12);
    mist.addColorStop(0, 'rgba(230,160,170,0)'); mist.addColorStop(0.4, `rgba(220,150,170,${0.18 + 0.05 * Math.sin(t * 0.3)})`);
    mist.addColorStop(1, 'rgba(200,140,170,0)');
    g.fillStyle = mist; g.fillRect(0, hz - H * 0.02, W, H * 0.14);

    // arka çimenler (puslu)
    const back = new Path2D();
    for (const bl of this.back) this.bladePath(back, bl, 0);
    g.fillStyle = '#2a1830'; g.fill(back);

    // ön çimenler: önce sıcak kenar ışığı, sonra koyu gövde → arkadan aydınlatılmış görünüm
    const rim = new Path2D(), body = new Path2D(), tips = [];
    for (const bl of this.front) {
      this.bladePath(rim, bl, -0.9 * S);
      tips.push([this.bladePath(body, bl, 0), bl]);
    }
    g.fillStyle = `rgba(255,150,100,${0.45 + this.level * 0.3})`; g.fill(rim);
    g.fillStyle = '#07050b'; g.fill(body);
    // tohum başakları
    for (const [[x, y], bl] of tips) {
      if (!bl.seed) continue;
      g.fillStyle = '#0b070f';
      g.beginPath(); g.ellipse(x, y, bl.w * 0.9, bl.w * 2.6, 0.2, 0, 6.2832); g.fill();
      g.fillStyle = `rgba(255,170,120,${0.3 + this.level * 0.3})`;
      g.beginPath(); g.ellipse(x - 0.6 * S, y, bl.w * 0.4, bl.w * 2.2, 0.2, 0, 6.2832); g.fill();
    }

    // ateş böcekleri
    g.globalCompositeOperation = 'lighter';
    for (const f of this.flies) {
      const pulse = Math.max(0, Math.sin(f.blink * Math.PI)) ** 3;
      const a = (0.3 + 0.7 * pulse) * Math.min(1, f.life) * (0.85 + this.level * 0.5);
      if (a < 0.03) continue;
      const r = f.size * (8 + 6 * pulse);
      g.globalAlpha = Math.min(1, a);
      g.drawImage(this.glow, f.x - r, f.y - r, r * 2, r * 2);
    }
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  }
}

class OceanSpectrum {
  constructor(canvas, opts = {}) {
    this.c = canvas; this.g = canvas.getContext('2d');
    this.o = { ...VIZ.ocean, ...opts }; this.n = this.o.bands;
    this.sm = new Smoother(this.n, this.o.attack, this.o.decay);
    this.v = new Float32Array(this.n);
    this.hist = Array.from({ length: this.o.rows + 1 }, () => new Float32Array(this.n));
    this.head = 0; this.acc = 0;
    this.t = 0; this.level = 0; this.bass = 0;
    this.resize();
  }
  resize() {
    fitCanvas(this.c);
    const W = this.W = this.c.width, H = this.H = this.c.height, S = this.S = H / 300, g = this.g;
    const hz = this.hz = H * this.o.horizon, rnd = mulberry32(this.o.seed);
    this.sky = g.createLinearGradient(0, 0, 0, hz);
    this.sky.addColorStop(0, '#02040c'); this.sky.addColorStop(0.7, '#0a1530'); this.sky.addColorStop(1, '#1a2a4c');
    this.stars = Array.from({ length: 160 }, () => ({ x: rnd() * W, y: Math.pow(rnd(), 1.3) * hz * 0.92, r: (0.3 + rnd() * 0.9) * S, ph: rnd() * 6.28, sp: 0.5 + rnd() * 2 }));
    this.clouds = Array.from({ length: 7 }, () => ({ x: rnd(), y: 0.12 + rnd() * 0.5, w: 0.15 + rnd() * 0.25, h: 0.02 + rnd() * 0.03, sp: 0.002 + rnd() * 0.004 }));
    this.M = Math.max(40, Math.min(140, W / (8 * S) | 0));   // satır başına nokta
  }
  sample(arr, xn) {
    const p = xn * (this.n - 1), a = p | 0, b = Math.min(this.n - 1, a + 1), f = p - a;
    return arr[a] * (1 - f) + arr[b] * f;
  }
  update(bands, dt) {
    const o = this.o, n = this.n;
    const v = this.v = this.sm.step(resample(bands, n), dt);
    let s = 0, b = 0; for (let i = 0; i < n; i++) s += v[i]; for (let i = 0; i < 6; i++) b += v[i];
    this.level += (s / n - this.level) * Math.min(1, dt * 4);
    this.bass += (b / 6 - this.bass) * Math.min(1, dt * 10);
    this.t += dt;
    // en öndeki satır sürekli güncel spektrumu taşır; belli aralıkla geçmişe itilir
    this.hist[this.head].set(v);
    this.acc += dt;
    while (this.acc >= o.stepTime) {
      this.acc -= o.stepTime;
      this.head = (this.head + 1) % this.hist.length;
      this.hist[this.head].set(v);
    }
  }
  render() {
    const g = this.g, W = this.W, H = this.H, S = this.S, hz = this.hz, t = this.t, o = this.o;
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    g.fillStyle = this.sky; g.fillRect(0, 0, W, hz + 1);
    for (const st of this.stars) {
      g.fillStyle = `rgba(220,230,255,${0.35 + 0.35 * Math.sin(t * st.sp + st.ph)})`;
      g.fillRect(st.x, st.y, st.r * 1.5, st.r * 1.5);
    }
    // ay + hale
    const mx = W * o.moonX, my = H * o.moonY, mr = H * 0.075;
    g.globalCompositeOperation = 'lighter';
    const halo = g.createRadialGradient(mx, my, mr, mx, my, mr * 7);
    halo.addColorStop(0, 'rgba(190,210,255,.28)'); halo.addColorStop(1, 'rgba(160,190,255,0)');
    g.fillStyle = halo; g.fillRect(mx - mr * 7, my - mr * 7, mr * 14, mr * 14);
    g.globalCompositeOperation = 'source-over';
    const moon = g.createRadialGradient(mx - mr * 0.3, my - mr * 0.3, 0, mx, my, mr);
    moon.addColorStop(0, '#ffffff'); moon.addColorStop(1, '#d8e2f5');
    g.fillStyle = moon; g.beginPath(); g.arc(mx, my, mr, 0, 6.2832); g.fill();
    g.fillStyle = 'rgba(150,165,200,.22)';
    g.beginPath(); g.arc(mx + mr * 0.3, my - mr * 0.1, mr * 0.25, 0, 6.2832); g.fill();
    g.beginPath(); g.arc(mx - mr * 0.25, my + mr * 0.35, mr * 0.16, 0, 6.2832); g.fill();
    // ince bulutlar (ay önünden geçer)
    for (const cl of this.clouds) {
      const x = ((cl.x + t * cl.sp) % 1.4) * W - W * 0.2, y = cl.y * hz, w = cl.w * W, h = cl.h * H;
      const gr = g.createRadialGradient(x, y, 0, x, y, w * 0.5);
      gr.addColorStop(0, 'rgba(60,75,110,.35)'); gr.addColorStop(1, 'rgba(60,75,110,0)');
      g.save(); g.translate(x, y); g.scale(1, h / w); g.translate(-x, -y);
      g.fillStyle = gr; g.fillRect(x - w * 0.5, y - w * 0.5, w, w); g.restore();
    }
    // ufuk pusu
    const haze = g.createLinearGradient(0, hz - H * 0.05, 0, hz + H * 0.02);
    haze.addColorStop(0, 'rgba(60,80,130,0)'); haze.addColorStop(1, 'rgba(70,95,150,.5)');
    g.fillStyle = haze; g.fillRect(0, hz - H * 0.05, W, H * 0.07);

    // deniz tabanı (en uzak satırın arkası)
    const seaBg = g.createLinearGradient(0, hz, 0, H);
    seaBg.addColorStop(0, '#1d3058'); seaBg.addColorStop(0.15, '#0e1a36'); seaBg.addColorStop(1, '#040812');
    g.fillStyle = seaBg; g.fillRect(0, hz, W, H - hz);
    // deniz: arkadan öne satır satır (ressam algoritması)
    const R = o.rows, L = this.hist.length, frac = this.acc / o.stepTime, M = this.M;
    const sea = H - hz, mxn = o.moonX;
    for (let r = R - 1; r >= 0; r--) {
      const z = Math.exp((r + frac) * Math.log(o.farDepth) / R);   // derinlik (üstel)
      const persp = 1 / z, y0 = hz + sea * persp;      // satırın taban çizgisi
      if (y0 < hz + 0.5) continue;
      const arr = this.hist[(this.head - r + L * 4) % L];
      const amp = sea * o.waveHeight * persp;
      const near = 1 - r / R;
      g.beginPath();
      const pts = new Float32Array((M + 1) * 2);
      for (let i = 0; i <= M; i++) {
        const xn = i / M, x = xn * W;
        const base = Math.sin(xn * 9 + t * 0.9 + r * 0.7) * 0.18 + Math.sin(xn * 23 - t * 1.4 + r * 1.3) * 0.08;
        const spec = this.sample(arr, xn);
        const y = y0 - amp * (spec * (0.85 + 0.15 * Math.sin(xn * 40 + r)) + base * (0.5 + this.level));
        pts[i * 2] = x; pts[i * 2 + 1] = y;
        i ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      // satırın altını doldur (arkadaki satırları örter)
      const yb = Math.min(H, y0 + sea * persp * 0.35 + 2);
      g.lineTo(W, yb); g.lineTo(0, yb); g.closePath();
      const far = 1 - near;
      const fg = g.createLinearGradient(0, y0 - amp, 0, y0 + sea * persp * 0.25 + 2);
      fg.addColorStop(0, `rgb(${22 + 30 * far | 0},${38 + 44 * far | 0},${70 + 60 * far | 0})`);
      fg.addColorStop(1, `rgb(${3 + 20 * far | 0},${7 + 30 * far | 0},${16 + 46 * far | 0})`);
      g.fillStyle = fg; g.fill();
      // dalga sırtı: ay yoluna yakın kısımlar parlak
      const pw = 0.06 + near * 0.16;                    // ay yolu genişliği öne doğru açılır
      const gr = g.createLinearGradient(0, 0, W, 0);
      const base = 0.05 + near * 0.16;
      gr.addColorStop(0, `rgba(120,160,230,${base})`);
      gr.addColorStop(Math.max(0, mxn - pw), `rgba(140,175,240,${base + 0.08})`);
      gr.addColorStop(mxn, `rgba(235,242,255,${Math.min(1, 0.15 + near * near * 0.8)})`);
      gr.addColorStop(Math.min(1, mxn + pw), `rgba(140,175,240,${base + 0.08})`);
      gr.addColorStop(1, `rgba(120,160,230,${base})`);
      g.strokeStyle = gr; g.lineWidth = Math.max(0.6, (0.3 + near * 1.6) * S);
      g.beginPath();
      for (let i = 0; i <= M; i++) i ? g.lineTo(pts[i * 2], pts[i * 2 + 1]) : g.moveTo(pts[0], pts[1]);
      g.stroke();
      // ay yolunda parıltılar
      g.globalCompositeOperation = 'lighter';
      const sparks = 2 + near * 7 | 0;
      for (let k = 0; k < sparks; k++) {
        const ph = Math.sin(t * (2 + k) + r * 3.1 + k * 1.7);
        if (ph < 0.55) continue;
        const xn = mxn + Math.sin(r * 12.9898 + k * 78.233) * pw * 0.9;
        const i = Math.max(0, Math.min(M, Math.round(xn * M)));
        const len = (2 + near * 9) * S * (ph - 0.5) * 2;
        g.fillStyle = `rgba(255,255,255,${(ph - 0.55) * 1.8})`;
        g.fillRect(pts[i * 2] - len / 2, pts[i * 2 + 1] - 0.5 * S, len, Math.max(1, (0.6 + near) * S));
      }
      g.globalCompositeOperation = 'source-over';
    }
    // ay yolunun su üstündeki yumuşak ışığı
    g.globalCompositeOperation = 'lighter';
    g.save(); g.beginPath(); g.rect(0, hz, W, H - hz); g.clip();
    const ry = H - hz, rx = W * 0.14;
    const el = g.createRadialGradient(mx, hz, 0, mx, hz, ry);
    el.addColorStop(0, 'rgba(180,205,255,.22)'); el.addColorStop(0.5, 'rgba(160,190,255,.07)'); el.addColorStop(1, 'rgba(160,190,255,0)');
    g.translate(mx, hz); g.scale(rx / ry, 1); g.translate(-mx, -hz);
    g.fillStyle = el; g.fillRect(mx - ry, hz, ry * 2, ry); g.restore();
    g.globalCompositeOperation = 'source-over';
  }
}

class RainGlassSpectrum {
  constructor(canvas, opts = {}) {
    this.c = canvas; this.g = canvas.getContext('2d');
    this.o = { ...VIZ.rain, ...opts }; this.n = this.o.bars;
    this.sm = new Smoother(this.n, this.o.attack, this.o.decay);
    this.v = new Float32Array(this.n);
    this.t = 0; this.bass = 0; this.prevBass = 0; this.level = 0;
    this.low = document.createElement('canvas');   // çok bulanık arka plan
    this.mid = document.createElement('canvas');   // damla içinden görünen (daha net)
    this.smallLayer = document.createElement('canvas');
    this.smallDirty = true; this.smallTimer = 0;
    this.resize();
  }
  resize() {
    fitCanvas(this.c);
    const W = this.W = this.c.width, H = this.H = this.c.height; this.S = H / 300;
    this.low.width = Math.max(8, W / this.o.blur | 0); this.low.height = Math.max(4, H / this.o.blur | 0);
    this.mid.width = W / 2 | 0; this.mid.height = H / 2 | 0;
    this.smallLayer.width = W; this.smallLayer.height = H;
    const rnd = mulberry32(5);
    this.bokeh = Array.from({ length: this.o.bokeh }, () => ({
      x: rnd(), y: 0.15 + rnd() * 0.7, r: 0.04 + rnd() * 0.09, sp: (rnd() - 0.5) * 0.01, ph: rnd() * 6.28 }));
    this.small = []; this.big = [];
    for (let i = 0; i < this.o.maxSmall * 0.7; i++) this.addSmall(Math.random() * W, Math.random() * H);
    for (let i = 0; i < this.o.maxBig * 0.85; i++) this.addBig(Math.random() * W, Math.random() * H * 0.9);
    this.smallDirty = true;
  }
  hueAt(x) {   // amber → pembe → camgöbeği şehir paleti
    const p = this.o.palette, f = x * (p.length - 1), i = Math.min(p.length - 2, f | 0), k = f - i;
    return p[i] + (p[i + 1] - p[i]) * k;
  }
  addSmall(x, y, r) {
    if (this.small.length >= this.o.maxSmall) this.small.splice(Math.random() * this.small.length | 0, 1);
    this.small.push({ x, y, r: r || (0.5 + Math.random() * 1.6) * this.S });
    this.smallDirty = true;
  }
  addBig(x, y, r) {
    if (this.big.length >= this.o.maxBig) return;
    this.big.push({ x, y, r: r || (3.5 + Math.pow(Math.random(), 1.6) * 7) * this.S, vy: 0, target: 0, timer: 0, sliding: false, trail: 0 });
  }

  /* arka sahne: neon sütunlar + bokeh (bulanıklık için küçük canvas'a çizilir) */
  drawScene(cv) {
    const g = cv.getContext('2d'), w = cv.width, h = cv.height, n = this.n, v = this.v, t = this.t;
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#07040f'); bg.addColorStop(0.6, '#0d0a1c'); bg.addColorStop(1, '#140a14');
    g.globalCompositeOperation = 'source-over'; g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'lighter';
    // bokeh daireleri
    for (const b of this.bokeh) {
      const x = ((b.x + t * b.sp) % 1 + 1) % 1, lv = v[Math.min(n - 1, x * n | 0)];
      const hue = this.hueAt(x), r = b.r * h * (0.8 + lv * 0.6);
      const gr = g.createRadialGradient(x * w, b.y * h, 0, x * w, b.y * h, r);
      const a = 0.05 + lv * 0.28 * (0.7 + 0.3 * Math.sin(t * 0.7 + b.ph));
      gr.addColorStop(0, `hsla(${hue},90%,65%,${a})`); gr.addColorStop(0.85, `hsla(${hue},90%,60%,${a * 0.8})`);
      gr.addColorStop(1, `hsla(${hue},90%,60%,0)`);
      g.fillStyle = gr; g.fillRect(x * w - r, b.y * h - r, r * 2, r * 2);
    }
    // spektrum: neon ışık sütunları
    const slot = w / n, bw = slot * 0.55;
    for (let i = 0; i < n; i++) {
      const x = i / (n - 1), hue = this.hueAt(x), bh = (0.04 + v[i] * 0.88) * h;     // tavan %92 (önceden %84)
      const gr = g.createLinearGradient(0, h - bh, 0, h);
      gr.addColorStop(0, `hsla(${hue},100%,72%,.95)`); gr.addColorStop(1, `hsla(${hue + 15},100%,45%,.5)`);
      g.fillStyle = gr; g.fillRect(i * slot + (slot - bw) / 2, h - bh, bw, bh);
    }
    // zemin yansıması gibi alt ışıma
    const fl = g.createLinearGradient(0, h * 0.75, 0, h);
    fl.addColorStop(0, 'rgba(255,140,80,0)'); fl.addColorStop(1, `rgba(255,120,90,${0.08 + this.level * 0.15})`);
    g.fillStyle = fl; g.fillRect(0, h * 0.75, w, h * 0.25);
    g.globalCompositeOperation = 'source-over';
  }

  update(bands, dt) {
    const o = this.o, n = this.n, S = this.S, W = this.W, H = this.H, k = dt * 60;
    const v = this.v = this.sm.step(resample(bands, n), dt);
    let s = 0, b = 0; for (let i = 0; i < n; i++) s += v[i]; for (let i = 0; i < 6; i++) b += v[i];
    this.level += (s / n - this.level) * Math.min(1, dt * 4);
    this.prevBass = this.bass; this.bass += (b / 6 - this.bass) * Math.min(1, dt * 12);
    const kick = this.bass - this.prevBass > o.kickThreshold * k;
    this.t += dt;

    // cama yeni çarpan yağmur
    const rate = o.rainRate * (0.4 + this.level) * dt;
    let cnt = Math.floor(rate) + (Math.random() < rate % 1 ? 1 : 0);
    while (cnt--) {
      if (Math.random() < 0.6) this.addSmall(Math.random() * W, Math.random() * H);
      else this.addBig(Math.random() * W, Math.random() * H * 0.85);
    }
    // büyük damlalar: dur-kalk kayma, iz bırakma, birleşme
    for (let i = this.big.length - 1; i >= 0; i--) {
      const d = this.big[i];
      if (!d.sliding && (d.r > o.slideRadius * S || (kick && Math.random() < o.kickSlide))) d.sliding = true;
      if (d.sliding) {
        d.timer -= dt;
        if (d.timer <= 0) { d.target = (Math.random() < 0.15 ? 0 : (0.6 + Math.random() * 2.2)) * S * (d.r / (5 * S)); d.timer = 0.15 + Math.random() * 0.4; }
        d.vy += (d.target - d.vy) * Math.min(1, dt * 6);
        const dy = d.vy * k; d.y += dy; d.x += (Math.random() - 0.5) * 0.4 * S * Math.min(1, dy);
        d.trail += dy;
        if (d.trail > d.r * 0.9) { d.trail = 0; this.addSmall(d.x + (Math.random() - 0.5) * d.r * 0.4, d.y - d.r * 1.3, d.r * (0.18 + Math.random() * 0.15)); d.r *= 0.985; }
        // yoldaki küçük damlaları yut
        for (let j = this.small.length - 1; j >= 0; j--) {
          const sd = this.small[j], dx = sd.x - d.x, dyy = sd.y - d.y;
          if (dyy > -d.r * 0.2 && dx * dx + dyy * dyy < d.r * d.r * 1.2) { d.r = Math.sqrt(d.r * d.r + sd.r * sd.r * 0.5); this.small.splice(j, 1); this.smallDirty = true; }
        }
        // büyük damlalarla birleş
        for (let j = this.big.length - 1; j >= 0; j--) {
          if (j === i) continue;
          const e = this.big[j], dx = e.x - d.x, dyy = e.y - d.y;
          if (dx * dx + dyy * dyy < (d.r + e.r) * (d.r + e.r) * 0.6) {
            d.r = Math.min(o.maxRadius * S, Math.sqrt(d.r * d.r + e.r * e.r));
            this.big.splice(j, 1); if (j < i) i--;
          }
        }
        if (d.y - d.r > H) { this.big.splice(i, 1); }
      }
    }
    // küçük damla katmanını ara sıra yeniden çiz
    this.smallTimer -= dt;
    if (this.smallDirty && this.smallTimer <= 0) { this.drawSmallLayer(); this.smallTimer = 0.1; }
  }
  drawSmallLayer() {
    const g = this.smallLayer.getContext('2d');
    g.clearRect(0, 0, this.W, this.H);
    for (const d of this.small) {
      g.fillStyle = 'rgba(0,0,8,.35)'; g.beginPath(); g.arc(d.x, d.y + d.r * 0.25, d.r, 0, 6.2832); g.fill();
      g.fillStyle = 'rgba(200,215,255,.26)'; g.beginPath(); g.arc(d.x, d.y, d.r * 0.85, 0, 6.2832); g.fill();
      g.fillStyle = 'rgba(255,255,255,.55)'; g.fillRect(d.x - d.r * 0.35, d.y - d.r * 0.4, Math.max(1, d.r * 0.4), Math.max(1, d.r * 0.4));
    }
    this.smallDirty = false;
  }
  render() {
    const g = this.g, W = this.W, H = this.H, o = this.o;
    this.drawScene(this.low); this.drawScene(this.mid);
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(this.low, 0, 0, W, H);
    // cam buğusu
    g.fillStyle = `rgba(160,175,210,${o.fog})`; g.fillRect(0, 0, W, H);
    g.drawImage(this.smallLayer, 0, 0);
    // büyük damlalar: içlerinde ters dönmüş net görüntü
    const m = this.mid.width / W;
    for (const d of this.big) {
      const r = d.r, ry = r * (d.sliding ? 1.18 : 1.05), sw = r * o.lens;
      g.save();
      g.beginPath(); g.ellipse(d.x, d.y, r, ry, 0, 0, 6.2832); g.clip();
      g.translate(d.x, d.y); g.scale(-1, -1);
      g.drawImage(this.mid, (d.x - sw / 2) * m, (d.y - sw / 2) * m, sw * m, sw * m, -r, -ry, r * 2, ry * 2);
      g.restore();
      // kenar gölgesi + parlama
      const rg = g.createRadialGradient(d.x - r * 0.15, d.y - r * 0.25, r * 0.2, d.x, d.y, r * 1.08);
      rg.addColorStop(0, 'rgba(255,255,255,0)'); rg.addColorStop(0.72, 'rgba(0,0,10,0)'); rg.addColorStop(1, 'rgba(0,0,12,.6)');
      g.fillStyle = rg; g.beginPath(); g.ellipse(d.x, d.y, r, ry, 0, 0, 6.2832); g.fill();
      g.fillStyle = 'rgba(255,255,255,.7)';
      g.beginPath(); g.ellipse(d.x - r * 0.35, d.y - ry * 0.45, r * 0.18, r * 0.12, -0.6, 0, 6.2832); g.fill();
      g.strokeStyle = 'rgba(255,255,255,.18)'; g.lineWidth = Math.max(1, r * 0.08);
      g.beginPath(); g.ellipse(d.x, d.y, r * 0.8, ry * 0.8, 0, 0.3, 1.6); g.stroke();
    }
    // köşe kararması
    const vg = g.createRadialGradient(W / 2, H / 2, H * 0.4, W / 2, H / 2, W * 0.7);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.55)');
    g.fillStyle = vg; g.fillRect(0, 0, W, H);
  }
}

class DropPeakSpectrum {
  constructor(canvas, opts = {}) {
    this.c = canvas; this.g = canvas.getContext('2d');
    this.o = { ...VIZ['drop-peak'], ...opts }; this.n = this.o.bars;
    this.sm = new Smoother(this.n, this.o.attack, this.o.decay);
    this.v = new Float32Array(this.n);
    this.prev = new Float32Array(this.n);
    // ucunda taşınan peak (çubuğa yapışık): konum 0..1 (0 = üst)
    this.cap = new Float32Array(this.n);
    this.cool = new Float32Array(this.n);   // sütun başına kopma bekleme süresi
    this.drops = [];   // kopup düşen peak'ler
    this.t = 0;
    this.resize();
  }
  resize() {
    fitCanvas(this.c);
    const W = this.W = this.c.width, H = this.H = this.c.height; this.S = H / 300;
    this.x0 = W * 0.02; this.x1 = W * 0.98;
    this.top = H * 0.02; this.bottom = H;
    this.slot = (this.x1 - this.x0) / this.n; this.bw = Math.max(1, this.slot * this.o.barWidth);
    this.capH = Math.max(2, this.o.capHeight * this.S);
    const g = this.g;
    this.bg = g.createLinearGradient(0, 0, 0, H);
    this.bg.addColorStop(0, '#090b14'); this.bg.addColorStop(1, '#020205');
    this.drops.length = 0;
  }
  hue(i) { const x = i / (this.n - 1); return this.o.hueFrom + (this.o.hueTo - this.o.hueFrom) * x; }
  yOf(f) { return this.top + f * (this.bottom - this.top) * this.o.maxLen; }   // çubuk uzunluğu → ekran y

  update(bands, dt) {
    const o = this.o, n = this.n, k = dt * 60;
    const v = this.v = this.sm.step(resample(bands, n), dt);
    this.t += dt;
    const span = this.bottom - this.top;
    for (let i = 0; i < n; i++) {
      const tip = v[i];                       // çubuğun ulaştığı yer (0..1, maxLen'e göre)
      this.cool[i] -= dt;
      if (tip >= this.cap[i]) {
        this.cap[i] = tip;                    // itiliyor → ileri
      } else if (this.cool[i] <= 0 && this.cap[i] - tip > o.release && this.cap[i] > o.minRelease) {
        // çubuk geri çekildi → peak kopar, aşağı düşmeye devam eder
        const y = this.yOf(this.cap[i]);
        const pushSpeed = Math.max(0, (this.cap[i] - this.prev[i])) * span * o.maxLen / Math.max(dt, 1e-3);
        if (this.drops.length < o.maxDrops)
          this.drops.push({ i, y, vy: Math.max(o.startSpeed * this.S * 60, pushSpeed * 0.3), life: 1 });
        this.cap[i] = tip;                    // yeni peak çubuğun ucunda doğar
        this.cool[i] = o.cooldown;
      }
      this.prev[i] = this.cap[i];
    }
    // düşen peak'ler: yerçekimi gibi hızlanır, altta kaybolur
    const H = this.H, grav = o.gravity * this.S * 60 * 60;
    for (let j = this.drops.length - 1; j >= 0; j--) {
      const d = this.drops[j];
      d.vy += grav * dt; d.y += d.vy * dt;
      // yolda çubuğun içine girmesin: çubuk onu yakalarsa yeniden ucun önüne itilir
      const tipY = this.yOf(v[d.i]);
      if (tipY > d.y) d.y = tipY;
      if (d.y > H - this.capH * 3) d.life -= dt * o.fadeSpeed;   // alta yaklaşırken söner
      if (d.y > H + this.capH || d.life <= 0) { this.drops[j] = this.drops[this.drops.length - 1]; this.drops.pop(); }
    }
  }

  render() {
    const g = this.g, W = this.W, H = this.H, S = this.S, n = this.n, o = this.o, v = this.v;
    const bw = this.bw, ch = this.capH;
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.shadowBlur = 0;
    g.fillStyle = this.bg; g.fillRect(0, 0, W, H);

    // üst kenar ışığı (çubukların çıktığı yer)
    const tg = g.createLinearGradient(0, 0, 0, H * 0.08);
    tg.addColorStop(0, 'rgba(120,170,255,.18)'); tg.addColorStop(1, 'rgba(120,170,255,0)');
    g.fillStyle = tg; g.fillRect(0, 0, W, H * 0.08);

    // çubuklar (üstten aşağı)
    for (let i = 0; i < n; i++) {
      const x = this.x0 + i * this.slot + (this.slot - bw) / 2;
      const yEnd = this.yOf(v[i]);
      const hu = this.hue(i);
      if (yEnd - this.top < 1) continue;
      const gr = g.createLinearGradient(0, this.top, 0, yEnd);
      gr.addColorStop(0, `hsla(${hu},85%,22%,.9)`);
      gr.addColorStop(0.75, `hsla(${hu},95%,48%,.95)`);
      gr.addColorStop(1, `hsla(${hu - 10},100%,68%,1)`);
      if (o.glow > 0) {                         // parlama: shadowBlur Pi'de pahalı; arkada geniş, yarı saydam şerit yeterli
        const gw = o.glow * S * 0.6;
        g.fillStyle = `hsla(${hu},100%,55%,.10)`; g.fillRect(x - gw, this.top, bw + gw * 2, yEnd - this.top + gw);
      }
      g.fillStyle = gr; g.fillRect(x, this.top, bw, yEnd - this.top);
    }
    g.shadowBlur = 0;

    // çubuğa yapışık peak'ler
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < n; i++) {
      const x = this.x0 + i * this.slot + (this.slot - bw) / 2;
      const y = this.yOf(this.cap[i]) + o.capGap * S;
      g.fillStyle = `hsla(${this.hue(i) - 10},100%,75%,.95)`;
      g.fillRect(x, y, bw, ch);
    }
    // düşen peak'ler + iz
    for (const d of this.drops) {
      const x = this.x0 + d.i * this.slot + (this.slot - bw) / 2, hu = this.hue(d.i);
      const y = d.y + o.capGap * S;
      const trail = Math.min(H * 0.25, d.vy * o.trail);
      if (trail > 2) {
        const tr = g.createLinearGradient(0, y - trail, 0, y);
        tr.addColorStop(0, `hsla(${hu},100%,60%,0)`); tr.addColorStop(1, `hsla(${hu},100%,65%,${0.45 * d.life})`);
        g.fillStyle = tr; g.fillRect(x + bw * 0.2, y - trail, bw * 0.6, trail);
      }
      g.globalAlpha = d.life;
      g.fillStyle = `hsla(${hu - 10},100%,78%,1)`;
      g.fillRect(x, y, bw, ch);
      g.globalAlpha = 1;
    }
    g.globalCompositeOperation = 'source-over';
  }
}

class SilverSpectrum {
  constructor(canvas, opts = {}) {
    this.c = canvas; this.g = canvas.getContext('2d');
    this.o = { ...VIZ.silver, ...opts }; this.n = this.o.bars;
    this.sm = new Smoother(this.n, this.o.attack, this.o.decay);
    this.v = new Float32Array(this.n);
    this.peak = new Float32Array(this.n);
    this.hold = new Float32Array(this.n);
    this.resize();
  }
  resize() {
    fitCanvas(this.c);
    const W = this.W = this.c.width, H = this.H = this.c.height; this.S = H / 300;
    this.x0 = W * 0.02; this.x1 = W * 0.98;             // yanlarda dar kenar: çubuklar ekranı enine doldurur
    this.floorY = H * this.o.floor; this.span = H * this.o.maxH;
    this.slot = (this.x1 - this.x0) / this.n; this.bw = Math.max(2, this.slot * this.o.barWidth);
    const g = this.g;
    this.bg = g.createRadialGradient(W / 2, H * 0.55, H * 0.1, W / 2, H * 0.55, W * 0.75);
    this.bg.addColorStop(0, '#0d1118'); this.bg.addColorStop(1, '#010203');
    // çubuk rengi: üstte buz beyazı, aşağı doğru açık mavi; yükseklikten bağımsız sabit degrade (uzayınca aynı tonlar)
    this.barG = g.createLinearGradient(0, this.floorY - this.span, 0, this.floorY);
    this.barG.addColorStop(0, '#f2f8ff'); this.barG.addColorStop(0.35, '#cfe3f8'); this.barG.addColorStop(1, '#8fb6dd');
  }
  update(bands, dt) {
    const o = this.o, n = this.n;
    const v = this.v = this.sm.step(resample(bands, n), dt);
    for (let i = 0; i < n; i++) {
      if (v[i] >= this.peak[i]) { this.peak[i] = v[i]; this.hold[i] = o.peakHold; }
      else if ((this.hold[i] -= dt) <= 0) this.peak[i] = Math.max(v[i], this.peak[i] - o.peakFall * dt);
    }
  }
  render() {
    const g = this.g, W = this.W, H = this.H, S = this.S, n = this.n, o = this.o, bw = this.bw, fy = this.floorY;
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.shadowBlur = 0;
    g.fillStyle = this.bg; g.fillRect(0, 0, W, H);
    const capH = Math.max(2, o.capHeight * S), gap = o.capGap * S;
    for (let i = 0; i < n; i++) {
      const x = this.x0 + i * this.slot + (this.slot - bw) / 2;
      const h = Math.max(2 * S, this.v[i] * this.span), y = fy - h;
      g.fillStyle = this.barG; g.fillRect(x, y, bw, h);
      // alt gölge: çubuğun alt kısmı koyulaşarak tabana iner (çubuk uzadıkça gölge de uzar)
      const sh = h * o.shade;
      const sg = g.createLinearGradient(0, fy - sh, 0, fy);
      sg.addColorStop(0, 'rgba(4,8,16,0)'); sg.addColorStop(1, 'rgba(4,8,16,.78)');
      g.fillStyle = sg; g.fillRect(x, fy - sh, bw, sh);
      // sol kenarda ince parlaklık: çubuğa hafif hacim
      g.fillStyle = 'rgba(255,255,255,.22)'; g.fillRect(x, y, Math.max(1, bw * 0.08), h);
      // tepe çizgisi: çubuğun üstünde süzülür, bekleyip yavaşça iner
      const py = fy - this.peak[i] * this.span - gap - capH;
      g.fillStyle = 'rgba(245,250,255,.95)'; g.fillRect(x, py, bw, capH);
    }
    // tabanın altında hafif yansıma
    const rg = g.createLinearGradient(0, fy, 0, fy + H * 0.08);
    rg.addColorStop(0, 'rgba(160,200,240,.10)'); rg.addColorStop(1, 'rgba(160,200,240,0)');
    g.fillStyle = rg; g.fillRect(this.x0, fy, this.x1 - this.x0, H * 0.08);
  }
}

// ---- STM.audio yazısı (çizim): Derin Su temasının logosu için bir kez yüklenir, renkleri tema boyar
let wordmarkP = null;
function loadWordmark() {
  if (wordmarkP) return wordmarkP;
  wordmarkP = fetch('/icons/brand/stm-audio-wordmark.svg').then(r => r.text()).then(t => new Promise((ok, no) => {
    const m = /viewBox="[-\d.]+ [-\d.]+ ([\d.]+) ([\d.]+)"/.exec(t), a = m ? m[1] / m[2] : 8.36, h = 240;
    const svg = t.replace(/var\(--wm-audio, currentColor\)|currentColor/g, '#fff').replace('<svg ', `<svg width="${Math.round(h * a)}" height="${h}" `);
    const img = new Image(); img.onload = () => ok(img); img.onerror = no;
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }));
  return wordmarkP;
}
function layer(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; }

// Yeşil Dağlar: lacivert gece, yarı saydam zümrüt dağlar, beyaz parlayan sırtlar, ışıldayan yuvarlak noktalar.
// Pi için: dağlar WebGL ile çizilir (her katman 320 sütunluk şerit; sırta uzaklık piksel başına hesaplanır), sonra 2D tuvale konur;
// noktalar önceden çizilmiş parlak kareden basılır. WebGL yoksa sade 2D dolgu.
const TERRAIN_VS = `attribute vec4 a; uniform vec2 R; varying float r, s;
void main() { r = a.z; s = a.w; gl_Position = vec4(a.x / R.x * 2. - 1., 1. - a.y / R.y * 2., 0., 1.); }`;
const TERRAIN_FS = `precision highp float; varying float r, s; uniform vec2 R; uniform float D, base, k, lw, echo; uniform vec3 c0, c1, c2, line, glow;
void main() {
  float y = R.y - gl_FragCoord.y, d = (y - r) * s, a = abs(d);
  float ln = (1. - smoothstep(lw - .7, lw + .7, a)) * step(y, base + lw);
  if (echo > 0.) { gl_FragColor = vec4(line, 1.) * ln * echo; return; }
  float in_ = smoothstep(-.7, .7, d) * step(y, base);
  float u = clamp((y - r) / max(base - r, 70. * D), 0., 1.);
  vec3 c = mix(mix(c0, c1, smoothstep(0., .42, u)), c2, smoothstep(.42, 1., u));
  float al = mix(.90, .68, smoothstep(0., .3, u)); al = mix(al, .93, smoothstep(.45, 1., u));
  float w = .75 * exp(-d / (15. * D)) + .25 * exp(-d / (48. * D));
  c = mix(c, vec3(.95, 1., .97), w * .85); al = max(al, w * .9);
  vec4 o = vec4(c, 1.) * al * in_ * k;
  float g = (1. - in_) * (.42 * exp(-a / (7. * D)) + .13 * exp(-a / (22. * D))) * exp(min(0., y - r) / (26. * D)) * k * step(y, base);
  o += vec4(glow, 1.) * g;
  gl_FragColor = mix(o, vec4(line, 1.), ln * mix(.75, 1., k));
}`;
class TerrainSpectrum {
  constructor(canvas, opts = {}) {
    this.c = canvas; this.g = canvas.getContext('2d', { alpha: false });
    const o = this.o = { ...VIZ.terrain, ...opts }, n = this.n = o.bands;
    this.sm = new Smoother(n, o.attack, o.decay);
    this.front = new Float32Array(n);
    this.rows = o.lag.map(() => new Float32Array(n));
    this.echo = []; for (let i = 0; i < o.echoes; i++) this.echo.push(new Float32Array(n));
    this.t = 0; this.beat = 0; this.slow = 0;
    this.spread = 0; this.energy = 0; this.broken = false; this.sat = [];   // alttaki damla: açıklık (0..1), bas, boyun koptu mu, kopan ara damlacıklar
    const rnd = mulberry32(21), C = []; for (let i = 0; i < 16; i++) C.push([rnd(), rnd() * .8]);
    this.stars = [];
    for (let i = 0; i < o.stars; i++) {                  // yarısı küme küme, yarısı dağınık; çoğu küçük, birkaçı iri
      const c = i % 2 ? C[i % 16] : null, q = rnd();
      this.stars.push({ x: c ? c[0] + (rnd() - .5) * .09 : rnd(), y: c ? c[1] + (rnd() - .5) * .10 : rnd() * .96, r: q < .72 ? 2.2 + rnd() * 2.2 : q < .95 ? 5 + rnd() * 3 : 9 + rnd() * 4,
        p: rnd() * 6.28, w: .5 + rnd() * 1.6, v: (rnd() - .5) * .006, u: -.001 - rnd() * .005, k: rnd() < .12 ? 1 : 0, near: rnd() < .45 });
    }
    this.sp = []; for (let i = 0; i < o.sparks; i++) this.sp.push({ a: 0, x: 0, y: 0, vx: 0, vy: 0, d: 0, s: 1 });
    this.spI = 0;
    this.resize();
  }
  resize() {
    fitCanvas(this.c);
    const W = this.W = this.c.width, H = this.H = this.c.height, o = this.o, g = this.g; this.D = H / 720;
    const b = this.bg = layer(W, H), bx = b.getContext('2d'), lg = bx.createLinearGradient(0, 0, W, H);
    lg.addColorStop(0, '#1b1f5c'); lg.addColorStop(.35, '#0b2270'); lg.addColorStop(.7, '#0a1a5a'); lg.addColorStop(1, '#171544');
    bx.fillStyle = lg; bx.fillRect(0, 0, W, H);
    for (const [x, y, r, c] of [[.12, .12, .34, '92,84,160'], [.62, .10, .30, '70,80,170'], [.92, .40, .30, '74,56,140'], [.40, .55, .45, '16,70,170']]) {   // hafif bulut / mor ışık
      const rg = bx.createRadialGradient(x * W, y * H, 0, x * W, y * H, r * W); rg.addColorStop(0, `rgba(${c},.30)`); rg.addColorStop(1, `rgba(${c},0)`);
      bx.fillStyle = rg; bx.fillRect(0, 0, W, H);
    }
    this.baseF = H * .95;
    this.x0 = W * .015; this.x1 = W * .925; this.hh = H * o.height;
    const f = g.createLinearGradient(0, this.baseF - this.hh, 0, this.baseF);       // yalnız WebGL yoksa kullanılır
    f.addColorStop(0, `hsla(${o.hue},75%,75%,.7)`); f.addColorStop(1, `hsla(${o.hue},85%,32%,.9)`); this.flat = f;
    if (this.gc) { this.gc.width = W; this.gc.height = H; } else this.initGL(W, H);
    const dot = (r, c0, c1) => { const l = layer(r * 2, r * 2), x = l.getContext('2d'), q = x.createRadialGradient(r, r, 0, r, r, r);
      q.addColorStop(0, c0); q.addColorStop(.16, c0); q.addColorStop(.34, c1 + ',.60)'); q.addColorStop(.62, c1 + ',.16)'); q.addColorStop(1, c1 + ',0)');
      x.fillStyle = q; x.fillRect(0, 0, r * 2, r * 2); return l; };
    this.dots = [dot(32, '#e2ffe9', 'rgba(38,240,110'), dot(32, '#faffd0', 'rgba(170,240,70')];
  }
  initGL(W, H) {
    const c = this.gc = layer(W, H), gl = this.gl = c.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false });
    if (!gl) return;
    const sh = (t, src) => { const x = gl.createShader(t); gl.shaderSource(x, src); gl.compileShader(x); return x; }, p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, TERRAIN_VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, TERRAIN_FS)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { console.warn('terrain:', gl.getProgramInfoLog(p)); this.gl = null; return; }
    gl.useProgram(p);
    this.u = {}; for (const k of ['R', 'D', 'base', 'k', 'lw', 'echo', 'c0', 'c1', 'c2', 'line', 'glow']) this.u[k] = gl.getUniformLocation(p, k);
    this.cols = 320; this.vb = new Float32Array((this.cols + 1) * 8);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, this.vb.byteLength, gl.DYNAMIC_DRAW);
    const l = gl.getAttribLocation(p, 'a'); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 4, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }
  destroy() { const e = this.gl && this.gl.getExtension('WEBGL_lose_context'); if (e) e.loseContext(); this.gl = null; }
  mesh(row, dx, pad) {                                   // katmanın şeridi: sütun başına sırt yüksekliği (yumuşak eğri) ve eğim
    const gl = this.gl, v = this.vb, n = this.n, N = this.cols, x0 = this.x0 + dx, w = this.x1 - this.x0, hh = this.hh, yb = this.baseF, st = (n - 1) / w;
    for (let c = 0, q = 0; c <= N; c++, q += 8) {
      const p = c / N * (n - 1), i = Math.min(n - 1, Math.round(p)), t = p - i, l = row[Math.max(0, i - 1)], m = row[i], h = row[Math.min(n - 1, i + 1)];
      const y = yb - hh * (.5 * (.5 - t) * (.5 - t) * l + (.75 - t * t) * m + .5 * (.5 + t) * (.5 + t) * h);
      const s = hh * st * ((.5 + t) * h - 2 * t * m - (.5 - t) * l), k = Math.sqrt(1 + s * s);
      v[q] = v[q + 4] = x0 + w * c / N; v[q + 1] = y - pad * k; v[q + 5] = yb + 4; v[q + 2] = v[q + 6] = y; v[q + 3] = v[q + 7] = 1 / k;
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, v); gl.drawArrays(gl.TRIANGLE_STRIP, 0, (N + 1) * 2);
  }
  mountains() {
    const gl = this.gl, u = this.u, o = this.o, D = this.D, W = this.W, H = this.H, last = this.rows.length - 1;
    gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(u.R, W, H); gl.uniform1f(u.D, D); gl.uniform1f(u.base, this.baseF);
    gl.uniform3f(u.line, .25, .78, .72); gl.uniform1f(u.lw, .8 * D); gl.uniform1f(u.k, 1);
    for (let i = this.echo.length - 1; i >= 0; i--) { gl.uniform1f(u.echo, .5 - i * .13); this.mesh(this.echo[i], (last * o.step + (i + 1) * .008) * W, 4 * D); }
    gl.uniform1f(u.echo, 0); gl.uniform3f(u.line, 1, 1, 1); gl.uniform3f(u.glow, .20, 1, .55);
    for (let r = last; r >= 0; r--) {
      gl.uniform1f(u.k, 1 - r * .22); gl.uniform1f(u.lw, (r ? 1.5 : 2.3) * D);
      gl.uniform3f(u.c0, .70, .97, .80); gl.uniform3f(u.c1, .20 - r * .05, .84 - r * .06, .45 + r * .03); gl.uniform3f(u.c2, .04, .58 - r * .05, .30 + r * .05);
      this.mesh(this.rows[r], r * o.step * W, 45 * D);
    }
  }
  shape(a) {
    const o = this.o, n = this.n, k = o.smooth, out = this.front;
    for (let i = 0; i < n; i++) {
      let s = 0, w = 0, m = 0, c = 0;
      for (let j = -o.wide; j <= o.wide; j++) {
        const q = i + j; if (q < 0 || q >= n) continue;
        m += a[q]; c++;
        if (Math.abs(j) <= k) { const ww = k + 1 - Math.abs(j); s += a[q] * ww; w += ww; }
      }
      const v = s / w, d = clamp01(v + (v - m / c) * o.contrast);
      out[i] = Math.pow(d, o.sharp) * Math.sin(Math.PI * Math.min(1, Math.min(i, n - 1 - i) / (n * .10)) / 2);     // kenarlarda sıfıra in
    }
  }
  update(bands, dt) {
    const o = this.o, n = this.n, k = dt * 60, D = this.D; this.t += dt;
    const a = this.sm.step(resample(bands, n), dt);
    this.shape(a);
    let e = 0, m = 0; for (let i = 0; i < n; i++) { m += a[i]; if (i < 8) e += a[i]; }
    e /= 8;
    this.energy += (e - this.energy) * Math.min(1, dt * 6);
    this.slow += (e - this.slow) * Math.min(1, dt * 1.5);
    this.beat = Math.max(this.beat * Math.pow(.90, k), clamp01((e - this.slow) * 3));      // bas vuruşu: noktalar parlar
    // alttaki damla: ses yükseldikçe iki ışık ortadan yanlara açılır (hızlı açılır, yavaş toplanır)
    const lv = Math.min(1, Math.pow(m / n * 1.6, 0.85));
    this.spread += (lv - this.spread) * Math.min(1, dt * (lv > this.spread ? 10 : 3));
    const br = this.spread > o.dropBreak;
    if (br && !this.broken) this.sat.push({ x: 0, a: 1, r: 1 });             // boyun koptu: ortada küçük damlacık kalır, söner
    this.broken = br;
    for (const d of this.sat) { d.a -= dt * 1.6; d.r += dt * 0.6; }
    if (this.sat.length && this.sat[0].a <= 0) this.sat.shift();
    const f = this.front, follow = (row, src, lag) => { const q = lag ? 1 - Math.exp(-dt / lag) : 1; for (let i = 0; i < n; i++) row[i] += (src[i] - row[i]) * q; };
    this.rows.forEach((row, r) => follow(row, f, o.lag[r]));
    this.echo.forEach((row, r) => follow(row, r ? this.echo[r - 1] : this.rows[this.rows.length - 1], .07));
    const go = (.6 + this.energy * 2.2) * dt;
    for (const s of this.stars) { s.x += s.v * go; s.y += s.u * go; if (s.x < -.02) s.x += 1.04; if (s.x > 1.02) s.x -= 1.04; if (s.y < -.02) s.y += 1; }
    for (let i = 1; i < n - 1; i++) {                    // yüksek tepelerden kopan ışıklar
      const v = f[i];
      if (v > f[i - 1] && v >= f[i + 1] && v > .3 && Math.random() < v * .10 * k) {
        const p = this.sp[this.spI]; this.spI = (this.spI + 1) % this.sp.length;
        p.x = this.x0 + (this.x1 - this.x0) * i / (n - 1); p.y = this.baseF - v * this.hh; p.vx = (Math.random() - .5) * 1.4 * D; p.vy = -(.4 + Math.random() * 1.8 * v) * D;
        p.a = 1; p.d = .008 + Math.random() * .010; p.s = (4 + Math.random() * 6) * D;
      }
    }
    for (const p of this.sp) { if (p.a <= 0) continue; p.x += p.vx * k; p.y += p.vy * k; p.vy *= .99; p.a -= p.d * k; }
  }
  trace(row, dx) {                                       // sırt çizgisi (soldan sağa)
    const g = this.g, n = this.n, x0 = this.x0 + dx, w = (this.x1 - this.x0) / (n - 1), yb = this.baseF, hh = this.hh;
    g.moveTo(x0, yb - row[0] * hh);
    for (let i = 1; i < n - 1; i++) g.quadraticCurveTo(x0 + w * i, yb - row[i] * hh, x0 + w * (i + .5), yb - (row[i] + row[i + 1]) / 2 * hh);
    g.lineTo(this.x1 + dx, yb - row[n - 1] * hh);
  }
  drawStars(near) {
    const g = this.g, W = this.W, H = this.H, D = this.D, B = this.beat;
    for (const s of this.stars) {
      if (s.near !== near) continue;
      const tw = .5 + .5 * Math.sin(this.t * s.w + s.p), r = s.r * D * (1.9 + .5 * tw + B * .9);
      g.globalAlpha = Math.min(1, .30 + .50 * tw + B * .5);
      g.drawImage(this.dots[s.k], s.x * W - r, s.y * H - r, r * 2, r * 2);
    }
  }
  render() {
    const g = this.g, o = this.o;
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.drawImage(this.bg, 0, 0);
    this.drawStars(false);
    g.globalAlpha = 1;
    if (this.gl && !this.gl.isContextLost()) { this.mountains(); g.drawImage(this.gc, 0, 0); }
    else for (let r = this.rows.length - 1; r >= 0; r--) {
      const dx = r * o.step * this.W;
      g.globalAlpha = 1 - r * .25; g.fillStyle = this.flat; g.strokeStyle = '#fff'; g.lineWidth = (r ? 3 : 4.5) * this.D;
      g.beginPath(); this.trace(this.rows[r], dx); g.stroke(); g.lineTo(this.x1 + dx, this.baseF); g.lineTo(this.x0 + dx, this.baseF); g.closePath(); g.fill();
    }
    this.drawStars(true);
    for (const p of this.sp) { if (p.a <= 0) continue; g.globalAlpha = p.a; g.drawImage(this.dots[0], p.x - p.s * 2, p.y - p.s * 2, p.s * 4, p.s * 4); }
    this.renderScan();
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
  }
  renderScan() {                               // ekranın altındaki şerit: ortadan sese göre iki yana ayrılan su damlası gibi ışık
    const g = this.g, W = this.W, H = this.H, D = this.D, o = this.o, E = this.energy;
    const y = (this.baseF + H) / 2, x0 = W * .04, x1 = W * .96, cx = W / 2, half = (x1 - x0) / 2 - 30 * D;
    const d = this.spread * half, xl = cx - d, xr = cx + d, ry = 4.5 * D, rx = 20 * D, hw = W * .09;
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    g.fillStyle = `hsla(${o.hue},75%,32%,.8)`; g.fillRect(x0, y - 1.5 * D, x1 - x0, 3 * D);           // sönük ray
    const glow = (x, a) => {                   // damlanın çevresindeki yeşil parlama
      const lg = g.createLinearGradient(x - hw, 0, x + hw, 0);
      lg.addColorStop(0, `hsla(${o.hue},100%,55%,0)`); lg.addColorStop(.5, `hsla(${o.hue - 10},100%,70%,${a})`); lg.addColorStop(1, `hsla(${o.hue},100%,55%,0)`);
      g.fillStyle = lg; g.fillRect(x - hw, y - 9 * D, hw * 2, 18 * D); g.fillRect(x - hw, y - 4 * D, hw * 2, 8 * D);
    };
    const ga = .5 + .5 * E;
    if (d < 4 * D) glow(cx, ga);
    else { glow(xl, ga); glow(xr, ga); }
    g.globalCompositeOperation = 'source-over'; g.fillStyle = '#effff5';
    const brk = o.dropBreak * half, k = Math.min(1, d / brk);
    if (k < 1) {                               // boyun: damlalar uzaklaştıkça ortası incelir, açıklık eşiği geçince kopar
      const neck = ry * Math.pow(1 - k, 1.6), lx = xl + rx * .5, rxx = xr - rx * .5;
      g.beginPath(); g.moveTo(lx, y - ry);
      g.quadraticCurveTo(cx, y - neck, rxx, y - ry); g.lineTo(rxx, y + ry);
      g.quadraticCurveTo(cx, y + neck, lx, y + ry); g.closePath(); g.fill();
    }
    const drop = (x, sc) => { g.beginPath(); g.ellipse(x, y, rx * sc, ry * sc, 0, 0, 6.2832); g.fill(); };
    const sc = 1 - .25 * k;                     // ayrılırken damlalar biraz küçülür
    drop(xl, sc); drop(xr, sc);
    for (const s of this.sat) { g.globalAlpha = Math.max(0, s.a); drop(cx, .35 * s.r); }     // kopan ara damlacık
    g.globalAlpha = 1;
  }
}

// Nokta Matris (kaynak: dotmatrix-spectrum.html): frekans etiketli nokta sütunları, beyaz peak.
// Pi için: sönük noktalar + etiketler + çizgi tek katmanda; yanan noktalar önceden çizilmiş parlak kareden basılır.
class DotMatrixSpectrum {
  constructor(canvas, opts = {}) {
    this.c = canvas; this.g = canvas.getContext('2d', { alpha: false });
    const o = this.o = { ...VIZ.dotmatrix, ...opts }, n = this.n = o.cols;
    this.sm = new Smoother(n, o.attack, o.decay); this.v = new Float32Array(n);
    this.pk = new Float32Array(n); this.pkV = new Float32Array(n); this.pkT = new Float32Array(n);
    this.freqs = []; for (let i = 0; i < n; i++) this.freqs.push(o.fMin * Math.pow(o.fMax / o.fMin, i / (n - 1)));
    this.resize();
    if (document.fonts && document.fonts.load) document.fonts.load("500 12px 'IBM Plex Mono'").then(() => this.bake()).catch(() => {});
  }
  colorAt(fr, rowT) {
    const C = this.o.colors, L = (a, b, t) => a + (b - a) * t; let k = 0; while (k < C.length - 2 && fr > C[k + 1][0]) k++;
    const t = (fr - C[k][0]) / (C[k + 1][0] - C[k][0]);
    const lo = C[k][1].map((v, j) => L(v, C[k + 1][1][j], t)), hi = C[k][2].map((v, j) => L(v, C[k + 1][2][j], t));
    return lo.map((v, j) => Math.round(L(v, hi[j], rowT)));
  }
  resize() {
    fitCanvas(this.c);
    const W = this.W = this.c.width, H = this.H = this.c.height, o = this.o; this.D = H / 720;
    // iki yanda eşit boşluk: ortada dursun
    this.x0 = W * .035; this.x1 = W * .965; this.step = (this.x1 - this.x0) / this.n;
    // üstte başlık payı; alt çizgi ekranın altına yakın
    this.base = H * .90; this.top = H * .09; this.rowH = (this.base - this.top) / (o.rows + 2.2);
    this.rad = Math.min(this.step, this.rowH) * .36;
    this.bake();
  }
  bake() {
    const W = this.W, H = this.H, o = this.o, n = this.n, R = o.rows, D = this.D, rad = this.rad, base = this.base, rowH = this.rowH, step = this.step, x0 = this.x0, x1 = this.x1;
    const b = this.bg = layer(W, H), g = b.getContext('2d');
    g.fillStyle = '#050508'; g.fillRect(0, 0, W, H);
    g.globalAlpha = o.ghost;
    for (let i = 0; i < n; i++) for (let j = 0; j < R; j++) {
      const c = this.colorAt(i / (n - 1), j / (R - 1)); g.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`;
      g.beginPath(); g.arc(x0 + step * (i + .5), base - rowH * (j + .5), rad * .55, 0, 6.283); g.fill();
    }
    g.globalAlpha = 1;
    const fmt = f => f >= 1000 ? (f >= 9950 ? Math.round(f / 1000) : (f / 1000).toFixed(1).replace('.0', '')) + 'k' : Math.round(f);
    g.font = `500 ${Math.max(7, Math.round(Math.min(step * .34, H * .028)))}px 'IBM Plex Mono', monospace`;
    g.textAlign = 'center'; g.textBaseline = 'top'; g.fillStyle = 'rgba(200,200,215,.75)';
    for (let i = 0; i < n; i++) g.fillText(fmt(this.freqs[i]), x0 + step * (i + .5), base + rowH * .35);
    const ly = base + rowH * 1.55, lg = g.createLinearGradient(x0, 0, x1, 0);
    lg.addColorStop(0, '#c040e0'); lg.addColorStop(.45, '#f2eaff'); lg.addColorStop(.6, '#ffffff'); lg.addColorStop(1, '#40d8c8');
    g.shadowColor = 'rgba(220,200,255,.7)'; g.shadowBlur = 8 * D; g.fillStyle = lg; g.fillRect(x0, ly, x1 - x0, 2 * D); g.shadowBlur = 0;
    // yanan nokta kareleri: sütun x satır
    const cell = this.cell = Math.ceil(rad * 2 + o.glow * D * 2 + 2), at = this.atlas = layer(cell * n, cell * R), a = at.getContext('2d');
    for (let i = 0; i < n; i++) for (let j = 0; j < R; j++) {
      const c = this.colorAt(i / (n - 1), j / (R - 1)), cx = cell * (i + .5), cy = cell * (j + .5);
      const q = a.createRadialGradient(cx - rad * .3, cy - rad * .3, rad * .1, cx, cy, rad);
      q.addColorStop(0, `rgb(${Math.min(255, c[0] + 70)},${Math.min(255, c[1] + 70)},${Math.min(255, c[2] + 40)})`); q.addColorStop(1, `rgb(${c[0]},${c[1]},${c[2]})`);
      a.shadowColor = `rgba(${c[0]},${c[1]},${c[2]},.8)`; a.shadowBlur = o.glow * D; a.fillStyle = q; a.beginPath(); a.arc(cx, cy, rad, 0, 6.283); a.fill();
    }
    const ps = this.peakCell = Math.ceil(rad * 2 + 14 * D), p = this.peakS = layer(ps, ps), px = p.getContext('2d');
    px.fillStyle = '#fff'; px.shadowColor = 'rgba(255,255,255,.8)'; px.shadowBlur = 6 * D; px.beginPath(); px.arc(ps / 2, ps / 2, rad * .42, 0, 6.283); px.fill();
  }
  update(bands, dt) {
    const o = this.o, n = this.n, k = dt * 60;
    this.v = this.sm.step(resample(bands, n), dt);
    for (let i = 0; i < n; i++) {
      const v = this.v[i];
      if (v >= this.pk[i]) { this.pk[i] = v; this.pkV[i] = 0; this.pkT[i] = o.peakHold; }
      else if (this.pkT[i] > 0) this.pkT[i] -= k;
      else { this.pkV[i] += o.peakFall * k; this.pk[i] = Math.max(v, this.pk[i] - this.pkV[i] * k); }
    }
  }
  render() {
    const g = this.g, o = this.o, n = this.n, R = o.rows, cell = this.cell, base = this.base, rowH = this.rowH, step = this.step, x0 = this.x0, ps = this.peakCell, rad = this.rad;
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.drawImage(this.bg, 0, 0);
    for (let i = 0; i < n; i++) {
      const cx = x0 + step * (i + .5), lit = this.v[i] * R, top = Math.min(R, Math.ceil(lit));
      for (let j = 0; j < top; j++) {
        const on = Math.min(1, lit - j); if (on <= .02) continue;
        g.globalAlpha = .25 + .75 * on;
        g.drawImage(this.atlas, i * cell, j * cell, cell, cell, cx - cell / 2, base - rowH * (j + .5) - cell / 2, cell, cell);
      }
      if (this.pk[i] > .02) {
        const py = base - rowH * (this.pk[i] * R + .9);
        g.globalAlpha = .95; g.drawImage(this.peakS, cx - ps / 2, py - ps / 2);
        if (this.pkT[i] > 0) { const q = ps * .76; g.globalAlpha = .55; g.drawImage(this.peakS, cx - q / 2, py - rad * 1.15 - q / 2, q, q); }
      }
    }
    g.globalAlpha = 1;
  }
}

// Derin Su (kaynak: abyss-spectrum.html): turkuaz su altı, 3B STM.audio yazısı, ince çubuklar, kabarcıklar.
// Yazı marka çiziminden (icons/brand/stm-audio-wordmark.svg) bir kez üretilir; parlamalar hazır katmandan basılır.
class AbyssSpectrum {
  constructor(canvas, opts = {}) {
    this.c = canvas; this.g = canvas.getContext('2d', { alpha: false });
    const o = this.o = { ...VIZ.abyss, ...opts }, n = this.n = o.bars;
    this.sm = new Smoother(n, o.attack, o.decay); this.v = new Float32Array(n);
    this.pk = new Float32Array(n); this.pkV = new Float32Array(n); this.pkT = new Float32Array(n);
    this.bass = 0; this.t = 0; this.logo = null; this.glowL = null;
    const rnd = mulberry32(13);
    this.bub = []; for (let i = 0; i < o.bubbles; i++) this.bub.push({ x: rnd(), y: rnd(), r: .5 + rnd() * 2.4, v: .015 + rnd() * .048, w: rnd() * 6.28, a: .15 + rnd() * .45 });
    this.sp = []; for (let i = 0; i < o.sparks; i++) this.sp.push({ a: 0, x: 0, y: 0, vx: 0, vy: 0, d: 0, s: 1 });
    this.spI = 0;
    this.resize();
    loadWordmark().then(img => { this.mark = img; this.buildLogo(); }).catch(() => {});
  }
  resize() {
    fitCanvas(this.c);
    const W = this.W = this.c.width, H = this.H = this.c.height, o = this.o; this.D = H / 720;
    const b = this.bg = layer(W, H), g = b.getContext('2d');
    let q = g.createLinearGradient(0, 0, 0, H);
    q.addColorStop(0, '#0d5560'); q.addColorStop(.35, '#0a3d47'); q.addColorStop(.75, '#05232b'); q.addColorStop(1, '#02161b'); g.fillStyle = q; g.fillRect(0, 0, W, H);
    q = g.createRadialGradient(W * .55, -H * .15, 0, W * .55, -H * .15, H * 1.2);
    q.addColorStop(0, 'rgba(120,230,225,.35)'); q.addColorStop(.5, 'rgba(40,150,160,.10)'); q.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = q; g.fillRect(0, 0, W, H);
    q = g.createRadialGradient(W / 2, H / 2, H * .3, W / 2, H / 2, W * .65);
    q.addColorStop(0, 'rgba(0,0,0,0)'); q.addColorStop(1, 'rgba(0,8,12,.4)'); g.fillStyle = q; g.fillRect(0, 0, W, H);      // kenar karartması hafif: çubuklar köşelerde sönük kalmasın
    const ctx = this.g;
    this.base = H * .965; this.area = H * o.areaH; this.x0 = W * .015; this.x1 = W * .985;      // kenardan kenara (önceden .055–.945: yanlarda boşluk)
    this.step = (this.x1 - this.x0) / this.n; this.bw = Math.max(1, this.step * o.barW);
    this.barG = ctx.createLinearGradient(0, this.base - this.area, 0, this.base);
    this.barG.addColorStop(0, '#d8fff6'); this.barG.addColorStop(.35, '#8ff0dc'); this.barG.addColorStop(1, '#2fb7a6');
    this.ray = ctx.createLinearGradient(0, 0, 0, H * .85); this.ray.addColorStop(0, 'rgb(150,240,235)'); this.ray.addColorStop(1, 'rgba(150,240,235,0)');
    this.floorG = ctx.createLinearGradient(this.x0, 0, this.x1, 0);
    this.floorG.addColorStop(0, 'rgba(120,240,220,0)'); this.floorG.addColorStop(.5, 'rgba(160,255,235,.35)'); this.floorG.addColorStop(1, 'rgba(120,240,220,0)');
    if (this.mark) this.buildLogo();
  }
  buildLogo() {
    const W = this.W, H = this.H, D = this.D, o = this.o, m = this.mark, tw = Math.round(W * o.logoW), th = Math.round(tw * m.height / m.width);
    const depth = Math.max(3, Math.round(th * .1)), pad = Math.round(34 * D), tint = (col) => {
      const c = layer(tw, th), x = c.getContext('2d'); x.drawImage(m, 0, 0, tw, th); x.globalCompositeOperation = 'source-in'; x.fillStyle = col; x.fillRect(0, 0, tw, th); return c;
    };
    const fg = layer(tw, th).getContext('2d').createLinearGradient(0, 0, 0, th);
    fg.addColorStop(0, '#9ff0ea'); fg.addColorStop(.45, '#4fbfc0'); fg.addColorStop(1, '#1d6f78');
    const face = tint(fg), hi = face.getContext('2d'), hg = hi.createLinearGradient(0, 0, 0, th * .42);
    hi.globalCompositeOperation = 'source-atop'; hg.addColorStop(0, 'rgba(255,255,255,.55)'); hg.addColorStop(1, 'rgba(255,255,255,0)'); hi.fillStyle = hg; hi.fillRect(0, 0, tw, th);
    const L = this.logo = layer(tw + pad * 2 + depth, th + pad * 2 + depth), g = L.getContext('2d');
    for (let i = depth; i > 0; i--) { const t = i / depth; g.drawImage(tint(`rgb(${Math.round(4 + 10 * (1 - t))},${Math.round(45 + 40 * (1 - t))},${Math.round(55 + 40 * (1 - t))})`), pad + i * .55, pad + i); }
    g.drawImage(face, pad, pad);
    const G = this.glowL = layer(L.width, L.height), x = G.getContext('2d');
    x.filter = `blur(${Math.max(4, 16 * D)}px)`; x.drawImage(tint('rgb(110,240,230)'), pad, pad); x.filter = 'none';
  }
  update(bands, dt) {
    const o = this.o, n = this.n, k = dt * 60, D = this.D; this.t += dt;
    this.v = this.sm.step(resample(bands, n), dt);
    let bass = 0; const bn = Math.ceil(n * .1);
    for (let i = 0; i < n; i++) {
      const v = this.v[i];
      if (v >= this.pk[i]) { this.pk[i] = v; this.pkV[i] = 0; this.pkT[i] = o.peakHold; }
      else if (this.pkT[i] > 0) this.pkT[i] -= k;
      else { this.pkV[i] += o.peakFall * k; this.pk[i] = Math.max(v, this.pk[i] - this.pkV[i] * k); }
      if (i < bn) bass += v;
      if (v > .12 && Math.random() < v * .35 * k) {
        const p = this.sp[this.spI]; this.spI = (this.spI + 1) % this.sp.length;
        p.x = this.x0 + (i + .5) * this.step + (Math.random() - .5) * 6 * D; p.y = this.base - v * this.area;
        p.vx = (Math.random() - .5) * .9 * D; p.vy = -(.6 + Math.random() * 2.4 * v) * D; p.a = .6 + Math.random() * .4; p.s = (.8 + Math.random() * 1.8) * D; p.d = .003 + Math.random() * .007;
      }
    }
    this.bass += (bass / bn - this.bass) * Math.min(1, .2 * k);
    for (const b of this.bub) { b.y -= b.v * dt * (1 + this.bass * 2); if (b.y < -.02) { b.y = 1.02; b.x = Math.random(); } }
    for (const p of this.sp) { if (p.a <= 0) continue; p.x += p.vx * k; p.y += p.vy * k; p.vy *= .995; p.vx += Math.sin(this.t * 2 + p.y * .01) * .01 * D * k; p.a -= p.d * k; }
  }
  render() {
    const g = this.g, W = this.W, H = this.H, D = this.D, o = this.o, n = this.n, t = this.t, E = this.bass, base = this.base, area = this.area, step = this.step, bw = this.bw, x0 = this.x0;
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.drawImage(this.bg, 0, 0);
    g.globalCompositeOperation = 'lighter'; g.fillStyle = this.ray;
    for (let r = 0; r < 5; r++) {
      const cx = W * (.2 + r * .17 + .04 * Math.sin(t * .13 + r * 2)), sw = W * (.04 + .02 * Math.sin(t * .2 + r));
      g.globalAlpha = Math.max(0, .035 + .03 * Math.sin(t * .35 + r * 1.7) + E * .03);
      g.beginPath(); g.moveTo(cx - sw * .4, 0); g.lineTo(cx + sw * .4, 0); g.lineTo(cx + sw * 1.8 + W * .05, H * .85); g.lineTo(cx - sw * .2 + W * .05, H * .85); g.fill();
    }
    g.globalCompositeOperation = 'source-over'; g.fillStyle = '#bff';
    for (const b of this.bub) { g.globalAlpha = b.a * .6; g.beginPath(); g.arc((b.x + Math.sin(t * .8 + b.w) * .006) * W, b.y * H, b.r * D, 0, 6.283); g.fill(); }
    if (this.logo) {
      const s = 1 + E * .015 * o.bassGlow, lw = this.logo.width * s, lh = this.logo.height * s, lx = (W - lw) / 2, ly = H * o.logoY - lh / 2;
      g.globalCompositeOperation = 'lighter'; g.globalAlpha = Math.min(1, .22 + E * .6 * o.bassGlow); g.drawImage(this.glowL, lx, ly, lw, lh);
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.drawImage(this.logo, lx, ly, lw, lh);
    }
    g.globalAlpha = .16; g.fillStyle = 'rgb(120,255,225)';
    for (let i = 0; i < n; i++) { const h = Math.max(1.5 * D, this.v[i] * area) + 3 * D, x = x0 + i * step + (step - bw) / 2; g.fillRect(x - bw * .55, base - h, bw * 2.1, h); }
    g.globalAlpha = 1; g.fillStyle = this.barG;
    for (let i = 0; i < n; i++) { const h = Math.max(1.5 * D, this.v[i] * area), x = x0 + i * step + (step - bw) / 2; g.fillRect(x, base - h, bw, h); }
    g.fillStyle = '#e9fff9'; g.strokeStyle = 'rgba(220,255,248,.55)'; g.lineWidth = Math.max(1, D * .8); g.beginPath();
    for (let i = 0; i < n; i++) {
      if (this.pk[i] < .03) continue;
      const x = x0 + i * step + (step - bw) / 2, yb = base - this.v[i] * area, yp = base - this.pk[i] * area, cw = Math.max(bw * 1.9, 3 * D);
      g.fillRect(x + bw / 2 - cw / 2, yp - 2 * D, cw, 2 * D);
      if (yb - yp > 4 * D) { g.moveTo(x + bw / 2, yp); g.lineTo(x + bw / 2, yb); }
    }
    g.stroke();
    g.globalCompositeOperation = 'lighter'; g.fillStyle = '#c9fff2';
    for (const p of this.sp) { if (p.a <= 0) continue; g.globalAlpha = Math.max(0, p.a); g.fillRect(p.x, p.y, p.s, p.s); }
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.fillStyle = this.floorG; g.fillRect(x0, base + D, this.x1 - x0, 1.2 * D);
  }
}

// İpek Dalga: iki ucu sabit, ortada açılan çok sayıda ince yarı saydam dalga çizgisi (yanardöner ipek).
// Spektrum dalganın boyunu belirler (sol bas, sağ tiz); çizgiler faz farkıyla akar, üst üste binen renkler toplanıp parlar.
class SilkSpectrum {
  static RIBBONS = [               // f: dalga sayısı, s: akış hızı, a: genlik, ph: faz, spread: çizgiler arası faz farkı
    { f1: 1.1, f2: 2.2, s1: 1.0, s2: 1.4, a1: .75, a2: .35, ph: 0, spread: 2.5, amp: 1.0 },
    { f1: 1.4, f2: 2.6, s1: 1.3, s2: 0.9, a1: .7, a2: .4, ph: 2.1, spread: 2.1, amp: 1.1 },
    { f1: 0.9, f2: 2.9, s1: 0.8, s2: 1.7, a1: .8, a2: .3, ph: 4.0, spread: 2.6, amp: 0.9 },
    { f1: 1.7, f2: 2.0, s1: 1.5, s2: 1.1, a1: .6, a2: .45, ph: 5.3, spread: 2.2, amp: 0.8 },
  ];
  constructor(canvas, opts = {}) {
    this.c = canvas; this.g = canvas.getContext('2d', { alpha: false });
    const o = this.o = { ...VIZ.silk, ...opts };
    this.n = o.points;
    this.sm = new Smoother(o.bands, o.attack, o.decay);
    this.spec = new Float32Array(this.n); this.t = 0; this.ph = 0; this.bass = 0;
    // bas / orta / tiz: anlık enerji, yavaş ortalama ve vuruş (ortalamanın üstüne çıkış)
    this.reg = [0, 1, 2].map(() => ({ e: 0, slow: 0, kick: 0 }));
    this.env = new Float32Array(this.n);
    for (let i = 0; i < this.n; i++) { const u = i / (this.n - 1); this.env[i] = Math.pow(Math.sin(Math.PI * u), 1.35); }
    this.resize();
  }
  resize() {
    fitCanvas(this.c);
    const W = this.W = this.c.width, H = this.H = this.c.height, g = this.g, o = this.o; this.S = H / 300;
    this.x0 = W * o.x0; this.x1 = W * (1 - o.x0); this.cy = H * o.cy;
    // soldan sağa renk şeritleri: her çizgi grubu biraz farklı tonlarda (mor-mavi-camgöbeği-sarı / mor-pembe-turuncu)
    const mk = stops => { const gr = g.createLinearGradient(this.x0, 0, this.x1, 0); stops.forEach(s => gr.addColorStop(s[0], s[1])); return gr; };
    this.grads = [
      mk([[0, 'rgba(120,70,255,0.9)'], [.3, 'rgba(70,90,255,1)'], [.55, 'rgba(40,200,255,1)'], [.8, 'rgba(60,230,220,1)'], [1, 'rgba(255,210,80,0.9)']]),
      mk([[0, 'rgba(150,60,255,0.9)'], [.35, 'rgba(200,60,240,1)'], [.55, 'rgba(255,70,170,1)'], [.8, 'rgba(255,140,90,1)'], [1, 'rgba(255,220,90,0.9)']]),
      mk([[0, 'rgba(100,80,255,0.9)'], [.4, 'rgba(170,70,255,1)'], [.6, 'rgba(60,160,255,1)'], [.85, 'rgba(120,255,200,1)'], [1, 'rgba(255,200,120,0.9)']]),
      mk([[0, 'rgba(130,60,255,0.9)'], [.3, 'rgba(110,60,255,1)'], [.5, 'rgba(40,120,255,1)'], [.75, 'rgba(30,220,255,1)'], [1, 'rgba(255,230,120,0.9)']]),
    ];
  }
  update(bands, dt) {
    const o = this.o, n = this.n;
    this.t += dt;
    const v = this.sm.step(resample(bands, o.bands), dt), r = resample(v, n);
    let b = 0; for (let i = 0; i < 6; i++) b += v[i];
    this.bass += (b / 6 - this.bass) * Math.min(1, dt * 10);
    const N = v.length, ranges = [[0, N * 0.16], [N * 0.22, N * 0.6], [N * 0.6, N]];
    ranges.forEach((rg, k) => {
      let s = 0, c = 0; for (let i = Math.floor(rg[0]); i < Math.ceil(rg[1]); i++) { s += v[i]; c++; }
      const R = this.reg[k], e = c ? s / c : 0;
      R.e = e; R.slow += (e - R.slow) * Math.min(1, dt * 1.5);
      const hit = Math.max(0, e - R.slow) * 3;                 // ortalamanın üstüne çıkış: vuruş
      R.kick = Math.max(hit, R.kick - dt * 3.5);              // vuruş hızla söner
    });
    const [lo, mid] = this.reg;
    // akış: orta sesler ve vuruşları dalgayı hızlandırır (cıvıl cıvıl), sessizde yavaş süzülür
    this.ph += dt * o.speed * (0.7 + mid.e * 1.6 + mid.kick * o.midKick);
    this.fanNow = o.fan * (0.25 + lo.e * 0.9 + lo.kick * o.bassKick);
    // yanlardaki noktalar komşularıyla hafifçe yumuşatılır: dalga kırılmasın, bölgeler ayrı oynasın
    for (let i = 0; i < n; i++) {
      let s = 0, w = 0;
      for (let j = -2; j <= 2; j++) { const q = i + j; if (q < 0 || q >= n) continue; const ww = 3 - Math.abs(j); s += r[q] * ww; w += ww; }
      this.spec[i] = s / w;
    }
  }
  render() {
    const g = this.g, W = this.W, H = this.H, S = this.S, o = this.o, n = this.n, t = this.ph;
    const lim = H * 0.47, hi = this.reg[2], rip = o.trebleRipple * (hi.e + hi.kick * 1.5), tt = this.t, fan = this.fanNow || 0;
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'lighter';
    const dx = (this.x1 - this.x0) / (n - 1), amp = H * o.height, E = this.bass, sp = this.spec, env = this.env;
    const LG = o.lines, first = this.yf || (this.yf = new Float32Array(n)), ys = this.ys || (this.ys = new Float32Array(n));
    const path = (arr, move) => {
      if (move) g.moveTo(this.x0, arr[0]); else g.lineTo(this.x0, arr[0]);
      for (let i = 1; i < n - 1; i++) { const x = this.x0 + dx * i; g.quadraticCurveTo(x, arr[i], x + dx / 2, (arr[i] + arr[i + 1]) / 2); }
      g.lineTo(this.x1, arr[n - 1]);
    };
    const back = arr => {                       // dolgu için ters yönde
      g.lineTo(this.x1, arr[n - 1]);
      for (let i = n - 2; i > 0; i--) { const x = this.x0 + dx * i; g.quadraticCurveTo(x, arr[i], x - dx / 2, (arr[i] + arr[i - 1]) / 2); }
      g.lineTo(this.x0, arr[0]);
    };
    // her kurdele: kendi dalga biçimi ve hızı olan, birbirinden az farklı LG çizgi; kurdeleler birbirini keser
    SilkSpectrum.RIBBONS.forEach((R, ri) => {
      for (let j = 0; j < LG; j++) {
        const f = j / (LG - 1), ph = R.ph + f * R.spread + Math.sin(t * 0.23 + ri) * 0.4;
        const a1 = R.a1 * (0.75 + 0.25 * Math.sin(f * 2.4 + t * 0.5 + ri)), a2 = R.a2 * Math.cos(f * 1.9 - t * 0.35 + ri * 2);
        const spreadY = (f - 0.5) * fan * amp * (0.8 + 0.4 * Math.sin(t * 0.7 + ri * 1.7));   // çizgiler yelpaze gibi açılır
        for (let i = 0; i < n; i++) {
          const u = i / (n - 1), h = env[i] * amp * (o.idle + sp[i] * (1 + E * 0.9)) * R.amp;
          // tiz: sağ tarafa doğru artan ince, hızlı titreşim
          const tr = rip * u * Math.sin(6.2832 * (6 + ri) * u - tt * (9 + ri * 2) + f * 3);
          const dy = env[i] * spreadY * (0.4 + sp[i]) + h * (a1 * Math.sin(6.2832 * R.f1 * u + t * R.s1 + ph) + a2 * Math.sin(6.2832 * R.f2 * u - t * R.s2 + ph * 0.8) + tr);
          ys[i] = this.cy + lim * Math.tanh(dy / lim);          // kenara yaklaşınca yumuşak sınır: güçlü vuruşta ekrandan taşmaz
        }
        if (j === 0) first.set(ys);
        g.strokeStyle = this.grads[ri];
        g.beginPath(); path(ys, true);
        g.globalAlpha = o.glowAlpha; g.lineWidth = o.glowWidth * S; g.stroke();
        g.globalAlpha = o.lineAlpha * (0.65 + 0.35 * Math.sin(f * 7 + t + ri)); g.lineWidth = Math.max(1, o.lineWidth * S); g.stroke();
      }
      // ilk ve son çizgi arası saydam dolgu: ipeğin yüzeyi
      g.beginPath(); path(first, true); back(ys); g.closePath();
      g.fillStyle = this.grads[ri]; g.globalAlpha = o.fillAlpha; g.fill();
    });
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
  }
}

  const SRC_BANDS = 64;
  function create(box, kind, opts) {
    opts = opts || {};
    // Pi'de akıcı kalsın diye 0,75 çözünürlükte çizilir, CSS ile ekrana yayılır (ölçüm: Yeşil Damla tam çözünürlükte ~38, 0,75'te ~53 kare/sn)
    RENDER.scale = opts.scale || (kind === 'dolphin' || kind === 'dotmatrix' ? 1 : 0.75);       // Yunus tam çözünürlükte de 60 kare/sn (ince çubuklar net kalsın)
    const c = document.createElement('canvas');
    c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
    box.appendChild(c);
    const KINDS = { green: ParticleSpectrum, blue: NeonGridSpectrum, dolphin: DolphinSpectrum, meadow: MeadowSpectrum, ocean: OceanSpectrum, 'rain-glass': RainGlassSpectrum, 'drop-peak': DropPeakSpectrum, silver: SilverSpectrum, terrain: TerrainSpectrum, dotmatrix: DotMatrixSpectrum, abyss: AbyssSpectrum, silk: SilkSpectrum };
    const viz = new (KINDS[kind] || ParticleSpectrum)(c, opts.viz);
    const bands = new Float32Array(SRC_BANDS);
    // sens: gelen seviye çarpanı (önceden 0.85: çubuklar tavana nadiren yaklaşıyordu)
    const KNEE = 1.7;
    let sens = opts.sens || 0.95, alive = true, raf = null, last = 0, lastFeed = 0;
    function feed(s) {
      const b = s && s.bands;
      if (!b || !b.length || !s.src) return;
      lastFeed = performance.now();
      const r = resample(b, SRC_BANDS);
      // yumuşak diz: orta seviyeleri yükseltir (0.6 -> ~0.72), 1'i 1'de bırakır; çubuklar tavanı görür ama tepeler düz kesilmez
      for (let i = 0; i < SRC_BANDS; i++) { const x = clamp01(r[i] * sens); bands[i] = KNEE * x / (1 + (KNEE - 1) * x); }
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
      destroy: function () { alive = false; if (raf) cancelAnimationFrame(raf); raf = null; if (viz.destroy) viz.destroy(); box.innerHTML = ''; },
    };
  }
  window.BarViz = { create: create };
})();
