/**
 * الجسر — جولة القراءة.
 * يقرأ نسخ الخلاصات التي حفظها القارئ في مخزنه المشترك (R2) ولا شيء غيرها:
 * لا يطلب من خادم الجلب في القارئ شيئاً، ولا يجلب من المواقع مباشرة، فلا يزيد حصة الجلب.
 * لا يستعمل أي ذكاء اصطناعي.
 */

var STORY_TAIL = 3000;  // القصص المفتوحة تُقرأ من آخر هذا العدد من الصفوف
var ARTICLE_TAIL = 8000; // منع التكرار يُفحص في آخر هذا العدد من الأخبار

function runFetch(e) {
  triggerOrOwner_(e, 'runFetch');
  var lock = LockService.getScriptLock(); if (!lock.tryLock(30000)) return;
  var t0 = Date.now();
  try { return fetchRound_(); } finally {
    // سطر مدة الجولة في «سجل الجلب»: لقياس زمن المشغّل الحقيقي (حصة 90 دقيقة يومياً للحساب كله)
    s24uFlush_(Date.now() - t0, 1); // عدّاد مركز الحصص (يُحسب وقت هذا السطر خارجه، وهو أجزاء من الثانية)
    try { var sh = sheet_('log'); sh.getRange(sh.getLastRow() + 1, 1, 1, HEAD.log.length).setValues([[new Date(), PropertiesService.getScriptProperties().getProperty('RUN_NO'), '— مدة الجولة', txt_(((Date.now() - t0) / 1000).toFixed(1) + ' ث'), 0, '']]); } catch (x) { }
    lock.releaseLock();
  }
}

function fetchRound_() {
  var cfg = settings_(), now = Date.now(), props = PropertiesService.getScriptProperties();
  var run = Number(props.getProperty('RUN_NO') || 0) + 1; props.setProperty('RUN_NO', String(run));
  var dayKey = 'BUDGET_' + Utilities.formatDate(new Date(), 'Asia/Damascus', 'yyyyMMdd');
  var used = Number(props.getProperty(dayKey) || 0);

  // المصادر المستحقة: الأولوية 1 دائماً، و2 كل SLOW_EVERY جولة وما دام الاستهلاك تحت 75%
  var srcSh = sheet_('sources'), nSrc = srcSh.getLastRow() - 1;
  var src = nSrc > 0 ? srcSh.getRange(2, 1, nSrc, HEAD.sources.length).getValues() : [];
  var slowTurn = run % Math.max(1, cfg.SLOW_EVERY) === 0, tight = used >= cfg.DAILY_FETCH_BUDGET * 0.75;
  var due = [];
  src.forEach(function (r, i) {
    if (r[S_.active] !== 'نعم' || (r[S_.type] !== 'rss' && r[S_.type] !== 'html') || !r[S_.key]) return;
    var p = Number(r[S_.prio]) === 1 ? 1 : 2;
    if (p === 2 && (!slowTurn || tight)) return;
    due.push({ i: i, prio: p, type: r[S_.type], key: String(r[S_.key]), url: String(r[S_.url]), name: String(r[S_.name]), read: ms_(r[S_.read]) });
  });
  due.sort(function (a, b) { return a.prio - b.prio || a.read - b.read; });
  var room = Math.max(0, cfg.DAILY_FETCH_BUDGET - used); due = due.slice(0, room);
  if (!due.length) return log_(run, [{ name: '—', status: tight ? 'الحصة اليومية للجسر منتهية' : 'لا مصادر مستحقة', n: 0, note: '' }]);

  var lastAtMap = JSON.parse(props.getProperty('LAST_AT') || '{}');
  // علامة كل مصدر: وقت أحدث خبر أخذناه منه. ما هو أقدم منها بأكثر من ساعتين لا يدخل
  // (حتى لا تتسرّب بقية أخبار خلاصة ضخمة جولةً بعد جولة).
  var wmMap = JSON.parse(props.getProperty('FEED_WM') || '{}');
  // معرّفات الأخبار السابقة تُقرأ من الجدول فقط عند أول خلاصة تغيّرت (أغلب الجولات بلا جديد)
  var seenIds = null, loadSeen = function () {
    if (seenIds) return; seenIds = {};
    tail_(sheet_('articles'), ARTICLE_TAIL, 1).rows.forEach(function (r) { seenIds[r[0]] = 1; });
  };

  var fresh = [], logRows = [], srcUpd = {};
  for (var b = 0; b < due.length; b += 15) {
    var batch = due.slice(b, b + 15);
    var resps = UrlFetchApp.fetchAll(batch.map(function (d) {
      return { url: cfg.CDN_BASE + '/f/' + d.key + '.json', muteHttpExceptions: true, followRedirects: true };
    }));
    used += batch.length; USAGE_F_ += batch.length;
    batch.forEach(function (d, k) {
      var r = resps[k], code = r.getResponseCode(), st = '', note = '', n = 0, age = '';
      if (code === 404) st = 'ليست في نسخ القارئ (لم يفتحها أحد منذ 3 أيام؟)';
      else if (code !== 200) st = 'خطأ ' + code;
      else {
        var j = null; try { j = JSON.parse(r.getContentText('UTF-8')); } catch (x) { }
        if (!j || typeof j.x !== 'string') st = 'ملف غير مفهوم';
        else if (j.u !== hrefOf_(d.url)) st = 'الرابط لا يطابق المفتاح';
        else {
          var at = Number(j.at) || 0; age = Math.round((now - at) / 60e3);
          if (lastAtMap[d.key.slice(0, 12)] === at) st = 'بلا جديد';
          else {
            // مصدر HTML: الصفحة نفسها محفوظة في نسخ القارئ، والعناوين تُستخرج منها كما يفعل القارئ
            var f = d.type === 'html' ? { kind: 'feed', items: scrapeLinks_(j.x, j.f || d.url) } : parseFeed_(j.x); loadSeen();
            if (d.type === 'html' && !f.items.length) st = 'لم يُعثر على عناوين في الصفحة';
            else if (f.kind !== 'feed') st = 'ليست خلاصة RSS';
            else {
              // الأحدث أولاً، وحد أقصى لكل مصدر في الجولة: خلاصة ضخمة أو بلا تواريخ لا تُغرق الجسر
              var undated = 0, skipped = 0, k12 = d.key.slice(0, 12), wm = wmMap[k12] || 0, top = wm;
              f.items.map(function (it, k) { return { it: it, k: k }; })
                .sort(function (a, b) { return (b.it.time || 0) - (a.it.time || 0) || a.k - b.k; })
                .forEach(function (x) {
                  var it = x.it; if (!it.time) undated++;
                  var t = it.time && it.time <= now + 36e5 ? it.time : now;
                  if (now - t > cfg.MAX_AGE_H * 36e5) return;
                  if (it.time && wm && it.time < wm - 2 * 36e5) return;
                  var id = sha_(it.link, 16); if (seenIds[id]) return;
                  if (n >= cfg.PER_FEED_MAX) { skipped++; return; }
                  seenIds[id] = 1;
                  fresh.push({ id: id, time: t, seen: now, title: it.title, link: it.link, snippet: it.snippet, source: d.name, prio: d.prio }); n++;
                  if (it.time && it.time > top) top = it.time;
                });
              if (top > wm) wmMap[k12] = Math.min(top, now);
              if (skipped) note = 'أُخذ ' + n + ' وتُرك ' + skipped + ' (الحد ' + cfg.PER_FEED_MAX + ' في الجولة)';
              if (undated && d.type !== 'html') note = (note ? note + ' · ' : '') + undated + ' خبر بلا تاريخ في الخلاصة';
              st = 'تم'; lastAtMap[d.key.slice(0, 12)] = at;
            }
          }
          if (age > 60) note = (note ? note + ' · ' : '') + 'النسخة عمرها ' + age + ' دقيقة';
        }
      }
      srcUpd[d.i] = [age === '' ? '' : age + ' د', new Date(now), st, n];
      logRows.push({ name: d.name, status: st, n: n, note: note });
    });
  }
  props.setProperty(dayKey, String(used));
  props.setProperty('LAST_AT', JSON.stringify(lastAtMap));
  props.setProperty('FEED_WM', JSON.stringify(wmMap));

  // تحديث أعمدة الحالة فقط في ورقة المصادر (بقية الأعمدة يحررها المستخدم)
  // كتابة واحدة لكل الأعمدة الأربعة بدل كتابة لكل مصدر (أسرع بكثير)
  var ids = Object.keys(srcUpd).map(Number);
  if (ids.length) {
    var lo = Math.min.apply(null, ids), hi = Math.max.apply(null, ids);
    var block = src.slice(lo, hi + 1).map(function (r, k) { return srcUpd[lo + k] || r.slice(S_.at, S_.at + 4); });
    srcSh.getRange(lo + 2, S_.at + 1, block.length, 4).setValues(block);
  }

  if (fresh.length) addToStories_(fresh, cfg, now);
  return log_(run, logRows);
}

function addToStories_(fresh, cfg, now) {
  fresh.sort(function (a, b) { return a.time - b.time; });
  var stSh = sheet_('stories'), tail = tail_(stSh, STORY_TAIL, HEAD.stories.length), open = [], openRows = [];
  tail.rows.forEach(function (r, k) {
    if (now - ms_(r[T_.last]) > cfg.CLUSTER_WINDOW_H * 36e5) return;
    var s = { id: r[T_.id], first: ms_(r[T_.first]), last: ms_(r[T_.last]), title: r[T_.title], n: Number(r[T_.n]) || 0, status: r[T_.status],
      prio: Number(r[T_.prio]) || 9, terms: unpackTerms_(r[T_.terms]), sources: {}, row: tail.start + k };
    String(r[T_.sources]).split(' | ').forEach(function (x) { if (x) s.sources[x] = 1; });
    open.push(s); openRows.push(s);
  });
  var assigned = clusterInto_(open, fresh, cfg.CLUSTER_THRESHOLD, function (a) { return 's' + sha_(a.id + now, 10); });

  var rowOf = function (s) {
    var names = Object.keys(s.sources);
    return [s.id, new Date(s.first), new Date(s.last), txt_(s.title), names.length, s.n,
      storyScore_(names.length, s.n, s.prio, s.last, now, cfg.HALF_LIFE_H), s.status || 'جديد', '', s.prio, txt_(names.join(' | ').slice(0, 2000)), packTerms_(s.terms)];
  };
  // القصص القائمة: نكتب الأعمدة التي يغيّرها الجسر فقط، ولا نلمس الحالة ووقت المراجعة
  openRows.forEach(function (s) {
    if (!s.dirty) return;
    var v = rowOf(s);
    stSh.getRange(s.row, T_.last + 1, 1, 5).setValues([v.slice(T_.last, T_.last + 5)]);   // آخر تحديث..الترتيب
    stSh.getRange(s.row, T_.prio + 1, 1, 3).setValues([v.slice(T_.prio, T_.prio + 3)]);   // الأولوية..الكلمات
    stSh.getRange(s.row, T_.first + 1).setValue(v[T_.first]);
  });
  var added = open.filter(function (s) { return s.isNew; }).map(rowOf);
  if (added.length) stSh.getRange(stSh.getLastRow() + 1, 1, added.length, HEAD.stories.length).setValues(added);

  var rows = fresh.map(function (a) { return [a.id, new Date(a.time), new Date(a.seen), txt_(a.source), txt_(a.title), txt_(a.link), txt_(a.snippet), assigned[a.id]]; });
  var art = sheet_('articles'); art.getRange(art.getLastRow() + 1, 1, rows.length, HEAD.articles.length).setValues(rows);
}

/** إعادة حساب الترتيب للقصص الحديثة (يتناقص مع الوقت). تعمل مع الصيانة كل ساعة. */
function rescore_(cfg, now) {
  var stSh = sheet_('stories'), tail = tail_(stSh, STORY_TAIL, HEAD.stories.length); if (!tail.rows.length) return;
  var col = tail.rows.map(function (r) { return [storyScore_(Number(r[T_.nsrc]) || 0, Number(r[T_.n]) || 0, Number(r[T_.prio]) || 9, ms_(r[T_.last]), now, cfg.HALF_LIFE_H)]; });
  stSh.getRange(tail.start, T_.score + 1, col.length, 1).setValues(col);
}

function log_(run, rows) {
  var sh = sheet_('log'), now = new Date();
  var v = rows.map(function (r) { return [now, run, txt_(r.name), txt_(r.status), r.n, txt_(r.note)]; });
  if (v.length) sh.getRange(sh.getLastRow() + 1, 1, v.length, HEAD.log.length).setValues(v);
  return { run: run, sources: rows.length };
}

/* ---------- الصيانة: مدد الاحتفاظ (خط أحمر) ---------- */
function runMaintenance(e) {
  triggerOrOwner_(e, 'runMaintenance');
  var lock = LockService.getScriptLock(); if (!lock.tryLock(60000)) return;
  var t0 = Date.now();
  try {
    var now = Date.now(), cfg = settings_();
    rescore_(cfg, now);
    if (new Date().getHours() === 4) retention_(now); // الحذف مرة في اليوم
    var props = PropertiesService.getScriptProperties(); // تنظيف عدادات الأيام السابقة
    props.getKeys().forEach(function (k) { if (/^BUDGET_/.test(k) && k < 'BUDGET_' + Utilities.formatDate(new Date(now - 3 * 864e5), 'Asia/Damascus', 'yyyyMMdd')) props.deleteProperty(k); });
  } finally { s24uFlush_(Date.now() - t0, 1); lock.releaseLock(); }
}

/** تشغيل الحذف الآن من المحرر (للتجربة). */
function runRetentionNow() {
  ownerOnly_();
  var lock = LockService.getScriptLock(); lock.waitLock(60000);
  try { retention_(Date.now()); } finally { lock.releaseLock(); }
}

function retention_(now) {
  var D = 864e5;
  // الأخبار مرتبة بوقت الرصد: نحذف من الأعلى ما تجاوز 90 يوماً، ونمسح مقتطف ما تجاوز 30 يوماً
  var art = sheet_('articles'), n = art.getLastRow() - 1;
  if (n > 0) {
    var seen = art.getRange(2, A_.seen + 1, n, 1).getValues(), del = 0, clip = 0;
    while (del < n && now - ms_(seen[del][0]) > KEEP_STORY_DAYS * D) del++;
    clip = del; while (clip < n && now - ms_(seen[clip][0]) > KEEP_SNIPPET_DAYS * D) clip++;
    if (clip > del) art.getRange(2 + del, A_.snippet + 1, clip - del, 1).clearContent();
    if (del) art.deleteRows(2, del);
  }
  // القصص: تبقى ما دام آخر تحديث لها خلال 90 يوماً
  var st = sheet_('stories'), m = st.getLastRow() - 1;
  if (m > 0) {
    var all = st.getRange(2, 1, m, HEAD.stories.length).getValues();
    var keep = all.filter(function (r) { return now - ms_(r[T_.last]) <= KEEP_STORY_DAYS * D; });
    if (keep.length < all.length) {
      st.getRange(2, 1, m, HEAD.stories.length).clearContent();
      if (keep.length) st.getRange(2, 1, keep.length, HEAD.stories.length).setValues(keep.map(function (r) {
        return r.map(function (c, i) { return i === T_.title || i === T_.sources ? txt_(c) : c; });
      }));
      st.deleteRows(2 + keep.length, all.length - keep.length);
    }
  }
  // السجل: 14 يوماً
  var lg = sheet_('log'), k = lg.getLastRow() - 1;
  if (k > 0) {
    var t = lg.getRange(2, 1, k, 1).getValues(), d = 0;
    while (d < k && now - ms_(t[d][0]) > KEEP_LOG_DAYS * D) d++;
    if (d) lg.deleteRows(2, d);
  }
}
