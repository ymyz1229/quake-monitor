
# 🌍 震讯通 - 地震实时监测平台

[![Live Demo](https://img.shields.io/badge/demo-online-brightgreen)](https://quake-monitor-peach.vercel.app/)
[![GitHub](https://img.shields.io/badge/github-ymyz1229-blue)](https://github.com/ymyz1229/quake-monitor)

一个专注于中国及邻区地震数据实时监测与可视化分析的专业级数据平台（当前地震目录来自中国地震台网中心）。

> **免责声明**：本站为网友自制项目，数据来源于公开网络，与地震局官方无关。制作：岩鸣杨子。

## ✨ 功能特性

- 🌐 **实时监测大屏** - 地震实时分布可视化，每60秒自动刷新
- 📊 **数据统计中心** - 多维度地震数据分析（震级分布、深度分层、时间趋势）
- 📍 **地震详情面板** - 单个地震事件的详细信息展示（含 CENC 最大烈度）
- 🗓️ **智能日期筛选** - 日期选择器仅开放当前地震目录中**确实有记录**的日期；点击选择框展开日历，再次点击同一选择框可收起
- 🎚️ **烈度范围筛选** - 按中国地震烈度 1–12 度筛选，直接使用速报「最大烈度」（震级/烈度筛选位于移动端抽屉，桌面侧栏已移除）
- 🧭 **活动断裂带图层** - 2D/3D 地图可叠加中国地震台网中心「断裂带」，按官方「活动时代」以不透明度分级（年代越远越透明），默认关闭
- 🌈 **烈度等值线图层** - 可叠加 CENC「预测烈度-等值线图」GeoJSON，按烈度分级填色
- 🧩 **图例随图层显隐** - 震级图例常驻；断裂带、烈度等值线图例仅在对应图层打开且数据已加载时显示
- 🧷 **底部署名** - 侧栏底部固定显示「制作：岩鸣杨子」及无边框弱化的免责声明（本站为网友自制项目，与地震局官方无关），中间内容区独立滚动
- 🗺️ **多维地图引擎** - 支持2D平面与3D立体地图无缝切换展示
- 📱 **全端响应式** - PC/平板/手机三端自适应

## 🎨 技术栈

- **前端框架**: 原生 HTML5 + CSS3 + JavaScript ES6+
- **可视化库**: Three.js (3D地球) + Mapbox GL JS (2D地图)
- **地震数据源**: 中国地震台网中心 (CENC) 正式测定结果，经 Wolfx API 转发
- **构造底图**: 中国地震台网中心在线地图「断裂带」图层 (CENC)
- **部署平台**: Vercel

## 🚀 在线演示

👉 [https://quake-monitor-peach.vercel.app/](https://quake-monitor-peach.vercel.app/)

## 📁 项目结构

```
├── index.html          # 入口页面
├── src/main.js         # 实际运行的主逻辑（日期/烈度筛选、地图图层）
├── src/                # 源代码（styles / components / utils）
├── api/                # Vercel Serverless 代理与配置
│   └── cenc.js         # CENC 烈度图层只读代理（浏览器直连会被 CORS 拦截）
├── data/               # 本地构造数据
│   ├── cn-active-faults.json        # CENC 官方活动断裂带（6116 条断裂）
│   └── intensity-20261214051319.json # 甘肃会宁 5.8 级地震烈度等值线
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

## 🗂️ 数据来源与口径

| 内容 | 数据来源 | 口径与说明 |
|------|----------|------------|
| 地震目录（时间、位置、震级、深度、经纬度） | 中国地震台网中心 (CENC) 正式测定结果，经 Wolfx 非官方聚合 API 转发：`https://api.wolfx.jp/cenc_eqlist.json`（接口文档：`https://wolfx.jp/apidoc_zh`）。直连失败时走本站 Vercel 代理 `/api/wolfx`；再失败则使用内置离线示例数据，界面会提示「使用离线数据」。 | 接口返回最近 50 条中国及邻区地震；`type=reviewed` 为正式测定，`automatic` 为自动测定。本项目的「过去24小时/7天/30天」均按浏览器**本地时区**的自然日计算。 |
| 最大烈度（烈度筛选、详情面板） | 同一 Wolfx/CENC 接口中的 `intensity` 字段，接口文档明确定义为「最大烈度」。 | 中国源为 1–12 的整数中国地震烈度值，属于速报结果，后续可能被修订。缺失或未测定的记录标记为「未测定」；自定义烈度区间时不会被估算值替代，也不会混入结果。 |
| 可选日期 | 由上述地震目录的实际发震时间推导，不是外部服务。 | 日期选择器只开放当前目录中**至少有一条记录**的本地自然日；其余日期置灰不可选。数据刷新后自动重算。 |
| 活动断裂带图层 | 中国地震台网中心（CENC）地震科技产品发布平台的[在线交互地图](https://www.cenc.ac.cn/earthquake-manage-publish-web/product-list/20261217201735/interactive-map)「通用图层 → 断裂带」。前端调用其公开接口 `https://www.cenc.ac.cn/prodlaunch-web-backend/open/data/static?code=active_fault`，返回 WGS84 / EPSG:4326 GeoJSON；本项目转为 `data/cn-active-faults.json`。 | 官方数据含 **6116 条断裂、7168 条线、131135 个坐标点**，字段包括断裂名称、活动时代、出露情况、断层性质/走向/倾向/倾角、错断地层、切割深度、断裂描述、参考文献等。本项目保留名称、活动时代和全部几何坐标，**未做抽稀、未做几何简化**，仅将 MultiLineString 拆成单线以便地图绘制。此前使用的 GMT-China 精简版只有 182 条，已弃用。 |
| 断裂带分级 | 依据官方 `活动时代` 字段：全新世（Qh/Qh1/Q）→ 不透明度 100%；晚更新世（Qp3*）→ 70%；早/中更新世（Qp*）→ 45%；前第四纪、褶皱或未注明 → 22%（年代越远越透明）。 | 这是**可视化分级**，不是官方给出的抗震危险等级。颜色保持原来的青绿色 `#00d9a5`，线宽一致，只用不透明度区分级别。 |
| 烈度等值线图层 | 中国地震台网中心在线地图产品中的「预测烈度-等值线图」：先取 `/open/data/{产品ID}/mapLayer`，再取 `/open/data/mapLayer/{图层ID}`，返回 GeoJSON MultiPolygon（`INT` 为烈度区间值、`F_AREA` 为面积）。浏览器直连会被 CORS 拦截，部署环境经本项目 `/api/cenc` 只读代理；本地预览内置了甘肃会宁 5.8 级地震（产品 `20261214051319`）的数据。 | 注意：新闻报道中的《甘肃会宁5.8级地震烈度图》是中国应急管理部/中国地震局/甘肃省地震局基于现场调查发布的正式成果；CENC 平台这里可直接读取的机器可读图层名称是「**预测烈度**-等值线图」，二者口径不同，本项目展示的是后者，不把它冒充现场调查烈度图。产品 ID 由发震时刻推导，若该事件没有此图层则自动不显示。 |
| 国界/省界/海岸线 | Natural Earth 1:110m（公共领域），见 `src/main.js` 中 `API_CONFIG.worldBorders` / `coastlines`。 | 仅作地图背景参考。 |
| 官方报道 | 中国新闻网 RSS，经 `/api/news` 代理，仅展示 24 小时内灾情报道。 | 媒体报道仅供参考，不能替代地震部门正式测定。 |

> ⚠️ 地震参数以中国地震台网中心正式测定为准；速报数据（含烈度）可能被修订。本平台不发布地震预警。

## 📄 许可证

MIT License
