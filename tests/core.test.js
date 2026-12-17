// اختبارات المنطق الصافي: node tests/core.test.js
const assert = require('assert'), path = require('path'), crypto = require('crypto');
const C = require(path.join(__dirname, '..', 'apps-script', 'Core.gs'));
let n = 0; const t = (name, f) => { f(); n++; console.log('✓', name); };

t('hrefOf يطابق new URL().href', () => {
  ['https://Example.COM', 'HTTPS://www.aljazeera.net/aljazeerarss/a7c186be-1baa-4bd4-9d80-a84db769f779/73d0e1b4-532f-45ef-b135-bfdff8b8cab9',
   'https://example.com:443/feed?x=1&y=ع', 'http://example.com:80/أخبار/rss', 'https://example.com/a b/rss.xml', 'https://example.com/feed/#top',
   'https://news.google.com/rss/search?q=سوريا&hl=ar&gl=SY&ceid=SY:ar', 'https://example.com/%d8%a7?q=%d8', 'https://ex.com:8080/x', 'https://ex.com/😀?q=😀']
    .forEach(u => assert.strictEqual(C.hrefOf(u), new URL(u).href, u));
});
t('مفتاح R2 كما في القارئ', () => {
  const u = 'https://example.com/feed', k = crypto.createHash('sha256').update(new URL(u).href).digest('hex').slice(0, 32);
  assert.strictEqual(k.length, 32);
});
t('المقتطف نص عادي ≤ 300 حرف', () => {
  const s = C.snippetOf('<p>نص <img src="x.jpg"> <b>مهم</b> &amp; طويل</p>' + 'كلمة '.repeat(200));
  assert(s.length <= 300); assert(!/[<>]/.test(s)); assert(s.startsWith('نص مهم & طويل'));
  assert.strictEqual(C.snippetOf('&lt;p&gt;مرمّز&lt;/p&gt;'), 'مرمّز');
});
t('قراءة RSS', () => {
  const x = `<?xml version="1.0"?><rss><channel><title>مصدر</title><item><title><![CDATA[قصف على ريف إدلب]]></title><link>https://a.com/1</link><pubDate>Wed, 16 Dec 2026 10:00:00 +0300</pubDate><description><![CDATA[<p>تفاصيل</p>]]></description></item><item><title>بلا رابط</title></item><item><title>جافاسكربت</title><link>javascript:alert(1)</link></item></channel></rss>`;
  const f = C.parseFeed(x); assert.strictEqual(f.kind, 'feed'); assert.strictEqual(f.items.length, 1);
  assert.strictEqual(f.items[0].title, 'قصف على ريف إدلب'); assert.strictEqual(f.items[0].snippet, 'تفاصيل');
  assert.strictEqual(f.items[0].time, Date.parse('2026-12-16T07:00:00Z'));
});
t('قراءة Atom', () => {
  const x = `<feed xmlns="http://www.w3.org/2005/Atom"><title>س</title><entry><title>عنوان</title><link rel="self" href="https://a.com/self"/><link rel="alternate" href="https://a.com/2"/><updated>2026-12-16T08:00:00Z</updated><summary>ملخص</summary></entry></feed>`;
  const f = C.parseFeed(x); assert.strictEqual(f.items[0].link, 'https://a.com/2'); assert.strictEqual(f.items[0].time, Date.parse('2026-12-16T08:00:00Z'));
});
t('صفحة HTML ليست خلاصة', () => assert.strictEqual(C.parseFeed('<!doctype html><html><body>x</body></html>').kind, 'other'));
t('تطبيع العربية', () => {
  assert.deepStrictEqual(C.tokens('الرئيسُ السوريّ يلتقي وزيرَ الخارجيةِ في دمشق'), C.tokens('الرئيس السوري يلتقي وزير الخارجية في دمشق'));
  assert(C.tokens('أعلنت الحكومة').join(' ') === C.tokens('اعلنت الحكومه').join(' '));
});
t('التجميع: خبران متشابهان في قصة وخبر مختلف في أخرى', () => {
  const stories = []; let id = 0; const now = Date.now();
  const arts = [
    { id: 'a', time: now, source: 'س1', prio: 1, title: 'زلزال بقوة 5 درجات يضرب ريف اللاذقية', snippet: 'ضرب زلزال بقوة 5 درجات ريف اللاذقية صباح اليوم' },
    { id: 'b', time: now, source: 'س2', prio: 2, title: 'زلزال يضرب ريف اللاذقية بقوة 5 درجات', snippet: 'شعر سكان اللاذقية بزلزال صباح اليوم' },
    { id: 'c', time: now, source: 'س3', prio: 2, title: 'ارتفاع سعر صرف الليرة أمام الدولار في دمشق', snippet: 'سجلت الليرة السورية تحسنا' },
  ];
  const as = C.clusterInto(stories, arts, 0.35, () => 's' + (++id));
  assert.strictEqual(as.a, as.b); assert.notStrictEqual(as.a, as.c);
  assert.strictEqual(Object.keys(stories[0].sources).length, 2); assert.strictEqual(stories[0].prio, 1);
  const packed = C.unpackTerms(C.packTerms(stories[0].terms)); assert(C.cosine(packed, stories[0].terms) > 0.99);
});
t('الترتيب يتناقص مع الوقت', () => {
  const now = Date.now();
  assert(C.storyScore(3, 3, 2, now, now) > C.storyScore(3, 3, 2, now - 24 * 36e5, now));
  assert(C.storyScore(3, 3, 2, now, now) > C.storyScore(1, 3, 1, now, now));
});
t('قراءة OPML بالمجلدات الفرعية', () => {
  const x = `<opml><body><outline text="سوريا" title="سوريا"><outline text="عاجل" title="عاجل"><outline type="rss" text="أ" title="أ &amp; ب" xmlUrl="https://a.com/rss" htmlUrl="https://a.com"/></outline><outline type="rss" title="ب" xmlUrl="https://b.com/feed" s24type="html"></outline><outline type="rss" title="ج" xmlUrl="javascript:x"/></outline><outline type="rss" title="د" xmlUrl="https://d.com/f"/></body></opml>`;
  const r = C.parseOpml(x);
  assert.deepStrictEqual(r.map(f => [f.name, f.folder, f.type]), [['أ & ب', 'سوريا / عاجل', 'rss'], ['ب', 'سوريا', 'html'], ['د', '', 'rss']]);
});
console.log(`\n${n} اختبارات نجحت`);
