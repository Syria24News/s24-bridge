/**
 * الجسر — المنطق الصافي (لا يستعمل أي خدمة من Google، فيُختبر في Node أيضاً).
 * كل ما هنا: تحويل رابط الخلاصة إلى مفتاح المخزن المشترك، قراءة RSS/Atom،
 * تنظيف النص، تطبيع العربية، التجميع في قصص، وحساب الترتيب.
 * لا ذكاء اصطناعي ولا أقسام مكتوبة في الكود.
 */

var SNIPPET_MAX = 300; // خط أحمر: مقتطف نصي لا يتجاوز 300 حرف

/* ---------- الرابط كما يكتبه المتصفح (new URL(u).href) ---------- */
// القارئ يحسب مفتاح R2 من new URL(url).href، وApps Script لا يملك URL،
// فنكرر هنا ما يهم من قواعده للخلاصات: حروف المخطط والنطاق صغيرة، المسار الفارغ "/",
// المنفذ الافتراضي يُحذف، والحروف غير اللاتينية والمسافات تُرمَّز.
function hrefOf_(u) {
  u = String(u || '').trim();
  var m = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\/([^\/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/.exec(u);
  if (!m) return u;
  var scheme = m[1].toLowerCase(), auth = m[2], path = m[3] || '', query = m[4] || '', frag = m[5] || '';
  var at = auth.lastIndexOf('@'), user = at >= 0 ? auth.slice(0, at + 1) : '', hostport = at >= 0 ? auth.slice(at + 1) : auth;
  var hp = /^(\[[^\]]*\]|[^:]*)(?::(\d*))?$/.exec(hostport) || [hostport, hostport, ''];
  var host = hp[1].toLowerCase(), port = hp[2] || '';
  if ((scheme === 'http' && port === '80') || (scheme === 'https' && port === '443')) port = '';
  if (!path) path = '/';
  path = encPart_(path.replace(/\\/g, '/'), /[\ud800-\udbff][\udc00-\udfff]|[^\x21-\x7e]|["<>`{}]/g);
  query = encPart_(query, /[\ud800-\udbff][\udc00-\udfff]|[^\x21-\x7e]|["<>'`]/g);
  frag = encPart_(frag, /[\ud800-\udbff][\udc00-\udfff]|[^\x21-\x7e]|["<>`]/g);
  return scheme + '://' + user + host + (port ? ':' + port : '') + path + query + frag;
}
function encPart_(s, re) {
  return s.replace(re, function (c) { try { return encodeURIComponent(c); } catch (e) { return '%EF%BF%BD'; } }); // الترميز الموجود يبقى كما هو
}

/* ---------- تنظيف النص ---------- */
var ENT_ = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', laquo: '«', raquo: '»', hellip: '…', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' };
function decodeEntities_(s) {
  return String(s || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, function (all, e) {
    if (e[0] === '#') {
      var n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
    }
    var k = e.toLowerCase(); return ENT_.hasOwnProperty(k) ? ENT_[k] : all;
  });
}
function stripCdata_(s) { return String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1'); }
/** نص عادي بلا وسوم ولا صور ولا روابط مضمّنة. */
function plainText_(html) {
  var s = stripCdata_(html);
  s = s.replace(/<(script|style|figure|figcaption|iframe|noscript)[\s\S]*?<\/\1>/gi, ' ');
  s = decodeEntities_(s.replace(/<[^>]*>/g, ' ')); // بعض الخلاصات ترمّز الوسوم مرتين
  s = s.replace(/<[^>]*>/g, ' ');
  return s.replace(/[\u200b-\u200f\u202a-\u202e\ufeff]/g, '').replace(/\s+/g, ' ').trim();
}
function snippetOf_(html) {
  var t = plainText_(html);
  if (t.length <= SNIPPET_MAX) return t;
  var cut = t.slice(0, SNIPPET_MAX - 1), sp = cut.lastIndexOf(' ');
  return (sp > SNIPPET_MAX * 0.7 ? cut.slice(0, sp) : cut) + '…';
}

/* ---------- قراءة الخلاصة (RSS 2.0 / RSS 1.0 / Atom) ---------- */
// قارئ بالتعابير النمطية عن قصد: كثير من الخلاصات العربية ليست XML سليماً، وXmlService يرفضها كلها.
function tag_(block, names) {
  for (var i = 0; i < names.length; i++) {
    var re = new RegExp('<' + names[i] + '(?:\\s[^>]*)?>([\\s\\S]*?)<\\/' + names[i] + '>', 'i');
    var m = re.exec(block); if (m && m[1].trim()) return m[1];
  }
  return '';
}
function atomLink_(block) {
  var re = /<link\b([^>]*?)\/?>/gi, m, best = '';
  while ((m = re.exec(block))) {
    var a = m[1], href = /href\s*=\s*["']([^"']+)["']/i.exec(a); if (!href) continue;
    var rel = /rel\s*=\s*["']([^"']+)["']/i.exec(a);
    if (!rel || rel[1] === 'alternate') return href[1];
    if (!best) best = href[1];
  }
  return best;
}
function cleanLink_(l) {
  l = decodeEntities_(stripCdata_(l)).trim();
  return /^https?:\/\/[^\s"'<>`]+$/i.test(l) ? l : '';
}
function parseDate_(s) {
  s = plainText_(s); if (!s) return 0;
  var t = Date.parse(s);
  if (isNaN(t)) t = Date.parse(s.replace(/\s+[A-Z]{2,5}$/, '')); // منطقة زمنية بالاسم
  return isNaN(t) ? 0 : t;
}
/** يعيد { kind: 'feed'|'other', title, items: [{title, link, time, snippet}] } */
function parseFeed_(text) {
  text = String(text || '');
  var head = text.slice(0, 2000);
  var isAtom = /<feed[\s>]/i.test(head), isRss = /<(rss|rdf:RDF|channel)[\s>]/i.test(head);
  if (!isAtom && !isRss) return { kind: 'other', title: '', items: [] };
  var itemRe = isAtom ? /<entry\b[\s\S]*?<\/entry>/gi : /<item\b[\s\S]*?<\/item>/gi;
  var chanHead = text.split(isAtom ? /<entry\b/i : /<item\b/i)[0];
  var out = { kind: 'feed', title: plainText_(tag_(chanHead, ['title'])), items: [] }, m;
  while ((m = itemRe.exec(text))) {
    var b = m[0];
    var title = plainText_(tag_(b, ['title']));
    var link = isAtom ? cleanLink_(atomLink_(b)) : cleanLink_(tag_(b, ['link']) || (/<guid[^>]*isPermaLink\s*=\s*["']?true[^>]*>([\s\S]*?)<\/guid>/i.exec(b) || [])[1] || '');
    if (!link && !isAtom) link = cleanLink_(tag_(b, ['guid']));
    if (!title || !link) continue;
    var body = tag_(b, isAtom ? ['summary', 'content'] : ['description', 'content:encoded', 'summary']);
    var time = parseDate_(tag_(b, isAtom ? ['updated', 'published'] : ['pubDate', 'dc:date', 'published', 'updated']));
    out.items.push({ title: title.slice(0, 500), link: link, time: time, snippet: snippetOf_(body) });
  }
  return out;
}

/* ---------- تطبيع العربية واستخراج الكلمات ---------- */
var STOP_ = {};
('في من على إلى الى عن مع أن ان إن لا ما لم لن قد هو هي هم هذا هذه ذلك تلك التي الذي الذين اللذين كان كانت يكون تكون بعد قبل عند حتى ثم او أو و بين خلال حول ضد منذ لدى غير كل بعض أي اي أيضا ايضا كما وقد فقد وقال قال قالت يقول تقول وفق وفقا حيث عبر إثر اثر أمام امام تحت فوق دون ليس لها له لهم بها به منها منه فيها فيه عليها عليه إليها اليها إليه اليه التى الى يوم اليوم أمس امس الآن الان جديد جديدة أكثر اكثر أقل اقل نحو مدى أول اول آخر اخر ثاني عاجل فيديو صور شاهد بالفيديو بالصور مباشر تقرير خاص the a an of to in on for and or is are was were with by at from as that this it be has have had will after over new says said video live')
  .split(' ').forEach(function (w) { STOP_[normAr_(w)] = 1; });
function normAr_(s) {
  return String(s || '').toLowerCase()
    .replace(/[\u064b-\u065f\u0670\u0640]/g, '') // تشكيل وتطويل
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/[٠-٩]/g, function (d) { return String(d.charCodeAt(0) - 0x660); });
}
function stem_(w) {
  if (/^[a-z0-9]+$/.test(w)) return w;
  var p = ['وال', 'بال', 'كال', 'فال', 'لل', 'ال'];
  for (var i = 0; i < p.length; i++) if (w.indexOf(p[i]) === 0 && w.length - p[i].length >= 3) { w = w.slice(p[i].length); break; }
  if (w.length >= 5 && /^[وف]/.test(w)) w = w.slice(1);
  var s = ['ات', 'ون', 'ين', 'ان', 'ها', 'هم', 'يه', 'يا'];
  for (var j = 0; j < s.length; j++) if (w.length - 2 >= 3 && w.slice(-2) === s[j]) { w = w.slice(0, -2); break; }
  if (w.length >= 4 && /[هي]$/.test(w)) w = w.slice(0, -1);
  return w;
}
function tokens_(s) {
  var out = [], parts = normAr_(s).split(/[^a-z0-9\u0621-\u064a]+/);
  for (var i = 0; i < parts.length; i++) {
    var w = parts[i]; if (w.length < 2 || STOP_[w]) continue;
    w = stem_(w); if (w.length < 2 || STOP_[w]) continue;
    out.push(w);
  }
  return out;
}
/** متجه الكلمات لخبر: كلمات العنوان بوزن 2، وأول 30 كلمة من المقتطف بوزن 1. */
function termVector_(title, snippet) {
  var v = {};
  tokens_(title).forEach(function (w) { v[w] = (v[w] || 0) + 2; });
  tokens_(snippet).slice(0, 30).forEach(function (w) { v[w] = (v[w] || 0) + 1; });
  return v;
}
function cosine_(a, b) {
  var dot = 0, na = 0, nb = 0, k;
  for (k in a) { na += a[k] * a[k]; if (b[k]) dot += a[k] * b[k]; }
  for (k in b) nb += b[k] * b[k];
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}
/** نص مضغوط لحفظ متجه القصة في خلية: "كلمة:وزن كلمة:وزن" (أعلى 40 كلمة). */
function packTerms_(v) {
  return Object.keys(v).sort(function (x, y) { return v[y] - v[x] || (x < y ? -1 : 1); }).slice(0, 40)
    .map(function (k) { return k + ':' + Math.round(v[k] * 10) / 10; }).join(' ');
}
function unpackTerms_(s) {
  var v = {}; String(s || '').split(' ').forEach(function (p) { var i = p.lastIndexOf(':'); if (i > 0) v[p.slice(0, i)] = Number(p.slice(i + 1)) || 0; });
  return v;
}
function mergeTerms_(story, art) {
  var v = {}, k; for (k in story) v[k] = story[k]; for (k in art) v[k] = (v[k] || 0) + art[k]; return v;
}

/* ---------- التجميع ---------- */
/**
 * يضيف الأخبار الجديدة إلى القصص المفتوحة أو ينشئ قصصاً جديدة.
 * stories: [{id, first, last, title, sources:{name:1}, n, terms:{}, prio}]
 * arts:    [{id, time, title, snippet, source, prio}]
 * يعيد لكل خبر رقم قصته، ويعدّل stories في مكانها (ويضيف الجديدة).
 */
function clusterInto_(stories, arts, threshold, newId) {
  var assigned = {};
  arts.forEach(function (a) {
    var v = termVector_(a.title, a.snippet);
    if (!Object.keys(v).length) v[normAr_(a.title)] = 1;
    var best = null, bestSim = 0;
    for (var i = 0; i < stories.length; i++) {
      var s = stories[i], sim = cosine_(v, s.terms);
      if (sim > bestSim) { bestSim = sim; best = s; }
    }
    if (!best || bestSim < threshold) {
      best = { id: newId(a), first: a.time, last: a.time, title: a.title, sources: {}, n: 0, terms: {}, prio: 9, isNew: true, status: 'جديد' };
      stories.push(best);
    }
    best.terms = mergeTerms_(best.terms, v);
    best.sources[a.source] = 1;
    best.n++;
    best.last = Math.max(best.last, a.time);
    best.first = Math.min(best.first, a.time);
    best.prio = Math.min(best.prio, a.prio || 9);
    best.dirty = true;
    assigned[a.id] = best.id;
  });
  return assigned;
}

/** ترتيب ثابت بلا ذكاء اصطناعي: تعدد المصادر أولاً، ثم عدد الأخبار، ثم أولوية المصدر، مع تناقص بمرور الوقت. */
function storyScore_(nSources, nArticles, prio, lastMs, nowMs, halfLifeH) {
  var base = nSources * 10 + Math.min(nArticles, 20) * 2 + (prio === 1 ? 5 : 0);
  var h = Math.max(0, (nowMs - lastMs) / 36e5);
  return Math.round(base * Math.pow(0.5, h / (halfLifeH || 12)) * 10) / 10;
}

/* ---------- قراءة ملف OPML المصدَّر من القارئ ---------- */
/** يعيد [{name, url, site, folder, type}] ؛ المجلد مسار مثل "سوريا / عاجل" كما في القارئ (بيانات لا كود). */
function parseOpml_(text) {
  text = String(text || ''); var out = [], stack = [], re = /<outline\b([^>]*?)(\/?)>|<\/outline>/gi, m;
  var attr = function (a, n) { var x = new RegExp('\\s' + n + '\\s*=\\s*"([^"]*)"', 'i').exec(' ' + a) || new RegExp('\\s' + n + "\\s*=\\s*'([^']*)'", 'i').exec(' ' + a); return x ? decodeEntities_(x[1]).trim() : ''; };
  while ((m = re.exec(text))) {
    if (m[0][1] === '/') { stack.pop(); continue; }
    var a = m[1], url = attr(a, 'xmlUrl'), folder = stack.filter(function (x) { return x !== null; }).join(' / ');
    if (url && /^https?:\/\/[^\s"'<>`]+$/i.test(url)) out.push({ name: plainText_(attr(a, 'title') || attr(a, 'text')).slice(0, 200) || url, url: url, site: cleanLink_(attr(a, 'htmlUrl')), folder: folder, type: attr(a, 's24type') === 'html' ? 'html' : 'rss' });
    if (!m[2]) stack.push(url ? null : plainText_(attr(a, 'title') || attr(a, 'text')).slice(0, 100)); // null = خلاصة لها وسم إغلاق منفصل
  }
  return out;
}

/* ---------- مصادر HTML: عناوين من صفحة الموقع (نقل لـ scrapeLinks في القارئ، بلا DOM) ---------- */
var SKIP_PATH_ = /\/(tag|tags|category|categories|author|authors|page|search|login|signin|signup|register|contact|about|privacy|terms|feed|rss|account|subscribe|newsletter|video-?gallery|live)(\/|$|\?)/i;
var VOID_ = { area: 1, base: 1, br: 1, col: 1, embed: 1, hr: 1, img: 1, input: 1, link: 1, meta: 1, source: 1, track: 1, wbr: 1 };
function absUrl_(href, base) {
  href = decodeEntities_(String(href || '')).trim(); if (!href || /^(javascript|mailto|tel|data):/i.test(href) || href[0] === '#') return '';
  var b = /^(https?:)\/\/([^\/?#]+)([^?#]*)/i.exec(base); if (!b) return '';
  if (/^https?:\/\//i.test(href)) return href;
  if (href.indexOf('//') === 0) return b[1] + href;
  if (href[0] === '/') return b[1] + '//' + b[2] + href;
  return b[1] + '//' + b[2] + b[3].replace(/[^\/]*$/, '') + href;
}
/** يعيد [{title, link, time:0, snippet:''}] بترتيب الصفحة، 60 على الأكثر. */
function scrapeLinks_(html, pageUrl) {
  html = String(html || '').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, ' ');
  var base = /^https?:\/\/([^\/?#]+)([^?#]*)/i.exec(pageUrl); if (!base) return [];
  var host = base[1].toLowerCase().replace(/^www\./, '').replace(/:\d+$/, ''), basePath = base[2] || '/';
  var stack = [], found = {}, order = 0, re = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g, m, open = null;
  var cls = function (a) { var c = /\sclass\s*=\s*["']([^"']*)["']/i.exec(' ' + a); return c ? ' ' + c[1].toLowerCase() + ' ' : ''; };
  var inside = function (test) { for (var i = stack.length - 1; i >= 0; i--) if (test(stack[i])) return true; return false; };
  while ((m = re.exec(html))) {
    var close = m[1] === '/', tag = m[2].toLowerCase(), attrs = m[3];
    if (tag === 'a' && !close) {
      var href = /\shref\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(' ' + attrs);
      open = { href: href ? (href[2] || href[3] || href[4] || '') : '', start: re.lastIndex, attrs: attrs,
        ctxH: inside(function (x) { return /^h[1-4]$/.test(x.t); }), ctxArt: inside(function (x) { return x.t === 'article'; }),
        ctxNav: inside(function (x) { return /^(nav|header|footer|aside)$/.test(x.t) || / (menu|footer) /.test(x.c) || /role\s*=\s*["']navigation/i.test(x.a); }) };
      continue;
    }
    if (tag === 'a' && close && open) { addLink_(open, html.slice(open.start, m.index)); open = null; continue; }
    if (VOID_[tag] || /\/\s*$/.test(attrs)) continue;
    if (!close) stack.push({ t: tag, c: cls(attrs), a: attrs });
    else { for (var i = stack.length - 1; i >= 0; i--) if (stack[i].t === tag) { stack.length = i; break; } }
  }
  function addLink_(a, inner) {
    var href = absUrl_(a.href, pageUrl); if (!href) return;
    var u = /^https?:\/\/([^\/?#]+)([^?#]*)(\?[^#]*)?/i.exec(href); if (!u) return;
    var h = u[1].toLowerCase().replace(/^www\./, '').replace(/:\d+$/, ''), path = u[2] || '/';
    if (!(h === host || h.slice(-host.length - 1) === '.' + host)) return;
    if (path.length < 2 || path === basePath) return;
    if (SKIP_PATH_.test(path) || /\.(jpe?g|png|gif|webp|pdf|mp4|mp3|zip)$/i.test(path)) return;
    var hIn = /<h[1-4]\b[^>]*>([\s\S]*?)<\/h[1-4]>/i.exec(inner);
    var title = plainText_(hIn ? hIn[1] : inner);
    if (!title) { var t = /\stitle\s*=\s*["']([^"']*)["']/i.exec(' ' + a.attrs); if (t) title = plainText_(t[1]); }
    if (!title) { var alt = /<img\b[^>]*\salt\s*=\s*["']([^"']*)["']/i.exec(inner); if (alt) title = plainText_(alt[1]); }
    if (title.length < 20) {
      var slug = path.split('/').filter(Boolean).pop() || ''; try { slug = decodeURIComponent(slug); } catch (x) { }
      slug = slug.replace(/\.\w+$/, '').replace(/[-_+]+/g, ' ').trim();
      if (/[\u0600-\u06ff]/.test(slug) || slug.split(' ').length >= 4) title = title.length > slug.length ? title : slug;
    }
    if (title.length < 18 || title.length > 260 || title.split(/\s+/).length < 3) return;
    var score = 0;
    if (a.ctxH || hIn) score += 3;
    if (a.ctxArt) score += 2;
    if (path.split('/').filter(Boolean).length >= 2) score += 1;
    if (/\d/.test(path)) score += 1;
    if (a.ctxNav) score -= 4;
    if (score < 1) return;
    var key = u[0].replace(/#.*$/, ''), prev = found[key];
    if (!prev || score > prev.score || (score === prev.score && title.length > prev.title.length))
      found[key] = { link: key, title: title.slice(0, 500), score: score, order: prev ? prev.order : order++ };
  }
  return Object.keys(found).map(function (k) { return found[k]; }).sort(function (x, y) { return x.order - y.order; }).slice(0, 60)
    .map(function (x) { return { title: x.title, link: /^https?:\/\/[^\s"'<>`]+$/i.test(x.link) ? x.link : '', time: 0, snippet: '' }; })
    .filter(function (x) { return x.link; });
}

if (typeof module !== 'undefined') module.exports = { hrefOf: hrefOf_, plainText: plainText_, snippetOf: snippetOf_, parseFeed: parseFeed_, normAr: normAr_, tokens: tokens_, termVector: termVector_, cosine: cosine_, packTerms: packTerms_, unpackTerms: unpackTerms_, clusterInto: clusterInto_, storyScore: storyScore_, parseOpml: parseOpml_, scrapeLinks: scrapeLinks_, SNIPPET_MAX: SNIPPET_MAX };
