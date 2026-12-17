/* الجسر — صفحة المراجعة. بلا أسرار: الرمز في sessionStorage فقط، ويُرسل في جسم POST.
   كل نص يأتي من الأخبار يوضع بـ textContent لا innerHTML. */
(function () {
  'use strict';
  var $ = function (s) { return document.querySelector(s); };
  // رابط الخادم ثابت في config.js (ليس سراً). الرمز: في التبويب فقط، أو في هذا المتصفح إن اختار «تذكّرني».
  // تنبيه: كل صفحات syria24news.github.io (لوحة 24، s24news-assets…) تشترك في localStorage نفسه.
  var KEY = 's24bridge_token_v1';
  var fixed = String(window.BRIDGE_API || '').trim();
  var api = fixed || localStorage.getItem('s24bridge_api_v1') || ''; // احتياط مؤقت إن كان config.js فارغاً
  var token = sessionStorage.getItem(KEY) || localStorage.getItem(KEY) || '';
  try { if (fixed) localStorage.removeItem('s24bridge_api_v1'); localStorage.removeItem('bridge_api'); sessionStorage.removeItem('bridge_token'); } catch (x) { } // مفاتيح الإصدار الأول
  var state = { status: 'جديد', hours: 48, data: [] };

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function safeLink(u) { return /^https?:\/\/[^\s"'<>`]+$/i.test(u) ? u : ''; }
  var fmt = new Intl.DateTimeFormat('ar', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Damascus' });
  function when(ms) { return ms ? fmt.format(new Date(ms)) : '—'; }

  function call(fn, args) {
    return fetch(api, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ token: token, fn: fn, args: args || {} }), redirect: 'follow', credentials: 'omit' })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j.ok) { if (/رمز الدخول/.test(j.error || '')) logout(j.error); throw new Error(j.error || 'خطأ'); }
        return j.data;
      });
  }

  function showLogin(msg) {
    $('#app').hidden = true; $('#login').hidden = false;
    $('#api-row').hidden = !!fixed; $('#api').value = api;
    $('#login-err').textContent = msg || '';
  }
  // الخروج أو رفض الخادم للرمز: يُمسح من التبويب ومن المتصفح
  function logout(msg) { token = ''; sessionStorage.removeItem(KEY); localStorage.removeItem(KEY); showLogin(msg); }

  function enter() {
    var t = $('#token').value.trim(), keep = $('#remember').checked;
    if (!fixed) {
      var a = $('#api').value.trim();
      if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(a)) { $('#login-err').textContent = 'الرابط يجب أن يكون رابط ‎/exec من script.google.com'; return; }
      api = a; localStorage.setItem('s24bridge_api_v1', a);
    }
    if (!t) { $('#login-err').textContent = 'الصق رمز الدخول'; return; }
    token = t;
    call('status').then(function (s) {
      sessionStorage.setItem(KEY, t);
      if (keep) localStorage.setItem(KEY, t); else localStorage.removeItem(KEY);
      $('#token').value = '';
      $('#login').hidden = true; $('#app').hidden = false; health(s); load();
    }).catch(function (e) { $('#login-err').textContent = e.message; });
  }

  function health(s) {
    var parts = ['الطلبات اليوم: ' + s.used + ' من ' + s.budget, 'المصادر: ' + s.sources, 'آخر جولة: ' + when(s.lastRun)];
    Object.keys(s.health || {}).forEach(function (k) { parts.push(k + ': ' + s.health[k]); });
    $('#health').textContent = parts.join(' · ');
  }

  function load() {
    var list = $('#list'); list.replaceChildren(el('p', 'muted', 'جارٍ التحميل…'));
    $('#copy').hidden = state.status !== 'مقبول';
    call('list', { status: state.status, hours: state.hours, limit: 80 }).then(function (d) {
      state.data = d; render();
    }).catch(function (e) { list.replaceChildren(el('p', 'err', e.message)); });
    call('status').then(health).catch(function () { });
  }

  function render() {
    var list = $('#list'); list.replaceChildren();
    if (!state.data.length) { list.appendChild(el('p', 'muted', 'لا قصص هنا في هذه المدة.')); return; }
    state.data.forEach(function (s) {
      var card = el('article', 'story');
      var head = el('div', 'head');
      head.appendChild(el('h3', null, s.title));
      var meta = el('div', 'meta');
      meta.appendChild(el('span', 'pill', s.nSources + ' مصدر'));
      meta.appendChild(el('span', 'pill', s.n + ' خبر'));
      meta.appendChild(el('span', 'pill', 'الترتيب ' + s.score));
      if (Number(s.prio) === 1) meta.appendChild(el('span', 'pill hot', 'سوريا/عاجل'));
      meta.appendChild(el('span', 'muted', when(s.first) + ' ← ' + when(s.last)));
      head.appendChild(meta); card.appendChild(head);

      var grid = el('div', 'side');
      s.items.forEach(function (it) {
        var c = el('div', 'item'), l = safeLink(it.link);
        var src = el('div', 'src'); src.appendChild(el('b', null, it.source)); src.appendChild(el('span', 'muted', ' · ' + when(it.time)));
        c.appendChild(src);
        var t = el(l ? 'a' : 'span', 'title', it.title);
        if (l) { t.href = l; t.target = '_blank'; t.rel = 'noopener noreferrer'; }
        c.appendChild(t);
        if (it.snippet) c.appendChild(el('p', 'snip', it.snippet));
        if (l) c.appendChild(el('div', 'link muted', l));
        grid.appendChild(c);
      });
      card.appendChild(grid);

      var act = el('div', 'act');
      [['مقبول', 'قبول', 'primary'], ['مرفوض', 'رفض', ''], ['جديد', 'إرجاع إلى الجديد', 'ghost']].forEach(function (b) {
        if (b[0] === s.status) return;
        var btn = el('button', 'btn ' + b[2], b[1]);
        btn.addEventListener('click', function () {
          btn.disabled = true;
          call('setStatus', { id: s.id, status: b[0] }).then(function () { card.remove(); state.data = state.data.filter(function (x) { return x.id !== s.id; }); })
            .catch(function (e) { btn.disabled = false; alertMsg(e.message); });
        });
        act.appendChild(btn);
      });
      card.appendChild(act);
      list.appendChild(card);
    });
  }
  function alertMsg(m) { var p = el('p', 'err', m); $('#list').prepend(p); setTimeout(function () { p.remove(); }, 6000); }

  function copyAccepted() {
    var txt = state.data.map(function (s) {
      return s.title + '\n' + s.items.map(function (i) { return '- ' + i.source + ' (' + when(i.time) + '): ' + i.link; }).join('\n');
    }).join('\n\n');
    navigator.clipboard.writeText(txt).then(function () { $('#copy').textContent = 'نُسخت ✓'; setTimeout(function () { $('#copy').textContent = 'نسخ قائمة المقبول'; }, 2000); });
  }

  function importOpml(f) {
    if (!f) return; var msg = $('#opml-msg'); msg.textContent = 'جارٍ الإضافة…';
    f.text().then(function (text) { return call('importOpml', { text: text }); })
      .then(function (r) { msg.textContent = 'وُجد ' + r.found + ' مصدراً، أُضيف ' + r.added + '، وكان ' + r.existing + ' موجوداً.'; })
      .catch(function (e) { msg.textContent = e.message; });
  }

  document.addEventListener('DOMContentLoaded', function () {
    var dlg = $('#helpDlg');
    $('#helpBtn').addEventListener('click', function () { dlg.querySelector('.hb').scrollTop = 0; dlg.showModal(); });
    $('#helpClose').addEventListener('click', function () { dlg.close(); });
    dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
    $('#enter').addEventListener('click', enter);
    $('#token').addEventListener('keydown', function (e) { if (e.key === 'Enter') enter(); });
    $('#logout').addEventListener('click', function () { logout(''); });
    $('#reload').addEventListener('click', load);
    $('#copy').addEventListener('click', copyAccepted);
    $('#hours').addEventListener('change', function (e) { state.hours = Number(e.target.value); load(); });
    $('#opml').addEventListener('change', function (e) { importOpml(e.target.files[0]); e.target.value = ''; });
    document.querySelectorAll('.tabs [data-status]').forEach(function (b) {
      b.addEventListener('click', function () {
        document.querySelectorAll('.tabs [data-status]').forEach(function (x) { x.classList.toggle('on', x === b); });
        state.status = b.dataset.status; load();
      });
    });
    if (api && token) call('status').then(function (s) { $('#login').hidden = true; $('#app').hidden = false; health(s); load(); }).catch(function (e) { showLogin(e.message); });
    else showLogin('');
  });
})();
