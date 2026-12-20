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

    // geçmiş listesi ("Geçmiş" düğmesi): e-posta alanında e-postalar, arama alanında aramalar, düz alanda hepsi; şifre ve
    // sayı alanlarında boş
    function histItems(i, hist) {
      var k = kind(i);
      if (k === 'secret' || i.type === 'number' || i.type === 'tel') return [];
      var t = k === 'email' ? 'e' : (k === 'search' ? 's' : '');
      return (hist || []).filter(function (h) { return h && h.v && (!t || h.t === t); }).map(function (h) { return h.v; });
    }
    function histShown(rows) { return !!rows.querySelector('.kb-hist'); }
    // tuşların yerine aynı yükseklikte kaydırılabilir liste. Seçim parmak kalkınca olur: kaydırırken yanlış satır seçilmesin.
    function histShow(rows, items, pick) {
      var box = document.createElement('div'), hit = null, x = 0, y = 0;
      box.className = 'kb-hist';
      box.style.height = rows.offsetHeight + 'px';
      items.forEach(function (v) {
        var b = document.createElement('button');
        b.className = 'kb-hi';
        b.textContent = v;
        box.appendChild(b);
      });
      function drop() { if (hit) hit.classList.remove('pressed'); hit = null; }
      box.addEventListener('pointerdown', function (e) {
        drop();
        hit = e.target.closest('.kb-hi'); x = e.clientX; y = e.clientY;
        if (hit) hit.classList.add('pressed');
      });
      box.addEventListener('pointermove', function (e) { if (Math.abs(e.clientX - x) > 12 || Math.abs(e.clientY - y) > 12) drop(); });
      box.addEventListener('pointercancel', drop);
      box.addEventListener('pointerleave', drop);
      box.addEventListener('pointerup', function () { var b = hit; drop(); if (b) pick(b.textContent); });
      rows.replaceChildren(box);
    }

    // tuş balonu (iPhone gibi): üstte geniş baş, tuşun üstüne inen sap, aralarda yumuşak boyun — tek parça şekil.
    // Kenardaki tuşlarda baş ekrandan taşmasın diye yana kayar, sap tuşun üstünde kalır.
    var popTimer = null, SVGNS = 'http://www.w3.org/2000/svg';
    function popShow(container, key, label) {
      clearTimeout(popTimer);
      var p = container.querySelector('.kb-pop');
      if (!p) {
        p = document.createElement('div'); p.className = 'kb-pop';
        var svg = document.createElementNS(SVGNS, 'svg'), path = document.createElementNS(SVGNS, 'path'), t = document.createElement('span');
        svg.appendChild(path); p.appendChild(svg); p.appendChild(t); container.appendChild(p);
      }
      var c = container.getBoundingClientRect(), k = key.getBoundingClientRect();
      var kw = k.width, kh = k.height;
      var W = kw + Math.max(26, kw * 0.28), hh = Math.max(kh * 1.55, 60), neck = Math.max(14, kh * 0.55), H = hh + neck + kh;
      var left = Math.max(2, Math.min(c.width - W - 2, k.left - c.left + kw / 2 - W / 2));
      var x1 = Math.max(0, k.left - c.left - left), x2 = Math.min(W, x1 + kw);       // sapın kenarları (baş kutusuna göre)
      var r = Math.min(14, hh / 3), rb = Math.min(8, kh / 4), ny = hh + neck, m = hh + neck * 0.5;
      var d = 'M' + r + ',0H' + (W - r) + 'Q' + W + ',0 ' + W + ',' + r + 'V' + hh +
        'C' + W + ',' + m + ' ' + x2 + ',' + m + ' ' + x2 + ',' + ny + 'V' + (H - rb) +
        'Q' + x2 + ',' + H + ' ' + (x2 - rb) + ',' + H + 'H' + (x1 + rb) + 'Q' + x1 + ',' + H + ' ' + x1 + ',' + (H - rb) + 'V' + ny +
        'C' + x1 + ',' + m + ' 0,' + m + ' 0,' + hh + 'V' + r + 'Q0,0 ' + r + ',0Z';
      var svg = p.firstChild;
      svg.setAttribute('viewBox', '-1 -1 ' + (W + 2) + ' ' + (H + 2));
      svg.setAttribute('width', W + 2); svg.setAttribute('height', H + 2);
      svg.firstChild.setAttribute('d', d);
      var t = p.lastChild;
      t.textContent = label;
      t.style.height = hh + 'px';
      t.style.fontSize = Math.round(hh * 0.62) + 'px';
      p.style.left = (left - 1) + 'px';
      p.style.top = (k.bottom - c.top - H - 1) + 'px';
      p.style.width = (W + 2) + 'px';
      p.style.height = (H + 2) + 'px';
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
      histItems: histItems, histShown: histShown, histShow: histShow,
      popShow: popShow, popHide: popHide };
  })();
