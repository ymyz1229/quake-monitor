/**
 * 官方地震相关报道聚合
 * 数据来源仅限国家级媒体/机构：
 *   - 人民网（人民日报社）：社会 / 国际 / 时政 频道页（官方 RSS 已停更，仅作兜底）
 *   - 中国地震局：新闻资讯列表
 * 服务端抓取 + 关键词过滤 + 10 分钟缓存，失败时返回空列表，不影响主流程
 */

const SOURCE_PEOPLE = '人民网';
const SOURCE_CEA = '中国地震局';

const PEOPLE_CHANNELS = [
  'https://society.people.com.cn/',
  'https://world.people.com.cn/',
  'http://society.people.com.cn/',
  'http://world.people.com.cn/'
];

// 官方 RSS 已停止更新（最新条目停留在 2025-06），仅作为频道页抓取失败时的兜底
const PEOPLE_RSS = [
  'http://www.people.com.cn/rss/society.xml',
  'http://www.people.com.cn/rss/world.xml'
];

const CEA_PAGES = [
  'https://www.cea.gov.cn/cea/xwzx/index.html',
  'https://www.cea.gov.cn/cea/xwzx/fzjzyw/index.html'
];

// 只保留与具体灾情/震情事件相关的报道
const DISASTER_SIGNALS = [
  /\d+(\.\d+)?\s*级地震/,
  /发生.{0,12}地震/,
  /地震.{0,8}发生/,
  /余震/,
  /震中/,
  /震区|灾区|受灾|灾情|震害/,
  /应急响应|启动.{0,6}响应|救灾|救援|伤亡|失联|转移安置/,
  /应急处置/
];

// 明确排除机关内部培训、学习、会议、体系建设等非灾情内容
const EXCLUDE_PATTERNS = [
  /培训|学习|宣讲|会议|党组|党委|传达|调研|考察|活动|党建|普法|宪法日|宣传周|讲座|论坛|表彰|招聘|考试/,
  /服务体系|体系建设|预评估|观测中心|观测站/,
  /工作动态|工作总结|通知|公告/
];

const CACHE_TTL = 10 * 60 * 1000;
const MAX_ITEMS = 10;
const CHANNEL_MAX_AGE = 14 * 24 * 60 * 60 * 1000;
const RSS_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

let cache = { at: 0, items: null };

function decodeEntities(str) {
  return String(str)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

function cleanText(str) {
  return decodeEntities(String(str).replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function isDisasterNews(title) {
  if (EXCLUDE_PATTERNS.some((re) => re.test(title))) return false;
  return DISASTER_SIGNALS.some((re) => re.test(title));
}

async function fetchText(url, timeout = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xml,application/xhtml+xml,*/*',
        'Accept-Language': 'zh-CN,zh;q=0.9',
        'Referer': url.includes('cea.gov.cn') ? 'https://www.cea.gov.cn/' : 'https://www.people.com.cn/'
      }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

function pickTag(block, tag) {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i');
  const m = block.match(re);
  return m ? cleanText(m[1]) : '';
}

/**
 * 解析人民网频道页
 * 文章链接形如 http://society.people.com.cn/n1/2026/1214/c1008-40850764.htm
 * 日期可以直接从 URL 路径拿到，不需要额外解析时间节点
 */
function parsePeopleChannel(html, now) {
  const items = [];
  const re = /<a[^>]+href="(https?:\/\/[a-z0-9.]*people\.com\.cn\/n1\/(\d{4})\/(\d{2})(\d{2})\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;

  while ((m = re.exec(html))) {
    const url = m[1];
    const year = Number(m[2]);
    const month = Number(m[3]);
    const day = Number(m[4]);
    const title = cleanText(m[5]);

    if (!title || title.length < 6) continue;
    if (!isDisasterNews(title)) continue;

    // 人民网日期为北京时间，固定按 UTC+8 的中午换算，避免服务端时区影响
    const publishedAt = Date.UTC(year, month - 1, day, 4, 0, 0);
    if (!publishedAt || now - publishedAt > CHANNEL_MAX_AGE) continue;

    items.push({ title, url, source: SOURCE_PEOPLE, publishedAt });
  }
  return items;
}

/** 解析人民网 RSS（兜底，带 7 天时效过滤） */
function parsePeopleRss(xml, now) {
  const items = [];
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || [];

  for (const block of blocks) {
    const title = pickTag(block, 'title');
    const link = pickTag(block, 'link');
    const pubDate = pickTag(block, 'pubDate');

    if (!title || !link || !isDisasterNews(title)) continue;

    const publishedAt = Date.parse(pubDate) || 0;
    if (!publishedAt || now - publishedAt > RSS_MAX_AGE) continue;

    items.push({ title, url: link, source: SOURCE_PEOPLE, publishedAt });
  }
  return items;
}

/** 解析中国地震局新闻列表 */
function parseCeaPage(html, now) {
  const items = [];
  const liRe = /<li>([\s\S]*?)<\/li>/gi;
  let li;

  while ((li = liRe.exec(html))) {
    const block = li[1];
    const hrefMatch = block.match(/href="([^"]+)"/i);
    const titleMatch = block.match(/(?:^|\s)title="([^"]*)"/i); // 避免匹配到 istitle="true"
    const dateMatch = block.match(/<span>\s*(\d{4}-\d{2}-\d{2})\s*<\/span>/i);

    if (!hrefMatch || !titleMatch || !dateMatch) continue;

    const href = hrefMatch[1].trim();
    const title = cleanText(titleMatch[1]);

    // 只保留中国地震局站内链接，避免把转载稿误标为中国地震局
    if (!href.startsWith('/cea/') && !href.startsWith('https://www.cea.gov.cn/')) continue;
    if (!title || !isDisasterNews(title)) continue;

    const publishedAt = new Date(`${dateMatch[1]}T12:00:00+08:00`).getTime();
    if (!publishedAt || now - publishedAt > CHANNEL_MAX_AGE) continue;

    items.push({
      title,
      url: href.startsWith('http') ? href : `https://www.cea.gov.cn${href}`,
      source: SOURCE_CEA,
      publishedAt
    });
  }
  return items;
}

function dedupeAndSort(items) {
  const seen = new Set();
  const result = [];

  for (const item of items.sort((a, b) => b.publishedAt - a.publishedAt)) {
    const key = `${item.source}|${item.title.replace(/\s+/g, '')}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(item);
    if (result.length >= MAX_ITEMS) break;
  }
  return result;
}

async function collectNews() {
  const now = Date.now();
  const diagnostics = [];

  const peopleTasks = PEOPLE_CHANNELS.map((page) =>
    fetchText(page)
      .then((html) => {
        const parsed = parsePeopleChannel(html, now);
        diagnostics.push(`${page}: html=${html.length}, parsed=${parsed.length}`);
        return parsed;
      })
      .catch((e) => {
        diagnostics.push(`${page}: ERROR ${e.message}`);
        console.warn('[news] 人民网频道页失败:', page, e.message);
        return [];
      })
  );

  const ceaTasks = CEA_PAGES.map((page) =>
    fetchText(page)
      .then((html) => {
        const parsed = parseCeaPage(html, now);
        diagnostics.push(`${page}: html=${html.length}, parsed=${parsed.length}`);
        return parsed;
      })
      .catch((e) => {
        diagnostics.push(`${page}: ERROR ${e.message}`);
        console.warn('[news] 中国地震局页面失败:', page, e.message);
        return [];
      })
  );

  const groups = await Promise.all([...peopleTasks, ...ceaTasks]);
  let items = groups.flat();

  // 频道页全部失败时，用官方 RSS 兜底（RSS 已停更，只保留 7 天内条目）
  if (items.filter((i) => i.source === SOURCE_PEOPLE).length === 0) {
    const rssGroups = await Promise.all(
      PEOPLE_RSS.map((feed) =>
        fetchText(feed)
          .then((xml) => {
            const parsed = parsePeopleRss(xml, now);
            diagnostics.push(`RSS ${feed}: xml=${xml.length}, parsed=${parsed.length}`);
            return parsed;
          })
          .catch((e) => {
            diagnostics.push(`RSS ${feed}: ERROR ${e.message}`);
            return [];
          })
      )
    );
    items = items.concat(rssGroups.flat());
  }

  console.log('[news] diagnostics:', diagnostics.join(' | '));
  return { items: dedupeAndSort(items), diagnostics };
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const now = Date.now();
  if (cache.items && now - cache.at < CACHE_TTL) {
    res.setHeader('Cache-Control', 's-maxage=600, stale-while-revalidate=300');
    return res.status(200).json({ updatedAt: cache.at, cached: true, items: cache.items });
  }

  try {
    const { items, diagnostics } = await collectNews();
    const debug = req.query && req.query.debug === '1';

    // 抓取全部失败时保留旧缓存，避免面板忽然空白
    if (items.length === 0 && cache.items && cache.items.length > 0) {
      res.setHeader('Cache-Control', 's-maxage=120');
      return res.status(200).json({ updatedAt: cache.at, cached: true, stale: true, items: cache.items, ...(debug ? { diagnostics } : {}) });
    }

    // 空结果不写入缓存，避免一次抓取失败导致 10 分钟内都无新闻
    if (items.length > 0) {
      cache = { at: now, items };
      res.setHeader('Cache-Control', 's-maxage=600, stale-while-revalidate=300');
    } else {
      res.setHeader('Cache-Control', 'no-store');
    }
    return res.status(200).json({ updatedAt: now, cached: false, items, ...(debug ? { diagnostics } : {}) });
  } catch (error) {
    console.error('[news] 聚合失败:', error.message);
    res.setHeader('Cache-Control', 's-maxage=60');
    return res.status(200).json({
      updatedAt: now,
      cached: false,
      items: cache.items || [],
      error: error.message
    });
  }
};
