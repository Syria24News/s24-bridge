/**
 * الجسر — البوابة الوحيدة لصفحة المراجعة (GitHub Pages).
 * قواعد الأمان: لا سر في الصفحة ولا في GitHub؛ الرمز يُرسل في جسم POST؛ الفحص هنا في الخادم؛
 * لا تُستدعى إلا الدوال المسمّاة في API_FNS؛ كل دالة عامة أخرى تبدأ بحارس.
 * لا شيء هنا يكتب في سيريا 24 أو في القارئ: النشر يدوي يقوم به صاحب الموقع.
 */

var API_FNS = { status: apiStatus_, list: apiList_, setStatus: apiSetStatus_, importOpml: apiImportOpml_ };

// لا بيانات بلا رمز. المفتوح فقط ?action=usage: أعداد الاستهلاك لمركز الحصص في اللوحة (بلا أخبار ولا مصادر).
function doGet(e) {
  if (e && e.parameter && e.parameter.action === 'usage') return out_(s24uSnapshot_());
  return out_({ ok: true, name: 'S24 Bridge' });
}

function doPost(e) {
  var req = {};
  try { req = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (x) { return out_({ ok: false, error: 'طلب غير مفهوم' }); }
  var gate = checkToken_(req.token); if (gate) return out_({ ok: false, error: gate });
  var fn = API_FNS.hasOwnProperty(req.fn) ? API_FNS[req.fn] : null;
  if (!fn) return out_({ ok: false, error: 'دالة غير معروفة' });
  try { return out_({ ok: true, data: fn(req.args || {}) }); }
  catch (x) { return out_({ ok: false, error: String(x && x.message || x).slice(0, 300) }); }
}

function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/* ---------- الحراس ---------- */
/** يعيد نص الخطأ أو '' إن كان الرمز صحيحاً. بعد 20 محاولة خاطئة في 10 دقائق تُقفل البوابة 10 دقائق. */
function checkToken_(token) {
  var cache = CacheService.getScriptCache(), bad = Number(cache.get('BAD') || 0);
  if (bad >= 20) return 'محاولات كثيرة خاطئة، حاول بعد 10 دقائق';
  var real = PropertiesService.getScriptProperties().getProperty('BRIDGE_TOKEN') || '';
  token = String(token || '');
  var diff = real.length === token.length && real.length >= 32 ? 0 : 1;
  for (var i = 0; i < token.length && i < real.length; i++) diff |= token.charCodeAt(i) ^ real.charCodeAt(i);
  if (diff) { cache.put('BAD', String(bad + 1), 600); return 'رمز الدخول غير صحيح'; }
  return '';
}
/** لدوال المحرر: لا يشغّلها إلا صاحب السكربت. */
function ownerOnly_() {
  var me = Session.getActiveUser().getEmail(), owner = PropertiesService.getScriptProperties().getProperty('OWNER_EMAIL') || Session.getEffectiveUser().getEmail();
  if (!me || me !== owner) throw new Error('هذه الدالة لصاحب الجسر فقط');
}
/** للمشغّلات المجدولة: مشغّل حقيقي من مشغّلات هذا السكربت باسم الدالة نفسها، أو صاحب السكربت من المحرر. */
function triggerOrOwner_(e, name) {
  if (e && e.triggerUid) {
    var ok = ScriptApp.getProjectTriggers().some(function (t) { return t.getUniqueId() === String(e.triggerUid) && t.getHandlerFunction() === name; });
    if (ok) return;
    throw new Error('مشغّل غير معروف');
  }
  ownerOnly_();
}

/* ---------- الدوال المتاحة للصفحة ---------- */
function apiStatus_() {
  var props = PropertiesService.getScriptProperties(), cfg = settings_();
  var used = Number(props.getProperty('BUDGET_' + Utilities.formatDate(new Date(), 'Asia/Damascus', 'yyyyMMdd')) || 0);
  var src = sheet_('sources'), n = src.getLastRow() - 1, health = {};
  if (n > 0) src.getRange(2, 1, n, HEAD.sources.length).getValues().forEach(function (r) {
    var k = r[S_.active] !== 'نعم' ? 'موقوف' : r[S_.type] !== 'rss' ? 'غير مدعوم' : (r[S_.status] || 'لم يُقرأ بعد');
    health[k] = (health[k] || 0) + 1;
  });
  var lg = tail_(sheet_('log'), 1, 1).rows;
  var u = s24uSnapshot_().last24;
  return { budget: cfg.DAILY_FETCH_BUDGET, used: used, sources: Math.max(0, n), health: health, lastRun: lg.length ? ms_(lg[0][0]) : 0,
    last24: { fetches: u.f, minutes: Math.round(u.ms / 6000) / 10, runs: u.r } };
}

/** القصص مرتبة بالترتيب، ومع كل قصة أخبارها جنباً إلى جنب (كل خبر بمصدره ووقته ورابطه الأصلي). */
function apiList_(a) {
  var status = STATUSES.indexOf(a.status) >= 0 ? a.status : 'جديد';
  var hours = Math.min(Math.max(Number(a.hours) || 48, 1), 24 * 90), limit = Math.min(Math.max(Number(a.limit) || 50, 1), 200);
  var now = Date.now();
  var tail = tail_(sheet_('stories'), STORY_TAIL, HEAD.stories.length).rows.filter(function (r) {
    return r[T_.status] === status && now - ms_(r[T_.last]) <= hours * 36e5;
  });
  tail.sort(function (x, y) { return status === 'جديد' ? (Number(y[T_.score]) - Number(x[T_.score])) : (ms_(y[T_.reviewed]) - ms_(x[T_.reviewed])); });
  tail = tail.slice(0, limit);
  var want = {}; tail.forEach(function (r) { want[r[T_.id]] = []; });
  tail_(sheet_('articles'), ARTICLE_TAIL, HEAD.articles.length).rows.forEach(function (r) {
    var l = want[r[A_.story]]; if (!l) return;
    l.push({ source: String(r[A_.source]), title: String(r[A_.title]), link: String(r[A_.link]), time: ms_(r[A_.pub]), snippet: String(r[A_.snippet]) });
  });
  return tail.map(function (r) {
    var items = want[r[T_.id]].sort(function (x, y) { return x.time - y.time; });
    return { id: r[T_.id], title: String(r[T_.title]), first: ms_(r[T_.first]), last: ms_(r[T_.last]), nSources: r[T_.nsrc], n: r[T_.n], score: r[T_.score], status: r[T_.status], prio: r[T_.prio], items: items };
  });
}

function apiSetStatus_(a) {
  if (STATUSES.indexOf(a.status) < 0) throw new Error('حالة غير معروفة');
  var id = String(a.id || ''); if (!/^s[0-9a-f]{10}$/.test(id)) throw new Error('معرّف غير صالح');
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var sh = sheet_('stories'), tail = tail_(sh, STORY_TAIL, 1);
    for (var k = tail.rows.length - 1; k >= 0; k--) if (tail.rows[k][0] === id) {
      sh.getRange(tail.start + k, T_.status + 1, 1, 2).setValues([[a.status, a.status === 'جديد' ? '' : new Date()]]);
      return { id: id, status: a.status };
    }
    throw new Error('القصة غير موجودة أو قديمة');
  } finally { lock.releaseLock(); }
}

/** يضيف مصادر ملف OPML المصدَّر من القارئ. لا يحذف مصدراً ولا يغيّر أولوية أو تفعيلاً حدّده المستخدم. */
function apiImportOpml_(a) {
  var text = String(a.text || ''); if (!text || text.length > 2e6) throw new Error('ملف OPML فارغ أو كبير جداً');
  var feeds = parseOpml_(text); if (!feeds.length) throw new Error('لم أجد مصادر في الملف');
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var sh = sheet_('sources'), n = sh.getLastRow() - 1, have = {};
    if (n > 0) sh.getRange(2, 1, n, 1).getValues().forEach(function (r) { have[r[0]] = 1; });
    var add = [];
    feeds.forEach(function (f) {
      var key = feedKey_(f.url); if (have[key]) return; have[key] = 1;
      add.push([key, txt_(f.name), txt_(f.url), txt_(f.folder), 2, f.type === 'rss' ? 'نعم' : 'لا', f.type, '', '', f.type === 'rss' ? '' : 'صفحة HTML: غير مدعومة في المرحلة الأولى', '']);
    });
    if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, HEAD.sources.length).setValues(add);
    return { found: feeds.length, added: add.length, existing: feeds.length - add.length };
  } finally { lock.releaseLock(); }
}
