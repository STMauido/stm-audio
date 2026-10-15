  // ---------- canlı durum bağlantısı (/ws) ----------
  // Tüm ekranlar tek WebSocket'i paylaşır. Kullanım:
  //   Live.on('radio', function (state) { ... });   // her değişiklikte çağrılır
  //   Live.last.radio                                // son gelen durum
  // Bağlantı koparsa 2 sn sonra kendiliğinden yeniden bağlanır.
  (function () {
    var handlers = {}, last = {}, filters = {};
    function emit(type, data) {
      if (filters[type]) { try { data = filters[type](data); } catch (e) { console.error(e); } }   // Live.filter: olayı dinleyicilerden önce dönüştür
      last[type] = data;
      var prof = window.__liveProf, t0 = prof ? performance.now() : 0;      // tanılama: olay başına işleme süresi
      (handlers[type] || []).forEach(function (fn) {
        try { fn(data); } catch (e) { console.error(e); }
      });
      if (prof) { var p = prof[type] || (prof[type] = { n: 0, ms: 0, max: 0 }), d = performance.now() - t0; p.n++; p.ms += d; if (d > p.max) p.max = d; }
    }
    function connect() {
      var ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
      ws.onmessage = function (e) {
        var msg = JSON.parse(e.data);
        emit(msg.type, msg.state);
      };
      ws.onclose = function () { emit('connection', false); setTimeout(connect, 2000); };
      ws.onopen = function () { emit('connection', true); };
    }
    window.Live = {
      last: last,
      filter: function (type, fn) { filters[type] = fn; },
      on: function (type, fn) {
        (handlers[type] = handlers[type] || []).push(fn);
        if (last[type] !== undefined) fn(last[type]);
      },
    };
    connect();
  })();
