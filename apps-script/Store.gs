/**
 * الجسر — الجدول الخاص بالمشروع وحده (جدول Google جديد مرتبط بهذا السكربت).
 * لا يكتب هذا الملف في أي جدول آخر: لا جدول مصادر Syria24News ولا جدول اللوحة ولا القارئ.
 */

// خطوط حمراء: مدد الاحتفاظ ثابتة في الكود عن قصد، لا في الإعدادات.
var KEEP_SNIPPET_DAYS = 30; // بعدها يُحذف المقتطف ويبقى العنوان والرابط والمصدر
var KEEP_STORY_DAYS = 90;   // القصص وأخبارها
var KEEP_LOG_DAYS = 14;     // سجل الجلب

var TAB = { sources: 'المصادر', articles: 'الأخبار', stories: 'القصص', log: 'سجل الجلب', settings: 'الإعدادات' };
var HEAD = {
  sources: ['المفتاح', 'الاسم', 'رابط الخلاصة', 'المجلد في القارئ', 'الأولوية (1 سوريا والعاجل، 2 الباقي)', 'مفعّل', 'النوع', 'عمر آخر نسخة', 'آخر قراءة', 'الحالة', 'أخبار جديدة'],
  articles: ['المعرّف', 'وقت النشر', 'وقت الرصد', 'المصدر', 'العنوان', 'الرابط', 'المقتطف', 'القصة'],
  stories: ['المعرّف', 'أول ظهور', 'آخر تحديث', 'العنوان', 'عدد المصادر', 'عدد الأخبار', 'الترتيب', 'الحالة', 'وقت المراجعة', 'الأولوية', 'المصادر', 'الكلمات'],
  log: ['الوقت', 'الجولة', 'المصدر', 'الحالة', 'أخبار جديدة', 'ملاحظة'],
  settings: ['المفتاح', 'القيمة', 'الشرح']
};
// أعمدة (تبدأ من 0)
var S_ = { key: 0, name: 1, url: 2, folder: 3, prio: 4, active: 5, type: 6, at: 7, read: 8, status: 9, nnew: 10 };
var A_ = { id: 0, pub: 1, seen: 2, source: 3, title: 4, link: 5, snippet: 6, story: 7 };
var T_ = { id: 0, first: 1, last: 2, title: 3, nsrc: 4, n: 5, score: 6, status: 7, reviewed: 8, prio: 9, sources: 10, terms: 11 };
var STATUSES = ['جديد', 'مقبول', 'مرفوض'];

var DEFAULTS = [
  ['CDN_BASE', 'https://feeds.s24nreader.stream', 'الرابط العام لنسخ الخلاصات التي يحفظها القارئ. الجسر يقرأ منها فقط ولا يطلب جلباً جديداً.'],
  ['RUN_EVERY_MIN', 10, 'كل كم دقيقة تعمل جولة القراءة (1 أو 5 أو 10 أو 15 أو 30). بعد تغييرها شغّل installTriggers من المحرر.'],
  ['SLOW_EVERY', 3, 'مصادر الأولوية 2 تُقرأ مرة كل هذا العدد من الجولات. مصادر الأولوية 1 تُقرأ في كل جولة.'],
  ['DAILY_FETCH_BUDGET', 4000, 'أقصى عدد طلبات يرسلها الجسر في اليوم. عند تجاوز 75% منه يقرأ مصادر الأولوية 1 وحدها.'],
  ['PER_FEED_MAX', 25, 'أقصى عدد أخبار جديدة يأخذها الجسر من مصدر واحد في الجولة (الأحدث أولاً). الباقي يُترك ولا يُحفظ.'],
  ['MAX_AGE_H', 48, 'الأخبار الأقدم من هذا عدد الساعات لا تدخل الجسر.'],
  ['CLUSTER_THRESHOLD', 0.35, 'درجة التشابه (0 إلى 1) لضم خبر إلى قصة. أعلى = قصص أدق وأكثر عدداً.'],
  ['CLUSTER_WINDOW_H', 36, 'الخبر يُضم فقط إلى قصة تحدّثت خلال هذا عدد الساعات.'],
  ['HALF_LIFE_H', 12, 'كل هذا عدد الساعات ينخفض ترتيب القصة إلى النصف.']
];

function book_() { return SpreadsheetApp.getActive(); }
function sheet_(k) {
  var sh = book_().getSheetByName(TAB[k]);
  if (!sh) throw new Error('الورقة «' + TAB[k] + '» غير موجودة. شغّل setup من المحرر.');
  return sh;
}
/** نص من مصدر خارجي يُكتب نصاً لا معادلة (قاعدة الأمان 5). */
function txt_(s) { s = String(s == null ? '' : s); return s ? "'" + s : ''; }

function settings_() {
  var o = {}; DEFAULTS.forEach(function (d) { o[d[0]] = d[1]; });
  var sh = book_().getSheetByName(TAB.settings);
  if (sh && sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(function (r) {
    if (r[0] && r[1] !== '' && o.hasOwnProperty(r[0])) o[r[0]] = typeof o[r[0]] === 'number' ? Number(r[1]) : String(r[1]);
  });
  if (!/^https:\/\/[^\s"'<>`]+$/.test(o.CDN_BASE)) throw new Error('CDN_BASE غير صالح');
  o.CDN_BASE = o.CDN_BASE.replace(/\/+$/, '');
  return o;
}

/** آخر n صف من ورقة (البيانات بلا الرأس)، مع رقم أول صف مقروء. */
function tail_(sh, n, cols) {
  var last = sh.getLastRow(); if (last < 2) return { start: 2, rows: [] };
  var start = Math.max(2, last - n + 1);
  return { start: start, rows: sh.getRange(start, 1, last - start + 1, cols).getValues() };
}
function ms_(v) { return v instanceof Date ? v.getTime() : (Number(v) || 0); }

function sha_(s, len) {
  var d = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8);
  return d.map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('').slice(0, len);
}
/** مفتاح الخلاصة في مخزن القارئ: أول 32 حرفاً من SHA-256 لـ new URL(url).href */
function feedKey_(url) { return sha_(hrefOf_(url), 32); }
