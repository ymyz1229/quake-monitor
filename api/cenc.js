// Vercel Serverless：代理中国地震台网中心（CENC）公开数据接口
// 浏览器直连 cenc.ac.cn 会被 CORS 拦截，这里做一层只读转发。
// 仅允许本项目用到的路径，避免被当成开放代理。

const BASE = 'https://www.cenc.ac.cn/prodlaunch-web-backend/';

const ALLOWED = [
  /^open\/data\/\d+\/mapLayer$/,
  /^open\/data\/mapLayer\/\d+$/,
  /^open\/data\/static$/
];

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Max-Age', '86400');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const path = String(req.query.path || '').replace(/^\/+/, '');
  if (!ALLOWED.some(re => re.test(path))) {
    res.status(400).json({ error: 'Path not allowed' });
    return;
  }

  try {
    const url = new URL(BASE + path);
    // 仅透传 static 接口需要的 code 参数
    if (req.query.code) url.searchParams.set('code', String(req.query.code));

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    const upstream = await fetch(url.toString(), {
      signal: controller.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 (compatible; QuakeMonitor/1.0)' }
    });
    clearTimeout(timeout);

    if (!upstream.ok) {
      res.status(502).json({ error: `CENC HTTP ${upstream.status}` });
      return;
    }
    const text = await upstream.text();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.status(200).send(text);
  } catch (error) {
    res.status(502).json({ error: 'CENC proxy failed', details: error.message });
  }
};
