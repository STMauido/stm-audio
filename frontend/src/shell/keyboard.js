  // ---------- ekran klavyesi (kaynak tasarım: keyboard-demo.html) ----------
  // Kiosk modunda (veya test için ?osk=1) herhangi bir yazı alanına dokunulunca açılır.
  //  - type=password / autocapitalize="off" alanlarda otomatik büyük harf yapılmaz
  //  - inputmode="decimal|numeric|tel" alanlarda rakam katmanıyla açılır
  //  - Enter: alana gerçek bir Enter (keydown) gönderir, sonra klavyeyi kapatır
  //  - öneriler (kb-extras.js): e-posta tamamlama, önceki e-postalar / aramalar; dokunulan tuş üstte büyür
  // Ayarlar: window.OSK.setSettings({ scale, sound, soundLevel, autoCap, suggest, keyPop })
  (function () {
    var enabled = document.documentElement.classList.contains('kiosk') || /[?&]osk=1\b/.test(location.search);

    var LETTERS = [
      [['q','Q'],['w','W'],['e','E'],['r','R'],['t','T'],['y','Y'],['u','U'],['ı','I'],['o','O'],['p','P'],['ğ','Ğ'],['ü','Ü']],
      [['a','A'],['s','S'],['d','D'],['f','F'],['g','G'],['h','H'],['j','J'],['k','K'],['l','L'],['ş','Ş'],['i','İ']],
      [['z','Z'],['x','X'],['c','C'],['v','V'],['b','B'],['n','N'],['m','M'],['ö','Ö'],['ç','Ç']],
    ];
    var NUMBERS_ROW = ['1','2','3','4','5','6','7','8','9','0'];
    var SYMBOLS_1 = [
      ['1','2','3','4','5','6','7','8','9','0'],
      ['-','/',':',';','(',')','₺','&','@','"'],
      ['.',',','?','!',"'",'*','#','+'],
    ];
    var SYMBOLS_2 = [
      ['[',']','{','}','#','%','^','*','+','='],
      ['_','\\','|','~','<','>','€','£','¥','·'],
      ['.',',','?','!',"'",'§','±','÷'],
    ];
    var ICONS = {
      history: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.5"/><path d="M3.5 3.5v5h5M12 7.5V12l3 2"/></svg>',
      shift: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l8 8h-5v7H9v-7H4z"/></svg>',
      backspace: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z"/><path d="M18 9l-6 6M12 9l6 6"/></svg>',
      enter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 10l-5 5 5 5"/><path d="M20 4v7a4 4 0 0 1-4 4H4"/></svg>',
      down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
    };

    var settings = { scale: 1, sound: false, soundLevel: 'mid', autoCap: true, suggest: true, keyPop: true };
    var hist = [];                                   // öneri geçmişi (/api/keyboard/history)
    var KX = window.__kbx;
    var mode = 'letters', shiftOn = false, autoShift = false, field = null;

    var osk = document.createElement('div');
    osk.id = 'osk';
    osk.innerHTML =
      '<div class="kb"><div class="kb-top-row"><span class="kb-lang">TR</span>' +
      '<button class="kb-hbtn" hidden>' + ICONS.history + '<span>Geçmiş</span></button><div class="kb-sugg"></div>' +
      '<button class="kb-dismiss" data-action="close" aria-label="Klavyeyi kapat">' + ICONS.down + '</button></div>' +
      '<div class="kb-rows"></div></div>';
    document.body.appendChild(osk);
    var rowsEl = osk.querySelector('.kb-rows');
    var suggEl = osk.querySelector('.kb-sugg');
    var histBtn = osk.querySelector('.kb-hbtn');

    // Klavyeye dokunmak yazı alanının odağını kaçırmasın
    osk.addEventListener('pointerdown', function (e) { e.preventDefault(); });

    function key(label, action, cls, ch) {
      var b = document.createElement('button');
      b.className = 'kb-key' + (cls ? ' ' + cls : '');
      b.innerHTML = ICONS[label] || label;
      b.dataset.action = action;
      if (ch !== undefined) b.dataset.char = ch;
      return b;
    }
    function row(keys) {
      var r = document.createElement('div');
      r.className = 'kb-row';
      keys.forEach(function (k) { r.appendChild(k); });
      return r;
    }
    function bottomRow(switchLabel, switchAction) {
      return row([key(switchLabel, switchAction, 'wide dim'), key(',', 'char', '', ','),
        key('boşluk', 'space', 'space dim'), key('.', 'char', '', '.'), key('enter', 'enter', 'wide accent')]);
    }

    function build() {
      rowsEl.innerHTML = '';
      histBtn.classList.remove('on');
      var upper = shiftOn || autoShift;
      if (mode === 'letters') {
        rowsEl.appendChild(row(NUMBERS_ROW.map(function (n) { return key(n, 'char', '', n); })));
        LETTERS.forEach(function (letters, ri) {
          var keys = letters.map(function (p) { var c = upper ? p[1] : p[0]; return key(c, 'char', '', c); });
          if (ri === 2) {
            keys.unshift(key('shift', 'shift', 'wide shift' + (upper ? ' active' : '')));
            keys.push(key('backspace', 'backspace', 'wide'));
          }
          rowsEl.appendChild(row(keys));
        });
        rowsEl.appendChild(bottomRow('123', 'sym1'));
      } else {
        (mode === 'sym1' ? SYMBOLS_1 : SYMBOLS_2).forEach(function (chars, ri) {
          var keys = chars.map(function (c) { return key(c, 'char', '', c); });
          if (ri === 2) {
            keys.unshift(key(mode === 'sym1' ? '#+=' : '123', mode === 'sym1' ? 'sym2' : 'sym1', 'wide dim'));
            keys.push(key('backspace', 'backspace', 'wide'));
          }
          rowsEl.appendChild(row(keys));
        });
        rowsEl.appendChild(bottomRow('ABC', 'letters'));
      }
    }

    // ---- yazma yardımcıları ----
    function fireInput() { field.dispatchEvent(new Event('input', { bubbles: true })); refreshSugg(); }

    // ---- öneriler ----
    function refreshSugg() {
      if (!KX) return;
      KX.renderChips(suggEl, field && settings.suggest ? KX.suggest(KX.info(field), field.value, hist) : []);
      histBtn.hidden = !histList().length;
    }
    // "Geçmiş" düğmesi: önceki yazılar liste olarak tuşların yerine açılır; seçilen, alandaki yazının yerine geçer
    function histList() {
      if (!KX || !field || !settings.suggest || /decimal|numeric|tel/.test(field.inputMode || '')) return [];
      return KX.histItems(KX.info(field), hist);
    }
    histBtn.addEventListener('click', function () {
      if (!field) return;
      feedback();
      if (KX.histShown(rowsEl)) { build(); return; }
      KX.histShow(rowsEl, histList(), function (v) {
        if (!field) return;
        feedback();
        field.value = field.maxLength > 0 ? v.slice(0, field.maxLength) : v;
        try { field.selectionStart = field.selectionEnd = field.value.length; } catch (err) { /* email vb. */ }
        build();
        fireInput();
        updateAutoShift();
      });
      histBtn.classList.add('on');
    });
    function remember(f) {
      if (!KX || !f || !settings.suggest) return;
      var e = KX.entry(KX.info(f), f.value);
      if (!e) return;
      KX.addLocal(hist, e);
      fetch('/api/keyboard/history', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(e), keepalive: true }).catch(function () {});
    }
    function loadHist() {
      fetch('/api/keyboard/history').then(function (r) { return r.ok ? r.json() : []; })
        .then(function (h) { hist = Array.isArray(h) ? h : []; refreshSugg(); }).catch(function () {});
    }
    suggEl.addEventListener('click', function (e) {
      var b = e.target.closest('.kb-sg');
      if (!b || !field) return;
      feedback();
      insert(b.dataset.add);
      updateAutoShift();
    });
    function selStart() { return field.selectionStart == null ? field.value.length : field.selectionStart; }
    function selEnd() { return field.selectionEnd == null ? field.value.length : field.selectionEnd; }

    function insert(text) {
      var s = selStart(), e = selEnd();
      if (field.maxLength > 0 && field.value.length - (e - s) + text.length > field.maxLength) return;
      field.value = field.value.slice(0, s) + text + field.value.slice(e);
      try { field.selectionStart = field.selectionEnd = s + text.length; } catch (err) { /* number vb. */ }
      fireInput();
    }
    function backspace() {
      if (!field) return;
      var s = selStart(), e = selEnd();
      if (s === e && s > 0) s -= 1;
      field.value = field.value.slice(0, s) + field.value.slice(e);
      try { field.selectionStart = field.selectionEnd = s; } catch (err) { /* no-op */ }
      fireInput();
      updateAutoShift();
    }

    function wantsAutoCap(f) {
      if (!settings.autoCap || !f) return false;
      if (f.type === 'password' || f.type === 'email' || f.type === 'url') return false;
      var ac = (f.getAttribute('autocapitalize') || '').toLowerCase();
      if (ac === 'off' || ac === 'none') return false;
      return !f.inputMode || f.inputMode === 'text';
    }
    function updateAutoShift() {
      var before = field ? field.value.slice(0, selStart()) : '';
      var next = wantsAutoCap(field) && (before.trim() === '' || /[.!?]\s+$/.test(before));
      if (next !== autoShift) { autoShift = next; if (mode === 'letters') build(); }
    }

    // ---- geri bildirim: tık sesi ----
    // Tık sesini backend çalar (ui_sound.py, aplay): tarayıcı ses kanalını saniyelerce açık tutup
    // radyonun (MPD) DAC'ı açmasını engelliyordu; aplay sesi bitince DAC'ı hemen bırakır.
    function feedback() {
      if (!settings.sound) return;
      fetch('/api/ui/click', { method: 'POST', keepalive: true }).catch(function () {});
    }

    function handle(btn) {
      var a = btn.dataset.action;
      if (a === 'close') { close(); return; }
      if (!field) return;
      feedback();
      if (a === 'char') {
        insert(btn.dataset.char);
        if (autoShift && !shiftOn) { autoShift = false; build(); }
        else if (shiftOn) { shiftOn = false; build(); }
        updateAutoShift();
      } else if (a === 'space') {
        insert(' ');
        updateAutoShift();
      } else if (a === 'enter') {
        var f = field;
        var opts = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
        f.dispatchEvent(new KeyboardEvent('keydown', opts));
        f.dispatchEvent(new KeyboardEvent('keyup', opts));
        if (f.tagName === 'TEXTAREA') insert('\n'); else close();
      } else if (a === 'shift') {
        shiftOn = !(shiftOn || autoShift); autoShift = false; build();
      } else if (a === 'sym1' || a === 'sym2' || a === 'letters') {
        mode = a; build();
      }
    }

    rowsEl.addEventListener('click', function (e) {
      var b = e.target.closest('.kb-key');
      if (b && b.dataset.action !== 'backspace') handle(b);
    });
    osk.querySelector('.kb-dismiss').addEventListener('click', function () { close(); });

    // Silme tuşu: basılı tutunca tekrarlar
    var repeatTimer = null, repeatInterval = null;
    function stopRepeat() { clearTimeout(repeatTimer); clearInterval(repeatInterval); }
    // dokunulan harf tuşu parmağın üstünde büyür
    rowsEl.addEventListener('pointerdown', function (e) {
      var k = e.target.closest('.kb-key');
      if (KX && settings.keyPop && k && k.dataset.action === 'char') KX.popShow(osk, k, k.dataset.char);
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) {
      rowsEl.addEventListener(ev, function () { if (KX) KX.popHide(osk); });
    });
    rowsEl.addEventListener('pointerdown', function (e) {
      var b = e.target.closest('[data-action="backspace"]');
      if (!b || !field) return;
      feedback();
      backspace();
      repeatTimer = setTimeout(function () { repeatInterval = setInterval(backspace, 60); }, 380);
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) { rowsEl.addEventListener(ev, stopRepeat); });

    // ---- aç / kapa ----
    function isTextField(el) {
      if (!el || el.readOnly || el.disabled) return false;
      if (el.tagName === 'TEXTAREA') return true;
      if (el.tagName !== 'INPUT') return false;
      return ['text', 'password', 'search', 'email', 'url', 'tel', 'number', ''].indexOf(el.type) >= 0;
    }

    function keepFieldVisible() {
      var view = document.querySelector('.view.active');
      if (!view || !field) return;
      view.style.setProperty('--osk-shift', '0px');
      var kbTop = 720 - osk.offsetHeight;
      var bottom = field.getBoundingClientRect().bottom + 16;
      view.style.setProperty('--osk-shift', Math.max(0, bottom - kbTop) + 'px');
    }

    function open(f) {
      if (field && field !== f) remember(field);     // e-posta alanından şifre alanına geçerken e-posta kaydedilsin
      field = f;
      var im = f.inputMode || (f.type === 'number' || f.type === 'tel' ? 'numeric' : '');
      mode = /decimal|numeric|tel/.test(im) ? 'sym1' : 'letters';
      shiftOn = false; autoShift = false;
      build();
      updateAutoShift();
      osk.classList.add('open');
      refreshSugg();
      keepFieldVisible();
    }
    function close() {
      stopRepeat();
      osk.classList.remove('open');
      document.querySelectorAll('.view').forEach(function (v) { v.style.removeProperty('--osk-shift'); });
      var f = field;
      remember(f);
      field = null;
      refreshSugg();
      if (f && document.activeElement === f) f.blur();
    }

    if (enabled) {
      document.addEventListener('focusin', function (e) {
        if (isTextField(e.target)) { if (e.target !== field) open(e.target); }
      });
      document.addEventListener('focusout', function (e) {
        // odak başka bir yazı alanına geçmiyorsa kapat
        setTimeout(function () { if (field && !isTextField(document.activeElement)) close(); }, 0);
      });
    }

    window.OSK = {
      enabled: enabled,
      open: function (f) { if (enabled) { f.focus(); } },
      close: close,
      isOpen: function () { return !!field; },
      erase: function () { if (field) { backspace(); updateAutoShift(); } },   // kumandanın Geri tuşu
      // kumanda: yazı ekle (replaceLast: eski telefon usulü aynı tuşa tekrar basınca son harfi değiştir)
      type: function (text, replaceLast) {
        if (!field) return;
        if (replaceLast) backspace();
        insert(text);
        updateAutoShift();
      },
      getSettings: function () { return Object.assign({}, settings); },
      setSettings: function (s) {
        Object.assign(settings, s || {});
        osk.style.setProperty('--kb-scale', settings.scale);
        if (field) { build(); refreshSugg(); keepFieldVisible(); }
      },
      clearHistory: function () { hist = []; refreshSugg(); },
    };

    // Kayıtlı ayarları yükle
    fetch('/api/settings/keyboard').then(function (r) { return r.ok ? r.json() : null; })
      .then(function (s) { if (s) window.OSK.setSettings(s); }).catch(function () {});
    if (enabled) loadHist();
  })();
