/**
 * SpectrumEngine — segmented-bar audio spectrum visualizer + L/R level meters
 * ---------------------------------------------------------------------------
 * Zero dependencies, plain JS. Draws a classic LED-style spectrum (sharp
 * rectangular segments, blue-at-bottom -> red-at-top, with peak-hold) onto a
 * <canvas>, and optionally builds two vertical dB-scale meters (L/R) into
 * container elements you provide.
 *
 * USAGE
 * -----
 *   const viz = SpectrumEngine.create({
 *     canvas: document.getElementById('specCanvas'),   // required
 *     leftMeter: document.getElementById('meterL'),    // optional container
 *     rightMeter: document.getElementById('meterR'),   // optional container
 *     bars: 48,
 *     segments: 22,
 *     fallSpeed: 4,
 *     sideMeters: true,
 *     demo: true,   // true = engine invents its own levels (for previews/testing)
 *   });
 *
 *   viz.start();
 *   viz.stop();
 *   viz.destroy();
 *
 *   // once you have a real audio source, turn demo mode off and feed levels
 *   // yourself (e.g. from a Web Audio AnalyserNode, or values pushed over a
 *   // WebSocket from the backend's FFT):
 *   viz.setDemo(false);
 *   viz.feedBars(levelsArray);          // array of 0..1, any length — resampled to `bars`
 *   viz.feedStereo(levelLeft, levelRight); // two 0..1 numbers
 *
 *   // live-adjust from a settings screen:
 *   viz.setOptions({ bars: 60, segments: 30, fallSpeed: 6, sideMeters: false });
 *
 * The left/right meter containers, if given, are populated automatically —
 * you don't need to build their tick marks or fill bars yourself. If you
 * only want the main spectrum (no side meters), just omit leftMeter/rightMeter.
 *
 * This file has no references to any specific page's DOM ids — it only
 * touches the elements you pass in, so it can be dropped into any screen
 * (standby screen, now-playing background, a settings preview, etc.).
 */
(function (global) {
  'use strict';

  const DEFAULTS = {
    bars: 48,
    segments: 22,
    fallSpeed: 4,       // 1 (slow) .. 10 (fast) peak-fall speed
    sideMeters: true,
    demo: true,
    barGap: 4,          // px, gap between spectrum bars
    segGap: 2,           // px, gap between segments within a bar
    colorBottom: [59, 130, 246],  // blue
    colorTop: [232, 72, 74],      // red
    dbMarks: [0, -6, -12, -18, -24, -30, -40, -60],
  };

  function lerpColor(c0, c1, t) {
    return [
      Math.round(c0[0] + (c1[0] - c0[0]) * t),
      Math.round(c0[1] + (c1[1] - c0[1]) * t),
      Math.round(c0[2] + (c1[2] - c0[2]) * t),
    ];
  }

  function pctForDb(db) {
    const raw = ((0 - db) / (0 - -60)) * 100;
    return 3 + raw * 0.94; // inset a touch so the 0 / -60 labels never clip
  }

  function resample(srcArray, targetLen) {
    // nearest-neighbour resample so any incoming analyser array (e.g. 128 or
    // 256 FFT bins) can drive however many bars the current layout wants
    if (srcArray.length === targetLen) return srcArray;
    const out = new Array(targetLen);
    for (let i = 0; i < targetLen; i++) {
      out[i] = srcArray[Math.floor((i / targetLen) * srcArray.length)] || 0;
    }
    return out;
  }

  class SpectrumEngine {
    constructor(opts) {
      this.opts = Object.assign({}, DEFAULTS, opts);
      if (!this.opts.canvas) throw new Error('SpectrumEngine: opts.canvas is required');

      this.canvas = this.opts.canvas;
      this.ctx = this.canvas.getContext('2d');
      this._running = false;
      this._rafId = null;

      this._bars = [];
      this._initBars();

      this._levelL = 0; this._targetL = 0;
      this._levelR = 0; this._targetR = 0;

      this._demoTimer = null;

      this._meterL = null; this._meterR = null;
      if (this.opts.leftMeter) this._meterL = this._buildMeter(this.opts.leftMeter, 'L');
      if (this.opts.rightMeter) this._meterR = this._buildMeter(this.opts.rightMeter, 'R');
      this._applySideMetersVisibility();

      this._onResize = () => this._resizeCanvas();
      global.addEventListener('resize', this._onResize);
      this._resizeCanvas();
    }

    // ---------------- public API ----------------

    start() {
      if (this._running) return;
      this._running = true;
      if (this.opts.demo) this._startDemo();
      this._loop();
    }

    stop() {
      this._running = false;
      if (this._rafId) cancelAnimationFrame(this._rafId);
      this._stopDemo();
    }

    destroy() {
      this.stop();
      global.removeEventListener('resize', this._onResize);
      if (this._meterL) this._meterL.container.innerHTML = '';
      if (this._meterR) this._meterR.container.innerHTML = '';
    }

    setOptions(patch) {
      const rebuildBars = patch.bars !== undefined && patch.bars !== this.opts.bars;
      Object.assign(this.opts, patch);
      if (rebuildBars) this._initBars();
      if (patch.sideMeters !== undefined) this._applySideMetersVisibility();
      if (patch.demo !== undefined) (patch.demo ? this._startDemo() : this._stopDemo());
    }

    setDemo(on) { this.setOptions({ demo: on }); }

    /** Feed real per-band levels (0..1). Any array length is fine — it's resampled to opts.bars. */
    feedBars(levelsArray) {
      if (this.opts.demo) return; // demo mode owns the data; call setDemo(false) first
      const resampled = resample(levelsArray, this.opts.bars);
      resampled.forEach((lvl, i) => { if (this._bars[i]) this._bars[i].target = Math.max(0, Math.min(1, lvl)); });
    }

    /** Feed real L/R channel levels (0..1 each). */
    feedStereo(levelLeft, levelRight) {
      if (this.opts.demo) return;
      this._targetL = Math.max(0, Math.min(1, levelLeft));
      this._targetR = Math.max(0, Math.min(1, levelRight));
    }

    // ---------------- internals ----------------

    _initBars() {
      this._bars = Array.from({ length: this.opts.bars }, () => ({
        level: 0, target: 0, peak: 0, peakHold: 0,
      }));
    }

    _resizeCanvas() {
      const rect = this.canvas.getBoundingClientRect();
      const dpr = global.devicePixelRatio || 1;
      this.canvas.width = rect.width * dpr;
      this.canvas.height = rect.height * dpr;
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    _startDemo() {
      this._stopDemo();
      this._demoTimer = setInterval(() => {
        this._bars.forEach(b => {
          const r = Math.random();
          b.target = r < 0.12 ? 0.75 + Math.random() * 0.25 : Math.random() * 0.65;
        });
        this._targetL = Math.random() < 0.1 ? 0.85 + Math.random() * 0.15 : Math.random() * 0.7;
        this._targetR = Math.random() < 0.1 ? 0.85 + Math.random() * 0.15 : Math.random() * 0.7;
      }, 220);
    }
    _stopDemo() {
      if (this._demoTimer) clearInterval(this._demoTimer);
      this._demoTimer = null;
    }

    _buildMeter(container, label) {
      container.innerHTML = '';
      const lbl = document.createElement('span');
      lbl.className = 'se-meter-label';
      lbl.textContent = label;
      container.appendChild(lbl);

      const track = document.createElement('div');
      track.className = 'se-meter-track';
      container.appendChild(track);

      const fill = document.createElement('div');
      fill.className = 'se-meter-fill';
      track.appendChild(fill);

      const mask = document.createElement('div');
      mask.className = 'se-meter-mask';
      mask.style.height = '100%';
      track.appendChild(mask);

      this.opts.dbMarks.forEach(db => {
        const tick = document.createElement('div');
        tick.className = 'se-meter-tick';
        tick.style.top = pctForDb(db) + '%';
        tick.textContent = db === 0 ? '0' : db;
        track.appendChild(tick);
      });

      return { container, track, fill, mask };
    }

    _applySideMetersVisibility() {
      [this.opts.leftMeter, this.opts.rightMeter].forEach(el => {
        if (el) el.style.display = this.opts.sideMeters ? '' : 'none';
      });
    }

    _loop() {
      if (!this._running) return;
      this._draw();
      this._drawMeters();
      this._rafId = requestAnimationFrame(() => this._loop());
    }

    _draw() {
      const rect = this.canvas.getBoundingClientRect();
      const W = rect.width, H = rect.height;
      const { ctx, opts } = this;
      ctx.clearRect(0, 0, W, H);

      const n = opts.bars;
      const barW = (W - opts.barGap * (n - 1)) / n;
      const segH = (H - opts.segGap * (opts.segments - 1)) / opts.segments;

      this._bars.forEach((b, i) => {
        // (CM5 Media Hub) sese daha yakın: hızlı yüksel, orta hızda düş (orijinali sabit 0.18)
        b.level += (b.target - b.level) * (b.target > b.level ? 0.55 : 0.25);

        if (b.level >= b.peak) {
          b.peak = b.level;
          b.peakHold = 26;
        } else if (b.peakHold > 0) {
          b.peakHold--;
        } else {
          b.peak -= 0.0025 * opts.fallSpeed;
          if (b.peak < b.level) b.peak = b.level;
        }

        const x = i * (barW + opts.barGap);
        const litSegs = Math.round(b.level * opts.segments);
        const peakSeg = Math.min(opts.segments - 1, Math.round(b.peak * opts.segments));

        for (let s = 0; s < opts.segments; s++) {
          const t = s / (opts.segments - 1);
          const y = H - (s + 1) * segH - s * opts.segGap;
          const [r, g, bl] = lerpColor(opts.colorBottom, opts.colorTop, t);
          ctx.fillStyle = s < litSegs ? `rgb(${r},${g},${bl})` : `rgba(${r},${g},${bl},0.08)`;
          ctx.fillRect(x, y, barW, segH); // sharp corners, intentionally no border radius
        }

        if (peakSeg >= 0) {
          const py = H - (peakSeg + 1) * segH - peakSeg * opts.segGap;
          ctx.fillStyle = 'rgba(255,255,255,0.92)';
          ctx.fillRect(x, py, barW, Math.max(2, segH * 0.35));
        }
      });
    }

    _drawMeters() {
      if (!this.opts.sideMeters) return;
      this._levelL += (this._targetL - this._levelL) * 0.45;
      this._levelR += (this._targetR - this._levelR) * 0.45;
      if (this._meterL) this._meterL.mask.style.height = (100 - this._levelL * 100) + '%';
      if (this._meterR) this._meterR.mask.style.height = (100 - this._levelR * 100) + '%';
    }
  }

  global.SpectrumEngine = {
    create(opts) { return new SpectrumEngine(opts); },
  };
})(window);

/**
 * REQUIRED CSS for the L/R meters (only needed if you pass leftMeter/rightMeter).
 * The spectrum canvas itself needs no extra CSS beyond giving it a sized
 * container (width/height via its parent element).
 *
 * .se-meter-label { display:block; font-size:9px; color:#8C8C93; text-align:center; margin-bottom:2px; }
 * .se-meter-track { position:relative; flex:1; width:100%; overflow:hidden; }
 * .se-meter-fill  { position:absolute; inset:0; background:linear-gradient(to top,#3B82F6 0%,#E8484A 100%); }
 * .se-meter-mask  { position:absolute; left:0; right:0; top:0; background:#0d0d10;
 *                   border-bottom:1px solid rgba(0,0,0,.35); transition:height .03s linear; }
 * .se-meter-tick  { position:absolute; left:0; right:0; display:flex; align-items:center; justify-content:center;
 *                   font-family:'IBM Plex Mono',monospace; font-size:10.5px; color:rgba(255,255,255,.85);
 *                   transform:translateY(-50%); z-index:2; text-shadow:0 1px 2px rgba(0,0,0,.8); }
 * .se-meter-tick::before, .se-meter-tick::after { content:""; position:absolute; top:50%; width:5px; height:1px;
 *                   background:rgba(255,255,255,.5); }
 * .se-meter-tick::before { left:0; }
 * .se-meter-tick::after  { right:0; }
 *
 * The leftMeter/rightMeter elements you pass in should themselves be a flex
 * column (display:flex; flex-direction:column; align-items:center) sized to
 * however wide/tall you want the meter to be — the engine only fills them in.
 */
