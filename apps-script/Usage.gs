/**
 * الجسر — عدّاد الاستهلاك لمركز الحصص في اللوحة المركزية.
 * الصيغة نفسها التي تستعملها اللوحة ومشاريعها (S24U_HOURS / S24U_DAYS و ?action=usage):
 * لكل ساعة ولكل يوم: f = طلبات الجلب، ms = زمن المشغّلات بالمللي ثانية، r = عدد التشغيلات.
 * الرابط ?action=usage يعطي هذه الأعداد فقط، بلا أي خبر أو مصدر.
 */
var S24U_KEEP_H = 48, S24U_KEEP_D = 62, USAGE_F_ = 0;

function s24uLoad_(p, key) { try { return JSON.parse(p.getProperty(key) || '{}') || {}; } catch (e) { return {}; } }
function s24uPrune_(map, minKey) { Object.keys(map).forEach(function (k) { if (k < minKey) delete map[k]; }); return map; }

function s24uFlush_(ms, runs) {
  var add = { f: USAGE_F_, ms: Math.max(0, Math.round(ms || 0)), r: runs || 0 };
  USAGE_F_ = 0;
  if (!add.f && !add.ms && !add.r) return;
  try {
    var p = PropertiesService.getScriptProperties(), now = new Date();
    var hk = Utilities.formatDate(now, 'Etc/UTC', 'yyyyMMddHH'), dk = Utilities.formatDate(now, 'Asia/Istanbul', 'yyyyMMdd');
    var hours = s24uLoad_(p, 'S24U_HOURS'), days = s24uLoad_(p, 'S24U_DAYS');
    [[hours, hk], [days, dk]].forEach(function (x) {
      var o = x[0][x[1]] || {}; o.f = (o.f || 0) + add.f; o.ms = (o.ms || 0) + add.ms; o.r = (o.r || 0) + add.r; x[0][x[1]] = o;
    });
    s24uPrune_(hours, Utilities.formatDate(new Date(now.getTime() - S24U_KEEP_H * 36e5), 'Etc/UTC', 'yyyyMMddHH'));
    s24uPrune_(days, Utilities.formatDate(new Date(now.getTime() - S24U_KEEP_D * 864e5), 'Asia/Istanbul', 'yyyyMMdd'));
    p.setProperties({ S24U_HOURS: JSON.stringify(hours), S24U_DAYS: JSON.stringify(days) });
  } catch (e) { Logger.log('s24uFlush_: ' + e.message); }
}

function s24uSnapshot_() {
  var p = PropertiesService.getScriptProperties();
  var cut = Utilities.formatDate(new Date(Date.now() - 24 * 36e5), 'Etc/UTC', 'yyyyMMddHH');
  var hours = s24uLoad_(p, 'S24U_HOURS'), days = s24uLoad_(p, 'S24U_DAYS'), last24 = { f: 0, ms: 0, r: 0 };
  Object.keys(hours).forEach(function (k) { if (k > cut) { var o = hours[k]; last24.f += o.f || 0; last24.ms += o.ms || 0; last24.r += o.r || 0; } });
  return { v: 1, at: Date.now(), last24: last24, days: days };
}
