  // ---------- canlı durum bağlantısı (/ws) ----------
  // Tüm ekranlar tek WebSocket'i paylaşır. Kullanım:
  //   Live.on('radio', function (state) { ... });   // her değişiklikte çağrılır
  //   Live.last.radio                                // son gelen durum
  // Bağlantı koparsa 2 sn sonra kendiliğinden yeniden bağlanır.
  (function () {
    var handlers = {}, last = {};
    function emit(type, data) {
      last[type] = data;
      (handlers[type] || []).forEach(function (fn) {
        try { fn(data); } catch (e) { console.error(e); }
      });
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
      on: function (type, fn) {
        (handlers[type] = handlers[type] || []).push(fn);
        if (last[type] !== undefined) fn(last[type]);
      },
    };
    connect();
  })();
