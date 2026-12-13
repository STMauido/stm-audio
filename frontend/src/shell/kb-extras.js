  // ---------- ekran klavyesi ekleri: öneriler + tuş büyütme balonu ----------
  // Hem kiosk klavyesi (keyboard.js) hem uygulama klavyesi (backend/webapps.py FIELD_KEYBOARD_JS) kullanır.
  // Geçmiş: daha önce girilen e-posta adresleri (t:'e') ve aramalar (t:'s'); şifre / doğrulama kodu asla kaydedilmez.
  (function () {
    if (window.__kbx) return;
    var DOMAINS = ['gmail.com', 'hotmail.com', 'outlook.com', 'icloud.com', 'yahoo.com', 'yandex.com', 'live.com', 'me.com'];
    var EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;
    var MAX = 40;

    // alan bilgisi: tür + ipucu (autocomplete, name, id, placeholder, aria-label, role)
    function info(f) {
      if (!f) return { type: '', hint: '' };
      var g = function (a) { return (f.getAttribute && f.getAttribute(a)) || ''; };
      return { type: String(f.type || '').toLowerCase(),
        hint: [g('autocomplete'), g('name'), g('id'), g('placeholder'), g('aria-label'), g('role')].join(' ') };
    }
    function kind(i) {
      var h = i.hint || '';
      if (i.type === 'password' || /one-time-code|new-password|current-password|cc-|\botp\b|parola|şifre|password|\bpin\b/i.test(h)) return 'secret';
      if (i.type === 'email' || /e-?mail|e-?posta|username|kullanıcı adı|apple id/i.test(h)) return 'email';
      if (i.type === 'search' || /searchbox|search|(^|\s)ara|arama|ne dinlemek/i.test(h)) return 'search';
      return 'text';
    }
    function low(s) { return String(s).toLocaleLowerCase('tr'); }

    // öneriler: [{label, add}] — add, alana eklenecek kalan kısım (yazılanın devamı)
    function suggest(i, v, hist) {
      var k = kind(i);
      if (k === 'secret') return [];
      v = v || '';
      var lv = low(v), out = [], seen = {};
      function push(full, label) {
        var lf = low(full);
        if (seen[lf] || lf === lv || lf.indexOf(lv) !== 0 || lf.length !== full.length) return;
        seen[lf] = 1;
        out.push({ label: label || full, add: full.slice(v.length) });
      }
      var emailish = k === 'email' || v.indexOf('@') >= 0;
      var t = emailish ? 'e' : (k === 'search' ? 's' : '');
      if (!t) return [];
      (hist || []).forEach(function (h) { if (h && h.t === t) push(h.v); });
      var at = v.indexOf('@');
      if (emailish && at > 0 && v.indexOf('@', at + 1) < 0) {
        var dom = low(v.slice(at + 1));
        DOMAINS.forEach(function (d) { if (d.indexOf(dom) === 0 && d !== dom) push(v.slice(0, at + 1) + d, '@' + d); });
      }
      return out.slice(0, 4);
    }
    // kaydedilecek giriş (ya da null): e-posta her alandan, diğer metin yalnız arama alanından
    function entry(i, v) {
      v = String(v || '').trim();
      var k = kind(i);
      if (k === 'secret' || v.length < 2 || v.length > 120 || /[\n\r]/.test(v)) return null;
      if (EMAIL.test(v)) return { t: 'e', v: v };
      if (k === 'search') return { t: 's', v: v };
      return null;
    }
    function addLocal(hist, e) {
      for (var j = hist.length - 1; j >= 0; j--) if (hist[j].t === e.t && low(hist[j].v) === low(e.v)) hist.splice(j, 1);
      hist.unshift(e);
      if (hist.length > MAX) hist.length = MAX;
    }
    function renderChips(box, list) {
      box.replaceChildren();
      list.forEach(function (s) {
        var b = document.createElement('button');
        b.className = 'kb-sg';
        b.dataset.action = 'sugg';
        b.dataset.add = s.add;
        b.textContent = s.label;
        box.appendChild(b);
      });
    }

    // tuş balonu: basılan tuşun üstünde büyük harf (parmağın altında kalmasın)
    var popTimer = null;
    function popShow(container, key, label) {
      clearTimeout(popTimer);
      var p = container.querySelector('.kb-pop');
      if (!p) { p = document.createElement('div'); p.className = 'kb-pop'; container.appendChild(p); }
      var c = container.getBoundingClientRect(), k = key.getBoundingClientRect();
      var w = Math.max(k.width * 1.5, k.width + 26), h = k.height * 2.2;
      var left = Math.max(2, Math.min(c.width - w - 2, k.left - c.left + k.width / 2 - w / 2));
      p.textContent = label;
      p.style.left = left + 'px';
      p.style.top = (k.bottom - c.top - h) + 'px';
      p.style.width = w + 'px';
      p.style.height = h + 'px';
      p.style.paddingBottom = k.height + 'px';
      p.classList.add('show');
    }
    function popHide(container) {
      clearTimeout(popTimer);
      popTimer = setTimeout(function () {
        var p = container.querySelector('.kb-pop');
        if (p) p.classList.remove('show');
      }, 70);
    }

    window.__kbx = { info: info, kind: kind, suggest: suggest, entry: entry, addLocal: addLocal, renderChips: renderChips,
      popShow: popShow, popHide: popHide };
  })();
