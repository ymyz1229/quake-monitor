
# 🌍 震讯通 - 地震实时监测平台

[![Live Demo](https://img.shields.io/badge/demo-online-brightgreen)](https://quake-monitor-peach.vercel.app/)
[![GitHub](https://img.shields.io/badge/github-ymyz1229-blue)](https://github.com/ymyz1229/quake-monitor)

一个专注于中国及全球地震数据实时监测与可视化分析的专业级数据平台。

## ✨ 功能特性

- 🌐 **实时监测大屏** - 全球地震实时分布可视化，每60秒自动刷新
- 📊 **数据统计中心** - 多维度地震数据分析（震级分布、深度分层、时间趋势）
- 📍 **地震详情面板** - 单个地震事件的详细信息展示
- 🗺️ **多维地图引擎** - 支持2D平面与3D立体地图无缝切换展示
- 📱 **全端响应式** - PC/平板/手机三端自适应

## 🎨 技术栈

- **前端框架**: 原生 HTML5 + CSS3 + JavaScript ES6+
- **可视化库**: Three.js (3D地球) + D3.js (数据可视化)
- **数据源**: USGS Earthquake API
- **部署平台**: Vercel

## 🚀 在线演示

👉 [https://quake-monitor-peach.vercel.app/](https://quake-monitor-peach.vercel.app/)

## 📁 项目结构

```
├── index.html          # 入口页面
├── src/                # 源代码
│   ├── styles/         # 样式文件
│   ├── components/     # 组件
│   └── utils/          # 工具函数
├── assets/             # 静态资源
└── vercel.json         # Vercel配置
```

## 🛠️ 本地运行

```bash
# 克隆仓库
git clone https://github.com/ymyz1229/quake-monitor.git

# 进入项目目录
cd quake-monitor

# 使用本地服务器运行（例如 Python）
python -m http.server 8080

# 或使用 Node.js
npx serve .
```

### Mapbox Token 配置

2D 地图使用 Mapbox GL JS，token 不写入仓库，通过运行时注入：

- **部署到 Vercel**：在项目设置 `Settings → Environment Variables` 中添加
  `MAPBOX_PUBLIC_TOKEN`（值为你的 Mapbox public token，即 `pk.` 开头的字符串），
  前端会从 `/api/config` 自动读取。
- **本地开发**：在项目根目录创建 `config.local.js`（已加入 `.gitignore`）：

  ```js
  window.MAPBOX_PUBLIC_TOKEN = 'pk.你的token';
  ```

未配置 token 时 3D 地球仍可正常使用，仅 2D 地图不可用。

## 📄 许可证

MIT License
