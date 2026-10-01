/* Alev spektrumu (kaynak: ~/reference/fire-spectrum.html): WebGL ile alev + 2D kıvılcımlar.
   Spektrum göstergesinin "fire" teması (app/viz.js). Ses arka uçtan gelir (Live 'levels': 64 bant, 40 Hz – 16 kHz).
   Bas ortada, tizler kenarlarda (ayna). Ayarlar (settings "spectrum"): fire_sens (hassasiyet), fire_speed (alevin akış hızı),
   fire_height (alev boyu), fire_sparks (kıvılcımlar).
   FireViz.create(kutu, {sens, speed, height, sparks}) -> {feed(levels), setOptions(o), step(now), destroy()} */
(function () {
  var VS = 'attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }';
  var FS = [
    'precision highp float;',
    'uniform vec2 uRes; uniform float uTime; uniform float uEnergy; uniform float uBass; uniform float uHeight; uniform sampler2D uBands;',
    'float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }',
    'float noise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);',
    '  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y); }',
    'float fbm(vec2 p) { float v = 0.0, a = 0.5; mat2 r = mat2(0.8, -0.6, 0.6, 0.8);',
    '  for (int i = 0; i < 5; i++) { v += a * noise(p); p = r * p * 2.02; a *= 0.5; } return v; }',
    // kara cisim ışıması benzeri renk: koyu kırmızı -> turuncu -> sarı -> beyazımsı
    'vec3 firePalette(float h) { h = clamp(h, 0.0, 1.0); vec3 c = vec3(0.0);',
    '  c = mix(c, vec3(0.45, 0.03, 0.00), smoothstep(0.00, 0.25, h)); c = mix(c, vec3(0.95, 0.22, 0.02), smoothstep(0.20, 0.50, h));',
    '  c = mix(c, vec3(1.00, 0.55, 0.08), smoothstep(0.45, 0.72, h)); c = mix(c, vec3(1.00, 0.85, 0.35), smoothstep(0.70, 0.90, h));',
    '  c = mix(c, vec3(1.00, 0.97, 0.85), smoothstep(0.88, 1.00, h)); return c; }',
    'void main() {',
    '  vec2 uv = gl_FragCoord.xy / uRes; float aspect = uRes.x / uRes.y; float t = uTime;',
    '  vec2 q = vec2(uv.x * aspect, uv.y);',
    '  float swirl = fbm(q * vec2(2.2, 1.6) + vec2(0.0, -t * 0.9));',
    '  float dx = (swirl - 0.5) * 0.18 * (0.2 + uv.y * 1.6);',
    '  float sx = clamp(uv.x + dx * 0.35, 0.0, 1.0);',
    '  float lvl = texture2D(uBands, vec2(sx, 0.5)).r;',
    '  float height = (0.06 + lvl * 0.78 + uBass * 0.06) * uHeight;',
    '  vec2 fq = vec2(q.x * 6.5 + dx * 8.0, q.y * 2.6 - t * 2.4);',
    '  float n = fbm(fq); float n2 = fbm(fq * 2.1 + vec2(5.2, -t * 1.7)); float detail = n * 0.7 + n2 * 0.3;',
    '  float y = uv.y / height; float heat = 1.0 - y;',
    '  heat += (detail - 0.5) * 1.7 * smoothstep(0.0, 0.8, y);',
    '  heat -= smoothstep(0.55, 1.3, y) * (1.0 - detail) * 0.8;',
    '  heat = clamp(heat, 0.0, 1.0); heat = smoothstep(0.0, 1.0, heat); heat = pow(heat, 1.25) * (0.85 + 0.2 * uEnergy);',
    // tabanda en sıcak bölge beyaza yakın, çok parlıyordu: alt kısımda ısı biraz kısılır (sarı -> turuncu-sarı)
    '  heat *= 1.0 - 0.22 * smoothstep(0.30, 0.0, uv.y);',
    '  vec3 col = firePalette(heat);',
    '  float glow = exp(-max(0.0, y - 0.6) * 2.2) * (0.06 + 0.12 * uEnergy);',
    '  col += vec3(0.9, 0.25, 0.03) * glow * smoothstep(1.0, 0.0, uv.y);',
    '  float bed = smoothstep(0.035, 0.0, uv.y) * (0.6 + 0.4 * noise(vec2(uv.x * 60.0, t * 3.0)));',
    '  col += firePalette(0.6 + 0.15 * bed) * bed * 0.12;',
    '  gl_FragColor = vec4(col, 1.0);',
    '}'].join('\n');

  var BANDS = 48, MIN_HZ = 40, MAX_HZ = 12000, SRC_LO = 40, SRC_HI = 16000, SRC_N = 64;
  var W = 1280, H = 720, RENDER_SCALE = 0.5, MAX_SPARKS = 260;
  // alev bandı (40 Hz – 12 kHz, 48) -> arka uç bandı (40 Hz – 16 kHz, 64) eşlemesi
  var MAP = [];
  for (var i = 0; i < BANDS; i++) {
    var hz = MIN_HZ * Math.pow(MAX_HZ / MIN_HZ, (i + 0.5) / BANDS);
    MAP.push(Math.min(SRC_N - 1, Math.max(0, Math.log(hz / SRC_LO) / Math.log(SRC_HI / SRC_LO) * SRC_N - 0.5)));
  }

  function create(box, opts) {
    opts = opts || {};
    var glc = document.createElement('canvas'), sc = document.createElement('canvas');
    glc.style.cssText = sc.style.cssText = 'position:absolute;left:0;top:0;width:' + W + 'px;height:' + H + 'px;display:block;';
    sc.style.mixBlendMode = 'screen'; sc.style.pointerEvents = 'none';
    box.appendChild(glc); box.appendChild(sc);
    var gl = glc.getContext('webgl', { antialias: false, premultipliedAlpha: false });
    if (!gl) return { feed: function () {}, setOptions: function () {}, step: function () {}, destroy: function () { box.innerHTML = ''; } };
    function shader(type, src) {
      var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    }
    var prog = gl.createProgram();
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog); gl.useProgram(prog);
    var vb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    var loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    function U(n) { return gl.getUniformLocation(prog, n); }
    var uRes = U('uRes'), uTime = U('uTime'), uEnergy = U('uEnergy'), uBass = U('uBass'), uHeight = U('uHeight');
    var texW = BANDS * 2, texData = new Uint8Array(texW), tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, texW, 1, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, texData);
    gl.uniform1i(U('uBands'), 0);
    glc.width = Math.round(W * RENDER_SCALE); glc.height = Math.round(H * RENDER_SCALE);
    gl.viewport(0, 0, glc.width, glc.height);
    sc.width = W; sc.height = H;
    var sx = sc.getContext('2d');

    var cfg = { sens: 1.2, speed: 1, height: 1, sparks: true };
    var raw = new Float32Array(BANDS), lv = new Float32Array(BANDS), sparks = [];
    var last = performance.now(), ftime = 0, alive = true, raf = null, lastFeed = 0;

    function feed(s) {
      var b = s && s.bands;
      if (!b || !b.length || !s.src) return;
      lastFeed = performance.now();
      for (var i = 0; i < BANDS; i++) {
        var p = MAP[i], a = Math.floor(p), f = p - a, v = b[a] * (1 - f) + (b[Math.min(b.length - 1, a + 1)] || 0) * f;
        raw[i] = Math.max(0, Math.min(1, v * cfg.sens));
      }
    }
    function levelAtX(xn) { return texData[Math.floor(Math.min(texW - 1, Math.max(0, xn * texW)))] / 255; }

    function frame(now) {
      raf = alive ? requestAnimationFrame(frame) : null;
      var dt = Math.min(0.05, (now - last) / 1000); last = now;
      ftime += dt * cfg.speed;
      if (performance.now() - lastFeed > 600) for (var z = 0; z < BANDS; z++) raw[z] *= 0.9;   // ses kesildi: alev söner
      var energy = 0, bass = 0;
      for (var i = 0; i < BANDS; i++) {
        lv[i] += (raw[i] - lv[i]) * (raw[i] > lv[i] ? 0.5 : 0.08);
        energy += lv[i]; if (i < 5) bass += lv[i];
      }
      energy /= BANDS; bass /= 5;
      for (var x = 0; x < texW; x++) texData[x] = Math.round(lv[x < BANDS ? BANDS - 1 - x : x - BANDS] * 255);   // ayna: bas ortada
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, texW, 1, gl.LUMINANCE, gl.UNSIGNED_BYTE, texData);
      gl.uniform2f(uRes, glc.width, glc.height);
      gl.uniform1f(uTime, ftime % 1000);
      gl.uniform1f(uEnergy, energy);
      gl.uniform1f(uBass, bass);
      gl.uniform1f(uHeight, cfg.height);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      if (cfg.sparks) drawSparks(dt, energy, bass, now / 1000);
      else if (sparks.length) { sparks.length = 0; sx.clearRect(0, 0, W, H); }
    }

    function drawSparks(dt, energy, bass, t) {
      var spawn = (energy * 30 + bass * bass * 90) * dt * 2;
      var n = Math.floor(spawn) + (Math.random() < spawn % 1 ? 1 : 0);
      while (n-- > 0 && sparks.length < MAX_SPARKS) {
        var xn = Math.random(), lvl = levelAtX(xn);
        if (Math.random() > lvl * 1.4) continue;
        sparks.push({ x: xn * W, y: H * (1 - (0.06 + lvl * 0.78) * cfg.height * (0.45 + Math.random() * 0.4)),
          vx: (Math.random() - 0.5) * 30, vy: -(60 + Math.random() * 140 + bass * 120) * cfg.speed,
          life: 0, max: 0.8 + Math.random() * 1.6, s: 0.6 + Math.random() * 1.4, seed: Math.random() * 100 });
      }
      sx.clearRect(0, 0, W, H);
      sx.globalCompositeOperation = 'lighter';
      for (var i = sparks.length - 1; i >= 0; i--) {
        var p = sparks[i];
        p.life += dt;
        if (p.life > p.max || p.y < -10) { sparks.splice(i, 1); continue; }
        p.vx += Math.sin(t * 3 + p.seed) * 40 * dt;                       // hava akımı
        p.vy *= 0.995; p.x += p.vx * dt; p.y += p.vy * dt;
        var k = 1 - p.life / p.max, g = Math.round(120 + 110 * k), bch = Math.round(30 * k * k);
        sx.fillStyle = 'rgba(255,' + g + ',' + bch + ',' + (k * 0.9).toFixed(3) + ')';
        sx.beginPath(); sx.arc(p.x, p.y, p.s * (0.5 + k), 0, Math.PI * 2); sx.fill();
        sx.fillStyle = 'rgba(255,90,10,' + (k * 0.12).toFixed(3) + ')';
        sx.beginPath(); sx.arc(p.x, p.y, p.s * 5 * k + 1, 0, Math.PI * 2); sx.fill();
      }
      sx.globalCompositeOperation = 'source-over';
    }

    function setOptions(o) {
      o = o || {};
      if (o.sens != null) cfg.sens = Math.max(0.5, Math.min(2.5, +o.sens || 1.2));
      if (o.speed != null) cfg.speed = Math.max(0.3, Math.min(2.5, +o.speed || 1));
      if (o.height != null) cfg.height = Math.max(0.5, Math.min(1.4, +o.height || 1));
      if (o.sparks != null) cfg.sparks = !!o.sparks;
    }
    setOptions(opts);
    raf = requestAnimationFrame(frame);
    return {
      feed: feed, setOptions: setOptions,
      step: function (now) { frame(now); },                             // test / önizleme (arka plan sekmesinde rAF durur)
      // tema önizlemesi (tools): alev + kıvılcımlar tek resim, JPEG data URL
      snapshot: function (w, h) {
        frame(performance.now());
        var c = document.createElement('canvas'); c.width = w || 854; c.height = h || 480;
        var x = c.getContext('2d');
        x.drawImage(glc, 0, 0, c.width, c.height);
        x.globalCompositeOperation = 'screen'; x.drawImage(sc, 0, 0, c.width, c.height);
        return c.toDataURL('image/jpeg', 0.86);
      },
      destroy: function () {
        alive = false; if (raf) cancelAnimationFrame(raf); raf = null;
        var ext = gl.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext();   // GPU belleği hemen bırakılsın
        box.innerHTML = '';
      },
    };
  }
  window.FireViz = { create: create };
})();
