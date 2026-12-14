/**
 * 前端运行时配置接口
 *
 * 将 Mapbox public token 从前端源码移到服务端环境变量，
 * 避免 token 硬编码在仓库中触发 Git push protection。
 *
 * 部署时在 Vercel 项目设置里添加环境变量：
 *   MAPBOX_PUBLIC_TOKEN = pk.xxxxx
 *
 * 本地静态服务器开发时，可创建 config.local.js（已加入 .gitignore）：
 *   window.MAPBOX_PUBLIC_TOKEN = 'pk.xxxxx';
 */

module.exports = function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'public, max-age=300');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  return res.status(200).json({
    mapboxToken: process.env.MAPBOX_PUBLIC_TOKEN || ''
  });
};
