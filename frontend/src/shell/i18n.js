/* Dil desteği (Ayarlar > Genel Ayarlar > Dil). Arayüz Türkçe yazılır; bu katman ekrandaki yazıları seçili dile çevirir.

   Sözlük (frontend/src/i18n/<dil>.js): anahtar Türkçe metnin kendisidir -> window.I18N_DICT.en = { 'Ayarlar': 'Settings', ... }
     - Düz anahtar     : metin tam olarak eşleşirse çevrilir ('Kaydet')
     - Kalıp           : {ad} değişken, {n} sayı yerini tutar ('{n} istasyon': '{n} stations', 'Son bağlantı: {a}': 'Last seen: {a}')
                         yakalanan değer de sözlükte varsa o da çevrilir
     - Zengin metin    : <b> gibi satır içi etiketli paragraflar; anahtar öğenin innerHTML'idir (boşluklar tek boşluğa indirilir)
   " · " ile birleştirilmiş metinlerde (Bağlı · Güçlü sinyal) tamamı bulunmazsa parçalar tek tek çevrilir.

   Ekrana sonradan gelen yazılar da (JS ile yazılan) MutationObserver ile kendiliğinden çevrilir; Türkçe'ye dönünce
   asılları geri konur. Çevrilmemesi gereken öğe: class="no-i18n" (içindekiler dahil).
   Aynı Türkçe sözcük yere göre farklı çevrilecekse öğeye data-i18n-ctx="bağlam" verilir; önce 'bağlam|Metin' anahtarı aranır
   (ör. <button data-i18n-ctx="power">Kapat</button> -> 'power|Kapat': 'Shut Down').
   JS'te: T('Türkçe metin', {ad: değer}) çevrilmiş metni verir; I18N.locale() tarih/sayı biçimi için ('tr-TR' | 'en-GB').
   Dil değişince document'a 'langchange' olayı gönderilir. */
(function () {
  var DICTS = window.I18N_DICT || (window.I18N_DICT = {});
  var LOCALES = { tr: 'tr-TR', en: 'en-GB' };
  var ATTRS = ['aria-label', 'placeholder', 'title'];
  var INLINE = { B: 1, STRONG: 1, I: 1, EM: 1, BR: 1, CODE: 1, U: 1, SMALL: 1 };
  var SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, NOSCRIPT: 1, SVG: 1, svg: 1, CANVAS: 1, IFRAME: 1, VIDEO: 1 };
  var LETTER = /[A-Za-zÇĞİÖŞÜçğıöşü]/;

  var lang = 'tr';
  var exact = null, patterns = null, rich = null;
  var templ = null;                   // değişkenli anahtarın kendisi -> çeviri (JS'te T('Resim {n}', {n: 3}) gibi çağrılar için)
  var textState = new WeakMap();      // metin düğümü -> {orig, out}
  var attrState = new WeakMap();      // öğe -> {ad: {orig, out}}
  var missing = null;                 // geliştirme: I18N.collect() açıkken çevrilemeyen metinler

  function norm(s) { return s.replace(/\s+/g, ' ').trim(); }
  function esc(s) { return s.replace(/[.*+?^$()|[\]\\]/g, '\\$&'); }

  function compile() {
    exact = new Map(); patterns = []; rich = new Map(); templ = new Map();
    var d = DICTS[lang] || {};
    Object.keys(d).forEach(function (k) {
      var v = d[k], key = norm(k);
      if (/\{\w+\}/.test(key)) templ.set(key, v);
      if (key.indexOf('<') >= 0) { rich.set(key, v); return; }
      if (!/\{\w+\}/.test(key)) { exact.set(key, v); return; }
      var names = [], lit = 0;
      var src = key.split(/(\{\w+\})/).map(function (part) {
        var m = /^\{(\w+)\}$/.exec(part);
        if (!m) { lit += part.length; return esc(part); }
        names.push(m[1]);
        return m[1] === 'n' || /^n\d$/.test(m[1]) ? '([-+−]?\\d[\\d.,:]*)' : '(.+?)';
      }).join('');
      patterns.push({ re: new RegExp('^' + src + '$'), names: names, out: v, lit: lit });
    });
    patterns.sort(function (a, b) { return b.lit - a.lit; });   // en özel (en uzun sabit kısımlı) kalıp önce
  }

  // Türkçe metin -> çeviri (yoksa null)
  function lookup(core, depth, ctx) {
    var key = norm(core);
    if (!key || !LETTER.test(key)) return null;
    var hit = ctx ? exact.get(ctx + '|' + key) : null;
    if (hit != null) return hit;
    hit = exact.get(key);
    if (hit != null) return hit;
    if (depth > 2) return null;
    for (var i = 0; i < patterns.length; i++) {
      var p = patterns[i], m = p.re.exec(key);
      if (!m) continue;
      var vals = {};
      p.names.forEach(function (n, j) { var v = m[j + 1]; vals[n] = lookup(v, depth + 1) || v; });
      return p.out.replace(/\{(\w+)\}/g, function (_, n) { return n in vals ? vals[n] : _; });
    }
    if (key.indexOf(' · ') > 0) {                  // "Bağlı · Güçlü sinyal": parça parça
      var changed = false;
      var parts = key.split(' · ').map(function (s) { var t = lookup(s, depth + 1); if (t != null) changed = true; return t != null ? t : s; });
      if (changed) return parts.join(' · ');
    }
    if (missing && LETTER.test(key) && /[a-zçğıöşü]{2}/i.test(key)) missing.add(key);
    return null;
  }

  function tr(s, ctx) {
    if (lang === 'tr' || s == null) return s;
    s = String(s);
    var m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
    if (!m[2]) return s;
    var out = lookup(m[2], 0, ctx);
    return out == null ? s : m[1] + out + m[3];
  }

  // ------------------------------------------------------------------ DOM
  function doText(node) {
    var v = node.nodeValue, st = textState.get(node);
    var orig = st && st.out === v ? st.orig : v;   // değer bizim yazdığımızsa asıl Türkçe'yi kullan
    var p = node.parentNode;
    var out = tr(orig, p && p.nodeType === 1 ? p.getAttribute('data-i18n-ctx') : null);
    if (out === v) { if (!st || st.out !== v) textState.set(node, { orig: orig, out: out }); return; }
    textState.set(node, { orig: orig, out: out });
    node.nodeValue = out;
  }
  function doAttr(el, name) {
    var v = el.getAttribute(name);
    if (v == null) return;
    var all = attrState.get(el) || {}, st = all[name];
    var orig = st && st.out === v ? st.orig : v;
    var out = tr(orig);
    all[name] = { orig: orig, out: out };
    attrState.set(el, all);
    if (out !== v) el.setAttribute(name, out);
  }
  // <b> vb. satır içi etiketli paragraf: tümü tek anahtar
  function isRich(el) {
    var kids = el.childNodes, hasTag = false, hasText = false;
    if (!kids.length) return false;
    for (var i = 0; i < kids.length; i++) {
      var k = kids[i];
      if (k.nodeType === 3) { if (k.nodeValue.trim()) hasText = true; }
      else if (k.nodeType === 1 && INLINE[k.tagName] && k.children.length === 0) hasTag = true;
      else if (k.nodeType !== 8) return false;
    }
    return hasTag && hasText;
  }
  function doRich(el) {
    var cur = el.innerHTML;
    var orig = el.__i18nOut === cur ? el.__i18nOrig : cur;
    var out = lang === 'tr' ? null : rich.get(norm(orig));
    if (out == null) {
      if (orig !== cur) { el.__i18nOut = orig; el.innerHTML = orig; }
      if (lang !== 'tr' && missing) missing.add('<rich> ' + norm(orig));
      return false;
    }
    el.__i18nOrig = orig; el.__i18nOut = out;
    if (out !== cur) el.innerHTML = out;
    el.setAttribute('data-i18n-rich', '');
    return true;
  }
  function skipEl(el) {
    return SKIP[el.tagName] || el.isContentEditable || (el.classList && el.classList.contains('no-i18n'));
  }
  function walk(root) {
    if (!root) return;
    if (root.nodeType === 3) {
      var p = root.parentNode;
      if (p && p.nodeType === 1 && (skipEl(p) || p.closest('.no-i18n'))) return;
      if (p && p.nodeType === 1 && p.hasAttribute('data-i18n-rich')) { doRich(p); return; }
      doText(root); return;
    }
    if (root.nodeType !== 1 && root.nodeType !== 11) return;
    if (root.nodeType === 1) {
      if (skipEl(root) || (root.closest && root.closest('.no-i18n'))) return;
      ATTRS.forEach(function (a) { if (root.hasAttribute(a)) doAttr(root, a); });
      if ((root.hasAttribute('data-i18n-rich') || isRich(root)) && (doRich(root) || root.hasAttribute('data-i18n-rich'))) return;
    }
    var kids = root.childNodes;
    for (var i = 0; i < kids.length; i++) {
      var k = kids[i];
      if (k.nodeType === 3) doText(k);
      else if (k.nodeType === 1) walk(k);
    }
  }

  var observer = new MutationObserver(function (list) {
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      if (m.type === 'characterData') walk(m.target);
      else if (m.type === 'attributes') {
        if (!m.target.closest || !m.target.closest('.no-i18n')) doAttr(m.target, m.attributeName);
      } else {
        var rp = m.target;
        if (rp.nodeType === 1 && rp.hasAttribute('data-i18n-rich')) { doRich(rp); continue; }
        if (rp.nodeType === 1 && isRich(rp) && !(rp.closest && rp.closest('.no-i18n'))) { if (doRich(rp)) continue; }
        for (var j = 0; j < m.addedNodes.length; j++) walk(m.addedNodes[j]);
      }
    }
  });
  function observe() {
    observer.observe(document.documentElement, { subtree: true, childList: true, characterData: true,
      attributes: true, attributeFilter: ATTRS });
  }

  function set(l) {
    l = DICTS[l] || l === 'tr' ? l : 'tr';
    if (l === lang && exact) return;
    lang = l;
    compile();
    try { localStorage.setItem('mh_lang', l); } catch (e) { /* gizli pencere */ }
    document.documentElement.setAttribute('data-lang', l);
    document.documentElement.lang = l;                    // CSS büyük harf dönüşümü dile göre (Türkçe'de i -> İ)
    observer.disconnect();
    walk(document.body);
    observe();
    document.dispatchEvent(new CustomEvent('langchange', { detail: l }));
  }

  function T(s, vars) {
    // değişkenli kalıp (ör. 'Resim {n}') önce kalıbın kendisiyle aranır: değişken yerine konduktan sonra aranınca
    // <b> içeren kalıplar hiç bulunmuyordu (DLNA sayfasındaki kullanım bilgisi Türkçe kalıyordu)
    var hit = lang !== 'tr' && s != null && templ ? templ.get(norm(String(s))) : null;
    var out = hit != null ? hit : tr(s);
    if (vars) out = out.replace(/\{(\w+)\}/g, function (_, n) { return n in vars ? vars[n] : _; });
    return out;
  }

  window.T = T;
  window.I18N = {
    t: T, set: set,
    get lang() { return lang; },
    locale: function () { return LOCALES[lang] || 'tr-TR'; },
    languages: function () { return ['tr'].concat(Object.keys(DICTS).filter(function (k) { return k !== 'tr'; })); },
    // geliştirme: I18N.collect() -> ekranları gez -> I18N.missing() çevrilmemiş metinleri verir
    collect: function () { missing = new Set(); walk(document.body); },
    missing: function () { return missing ? Array.from(missing) : []; },
    refresh: function () { walk(document.body); },
  };

  var saved = 'tr';
  try { saved = localStorage.getItem('mh_lang') || 'tr'; } catch (e) { /* yok */ }
  compile();
  set(saved);                                             // son seçim hemen (açılışta Türkçe yanıp sönmesin)
  observe();
  fetch('/api/settings/general', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; })
    .then(function (v) { if (v && v.language) set(v.language); }).catch(function () {});
  if (window.Live && Live.on) Live.on('settings', function (s) { if (s.section === 'general' && s.values) set(s.values.language); });
})();
