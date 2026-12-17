/**
 * الجسر — التهيئة من المحرر (Extensions → Apps Script). كل الدوال هنا لصاحب الجسر فقط.
 */

/** أول تشغيل: ينشئ الأوراق والإعدادات ورمز الدخول والمشغّلات. آمن لإعادة التشغيل. */
function setup() {
  ownerOnly_();
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('OWNER_EMAIL')) props.setProperty('OWNER_EMAIL', Session.getEffectiveUser().getEmail());
  var b = book_();
  Object.keys(TAB).forEach(function (k) {
    var sh = b.getSheetByName(TAB[k]) || b.insertSheet(TAB[k]);
    sh.setRightToLeft(true);
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, HEAD[k].length).setValues([HEAD[k]]).setFontWeight('bold');
      sh.setFrozenRows(1);
    }
  });
  var st = b.getSheetByName(TAB.settings), have = {};
  if (st.getLastRow() > 1) st.getRange(2, 1, st.getLastRow() - 1, 1).getValues().forEach(function (r) { have[r[0]] = 1; });
  var add = DEFAULTS.filter(function (d) { return !have[d[0]]; });
  if (add.length) st.getRange(st.getLastRow() + 1, 1, add.length, 3).setValues(add);
  var first = b.getSheetByName('Sheet1') || b.getSheetByName('ورقة1');
  if (first && first.getLastRow() === 0 && b.getSheets().length > 1) b.deleteSheet(first);
  if (!props.getProperty('BRIDGE_TOKEN')) rotateToken();
  installTriggers();
  Logger.log('تمت التهيئة. شغّل showToken لرؤية رمز الدخول.');
}

/** ينشئ رمز دخول جديد ويبطل القديم فوراً. */
function rotateToken() {
  ownerOnly_();
  PropertiesService.getScriptProperties().setProperty('BRIDGE_TOKEN', Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, ''));
  Logger.log('أُنشئ رمز جديد. شغّل showToken لرؤيته.');
}

/** يعرض رمز الدخول في سجل التنفيذ (لا يظهر إلا لصاحب السكربت). انسخه إلى صفحة الجسر مرة في كل جلسة. */
function showToken() {
  ownerOnly_();
  Logger.log(PropertiesService.getScriptProperties().getProperty('BRIDGE_TOKEN'));
}

/** يعيد إنشاء المشغّلين: القراءة كل RUN_EVERY_MIN دقيقة، والصيانة كل ساعة. */
function installTriggers() {
  ownerOnly_();
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (['runFetch', 'runMaintenance'].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
  var every = settings_().RUN_EVERY_MIN, allowed = [1, 5, 10, 15, 30];
  if (allowed.indexOf(every) < 0) every = 10;
  ScriptApp.newTrigger('runFetch').timeBased().everyMinutes(every).create();
  ScriptApp.newTrigger('runMaintenance').timeBased().everyHours(1).create();
}

/** يوقف الجسر تماماً (يحذف المشغّلين). البيانات تبقى في الجدول. */
function stopBridge() {
  ownerOnly_();
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
}

/** مرة واحدة بعد دعم مصادر HTML: يفعّل مصادر HTML التي أوقفها الاستيراد لأنها لم تكن مدعومة. لا يلمس مصدراً أوقفته أنت. */
function enableHtmlSources() {
  ownerOnly_();
  var sh = sheet_('sources'), n = sh.getLastRow() - 1; if (n < 1) return;
  var v = sh.getRange(2, 1, n, HEAD.sources.length).getValues(), c = 0;
  v.forEach(function (r, i) {
    if (r[S_.type] === 'html' && r[S_.active] === 'لا' && /غير مدعومة/.test(r[S_.status])) {
      sh.getRange(i + 2, S_.active + 1).setValue('نعم'); sh.getRange(i + 2, S_.status + 1).setValue(''); c++;
    }
  });
  Logger.log('فُعّل ' + c + ' مصدر HTML');
}
