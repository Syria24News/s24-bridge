// محاكاة Apps Script في Node: تشغيل setup ثم جولة قراءة ثم البوابة، بجدول في الذاكرة.
// node tests/gas-sim.test.js
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto'), assert = require('assert');
const dir = path.join(__dirname, '..', 'apps-script');

function Sheet(name) { this.name = name; this.d = []; }
Sheet.prototype = {
  getLastRow() { let n = this.d.length; while (n && this.d[n - 1].every(v => v === '' || v == null)) n--; return n; },
  getRange(r, c, nr = 1, nc = 1) { const sh = this; return {
    getValues() { const o = []; for (let i = 0; i < nr; i++) { const row = []; for (let j = 0; j < nc; j++) { let v = (sh.d[r - 1 + i] || [])[c - 1 + j]; if (v == null) v = ''; if (typeof v === 'string' && v[0] === "'") v = v.slice(1); row.push(v); } o.push(row); } return o; },
    setValues(v) { assert.strictEqual(v.length, nr, 'rows'); v.forEach((row, i) => { assert.strictEqual(row.length, nc, 'cols'); sh.d[r - 1 + i] = sh.d[r - 1 + i] || []; row.forEach((x, j) => sh.d[r - 1 + i][c - 1 + j] = x); }); return this; },
    setValue(x) { return this.setValues([[x]]); }, clearContent() { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) if (sh.d[r - 1 + i]) sh.d[r - 1 + i][c - 1 + j] = ''; }, setFontWeight() { return this; } }; },
  deleteRows(r, n) { this.d.splice(r - 1, n); }, setRightToLeft() { }, setFrozenRows() { }
};
const book = { sheets: { 'Sheet1': new Sheet('Sheet1') },
  getSheetByName(n) { return this.sheets[n] || null; }, insertSheet(n) { return this.sheets[n] = new Sheet(n); },
  getSheets() { return Object.values(this.sheets); }, deleteSheet(s) { delete this.sheets[s.name]; } };
const props = {}, cache = {}, triggers = [];
const OWNER = 'owner@example.com'; let active = OWNER;
const now = Date.now();
const rss = (n) => `<rss><channel><title>x</title>${n.map(([t, l, s]) => `<item><title>${t}</title><link>${l}</link><pubDate>${new Date(now - 36e5).toUTCString()}</pubDate><description>${s}</description></item>`).join('')}</channel></rss>`;
const FEEDS = {
  'https://a.com/rss': rss([['زلزال بقوة 5 درجات يضرب ريف اللاذقية', 'https://a.com/1', 'ضرب زلزال ريف اللاذقية صباح اليوم'], ['قديم جداً', 'https://a.com/old', 'x']]),
  'https://b.com/feed': rss([['زلزال يضرب ريف اللاذقية بقوة 5 درجات', 'https://b.com/9', 'شعر سكان اللاذقية بزلزال'], ['=HYPERLINK("http://evil")', 'https://b.com/10', '=1+1']]),
};
const key = u => crypto.createHash('sha256').update(new URL(u).href).digest('hex').slice(0, 32);
const r2 = {};
const HPAGE = `<html><body><article><h2><a href="/news/2026/12/17/77">انطلاق أعمال مؤتمر إعادة الإعمار في حلب اليوم</a></h2></article></body></html>`; Object.entries(FEEDS).forEach(([u, x]) => r2[key(u)] = JSON.stringify({ u: new URL(u).href, f: u, ct: 'xml', at: now - 120e3, x }));
r2[key('https://h.com/')] = JSON.stringify({ u: 'https://h.com/', f: 'https://h.com/', ct: 'html', at: now - 60e3, x: HPAGE });
let fetchCount = 0;
const ctx = {
  console, Date, JSON, Math, String, Number, Object, Array, RegExp, Error, isNaN, parseInt, encodeURIComponent,
  SpreadsheetApp: { getActive: () => book },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => props[k] = String(v), setProperties: o => Object.entries(o).forEach(([k, v]) => props[k] = String(v)), getKeys: () => Object.keys(props), deleteProperty: k => delete props[k] }) },
  CacheService: { getScriptCache: () => ({ get: k => cache[k] ?? null, put: (k, v) => cache[k] = v }) },
  LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock() { }, releaseLock() { } }) },
  Session: { getActiveUser: () => ({ getEmail: () => active }), getEffectiveUser: () => ({ getEmail: () => OWNER }) },
  Logger: { log() { } },
  Utilities: { computeDigest: (a, s) => [...crypto.createHash('sha256').update(s, 'utf8').digest()].map(b => b > 127 ? b - 256 : b), DigestAlgorithm: {}, Charset: {}, getUuid: () => crypto.randomUUID(), formatDate: (d, tz, f) => { const x = new Date(d).toISOString(); return f === 'yyyyMMddHH' ? x.slice(0, 13).replace(/[-T]/g, '') : x.slice(0, 10).replace(/-/g, ''); } },
  ScriptApp: { getProjectTriggers: () => triggers, deleteTrigger: t => triggers.splice(triggers.indexOf(t), 1),
    newTrigger: h => ({ timeBased: () => ({ everyMinutes() { return this; }, everyHours() { return this; }, create: () => { const id = 'T' + (triggers.length + 1); triggers.push({ getHandlerFunction: () => h, getUniqueId: () => id }); } }) }) },
  UrlFetchApp: { fetchAll: reqs => reqs.map(q => { fetchCount++; assert(q.url.startsWith('https://feeds.s24nreader.stream/f/')); const k = q.url.split('/f/')[1].replace('.json', ''); return { getResponseCode: () => r2[k] ? 200 : 404, getContentText: () => r2[k] || '' }; }) },
  ContentService: { createTextOutput: s => ({ s, setMimeType() { return this; } }), MimeType: {} },
};
vm.createContext(ctx);
['Core.gs', 'Store.gs', 'Usage.gs', 'Fetch.gs', 'Api.gs', 'Setup.gs'].forEach(f => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f }));
const post = (body) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).s);

ctx.setup();
assert(book.sheets['المصادر'] && !book.sheets['Sheet1']); assert.strictEqual(triggers.length, 2);
const T = props.BRIDGE_TOKEN; assert(T.length >= 64);

// حراس
active = ''; assert.throws(() => ctx.setup(), /لصاحب/); assert.throws(() => ctx.runFetch({ triggerUid: 'fake' }), /مشغّل/); active = OWNER;
assert.strictEqual(post({ token: 'x', fn: 'status' }).ok, false);
assert.strictEqual(post({ token: T, fn: 'fetchRound_' }).error, 'دالة غير معروفة');
assert.strictEqual(post({ token: T, fn: 'constructor' }).ok, false);

const opml = `<opml><body><outline title="سوريا"><outline type="rss" title="أ" xmlUrl="https://a.com/rss"/><outline type="rss" title="ب" xmlUrl="https://b.com/feed"/><outline type="rss" title="ج" xmlUrl="https://c.com/none"/><outline type="rss" title="ه" xmlUrl="https://h.com/" s24type="html"/></outline></body></opml>`;
let r = post({ token: T, fn: 'importOpml', args: { text: opml } }); assert.deepStrictEqual(r.data, { found: 4, added: 4, existing: 0 });
assert.strictEqual(post({ token: T, fn: 'importOpml', args: { text: opml } }).data.added, 0);
book.sheets['المصادر'].d[1][4] = 1; // أ أولوية 1

// الجولة 1: الأولوية 1 فقط (SLOW_EVERY=3)
ctx.runFetch({ triggerUid: 'T1' }); assert.strictEqual(fetchCount, 1);
ctx.runFetch({ triggerUid: 'T1' }); assert.strictEqual(fetchCount, 2); // بلا جديد، لا قراءة جديدة للأخبار
ctx.runFetch({ triggerUid: 'T1' }); assert.strictEqual(fetchCount, 6); // الجولة 3: الكل (3 خلاصات + صفحة html)
const arts = book.sheets['الأخبار'].d.slice(1);
assert.strictEqual(arts.length, 5, 'أربعة أخبار حديثة + عنوان من صفحة HTML');
assert(arts.some(a => String(a[5]).includes('https://h.com/news/2026/12/17/77')));
const st = book.sheets['القصص'].d.slice(1);
const quake = st.find(s => String(s[3]).includes('زلزال')); assert.strictEqual(quake[4], 2, 'مصدران في قصة الزلزال');
assert(arts.every(a => String(a[4]).startsWith("'") && String(a[6]).length <= 301), 'نص خارجي يبدأ بـ \'');
const log = book.sheets['سجل الجلب'].d.slice(1).map(x => String(x[3]));
assert(log.some(s => s.includes('بلا جديد')) && log.some(s => s.includes('ليست في نسخ القارئ')));

// المراجعة
r = post({ token: T, fn: 'list', args: { status: 'جديد', hours: 48 } }); assert(r.ok, r.error);
assert.strictEqual(r.data[0].nSources, 2); assert.strictEqual(r.data[0].items.length, 2);
assert(r.data[0].items.every(i => i.source && i.link.startsWith('https://')));
assert.strictEqual(post({ token: T, fn: 'setStatus', args: { id: r.data[0].id, status: 'مقبول' } }).ok, true);
assert.strictEqual(post({ token: T, fn: 'list', args: { status: 'مقبول' } }).data.length, 1);
assert.strictEqual(post({ token: T, fn: 'setStatus', args: { id: 'bad', status: 'مقبول' } }).ok, false);
const st1 = post({ token: T, fn: 'status' }).data; assert.strictEqual(st1.used, 6);

// الاحتفاظ: خبر عمره 40 يوماً يفقد مقتطفه، و100 يوم يُحذف
const A = book.sheets['الأخبار'].d; A[1][2] = new Date(now - 100 * 864e5); A[2][2] = new Date(now - 40 * 864e5);
const S = book.sheets['القصص'].d; S[1][2] = new Date(now - 100 * 864e5);
const nS = S.length; ctx.runRetentionNow();
assert.strictEqual(A.length, 5); assert.strictEqual(A[1][6], ''); assert(A[2][6] !== '');
assert.strictEqual(S.length, nS - 1);

// خلاصة ضخمة: 60 خبراً خلال 48 ساعة ← 25 فقط (الأحدث)، ولا تتسرب البقية في الجولات التالية
const big = n => `<rss><channel><title>MailchimpTemplate</title>${Array.from({ length: n }, (_, i) => `<item><title>خبر رقم ${i} عن موضوع مختلف ${'abcdefghij'[i % 10]}${i}</title><link>https://big.com/${i}</link><pubDate>${new Date(now - i * 40 * 60e3).toUTCString()}</pubDate></item>`).join('')}</channel></rss>`;
const bigU = 'https://big.com/feed'; r2[key(bigU)] = JSON.stringify({ u: bigU, f: bigU, ct: 'xml', at: now - 1, x: big(60) });
post({ token: T, fn: 'importOpml', args: { text: `<opml><body><outline type="rss" title="ب" xmlUrl="${bigU}"/></body></opml>` } });
const SR = book.sheets['المصادر'].d; SR[SR.length - 1][4] = 1;
const before = book.sheets['الأخبار'].d.length;
ctx.runFetch({ triggerUid: 'T1' });
const got = book.sheets['الأخبار'].d.slice(before).map(a => String(a[5]));
assert.strictEqual(got.length, 25, 'الحد 25'); assert(got.includes("'https://big.com/0") || got.includes('https://big.com/0'));
r2[key(bigU)] = JSON.stringify({ u: bigU, f: bigU, ct: 'xml', at: now - 0.5, x: big(60) });
const b2 = book.sheets['الأخبار'].d.length; ctx.runFetch({ triggerUid: 'T1' });
assert.strictEqual(book.sheets['الأخبار'].d.length, b2, 'لا تسرّب للأخبار القديمة');
assert(book.sheets['سجل الجلب'].d.some(x => /وتُرك 3[0-9]/.test(String(x[5]))), 'ملاحظة الحد في السجل');

// عدّاد مركز الحصص: ?action=usage أعداد فقط
const u = JSON.parse(ctx.doGet({ parameter: { action: 'usage' } }).s);
assert(u.last24.f >= 5 && u.last24.r >= 3 && Object.keys(u.days).length === 1); assert(!JSON.stringify(u).includes('http'));
assert.strictEqual(JSON.parse(ctx.doGet({}).s).name, 'S24 Bridge');
assert(post({ token: T, fn: 'status' }).data.last24.runs >= 3);

// قفل بعد محاولات خاطئة
for (let i = 0; i < 20; i++) post({ token: 'bad' }); assert.match(post({ token: T, fn: 'status' }).error, /محاولات/);
console.log('✓ محاكاة Apps Script: التهيئة والحراس والقراءة والتجميع والمراجعة والاحتفاظ');
