/* Şömine spektrumu (kaynak: ~/reference/fireplace-spectrum.html): fotoğraf kor yatağı + spektruma göre yükselen alevler.
   WebGL (alev + kor yatağı) + Canvas 2D (kıvılcımlar). Spektrum göstergesinin "fireplace" teması (app/viz.js).
   Kor yatağı fotoğrafı: frontend/meters/fireplace-bed.jpg (kaynak dosyadaki gömülü resim). Çizim sınıfı kaynaktan olduğu gibi alındı.
   FireplaceViz.create(kutu, {sens, viz}) -> {feed(levels), step(now), snapshot(w, h), destroy()} */
(function () {
  const VIZ = {
    renderScale: 0.5,      // shader çözünürlüğü — cihazda ölçüm: 0.75'te ~42, 0.5'te 60 kare/sn (kaynakta 0.75)
    bands: 48,
    attack: 0.35, decay: 0.07,   // alevler sert değil, yumuşak tepki versin
    gain: 1.1,
    bedImage: null,        // null = gömülü fotoğraf; ya da 'img/kor.jpg'
    bedTiles: 1,           // fotoğraf yatayda kaç kez (aynalı) döşensin — 1 = tek parça, simetri yok
    bedHeight: 0.30,       // kor yatağı yüksekliği (ekran oranı); null = fotoğraf oranından hesapla
    flameBase: 0.7,        // alev tabanı, kor yatağı yüksekliğinin oranı
    flameMinH: 0.14,       // sessizken kalan alev boyu (ekran oranı)
    flameMaxH: 0.75,       // en yüksek alev boyu
    wallGlow: 1.0,         // arka duvar kırmızı ışıması (0 = simsiyah)
    blueBase: 1.0,         // alev tabanındaki mavi gaz ışıması (0 = kapalı)
    maxSparks: 160,
    sparkRate: 0.08,       // frame başına kıvılcım (sessizken)
    sparkBass: 0.9,        // basa göre ek kıvılcım
  };
  const BED_IMAGE = '/meters/fireplace-bed.jpg';
  /* Kömür yığınının üst silüeti (sütun başına 1 bayt, 0..255 = alttan yükseklik) */
  const BED_TOPS = 'xsbGxsbHx8fHx8fHx8fHx8bFwr67t7Sxrq6urq2tra2trq6vr7CwsbGysrKysrKysrKys7Ozs7OztLS0tLW1tbW1tbW1tbW1tra2t7e4uLm5urq6uru6urq6uLazsa6sqqmpqqusra6vsLGysrOztLS0tbW1tra3t7e3uLi4uLi4vL/Dx8vP09PU1NTT09PT0tHR0NDPz87NzczMy8rKysnJycnJysrLzMzNzc3Nzc3Nzc3MzMvKycjHx8bGxsbGxsbGxsfHx8bGxcXExMTExcbHycrMzc/R0tTV1tbX19fX19fX19fX19fX1tbV1NPS0dDPzs3NzMzMzMzMzMvLy8rKysrKycnJycjHxsXEw8PDw8PDw8PDwsLCwsHBwcLCw8TExcXFxcbGxsbHx8jIycnJycnJycnJycnJycnJycnKysrLy8zMzMzMzMzMzMzMzMvKycnIx8fGxsbGxsbGx8fHx8jIycrLzM3Oz9DR0dHS0tLS09TV1tfY2dra2tra2tvb3Nzd3t7f39/g4ODg4ODg4eHi4+Xm5+jp6err7e/x8/X3+Pj5+fn4+Pf29PLx7+7t7Ovr6urp6enp6urq6urq6enp6Ofn5uXl5eXk5OTk5OTk5OTk5OXl5ebm5ubm5ubm5ubm5ubn5+fo6Onp6urq6urq6+vr7Ozs7O3t7e3u7u7u7u7v7+/v7+/v7+/v7+/v7u7t7ezr6urp6eno6Ojo6enp6erq6uvr7Ozs7e3u7u/v8PDw8PDw8PDw8O/v7u7t7Ozr6+vq6unp6Ojn5uXk4+Pi4+Tl5ufo6urp6eno6Ofn6Ojo6Ojp6enp6eno6Ofm5eTi4d/e2dXSzsvHxMTDw8PCwsLGy9DV2t/k5OTl5eXm5eXk4+Li4uLi4uPk5eXm5+jo6Ojo6Ofn5uXk4+Li4eHh4eHi4+Tk5ebn5+jo5+fn5uXk4+Lh4eDg4ODh4eLj5OTl5ubn5+fm5uXk4+Li4eDg39/f4ODh4uPj5OXl5ubm5uXk5OPi4eDf397e3t/f4OHi4uPk5eXl5eXk5OPi4eDf397e3t7e3t/g4eLi4+Tk5OTk5OPi4eDf29bSzsnFwcC/v8HEx8rN0NPT0dDOzMvJyMjJy8zOz9HT1NTV1tbX19jY2NjY2NjY2NjY19fX19fX1tXU0tDPzcfBvLawq6Wmpqamp6enp6eoqKioqampqamqq6usra2urq+xsrO1uLy+wMLExsfHyMnKysvLzMzMzMzMzMzMzMzMzMzMzs/Q0tPU1dXU1NTSz83LycfExMTExLuzq6Kako+VnKOqsbm8vsDCw8XFxcXFxMTExMTFxsfIycrMzM3Nzc3Nzc3Nzc3MzMvKysnJycnJycrMzc7P0dLS09PT1NTV1tfY2dna2tra2djY1tXU09LS0dHR0dHR0tPU1NXU0tDOzMrHx8fHx8fHyMjIycnKysvMzMzNzc3Nzc3My8fEwb67uLe4ury+wMPFxsfIycnKysrKy8vLzMzNzs7Pz9DQ0NHR0tLT09TU1NTU1NTU09LR0M7NzMvKycjIyMnJysrLy8vLzMzMzMzMzMvLy8vLy8vLy8vLy8vMzMzMzM3Nzc0=';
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

const FIRE_VS = `
attribute vec2 aPos; varying vec2 vUv;
void main(){ vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FIRE_FS = `
precision mediump float;
uniform vec2 uRes; uniform float uTime;
uniform sampler2D uBands; uniform sampler2D uBed; uniform sampler2D uTops; uniform float uHasTops;
uniform float uLevel; uniform float uBass; uniform float uHasBed;
uniform float uBase; uniform float uMaxH; uniform float uMinH;
uniform float uBedH; uniform float uTiles; uniform float uWall; uniform float uBlue;
varying vec2 vUv;

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p){
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++){ v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
  return v;
}
vec3 fireCol(float t){
  t = clamp(t, 0.0, 1.0);
  vec3 c = mix(vec3(0.0), vec3(0.6, 0.05, 0.0), smoothstep(0.0, 0.3, t));
  c = mix(c, vec3(1.0, 0.36, 0.03), smoothstep(0.25, 0.6, t));
  c = mix(c, vec3(1.0, 0.74, 0.2), smoothstep(0.55, 0.9, t));
  return c;
}
void main(){
  vec2 uv = vUv; float asp = uRes.x / uRes.y;

  // ---- arka duvar: kırmızı ışıma, üst köşeler karanlık
  float cx = uv.x - 0.5;
  float wall = 0.6 * exp(-pow(cx * 1.4, 2.0)) + 0.5 * smoothstep(0.32, 0.5, abs(cx));
  wall *= (1.0 - uv.y * 0.55) * (0.6 + 0.45 * uLevel + 0.06 * sin(uTime * 9.0) * uBass);
  vec3 col = vec3(0.8, 0.13, 0.03) * wall * uWall;
  col *= mix(1.0, 0.25, smoothstep(0.55, 1.0, uv.y));

  // ---- alev dilleri
  float y = uv.y - uBase + (fbm(vec2(uv.x * asp * 2.5, uTime * 0.3)) - 0.5) * 0.08;
  float wob = (fbm(vec2(uv.x * 3.0, uv.y * 2.0 - uTime * 0.7)) - 0.5) * 0.06 * clamp(y * 4.0, 0.0, 1.0);
  float h = texture2D(uBands, vec2(clamp(uv.x + wob, 0.0, 1.0), 0.5)).r;
  float H = uMinH + h * uMaxH;
  // ayrık diller: yatayda dalgalanan kolon alanı, her dilin boyu farklı
  float cols = fbm(vec2(uv.x * asp * 3.2 + wob * 6.0, uv.y * 0.7 - uTime * 0.55));
  float colMask = smoothstep(0.38, 0.66, cols);
  H *= 0.35 + 0.95 * colMask;
  float d = y / H;
  float n1 = fbm(vec2(uv.x * asp * 6.0, uv.y * 3.0 - uTime * 2.3));
  float n2 = fbm(vec2(uv.x * asp * 14.0 + 3.1, uv.y * 5.5 - uTime * 3.8));
  float tongue = n1 * 0.65 + n2 * 0.45;
  float inten = 1.15 - d * 1.1 + (tongue - 0.55) * 1.8 * clamp(d + 0.15, 0.0, 1.5);
  inten *= smoothstep(-0.06, 0.03, y) * (0.3 + 0.7 * colMask);
  inten = min(pow(clamp(inten, 0.0, 1.0), 1.3), 0.9);
  vec3 fc = fireCol(inten);
  col = mix(col, fc, smoothstep(0.04, 0.35, inten)) + fc * 0.22;

  // taban: hafif mavi gaz ışıması
  float blue = exp(-pow(y / 0.07, 2.0)) * (0.35 + 0.65 * colMask) * (0.4 + uLevel);
  col += vec3(0.12, 0.2, 0.85) * blue * uBlue * smoothstep(-0.03, 0.01, y);

  // ---- kor yatağı (fotoğraf, aynalı döşeme) + titreşen korlar
  float v = uv.y / uBedH;
  if (uHasBed > 0.5 && v < 1.0) {
    float bx = uv.x * uTiles; float k = floor(bx); float fx = fract(bx);
    if (mod(k, 2.0) > 0.5) fx = 1.0 - fx;
    vec3 c = texture2D(uBed, vec2(fx, v)).rgb;
    float hot = clamp((c.r - c.b * 1.2 - 0.18) * 2.2, 0.0, 1.0);
    float fl = 0.55 + 0.8 * fbm(vec2(uv.x * asp * 7.0, uv.y * 7.0 + uTime * 0.5)) + 0.35 * uBass;
    c *= mix(1.0, fl, hot);
    c += vec3(1.0, 0.45, 0.1) * hot * hot * 0.25 * (0.5 + uLevel);   // korların ışıltısı
    // kömür silüeti: kahverengi/turuncu pikseller opak, üstteki mavimsi pus şeffaf
    float a;
    if (uHasTops > 0.5) {                         // kömür silüetinden kes
      float vt = texture2D(uTops, vec2(fx, 0.5)).r;
      a = smoothstep(vt + 0.02, vt - 0.02, v);
    } else {
      a = smoothstep(1.0, 0.72, v);
    }
    col = mix(col, c, a);
  }
  gl_FragColor = vec4(col, 1.0);
}`;

class FireplaceSpectrum {
  constructor(glCanvas, fxCanvas, opts = {}) {
    this.c = glCanvas; this.fx = fxCanvas; this.f = fxCanvas.getContext('2d');
    this.o = { ...VIZ, ...opts }; this.n = this.o.bands;
    this.sm = new Smoother(this.n, this.o.attack, this.o.decay);
    this.bandBytes = new Uint8Array(this.n);
    this.v = new Float32Array(this.n);
    this.level = 0; this.bass = 0; this.t = 0; this.sparks = [];
    this.bedAspect = 1199 / 285;
    this.initGL();
    this.loadBed(this.o.bedImage || BED_IMAGE);
    if (BED_TOPS) this.loadTops(BED_TOPS);
    this.resize();
  }
  initGL() {
    const gl = this.gl = this.c.getContext('webgl', { antialias: false, alpha: false, premultipliedAlpha: false });
    if (!gl) throw new Error('WebGL yok');
    const sh = (type, src) => {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const p = this.prog = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, FIRE_VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FIRE_FS));
    gl.linkProgram(p); gl.useProgram(p);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(p, 'aPos'); gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.u = {};
    ['uRes', 'uTime', 'uBands', 'uBed', 'uLevel', 'uBass', 'uHasBed', 'uBase', 'uMaxH', 'uMinH',
     'uBedH', 'uTiles', 'uWall', 'uBlue', 'uTops', 'uHasTops'].forEach(k => this.u[k] = gl.getUniformLocation(p, k));
    const tex = unit => {
      const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };
    this.texBands = tex(0); this.texBed = tex(1); this.texTops = tex(2);
    gl.uniform1i(this.u.uBands, 0); gl.uniform1i(this.u.uBed, 1); gl.uniform1i(this.u.uTops, 2);
    gl.uniform1f(this.u.uHasTops, 0);
    gl.uniform1f(this.u.uHasBed, 0);
  }
  loadBed(src) {
    const img = new Image();
    img.onload = () => {
      const gl = this.gl;
      this.bedAspect = img.naturalWidth / img.naturalHeight;
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.texBed);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.uniform1f(this.u.uHasBed, 1);
      this.resize();
    };
    img.onerror = () => console.warn('Kor görseli yüklenemedi:', src);
    img.src = src;
  }
  loadTops(b64) {
    const bin = atob(b64), arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.texTops);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, arr.length, 1, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, arr);
    gl.uniform1f(this.u.uHasTops, 1);
  }
  resize() {
    const rr = this.c.getBoundingClientRect(), r = { width: rr.width || 1280, height: rr.height || 720 };
    const dpr = 1;
    const s = dpr * this.o.renderScale;
    this.c.width = Math.max(2, Math.round(r.width * s)); this.c.height = Math.max(2, Math.round(r.height * s));
    this.fx.width = Math.max(2, Math.round(r.width * dpr)); this.fx.height = Math.max(2, Math.round(r.height * dpr));
    this.W = this.fx.width; this.H = this.fx.height; this.S = this.H / 300;
    this.sparks.length = 0;
    // kor yatağı yüksekliği: fotoğraf oranı korunarak, ekrana bedTiles kadar aynalı döşenir
    const tiles = this.o.bedTiles;
    this.bedH = this.o.bedHeight || Math.min(0.6, (r.width / tiles / this.bedAspect) / Math.max(1, r.height));
    this.base = this.bedH * this.o.flameBase;
    const gl = this.gl;
    gl.viewport(0, 0, this.c.width, this.c.height);
    gl.uniform2f(this.u.uRes, this.c.width, this.c.height);
    gl.uniform1f(this.u.uBedH, this.bedH);
    gl.uniform1f(this.u.uTiles, tiles);
    gl.uniform1f(this.u.uBase, this.base);
    gl.uniform1f(this.u.uMaxH, this.o.flameMaxH);
    gl.uniform1f(this.u.uMinH, this.o.flameMinH);
    gl.uniform1f(this.u.uWall, this.o.wallGlow);
    gl.uniform1f(this.u.uBlue, this.o.blueBase);
  }
  update(bands, dt) {
    const n = this.n, o = this.o, k = dt * 60;
    const raw = this.sm.step(resample(bands, n), dt);
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const a = raw[Math.max(0, i - 1)], b = raw[i], c = raw[Math.min(n - 1, i + 1)];
      const val = clamp01((a + b * 2 + c) / 4 * o.gain);
      this.v[i] = val; this.bandBytes[i] = val * 255 | 0; sum += val;
    }
    this.level += (sum / n - this.level) * Math.min(1, dt * 5);
    const b = (this.v[0] + this.v[1] + this.v[2] + this.v[3]) / 4;
    this.bass += (b - this.bass) * Math.min(1, dt * 10);
    this.t += dt;

    // kıvılcımlar: kor yatağının üst kenarından, yüksek alevlerin olduğu yerlerden daha çok
    const S = this.S, W = this.W, H = this.H, baseY = H * (1 - this.base);
    const exp = (o.sparkRate + this.bass * o.sparkBass) * k;
    let cnt = Math.floor(exp) + (Math.random() < exp % 1 ? 1 : 0);
    while (cnt-- > 0 && this.sparks.length < o.maxSparks) {
      let x = 0;
      for (let tries = 0; tries < 4; tries++) {
        x = Math.random(); if (Math.random() < 0.25 + this.v[Math.min(n - 1, x * n | 0)]) break;
      }
      const life = 1 + Math.random() * 2.2;
      this.sparks.push({
        x: x * W, y: baseY - Math.random() * H * 0.05,
        vx: (Math.random() - 0.5) * 0.6 * S, vy: -(0.8 + Math.random() * 2.2) * S,
        life, max: life, r: (0.5 + Math.random() * 1.2) * S, ph: Math.random() * 6.28,
      });
    }
    const P = this.sparks;
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i];
      p.ph += dt * 3; p.vx += Math.sin(p.ph) * 0.03 * S * k;
      p.x += p.vx * k; p.y += p.vy * k; p.vy *= Math.pow(0.996, k); p.life -= dt;
      if (p.life <= 0 || p.y < -10) { P[i] = P[P.length - 1]; P.pop(); }
    }
  }
  render() {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.texBands);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, this.n, 1, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, this.bandBytes);
    gl.uniform1f(this.u.uTime, this.t);
    gl.uniform1f(this.u.uLevel, this.level);
    gl.uniform1f(this.u.uBass, this.bass);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    const f = this.f;
    f.clearRect(0, 0, this.W, this.H);
    f.globalCompositeOperation = 'lighter';
    for (const p of this.sparks) {
      const a = Math.min(1, p.life / p.max * 1.5) * (0.6 + 0.4 * Math.sin(p.ph * 4));
      const cool = 1 - p.life / p.max;
      f.fillStyle = `rgba(255,${200 - cool * 130 | 0},${80 - cool * 70 | 0},${a})`;
      f.beginPath(); f.arc(p.x, p.y, p.r, 0, 6.2832); f.fill();
    }
    f.globalCompositeOperation = 'source-over';
  }
}

  const SRC_BANDS = 64;
  function create(box, opts) {
    opts = opts || {};
    const mk = () => { const c = document.createElement('canvas'); c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block'; box.appendChild(c); return c; };
    const glc = mk(), fx = mk();
    const viz = new FireplaceSpectrum(glc, fx, opts.viz);
    const bands = new Float32Array(SRC_BANDS);
    let sens = opts.sens || 1, alive = true, raf = null, last = 0, lastFeed = 0;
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
      if (now - lastFeed > 1500) for (let i = 0; i < SRC_BANDS; i++) bands[i] *= 0.9;      // veri kesildi: alevler kısılır
      viz.update(bands, dt); viz.render();
    }
    raf = requestAnimationFrame(frame);
    return {
      feed: feed, viz: viz,
      step: function (now) { frame(now); },
      snapshot: function (w, h) {
        frame(performance.now());                 // WebGL tuvali çizildiği karede okunmalı
        const s = document.createElement('canvas'); s.width = w || 854; s.height = h || 480;
        const x = s.getContext('2d');
        x.drawImage(glc, 0, 0, s.width, s.height);
        x.globalCompositeOperation = 'lighter'; x.drawImage(fx, 0, 0, s.width, s.height);
        return s.toDataURL('image/jpeg', 0.86);
      },
      destroy: function () {
        alive = false; if (raf) cancelAnimationFrame(raf); raf = null;
        const ext = viz.gl.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext();   // GPU belleği hemen bırakılsın
        box.innerHTML = '';
      },
    };
  }
  window.FireplaceViz = { create: create };
})();
