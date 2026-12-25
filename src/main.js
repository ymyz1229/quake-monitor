/**
 * 震讯通 - 主入口
 * 全球地震实时监测平台 - 3D地球版 (增强版)
 */

// 全局状态
const state = {
  earthquakes: [],
  filteredEarthquakes: [],
  domesticQuakes: [],
  overseasQuakes: [],
  currentTab: 'domestic',
  currentSort: 'time-desc',
  selectedId: null,
  globe: null,
  isLoading: false,
  refreshInterval: null,
  worldBorders: null,
  chinaBorders: null,
  isMobile: false,
  isDetailOpen: false,  // 标记详情弹窗是否打开
  newsOpen: false,      // 官方报道面板是否展开
  newsCount: 0,         // 官方报道条数
  selectedEq: null,     // 当前详情对应的地震数据（用于弹窗跟随定位）
  popupTrackerId: null, // 详情弹窗跟随定位的动画帧句柄
  autoRotateTimeout: null,  // 自动旋转恢复计时器
  mapMode: '3d',  // 当前地图模式: '3d' | '2d'
  map2d: null,    // Mapbox GL JS 2D地图实例
  viewPosition2d: { lat: 35, lng: 105, zoom: 4 },  // 2D地图的独立视角状态
  availableDates: new Set(),   // 当前地震目录中实际有数据的本地日期（YYYY-MM-DD）
  availableDateRange: null,    // { min, max } 有数据日期范围
  activePeriod: 'week',        // 当前快捷筛选周期，便于数据刷新后重新对齐
  faults: [],                  // 活动断裂带要素
  faultsVisible: false,        // 断层图层默认关闭
  faultGradeVisible: [true, true, true, true], // 各活动时代显隐：0 更早/不明、1 早/中更新世、2 晚更新世、3 全新世
  faultGroup3d: null,          // 3D 断层图层组
  intensityData: null,         // 当前加载的烈度等值线数据
  intensityVisible: false,     // 烈度图层默认不展示
  intensityGroup3d: null,      // 3D 烈度等值线图层组
  intensityLabels: [],         // 烈度等值线数值标注锚点（2D/3D 共用）
  datePickerTarget: null       // 当前打开的日期输入框
};

// 检测是否为移动端
function checkMobile() {
  return window.innerWidth <= 768 || /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
}

// API配置 - 尝试直接调用（CORS 允许的情况下）
// 如果直接调用失败，会使用备用方案
const API_CONFIG = {
  // 主方案：直接调用（需要目标服务器允许 CORS）
  wolfxDirect: 'https://api.wolfx.jp/cenc_eqlist.json',
  usgsDirect: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson',
  // 备用方案：Vercel 代理
  wolfx: '/api/wolfx',
  usgs: '/api/usgs',
  // 中国省级边界（本地标准数据，含台湾省、港澳及南海断续线，避免外部接口 404 与国界画法风险）
  chinaProvinces: './data/china-provinces.json',
  // 全球自然海岸线（本地 Natural Earth 1:110m 陆地拓扑，物理海岸线不含政治国界）
  coastlines: './data/land-110m.json'
};

// Mapbox 配置
const MAPBOX_CONFIG = {
  // 由 /api/config（Vercel 环境变量）或本地 config.local.js 注入，避免硬编码在仓库中
  accessToken: '',
  // Mapbox 自定义样式
  customStyle: 'mapbox://styles/ymyz1229/ckkosb2ly0byy17s1kuonk3gg',
  // Mapbox 卫星影像纹理（全球等距柱状投影）
  satelliteTexture: 'https://api.mapbox.com/v4/mapbox.satellite/{z}/{x}/{y}@2x.png?access_token={token}',
  // 使用 Static Images API 获取全球纹理（备用方案）
  staticTexture: 'https://api.mapbox.com/styles/v1/mapbox/satellite-v9/static/0,0,1.5,0,0/2048x1024?access_token={token}&attribution=false&logo=false'
};

/**
 * 初始化应用
 * 优化加载顺序：先显示地球，再加载数据
 */
async function init() {
  console.log('=== 应用初始化开始 ===');
  try {
    console.log('1. 设置默认日期...');
    setDefaultDates();

    console.log('2. 绑定事件...');
    bindEvents();
    updateLegendVisibility();

    console.log('3. 初始化3D地球...');
    await initGlobe();
    console.log('3D地球初始化完成');

    // 活动断裂带默认关闭：改为首次点击「断层」按钮时按需加载，避免首屏下载与建模阻塞主线程

    // 2D 地图改为首次切换到 2D 模式时再加载，缩短 3D 首屏时间
    console.log('3.5. 2D地图改为按需加载');

    // 地球显示后立即隐藏全屏loading
    showLoading(false);

    console.log('4. 加载边界与海岸线数据...');
    loadBorderData().catch(err => {
      console.warn('边界数据加载失败:', err);
    });
    loadCoastlines().catch(err => {
      console.warn('海岸线加载失败:', err);
    });

    console.log('5. 加载地震数据...');
    await loadEarthquakeData();
    console.log('地震数据加载完成');

    // 烈度等值线：需要先用地震目录判断哪些事件有对应产品
    loadIntensityData().catch(err => {
      console.warn('烈度图数据加载失败:', err);
    });

    console.log('6. 启动定时刷新...');
    startAutoRefresh();

    console.log('7. 加载官方报道...');
    loadNews();
    setInterval(loadNews, 10 * 60 * 1000);

    console.log('=== 应用初始化完成 ===');
  } catch (error) {
    console.error('应用初始化失败:', error);
    showError('应用初始化失败: ' + error.message);
    showLoading(false);
  }
}

/**
 * 设置默认日期（默认7天）
 */
function setDefaultDates() {
  const today = new Date();
  const weekAgo = new Date(today - 7 * 24 * 60 * 60 * 1000);
  setDateRange(formatDate(weekAgo), formatDate(today));
}

/**
 * 同步桌面端与移动端的日期输入框
 * 两端共用同一份筛选状态，避免抽屉里改了日期但桌面端没变
 */
function setDateRange(start, end) {
  ['start-date', 'mobile-start-date'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = start;
  });
  ['end-date', 'mobile-end-date'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = end;
  });
}

function formatDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * 按本地时区解析 <input type="date"> 的值
 * 直接用 new Date('YYYY-MM-DD') 会按 UTC 零点解析，国内会偏差 8 小时
 * @param {string} value - YYYY-MM-DD
 * @param {boolean} endOfDay - 是否取当天 23:59:59.999
 * @returns {number|null} 时间戳
 */
function parseDateInput(value, endOfDay = false) {
  if (!value) return null;
  const parts = value.split('-').map(Number);
  if (parts.length !== 3 || parts.some(n => !Number.isFinite(n))) return null;
  const [y, m, d] = parts;
  return endOfDay
    ? new Date(y, m - 1, d, 23, 59, 59, 999).getTime()
    : new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
}

/**
 * 判断经纬度是否有效
 * 注意：不能写成 !lat || !lng，否则纬度 0°（赤道）会被误判为无效
 */
function isValidCoordinate(lat, lng) {
  if (lat === null || lat === undefined || lat === '' || lng === null || lng === undefined || lng === '') {
    return false;
  }
  const la = Number(lat);
  const ln = Number(lng);
  return Number.isFinite(la) && Number.isFinite(ln) && Math.abs(la) <= 90 && Math.abs(ln) <= 180;
}

/**
 * 根据周期类型更新日期范围
 * @param {string} period - 周期类型：day | week | month
 */
function updateDateRangeByPeriod(period) {
  state.activePeriod = period;
  const today = new Date();

  // 根据周期计算开始日期
  let startDate;
  switch (period) {
    case 'day':
      startDate = new Date(today - 24 * 60 * 60 * 1000);
      break;
    case 'week':
      startDate = new Date(today - 7 * 24 * 60 * 60 * 1000);
      break;
    case 'month':
      startDate = new Date(today - 30 * 24 * 60 * 60 * 1000);
      break;
    default:
      startDate = new Date(today - 24 * 60 * 60 * 1000);
  }

  setDateRange(formatDate(startDate), formatDate(today));
  alignDateInputsToAvailableData();
  console.log(`[日期更新] ${period}: ${document.getElementById('start-date')?.value} ~ ${document.getElementById('end-date')?.value}`);
}

/* ============================================================
 * 可用日期：只开放当前地震目录中实际有数据的日期
 * 数据依据：Wolfx/CENC 目录中的发震时间，按浏览器本地时区归到自然日
 * ============================================================ */

function localDateKey(value) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return formatDate(d);
}

function refreshAvailableDates() {
  state.availableDates = new Set();
  state.earthquakes.forEach(eq => {
    const key = localDateKey(eq.time || eq.timeStr);
    if (key) state.availableDates.add(key);
  });
  const sorted = [...state.availableDates].sort();
  state.availableDateRange = sorted.length
    ? { min: sorted[0], max: sorted[sorted.length - 1] }
    : null;
  alignDateInputsToAvailableData();
  updateDateHints();
  if (state.datePickerTarget) renderDatePicker();
}

function alignDateInputsToAvailableData() {
  const sorted = [...state.availableDates].sort();
  if (!sorted.length) return;

  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  ['start-date', 'end-date', 'mobile-start-date', 'mobile-end-date'].forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      el.min = min;
      el.max = max;
    }
  });

  const startValue = document.getElementById('start-date')?.value || min;
  const endValue = document.getElementById('end-date')?.value || max;
  const snappedStart = state.availableDates.has(startValue)
    ? startValue
    : (sorted.find(d => d >= startValue) || max);
  const snappedEnd = state.availableDates.has(endValue)
    ? endValue
    : ([...sorted].reverse().find(d => d <= endValue) || min);

  setDateRange(snappedStart <= snappedEnd ? snappedStart : snappedEnd,
               snappedStart <= snappedEnd ? snappedEnd : snappedStart);
}

function updateDateHints() {
  const sorted = [...state.availableDates].sort();
  const text = sorted.length
    ? `当前地震目录有 ${sorted.length} 天数据（${sorted[0]} ~ ${sorted[sorted.length - 1]}）；灰色日期不可选。`
    : '暂无可用日期数据，请稍后刷新。';
  ['date-hint', 'mobile-date-hint'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  });
}

function openDatePicker(input) {
  state.datePickerTarget = input;
  renderDatePicker();
}

function closeDatePicker() {
  document.getElementById('date-picker-popup')?.remove();
  state.datePickerTarget = null;
}

function renderDatePicker(monthCursor) {
  const target = state.datePickerTarget;
  if (!target) return;

  let popup = document.getElementById('date-picker-popup');
  if (!popup) {
    popup = document.createElement('div');
    popup.id = 'date-picker-popup';
    popup.className = 'date-picker-popup';
    // 内部点击（尤其是切月后重绘）不应冒泡到 document 的「点击外部关闭」逻辑
    popup.addEventListener('click', e => e.stopPropagation());
    document.body.appendChild(popup);
  }

  const sorted = [...state.availableDates].sort();
  const anchor = monthCursor
    ? monthCursor
    : (target.value && state.availableDates.has(target.value)
        ? new Date(`${target.value}T00:00:00`)
        : (sorted.length ? new Date(`${sorted[sorted.length - 1]}T00:00:00`) : new Date()));
  const year = anchor.getFullYear();
  const month = anchor.getMonth();

  // 周一为一周起点
  const firstDay = new Date(year, month, 1);
  const offset = (firstDay.getDay() + 6) % 7;
  const gridStart = new Date(year, month, 1 - offset);

  let cells = '';
  for (let i = 0; i < 42; i++) {
    const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
    const key = formatDate(d);
    const hasData = state.availableDates.has(key);
    const selected = key === target.value;
    const muted = d.getMonth() === month ? '' : ' style="opacity:.55"';
    cells += `<button type="button" class="date-picker-day${hasData ? ' has-data' : ''}${selected ? ' selected' : ''}"` +
             ` data-date="${key}"${hasData ? '' : ' disabled'} aria-label="${key}${hasData ? ' 有数据' : ' 无数据'}"${muted}>${d.getDate()}</button>`;
  }

  popup.innerHTML = `
    <div class="date-picker-head">
      <button type="button" class="date-picker-nav" data-nav="prev" aria-label="上个月">‹</button>
      <div class="date-picker-title">${year} 年 ${month + 1} 月</div>
      <button type="button" class="date-picker-nav" data-nav="next" aria-label="下个月">›</button>
    </div>
    <div class="date-picker-grid">
      ${['一','二','三','四','五','六','日'].map(w => `<div class="date-picker-weekday">${w}</div>`).join('')}
      ${cells}
    </div>
    <div class="date-picker-foot">绿色 = 有地震记录，灰色 = 无数据不可选</div>
  `;

  popup.querySelector('[data-nav="prev"]').addEventListener('click', () => renderDatePicker(new Date(year, month - 1, 1)));
  popup.querySelector('[data-nav="next"]').addEventListener('click', () => renderDatePicker(new Date(year, month + 1, 1)));
  popup.querySelectorAll('.date-picker-day.has-data').forEach(btn => {
    btn.addEventListener('click', () => selectPickerDate(btn.dataset.date));
  });

  const rect = target.getBoundingClientRect();
  popup.style.top = `${Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - 340))}px`;
  popup.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - 300))}px`;
}

function selectPickerDate(key) {
  const target = state.datePickerTarget;
  if (!target || !state.availableDates.has(key)) return;

  let start = document.getElementById('start-date')?.value || key;
  let end = document.getElementById('end-date')?.value || key;
  if (target.id.includes('start')) {
    start = key;
    if (start > end) end = key;
  } else {
    end = key;
    if (end < start) start = key;
  }
  setDateRange(start, end);
  state.activePeriod = null; // 手动选日期后，刷新不再按快捷周期重置
  closeDatePicker();
}

/* ============================================================
 * 烈度筛选：直接使用 CENC 速报的「最大烈度」字段
 * 文献/接口说明见 README「数据来源」
 * ============================================================ */

function getIntensityRange() {
  const mobileMin = document.getElementById('mobile-intensity-min');
  const mobileMax = document.getElementById('mobile-intensity-max');
  const desktopMin = document.getElementById('intensity-min');
  const desktopMax = document.getElementById('intensity-max');

  let min = parseFloat(mobileMin?.value ?? desktopMin?.value ?? 1);
  let max = parseFloat(mobileMax?.value ?? desktopMax?.value ?? 12);
  if (!Number.isFinite(min)) min = 1;
  if (!Number.isFinite(max)) max = 12;
  if (min > max) [min, max] = [max, min];
  return { min, max };
}

function syncIntensityInputs(sourceId) {
  const pairs = [
    ['intensity-min', 'mobile-intensity-min'],
    ['intensity-max', 'mobile-intensity-max']
  ];
  pairs.forEach(([desktopId, mobileId]) => {
    const a = document.getElementById(desktopId);
    const b = document.getElementById(mobileId);
    if (!a || !b) return;
    if (sourceId === desktopId || (!sourceId && document.activeElement === a)) {
      b.value = a.value;
    } else if (sourceId === mobileId || (!sourceId && document.activeElement === b)) {
      a.value = b.value;
    }
  });
}

function passesIntensity(eq) {
  const { min, max } = getIntensityRange();
  const isFullRange = min <= 1 && max >= 12;
  // 未测定烈度的记录只在全范围时保留，避免用估算值冒充实测烈度
  if (eq.intensity === null || eq.intensity === undefined) return isFullRange;
  return eq.intensity >= min && eq.intensity <= max;
}

/* ============================================================
 * 活动断裂带图层
 * 数据源：中国地震台网中心 CENC 在线地图「断裂带」图层
 *   https://www.cenc.ac.cn/earthquake-manage-publish-web/product-list/20261217201735/interactive-map
 *   接口：/prodlaunch-web-backend/open/data/static?code=active_fault
 * ============================================================ */

async function loadFaultData() {
  const response = await fetch('./data/cn-active-faults.json');
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const json = await response.json();
  state.faults = Array.isArray(json.features) ? json.features : [];
  renderFaults3D();
  if (state.map2d) renderFaults2D();
  updateFaultToggleUI();
  console.log(`[断层] 已加载 ${state.faults.length} 条活动断层`);
}

let faultLoadPromise = null;
function ensureFaultData() {
  if (state.faults.length > 0) return Promise.resolve();
  if (faultLoadPromise) return faultLoadPromise;
  const btn = document.getElementById('map-fault-toggle');
  if (btn) btn.classList.add('loading');
  faultLoadPromise = loadFaultData()
    .catch(err => {
      console.warn('活动断裂带数据加载失败:', err);
      faultLoadPromise = null; // 失败后允许重试
    })
    .finally(() => {
      if (btn) btn.classList.remove('loading');
      updateFaultToggleUI();
    });
  return faultLoadPromise;
}

function setSpherePoint(v, lat, lng, radius) {
  const phi = (90 - lat) * Math.PI / 180;
  const theta = (lng + 180) * Math.PI / 180;
  return v.set(
    -(Math.sin(phi) * Math.cos(theta)) * radius,
    Math.cos(phi) * radius,
    Math.sin(phi) * Math.sin(theta) * radius
  );
}

function renderFaults3D() {
  const group = state.faultGroup3d;
  if (!group || !window.THREE) return;
  while (group.children.length) {
    const child = group.children.pop();
    child.geometry?.dispose();
    child.material?.dispose();
  }

  // 分级改用不透明度：年代越远越透明，线宽保持一致
  const OPACITY = [0.22, 0.45, 0.7, 1.0]; // 时代不明/更老 → 早中更新世 → 晚更新世 → 全新世
  const radius = 1.006;
  const counts = [0, 0, 0, 0];
  state.faults.forEach(f => {
    const c = f.c || [];
    const g = f.g || 0;
    for (let i = 0; i < c.length - 1; i++) {
      if (c[i][0] !== c[i + 1][0] || c[i][1] !== c[i + 1][1]) counts[g]++;
    }
  });

  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  counts.forEach((segments, grade) => {
    if (!segments) return;
    const positions = new Float32Array(segments * 6);
    let o = 0;
    const put = (v) => {
      positions[o++] = v.x;
      positions[o++] = v.y;
      positions[o++] = v.z;
    };
    state.faults.forEach(f => {
      if ((f.g || 0) !== grade) return;
      const c = f.c || [];
      for (let i = 0; i < c.length - 1; i++) {
        if (c[i][0] === c[i + 1][0] && c[i][1] === c[i + 1][1]) continue;
        setSpherePoint(a, c[i][1], c[i][0], radius);
        setSpherePoint(b, c[i + 1][1], c[i + 1][0], radius);
        put(a);
        put(b);
      }
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const material = new THREE.LineBasicMaterial({
      color: 0x00d9a5,
      transparent: true,
      opacity: OPACITY[grade],
      depthWrite: false
    });
    const lines = new THREE.LineSegments(geometry, material);
    lines.userData.grade = grade;
    group.add(lines);
  });
  updateFaultTypeVisibility();
}

function renderFaults2D() {
  const map = state.map2d;
  // state.map2d 仅在 'load' 之后赋值；不要用 isStyleLoaded()：
  // 任一 GeoJSON source 仍在加载时它都会返回 false，会导致后续图层被跳过
  if (!map) return;
  const data = {
    type: 'FeatureCollection',
    features: state.faults.map(f => ({
      type: 'Feature',
      properties: { name: f.n || '', grade: f.g || 0 },
      geometry: { type: 'LineString', coordinates: f.c }
    }))
  };

  if (map.getSource('cn-faults')) {
    map.getSource('cn-faults').setData(data);
  } else {
    map.addSource('cn-faults', { type: 'geojson', data });
  }
  if (!map.getLayer('cn-faults-line')) {
    map.addLayer({
      id: 'cn-faults-line',
      type: 'line',
      source: 'cn-faults',
      paint: {
        'line-color': '#00d9a5',
        'line-width': 1.2,
        'line-opacity': [
          'case',
          ['==', ['get', 'grade'], 3], 1.0,
          ['==', ['get', 'grade'], 2], 0.7,
          ['==', ['get', 'grade'], 1], 0.45,
          0.22
        ]
      }
    });
  }
  map.setLayoutProperty('cn-faults-line', 'visibility', state.faultsVisible ? 'visible' : 'none');
  updateFaultTypeVisibility();
}

function toggleFaultLayer() {
  state.faultsVisible = !state.faultsVisible;
  updateFaultTypeVisibility();
  updateFaultToggleUI();
}

// 按活动时代分级构造 Mapbox 过滤条件（用显式 == 比较，避免数组字面量解析歧义）
function buildFaultGradeFilter() {
  const conds = [];
  for (let g = 0; g < 4; g++) {
    if (state.faultGradeVisible[g]) conds.push(['==', ['get', 'grade'], g]);
  }
  return conds.length ? ['any', ...conds] : ['==', ['get', 'grade'], -1];
}

// 同步断层各活动时代类型的显隐（2D 图层过滤 + 3D 子组显隐 + 图例置灰态）
function updateFaultTypeVisibility() {
  if (state.faultGroup3d) {
    state.faultGroup3d.visible = state.faultsVisible;
    state.faultGroup3d.children.forEach(child => {
      const grade = child.userData?.grade ?? 0;
      child.visible = !!state.faultGradeVisible[grade];
    });
  }
  const map = state.map2d;
  if (map?.getLayer('cn-faults-line')) {
    map.setFilter('cn-faults-line', buildFaultGradeFilter());
    map.setLayoutProperty('cn-faults-line', 'visibility', state.faultsVisible ? 'visible' : 'none');
  }
  document.querySelectorAll('[data-fault-grade]').forEach(el => {
    const grade = Number(el.dataset.faultGrade);
    const on = !!state.faultGradeVisible[grade];
    el.classList.toggle('fault-grade-off', !on);
    el.setAttribute('aria-pressed', String(on));
  });
}

function toggleFaultGrade(grade) {
  if (grade < 0 || grade > 3 || !Number.isInteger(grade)) return;
  state.faultGradeVisible[grade] = !state.faultGradeVisible[grade];
  updateFaultTypeVisibility();
}

function updateFaultToggleUI() {
  const btn = document.getElementById('map-fault-toggle');
  if (!btn) return;
  btn.classList.toggle('active', state.faultsVisible);
  btn.setAttribute('aria-pressed', String(state.faultsVisible));
  btn.title = state.faultsVisible ? '隐藏活动断裂带（年代越远越透明）' : '显示活动断裂带（年代越远越透明）';
  updateLegendVisibility();
}

// 图层图例随图层显隐：断裂带 / 烈度等值线仅在对应图层开启且有数据时显示
function updateLegendVisibility() {
  const showFault = state.faultsVisible && state.faults.length > 0;
  const showIntensity = isIntensityLayerShown();
  document.querySelectorAll('[data-legend-layer="fault"]').forEach(el => {
    el.style.display = showFault ? 'flex' : 'none';
  });
  document.querySelectorAll('[data-legend-layer="intensity"]').forEach(el => {
    el.style.display = showIntensity ? 'flex' : 'none';
  });
}

// 数据说明弹窗：仅由左下角图标按钮手动打开/关闭，与断层、烈度图层开关无关
function openDataInfoModal() {
  const modal = document.getElementById('data-info-modal');
  const backdrop = document.getElementById('data-info-backdrop');
  const btn = document.getElementById('data-info-btn');
  if (!modal || !backdrop) return;
  modal.querySelectorAll('[data-info-section]').forEach(sec => {
    sec.hidden = false;
  });
  const official = modal.querySelector('[data-official-intensity-links]');
  if (official) official.hidden = state.intensityData?.eventId !== '20261214051319';
  modal.hidden = false;
  backdrop.hidden = false;
  if (btn) {
    btn.classList.add('active');
    btn.setAttribute('aria-expanded', 'true');
  }
}

function closeDataInfoModal() {
  const modal = document.getElementById('data-info-modal');
  const backdrop = document.getElementById('data-info-backdrop');
  const btn = document.getElementById('data-info-btn');
  if (!modal || !backdrop || modal.hidden) return;
  modal.hidden = true;
  backdrop.hidden = true;
  if (btn) {
    btn.classList.remove('active');
    btn.setAttribute('aria-expanded', 'false');
  }
}

/* ============================================================
 * 烈度等值线图层
 * 数据：CENC 在线「预测烈度-等值线图」图层 GeoJSON
 * 本地内置会宁 5.8 级地震；部署环境可经 /api/cenc 代理动态取其他事件
 * ============================================================ */

function productIdFromTime(value) {
  if (!value) return null;
  const m = String(value).match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (m) return `${m[1]}${m[2]}${m[3]}${m[4]}${m[5]}${m[6]}`;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`;
}

function intensityColor(intensity) {
  if (intensity < 5) return '#e8e8e8';
  if (intensity < 6) return '#ffff86';
  if (intensity < 7) return '#f8d489';
  if (intensity < 8) return '#f2a985';
  if (intensity < 9) return '#eb622d';
  return '#a4261b';
}

async function loadIntensityData() {
  // 内置数据：2026-12-14 甘肃会宁 5.8 级地震（新闻中那张烈度图对应事件）
  const hasBundled = state.earthquakes.some(eq => productIdFromTime(eq.time || eq.timeStr) === '20261214051319');
  if (hasBundled) {
    try {
      const response = await fetch('./data/intensity-20261214051319.json');
      if (response.ok) {
        state.intensityData = await response.json();
        renderIntensityLayers();
        updateIntensityToggleUI();
        console.log(`[烈度] 已加载 ${state.intensityData.place} 等值线`);
        return;
      }
    } catch (e) {
      console.warn('[烈度] 内置数据读取失败:', e.message);
    }
  }

  // 其他事件：部署环境通过 Vercel 函数代理 CENC 接口（浏览器直连会被 CORS 拦截）
  const target = state.earthquakes.find(eq => (eq.mag || 0) >= 5 && productIdFromTime(eq.time || eq.timeStr));
  if (target) await tryLoadIntensityForEvent(target);
}

async function tryLoadIntensityForEvent(eq) {
  const id = productIdFromTime(eq.time || eq.timeStr);
  if (!id) return;
  try {
    const layersRes = await fetch(`/api/cenc?path=${encodeURIComponent(`open/data/${id}/mapLayer`)}`);
    if (!layersRes.ok) return;
    const layersJson = await layersRes.json();
    const layer = (layersJson.data || []).find(l => l.code === 'predicted-intensity-contourline');
    if (!layer) return;

    const dataRes = await fetch(`/api/cenc?path=${encodeURIComponent(`open/data/mapLayer/${layer.id}`)}`);
    if (!dataRes.ok) return;
    const dataJson = await dataRes.json();
    const geojson = JSON.parse(dataJson.data['predicted-intensity-contourline']);
    state.intensityData = {
      eventId: id,
      time: eq.timeStr,
      place: eq.place,
      magnitude: eq.mag,
      layerId: layer.id,
      source: 'CENC 在线地图 - 预测烈度-等值线图',
      geojson
    };
    renderIntensityLayers();
    updateIntensityToggleUI();
  } catch (e) {
    console.warn('[烈度] 动态加载失败:', e.message);
  }
}

/* ---------- 烈度等值线数值标注（2D/3D 共用 HTML 覆盖层 + 引线避让） ---------- */

// 烈度数值显示阈值：等效缩放级别低于此值时隐藏全部数值标注（默认全景不显示）
// 2D 直接使用 map.getZoom()；3D 按相机到地表的距离换算为等效缩放级别
const INTENSITY_LABEL_MIN_ZOOM = 4.3;

function ringPerimeterDeg(ring) {
  let total = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const a = ring[i], b = ring[i + 1];
    const cosLat = Math.cos(((a[1] + b[1]) / 2) * Math.PI / 180);
    total += Math.hypot((b[0] - a[0]) * cosLat, b[1] - a[1]);
  }
  return total;
}

function pointAlongRing(ring, fraction) {
  const total = ringPerimeterDeg(ring);
  if (total <= 0) return ring[0] || null;
  let target = total * fraction;
  for (let i = 0; i < ring.length - 1; i++) {
    const a = ring[i], b = ring[i + 1];
    const cosLat = Math.cos(((a[1] + b[1]) / 2) * Math.PI / 180);
    const seg = Math.hypot((b[0] - a[0]) * cosLat, b[1] - a[1]);
    if (seg > 0 && target <= seg) {
      const t = target / seg;
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    }
    target -= seg;
  }
  return ring[ring.length - 1];
}

function formatIntensityLabel(intensity) {
  // 只展示 CENC 图层 INT 数值原样（如 4.5、7.5），地图上不加单位「度」
  return `${Number(intensity)}`;
}

function buildIntensityLabelAnchors(geojson) {
  const anchors = [];
  (geojson.features || []).forEach(f => {
    const intVal = Number(f.properties?.INT);
    if (!Number.isFinite(intVal)) return;
    const polys = f.geometry?.type === 'MultiPolygon' ? f.geometry.coordinates : [f.geometry?.coordinates];
    let bestRing = null;
    let bestLen = 0;
    polys?.forEach(poly => poly?.forEach(ring => {
      if (!Array.isArray(ring) || ring.length < 2) return;
      const len = ringPerimeterDeg(ring);
      if (len > bestLen) { bestLen = len; bestRing = ring; }
    }));
    if (!bestRing) return;
    // 沿最长的一条等值线按弧长取点；线越长候选点越多
    const fractions = bestLen >= 4 ? [0.2, 0.5, 0.8] : bestLen >= 1.5 ? [0.3, 0.7] : [0.5];
    const entries = fractions.map(fr => {
      const pt = pointAlongRing(bestRing, fr);
      return pt ? { lng: pt[0], lat: pt[1], intVal, ringLen: bestLen, ring: bestRing } : null;
    }).filter(Boolean);
    entries.forEach((e, i) => {
      e.mid = i === Math.floor(entries.length / 2);
      anchors.push(e);
    });
  });

  const levels = [...new Set(anchors.map(a => a.intVal))].sort((a, b) => b - a);
  const primaryByLevel = new Map();
  anchors.forEach(a => {
    if (!a.mid) return;
    const cur = primaryByLevel.get(a.intVal);
    if (!cur || a.ringLen > cur.ringLen) primaryByLevel.set(a.intVal, a);
  });

  // 每个烈度级别先选一个主标注（高烈度优先，碰撞时允许带引线外移），其余作为补充标注
  const primaries = [];
  levels.forEach((lv, idx) => {
    const pa = primaryByLevel.get(lv);
    if (!pa) return;
    pa.primary = true;
    pa.levelIndex = idx;
    primaries.push(pa);
  });
  const secondaries = anchors
    .filter(a => !a.primary)
    .sort((a, b) => b.intVal - a.intVal || b.ringLen - a.ringLen);

  return [...primaries, ...secondaries].map(lb => {
    const text = formatIntensityLabel(lb.intVal);
    const label = {
      lng: lb.lng,
      lat: lb.lat,
      intVal: lb.intVal,
      ringLen: lb.ringLen,
      primary: !!lb.primary,
      levelIndex: lb.levelIndex,
      text,
      wpx: text.length * 7 + 8,
      hpx: 15,
      color: intensityColor(lb.intVal)
    };
    // 主标注额外生成沿等值线的候选点：放大后可在不重叠的位置直接压在线上，无需引线
    if (lb.primary && lb.ring) {
      const N = 32;
      label.candidates = [];
      for (let k = 0; k < N; k++) {
        const off = Math.ceil(k / 2) * (k % 2 ? 1 : -1) / N;
        const pt = pointAlongRing(lb.ring, ((0.5 + off) % 1 + 1) % 1);
        if (pt) label.candidates.push({ lng: pt[0], lat: pt[1] });
      }
    }
    return label;
  });
}

function ensureIntensityLabelLayer(container, id) {
  let layer = document.getElementById(id);
  if (!layer || layer.parentElement !== container) {
    layer?.remove();
    layer = document.createElement('div');
    layer.id = id;
    layer.className = 'intensity-label-layer';
    layer.innerHTML = '<svg class="intensity-label-leaders" aria-hidden="true"></svg>';
    container.appendChild(layer);
  }
  return layer;
}

function renderIntensityLabelsInto(layer, key) {
  layer.querySelectorAll('.intensity-label').forEach(el => el.remove());
  const svg = layer.querySelector('.intensity-label-leaders');
  while (svg.firstChild) svg.removeChild(svg.firstChild);
  (state.intensityLabels || []).forEach(lb => {
    const el = document.createElement('div');
    el.className = 'intensity-label';
    el.textContent = lb.text;
    layer.appendChild(el);
    lb[key] = el;
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    svg.appendChild(line);
    lb[key + 'Line'] = line;
  });
}

/**
 * 屏幕空间标注布局：
 * 1. 不冲突时直接贴在等值线锚点上；
 * 2. 主标注（每个烈度级别一个）若与已有标注重叠，则沿簇外侧方向逐步外移并画引线；
 * 3. 补充标注重叠时直接隐藏，避免低缩放级别堆成一团。
 */
function layoutIntensityLabels(layer, key, project, cw, ch) {
  if (!layer) return;
  if (!isIntensityLayerShown()) {
    layer.style.display = 'none';
    return;
  }
  layer.style.display = '';
  const labels = state.intensityLabels || [];
  const projected = labels.map(lb => project(lb));
  let cx = 0, cy = 0, n = 0;
  projected.forEach(p => { if (p) { cx += p.x; cy += p.y; n++; } });
  if (n) { cx /= n; cy /= n; } else { cx = cw / 2; cy = ch / 2; }

  const placed = [];
  const GAP = 2;
  const overlaps = rect => placed.some(r =>
    rect.x1 < r.x2 + GAP && rect.x2 > r.x1 - GAP &&
    rect.y1 < r.y2 + GAP && rect.y2 > r.y1 - GAP
  );
  const inView = (x, y, w, h) =>
    x > w / 2 - 4 && x < cw - w / 2 + 4 && y > h / 2 - 4 && y < ch - h / 2 + 4;

  labels.forEach((lb, i) => {
    const el = lb[key], line = lb[key + 'Line'];
    if (!el || !line) return;
    const p = projected[i];
    let res = null;
    if (p && p.x > -60 && p.x < cw + 60 && p.y > -60 && p.y < ch + 60) {
      const halfW = lb.wpx / 2, halfH = lb.hpx / 2;
      const baseRect = { x1: p.x - halfW, y1: p.y - halfH, x2: p.x + halfW, y2: p.y + halfH };
      if (inView(p.x, p.y, lb.wpx, lb.hpx) && !overlaps(baseRect)) {
        res = { x: p.x, y: p.y, leader: false };
      } else if (lb.primary) {
        // 先沿本级别等值线寻找可直接压线的空位（放大后通常无需引线）
        if (lb.candidates?.length) {
          for (let ci = 0; ci < lb.candidates.length; ci++) {
            const c = lb.candidates[ci];
            const q = project(c);
            if (!q || !inView(q.x, q.y, lb.wpx, lb.hpx)) continue;
            const rect = { x1: q.x - halfW, y1: q.y - halfH, x2: q.x + halfW, y2: q.y + halfH };
            if (overlaps(rect)) continue;
            res = { x: q.x, y: q.y, leader: false };
            break;
          }
        }
        if (!res) {
          let ox = p.x - cx, oy = p.y - cy;
          let baseAngle;
          if (Math.hypot(ox, oy) > 0.5) {
            baseAngle = Math.atan2(oy, ox);
          } else {
            // 锚点几乎位于簇中心时，按级别分配上/右/下/左方向，避免挤在同一侧
            baseAngle = -Math.PI / 2 + (lb.levelIndex || 0) * (Math.PI * 2 / 4);
          }
          const angles = [0, 45, -45, 90, -90, 135, -135, 180].map(d => baseAngle + d * Math.PI / 180);
          const radii = [12, 20, 28, 36, 46, 58, 72, 88];
          outer:
          for (let ri = 0; ri < radii.length; ri++) {
            for (let ai = 0; ai < angles.length; ai++) {
              const r = radii[ri];
              const nx = p.x + Math.cos(angles[ai]) * r;
              const ny = p.y + Math.sin(angles[ai]) * r;
              if (!inView(nx, ny, lb.wpx, lb.hpx)) continue;
              const rect = { x1: nx - halfW, y1: ny - halfH, x2: nx + halfW, y2: ny + halfH };
              if (overlaps(rect)) continue;
              res = { x: nx, y: ny, leader: true };
              break outer;
            }
          }
        }
      }
    }
    if (!res) {
      el.style.display = 'none';
      line.style.display = 'none';
      return;
    }
    el.style.display = '';
    el.style.left = res.x.toFixed(1) + 'px';
    el.style.top = res.y.toFixed(1) + 'px';
    placed.push({
      x1: res.x - lb.wpx / 2, y1: res.y - lb.hpx / 2,
      x2: res.x + lb.wpx / 2, y2: res.y + lb.hpx / 2
    });
    if (res.leader) {
      // 引线从等值线锚点连到标签矩形上离锚点最近的点
      const tx = Math.min(Math.max(p.x, res.x - lb.wpx / 2), res.x + lb.wpx / 2);
      const ty = Math.min(Math.max(p.y, res.y - lb.hpx / 2), res.y + lb.hpx / 2);
      line.setAttribute('x1', p.x.toFixed(1));
      line.setAttribute('y1', p.y.toFixed(1));
      line.setAttribute('x2', tx.toFixed(1));
      line.setAttribute('y2', ty.toFixed(1));
      line.style.display = '';
    } else {
      line.style.display = 'none';
    }
  });
}

function renderIntensityLabels2D() {
  const map = state.map2d;
  if (!map) return;
  const layer = ensureIntensityLabelLayer(map.getContainer(), 'intensity-labels-2d');
  renderIntensityLabelsInto(layer, 'el2d');
  if (!map.__intensityLabelsBound) {
    map.__intensityLabelsBound = true;
    map.on('move', updateIntensityLabels2D);
    map.on('resize', updateIntensityLabels2D);
  }
  updateIntensityLabels2D();
}

function updateIntensityLabels2D() {
  const map = state.map2d;
  const layer = document.getElementById('intensity-labels-2d');
  if (!map || !layer) return;
  if (!isIntensityLayerShown() || map.getZoom() < INTENSITY_LABEL_MIN_ZOOM) {
    layer.style.display = 'none';
    return;
  }
  const cw = map.getContainer().clientWidth;
  const ch = map.getContainer().clientHeight;
  if (!cw || !ch) return;
  layoutIntensityLabels(layer, 'el2d', lb => {
    const p = map.project([lb.lng, lb.lat]);
    return { x: p.x, y: p.y };
  }, cw, ch);
}

function renderIntensityLabels3D() {
  const globe = state.globe;
  const container = document.getElementById('globe-container');
  if (!globe || !container) return;
  const layer = ensureIntensityLabelLayer(container, 'intensity-labels-3d');
  renderIntensityLabelsInto(layer, 'el3d');
  updateIntensityLabels3D();
}

function updateIntensityLabels3D() {
  const globe = state.globe;
  const layer = document.getElementById('intensity-labels-3d');
  if (!globe || !layer) return;
  if (state.mapMode === '2d' || !isIntensityLayerShown()) {
    layer.style.display = 'none';
    return;
  }
  const canvas = globe.renderer.domElement;
  const w = canvas.clientWidth || canvas.width;
  const h = canvas.clientHeight || canvas.height;
  if (!w || !h) return;
  const camera = globe.camera;
  camera.updateMatrixWorld();
  // 相机到地表的有向深度，换算成与 2D 可比的等效缩放级别
  const camPos = camera.position;
  const camDist = camPos.length();
  const surfaceDepth = Math.max(camDist - 1, 0.05);
  const pxPerDeg = (h / (2 * surfaceDepth * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2))) * (Math.PI / 180);
  const zoomEq = Math.log2((pxPerDeg * 360) / 512);
  if (zoomEq < INTENSITY_LABEL_MIN_ZOOM) {
    layer.style.display = 'none';
    return;
  }
  const camDir = camPos.clone().normalize();
  const world = new THREE.Vector3();
  const proj = new THREE.Vector3();
  const dir = new THREE.Vector3();
  layoutIntensityLabels(layer, 'el3d', lb => {
    setSpherePoint(world, lb.lat, lb.lng, 1.035);
    globe.earthGroup.localToWorld(world);
    // 仅地球正面可见的一侧显示标注
    if (dir.copy(world).normalize().dot(camDir) <= 1 / camDist + 0.005) return null;
    proj.copy(world).project(camera);
    if (proj.z > 1) return null;
    return { x: (proj.x * 0.5 + 0.5) * w, y: (-proj.y * 0.5 + 0.5) * h };
  }, w, h);
}

function renderIntensityLayers() {
  const data = state.intensityData;
  if (!data?.geojson) return;

  // 等值线数值标注锚点（2D/3D 共用）
  state.intensityLabels = buildIntensityLabelAnchors(data.geojson);

  // 3D：把多边形环投影成球面等值线（不填充），按烈度着色
  const group = state.intensityGroup3d;
  if (group && window.THREE) {
    while (group.children.length) {
      const child = group.children.pop();
      child.geometry?.dispose();
      child.material?.map?.dispose();
      child.material?.dispose();
    }
    let count = 0;
    data.geojson.features.forEach(f => {
      const polys = f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [f.geometry.coordinates];
      polys.forEach(poly => poly.forEach(ring => { count += Math.max(0, ring.length - 1); }));
    });
    if (count) {
      const positions = new Float32Array(count * 6);
      const colors = new Float32Array(count * 6);
      const p1 = new THREE.Vector3();
      const p2 = new THREE.Vector3();
      let o = 0;
      const put = (v, color) => {
        positions[o] = v.x; positions[o + 1] = v.y; positions[o + 2] = v.z;
        colors[o] = color.r; colors[o + 1] = color.g; colors[o + 2] = color.b;
        o += 3;
      };
      data.geojson.features.forEach(f => {
        const color = new THREE.Color(intensityColor(f.properties?.INT ?? 0));
        const polys = f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [f.geometry.coordinates];
        polys.forEach(poly => poly.forEach(ring => {
          for (let i = 0; i < ring.length - 1; i++) {
            setSpherePoint(p1, ring[i][1], ring[i][0], 1.01);
            setSpherePoint(p2, ring[i + 1][1], ring[i + 1][0], 1.01);
            put(p1, color); put(p2, color);
          }
        }));
      });
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      const material = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95 });
      group.add(new THREE.LineSegments(geometry, material));
    }
    group.visible = isIntensityLayerShown();
  }

  // 2D：按 INT 分级填充 + 描边
  // 注意：不能用 map.isStyleLoaded() 做门禁——renderFaults2D() 刚添加 cn-faults source 后
  // 该 source 尚未加载完成，isStyleLoaded() 会返回 false，从而把烈度图层整段跳过
  const map = state.map2d;
  if (map) {
    if (map.getSource('cenc-intensity')) map.getSource('cenc-intensity').setData(data.geojson);
    else map.addSource('cenc-intensity', { type: 'geojson', data: data.geojson });
    const colorExpr = [
      'case',
      ['<', ['get', 'INT'], 5], '#e8e8e8',
      ['<', ['get', 'INT'], 6], '#ffff86',
      ['<', ['get', 'INT'], 7], '#f8d489',
      ['<', ['get', 'INT'], 8], '#f2a985',
      ['<', ['get', 'INT'], 9], '#eb622d',
      '#a4261b'
    ];
    if (!map.getLayer('cenc-intensity-fill')) {
      map.addLayer({
        id: 'cenc-intensity-fill', type: 'fill', source: 'cenc-intensity',
        paint: { 'fill-color': colorExpr, 'fill-opacity': 0.24 }
      });
    }
    if (!map.getLayer('cenc-intensity-line')) {
      map.addLayer({
        id: 'cenc-intensity-line', type: 'line', source: 'cenc-intensity',
        paint: { 'line-color': colorExpr, 'line-width': 1.6, 'line-opacity': 0.9 }
      });
    }
    ['cenc-intensity-fill', 'cenc-intensity-line'].forEach(id => {
      map.setLayoutProperty(id, 'visibility', isIntensityLayerShown() ? 'visible' : 'none');
    });
    // 2D 烈度数值标注（HTML 覆盖层，随地图平移缩放更新）
    renderIntensityLabels2D();
  }

  // 3D 烈度数值标注（HTML 覆盖层，随相机每帧更新）
  if (state.globe) renderIntensityLabels3D();
}

// 查找当前烈度图层数据对应的地震点位（eventId 为发震时刻 14 位产品号）
function findIntensityEvent(list) {
  const d = state.intensityData;
  if (!d || !Array.isArray(list)) return null;
  return list.find(eq => d.eventId && productIdFromTime(eq.time || eq.timeStr) === String(d.eventId))
    || list.find(eq => d.time && d.place && (eq.timeStr || '') === d.time && eq.place === d.place)
    || null;
}

// 烈度与地震点位绑定：只有对应点位当前显示在地图上时，烈度图层才显示
function isIntensityLayerShown() {
  return !!(state.intensityVisible && state.intensityData && findIntensityEvent(state.filteredEarthquakes));
}

// 统一同步烈度等值线（2D/3D）、数值标注与图例显隐
function syncIntensityVisibility() {
  const visible = isIntensityLayerShown();
  if (state.intensityGroup3d) state.intensityGroup3d.visible = visible;
  const map = state.map2d;
  if (map?.getLayer('cenc-intensity-fill')) {
    ['cenc-intensity-fill', 'cenc-intensity-line'].forEach(id => {
      map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
    });
  }
  updateIntensityLabels2D();
  updateIntensityLabels3D();
  updateLegendVisibility();
}

let intensityToastTimer = null;
function showIntensityToast(title = '当前无烈度数据', sub = '当前所选时间范围内无点位拥有烈度信息') {
  const toast = document.getElementById('intensity-toast');
  if (!toast) return;
  const titleEl = toast.querySelector('.intensity-toast-title');
  const subEl = toast.querySelector('.intensity-toast-sub');
  if (titleEl) titleEl.textContent = title;
  if (subEl) subEl.textContent = sub;
  if (intensityToastTimer) clearTimeout(intensityToastTimer);
  toast.hidden = false;
  // 触发重排以重播淡入动画
  void toast.offsetWidth;
  toast.classList.add('show');
  intensityToastTimer = setTimeout(hideIntensityToast, 3500);
}

function hideIntensityToast() {
  const toast = document.getElementById('intensity-toast');
  if (intensityToastTimer) {
    clearTimeout(intensityToastTimer);
    intensityToastTimer = null;
  }
  if (toast) {
    toast.classList.remove('show');
    toast.hidden = true;
  }
}

function toggleIntensityLayer() {
  state.intensityVisible = !state.intensityVisible;
  // 关闭烈度开关时，若「当前无烈度数据」提示正在显示则同步收起
  if (!state.intensityVisible) hideIntensityToast();
  syncIntensityVisibility();
  updateIntensityToggleUI();
}

function updateIntensityToggleUI() {
  const btn = document.getElementById('map-intensity-toggle');
  if (!btn) return;
  const active = state.intensityVisible;
  btn.classList.toggle('active', active);
  btn.setAttribute('aria-pressed', String(active));
  if (!state.intensityVisible) {
    btn.title = '显示烈度等值线（CENC）';
  } else if (!isIntensityLayerShown()) {
    btn.title = '当前筛选/时间范围内无对应地震点位，烈度等值线暂不显示';
  } else {
    btn.title = '隐藏烈度等值线（CENC）';
  }
  updateLegendVisibility();
}

/**
 * 加载边界数据
 */
async function loadBorderData() {
  // 中国国界/省界改为本地标准数据预载（聚焦中国时立即可见；不加载外部 404 且国界画法不合规的第三方国界数据）
  await loadChinaProvinces().catch(err => console.warn('中国边界预载失败:', err));
}

/**
 * 加载全球海岸线并绘制到 3D 地球
 * 使用 Natural Earth 1:110m 陆地数据（TopoJSON），只画外环，避免把内陆湖当成海岸线
 */
async function loadCoastlines() {
  if (!window.topojson || !state.globe || state.globe.coastlinesGroup) return;

  try {
    const response = await fetch(API_CONFIG.coastlines);
    if (!response.ok) throw new Error('HTTP ' + response.status);

    const topology = await response.json();
    const land = window.topojson.feature(topology, topology.objects.land);
    if (!land) return;

    // world-atlas 的 land 是 GeometryCollection，feature() 返回 FeatureCollection
    const features = land.type === 'FeatureCollection' ? land.features : [land];

    // 合并所有海岸线为单个 LineSegments（一次 draw call），避免上百个独立 LineLoop 对象
    const positions = [];
    features.forEach((feature) => {
      const geometry = feature.geometry;
      if (!geometry) return;

      const polygons = geometry.type === 'MultiPolygon'
        ? geometry.coordinates
        : [geometry.coordinates];

      polygons.forEach((polygon) => {
        if (!polygon || !polygon[0] || polygon[0].length < 2) return;
        const ring = polygon[0];
        let prev = latLngToVector3(ring[0][1], ring[0][0], 1.004);
        for (let i = 1; i < ring.length; i++) {
          const curr = latLngToVector3(ring[i][1], ring[i][0], 1.004);
          positions.push(prev.x, prev.y, prev.z, curr.x, curr.y, curr.z);
          prev = curr;
        }
      });
    });

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const material = new THREE.LineBasicMaterial({
      color: 0x6fe3ff,
      transparent: true,
      opacity: 0.55
    });
    const coastGroup = new THREE.Group();
    coastGroup.add(new THREE.LineSegments(geometry, material));

    state.globe.coastlinesGroup = coastGroup;
    state.globe.earthGroup.add(coastGroup);
    console.log('✓ 全球海岸线本地加载完成（合并为 1 个绘制批次）');
  } catch (e) {
    console.warn('海岸线数据加载失败:', e);
  }
}

/**
 * 渲染世界边界
 */
function renderWorldBorders() {
  if (!state.worldBorders || !state.globe) return;
  
  const lines = [];
  
  state.worldBorders.features.forEach(feature => {
    if (feature.geometry.type === 'Polygon') {
      feature.geometry.coordinates.forEach(ring => {
        const points = ring.map(coord => latLngToVector3(coord[1], coord[0], 1.002));
        lines.push(points);
      });
    } else if (feature.geometry.type === 'MultiPolygon') {
      feature.geometry.coordinates.forEach(polygon => {
        polygon.forEach(ring => {
          const points = ring.map(coord => latLngToVector3(coord[1], coord[0], 1.002));
          lines.push(points);
        });
      });
    }
  });
  
  lines.forEach(points => {
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    const material = new THREE.LineBasicMaterial({
      color: 0x4dabf7,
      transparent: true,
      opacity: 0.4
    });
    const line = new THREE.Line(geometry, material);
    state.globe.bordersGroup.add(line);
  });
}

/**
 * 经纬度转3D坐标
 */
function latLngToVector3(lat, lng, radius) {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lng + 180) * (Math.PI / 180);
  
  const x = -(Math.sin(phi) * Math.cos(theta)) * radius;
  const z = Math.sin(phi) * Math.sin(theta) * radius;
  const y = Math.cos(phi) * radius;
  
  return new THREE.Vector3(x, y, z);
}

/**
 * 初始化3D地球 (增强版)
 */
async function initGlobe() {
  const container = document.getElementById('globe-container');
  if (!container) return;
  
  // 检查 THREE 是否可用
  if (!window.THREE) {
    console.error('THREE.js 未加载');
    container.innerHTML = '<div style="display:flex;justify-content:center;align-items:center;height:100%;color:#ff6b6b;">3D引擎加载失败，请刷新页面重试</div>';
    return;
  }
  
  // 检查 OrbitControls 是否可用
  if (!window.THREE.OrbitControls) {
    console.warn('OrbitControls 未加载，尝试从全局对象获取...');
    // 有些 CDN 会将 OrbitControls 挂载到 window 对象
    if (window.OrbitControls) {
      window.THREE.OrbitControls = window.OrbitControls;
    }
  }
  
  const width = container.clientWidth;
  const height = container.clientHeight;
  
  // 场景
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050510);
  
  // 相机
  const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 1000);
  // 首屏默认展示中国区域，保持静止；5秒无操作后再开始缓慢旋转
  camera.position.copy(latLngToVector3(35, 105, 2.5));
  camera.lookAt(0, 0, 0);
  
  // 渲染器
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setSize(width, height);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  container.appendChild(renderer.domElement);
  
  // 控制器 - 兼容不同加载方式
  let controls;
  try {
    if (THREE.OrbitControls) {
      controls = new THREE.OrbitControls(camera, renderer.domElement);
    } else if (window.OrbitControls) {
      controls = new window.OrbitControls(camera, renderer.domElement);
    } else {
      throw new Error('OrbitControls not available');
    }
  } catch (e) {
    console.error('OrbitControls 初始化失败:', e);
    // 创建简化的控制器
    controls = {
      enableDamping: false,
      dampingFactor: 0.05,
      minDistance: 1.3,
      maxDistance: 5,
      enablePan: false,
      autoRotate: false,
      autoRotateSpeed: 0.5,
      update: () => {},
      addEventListener: () => {}
    };
  }
  controls.enableDamping = true;
  controls.dampingFactor = 0.05;
  controls.minDistance = 1.3;
  controls.maxDistance = 5;
  controls.enablePan = false;
  // 首屏保持静止，默认展示中国区域；5秒无操作后才开始缓慢旋转
  controls.autoRotate = false;
  controls.autoRotateSpeed = 0.5;

  // 自动旋转控制：任何操作都会停止旋转，并重新计时 5 秒后恢复
  // （详情弹窗打开时不恢复）
  controls.addEventListener('start', () => {
    // 开始操作时停止自动旋转
    controls.autoRotate = false;
    // 清除之前的计时器
    if (state.autoRotateTimeout) {
      clearTimeout(state.autoRotateTimeout);
      state.autoRotateTimeout = null;
    }
  });

  controls.addEventListener('end', () => {
    // 操作结束后，5秒无操作则恢复自动旋转
    scheduleAutoRotate(5000);
  });

  // 首屏定时器：地球初始化后，5秒无操作则开始旋转
  scheduleAutoRotate(5000);

  // 地球组
  const earthGroup = new THREE.Group();
  scene.add(earthGroup);
  
  // 创建增强版地球
  const earthGeometry = new THREE.SphereGeometry(1, 96, 64);
  
  // 加载卫星影像纹理
  const textureLoader = new THREE.TextureLoader();
  
  // 地形凹凸纹理源在 applyEarthTextures 中使用（异步加载）
  
  // 先用纯色材质立即渲染，纹理加载完成后异步替换（避免首屏被纹理请求阻塞）
  const earthMaterial = new THREE.MeshPhongMaterial({
    color: 0x1c3358,
    emissive: 0x0a1a3e,
    emissiveIntensity: 0.35,
    shininess: 15,
    specular: new THREE.Color(0x222222)
  });

  const earth = new THREE.Mesh(earthGeometry, earthMaterial);
  earthGroup.add(earth);

  // 异步加载卫星影像 + 凹凸图 + 夜景，不阻塞初始化
  applyEarthTextures(earthMaterial, earthGroup, textureLoader);
  
  // 增强版大气层光晕
  const atmosphereGeometry = new THREE.SphereGeometry(1.15, 64, 64);
  const atmosphereMaterial = new THREE.ShaderMaterial({
    vertexShader: `
      varying vec3 vNormal;
      void main() {
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vNormal;
      void main() {
        float intensity = pow(0.6 - dot(vNormal, vec3(0, 0, 1.0)), 2.0);
        gl_FragColor = vec4(0.3, 0.6, 1.0, 1.0) * intensity * 0.8;
      }
    `,
    blending: THREE.AdditiveBlending,
    side: THREE.BackSide,
    transparent: true
  });
  const atmosphere = new THREE.Mesh(atmosphereGeometry, atmosphereMaterial);
  earthGroup.add(atmosphere);
  
  // 国界线组
  const bordersGroup = new THREE.Group();
  earthGroup.add(bordersGroup);
  
  // 中国边界组
  const chinaBordersGroup = new THREE.Group();
  chinaBordersGroup.visible = false;
  earthGroup.add(chinaBordersGroup);

  // 活动断裂带组
  const faultGroup3d = new THREE.Group();
  faultGroup3d.visible = state.faultsVisible;
  earthGroup.add(faultGroup3d);
  state.faultGroup3d = faultGroup3d;

  // 烈度等值线组
  const intensityGroup3d = new THREE.Group();
  intensityGroup3d.visible = isIntensityLayerShown();
  earthGroup.add(intensityGroup3d);
  state.intensityGroup3d = intensityGroup3d;

  // 地震标记组
  const markersGroup = new THREE.Group();
  earthGroup.add(markersGroup);
  
  // 涟漪动画组
  const ripplesGroup = new THREE.Group();
  earthGroup.add(ripplesGroup);
  
  // 星星背景
  createStarField(scene);
  
  // 光照系统 - 更明亮
  const ambientLight = new THREE.AmbientLight(0x404040, 1.2);
  scene.add(ambientLight);
  
  const sunLight = new THREE.DirectionalLight(0xffffff, 1.5);
  sunLight.position.set(5, 3, 5);
  scene.add(sunLight);
  
  const fillLight = new THREE.DirectionalLight(0x4dabf7, 0.5);
  fillLight.position.set(-5, 0, -5);
  scene.add(fillLight);
  
  const rimLight = new THREE.PointLight(0x00d9a5, 0.3);
  rimLight.position.set(-5, 5, -5);
  scene.add(rimLight);
  
  // 保存引用
  state.globe = {
    scene,
    camera,
    renderer,
    controls,
    earthGroup,
    earth,
    bordersGroup,
    chinaBordersGroup,
    faultGroup3d,
    intensityGroup3d,
    markersGroup,
    ripplesGroup,
    markers: [],
    ripples: []
  };
  
  // 动画循环
  function animate() {
    requestAnimationFrame(animate);

    // 更新涟漪动画
    updateRippleAnimations();

    // 检查中国聚焦状态
    checkChinaFocus();

    // 更新标记大小，保持固定的屏幕像素大小（20px）
    updateMarkerSizes(camera, container);

    controls.update();

    // 更新烈度等值线数值标注（定位、避让、引线；每帧随相机重算）
    updateIntensityLabels3D();

    renderer.render(scene, camera);
  }
  animate();
  
  // 鼠标交互
  setupGlobeInteractions(container, camera, earth, controls);
  
  // 响应式
  window.addEventListener('resize', () => {
    const width = container.clientWidth;
    const height = container.clientHeight;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
  });
}

/**
 * 初始化2D地图
 */
/**
 * 按需加载 Mapbox GL JS（首次切换到 2D 时调用）
 */
function loadMapboxScript() {
  if (window.mapboxgl) return Promise.resolve();
  if (window.__mapboxPromise) return window.__mapboxPromise;

  // CSS 也改为按需加载，避免首屏多一个外部阻塞样式表
  if (!document.getElementById('mapbox-css')) {
    const link = document.createElement('link');
    link.id = 'mapbox-css';
    link.rel = 'stylesheet';
    link.href = 'https://api.mapbox.com/mapbox-gl-js/v3.0.1/mapbox-gl.css';
    document.head.appendChild(link);
  }

  window.__mapboxPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://api.mapbox.com/mapbox-gl-js/v3.0.1/mapbox-gl.js';
    script.onload = resolve;
    script.onerror = () => reject(new Error('Mapbox GL JS 加载失败'));
    document.head.appendChild(script);
  });

  return window.__mapboxPromise;
}

/**
 * 加载运行时配置（Mapbox public token）
 * 生产环境：从 /api/config 读取 Vercel 环境变量 MAPBOX_PUBLIC_TOKEN
 * 本地开发：可在项目根目录放 config.local.js（已加入 .gitignore）设置 window.MAPBOX_PUBLIC_TOKEN
 */
async function loadRuntimeConfig() {
  if (MAPBOX_CONFIG.accessToken) return true;

  // 本地静态服务器开发时，尝试加载可选的 config.local.js
  if (!window.MAPBOX_PUBLIC_TOKEN && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) {
    await new Promise((resolve) => {
      const script = document.createElement('script');
      script.src = '/config.local.js';
      script.onload = resolve;
      script.onerror = resolve;
      document.head.appendChild(script);
    });
  }
  if (window.MAPBOX_PUBLIC_TOKEN) {
    MAPBOX_CONFIG.accessToken = window.MAPBOX_PUBLIC_TOKEN;
    return true;
  }

  // 线上从环境变量接口读取
  try {
    const response = await fetch('/api/config');
    if (response.ok) {
      const config = await response.json();
      if (config && config.mapboxToken) {
        MAPBOX_CONFIG.accessToken = config.mapboxToken;
        return true;
      }
    }
  } catch (error) {
    console.warn('[配置] /api/config 不可用:', error.message);
  }
  return false;
}

async function initMap2D() {
  const container = document.getElementById('map-2d-container');
  if (!container) return;

  // 检查 Mapbox GL JS 是否可用
  if (!window.mapboxgl) {
    console.error('Mapbox GL JS 未加载');
    container.innerHTML = '<div style="display:flex;justify-content:center;align-items:center;height:100%;color:#ff6b6b;">2D地图引擎加载失败，请刷新页面重试</div>';
    return;
  }

  // 获取 Mapbox token（来自环境变量，不写入仓库）
  const configReady = await loadRuntimeConfig();
  if (!configReady || !MAPBOX_CONFIG.accessToken) {
    console.error('Mapbox token 未配置，请设置环境变量 MAPBOX_PUBLIC_TOKEN');
    container.innerHTML = '<div style="display:flex;justify-content:center;align-items:center;height:100%;color:#ff6b6b;padding:20px;text-align:center;">2D地图配置缺失：请部署时设置 MAPBOX_PUBLIC_TOKEN</div>';
    return;
  }

  // 设置 Mapbox Access Token
  mapboxgl.accessToken = MAPBOX_CONFIG.accessToken;

  // 清掉加载提示占位
  container.innerHTML = '';

  // 创建 Mapbox 地图实例
  const map = new mapboxgl.Map({
    container: container,
    style: MAPBOX_CONFIG.customStyle,
    center: [105, 35],
    zoom: 3.5,
    minZoom: 1.5,
    maxZoom: 18,
    attributionControl: false,  // 使用自定义属性控件
    pitchWithRotate: false,
    dragRotate: false
  });

  // 等待地图加载完成
  await new Promise((resolve) => {
    map.on('load', resolve);
  });

  // 初始化标记数组
  map.markers = [];

  // 监听地图移动事件，保存当前视角状态
  map.on('moveend', () => {
    if (state.mapMode === '2d') {
      const center = map.getCenter();
      state.viewPosition2d = {
        lat: center.lat,
        lng: center.lng,
        zoom: map.getZoom()
      };
    }
  });

  // 监听鼠标移动，更新经纬度显示
  map.on('mousemove', (e) => {
    const lat = e.lngLat.lat.toFixed(2);
    const lng = e.lngLat.lng.toFixed(2);
    const coordsEl = document.getElementById('mouse-coords');
    if (coordsEl && state.mapMode === '2d') {
      coordsEl.textContent = `${lat}°, ${lng}°`;
    }
  });

  state.map2d = map;

  // 首次加载 2D 地图后叠加活动断层与烈度等值线图层
  renderFaults2D();
  renderIntensityLayers();

  // 设置默认地图模式按钮状态
  updateMapModeButtons();
}

/**
 * 创建星空背景
 */
function createStarField(scene) {
  const starGeometry = new THREE.BufferGeometry();
  const starCount = 3000;
  const positions = new Float32Array(starCount * 3);
  const colors = new Float32Array(starCount * 3);
  
  for (let i = 0; i < starCount * 3; i += 3) {
    const r = 50 + Math.random() * 50;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    
    positions[i] = r * Math.sin(phi) * Math.cos(theta);
    positions[i + 1] = r * Math.sin(phi) * Math.sin(theta);
    positions[i + 2] = r * Math.cos(phi);
    
    // 星星颜色变化
    const colorType = Math.random();
    if (colorType < 0.7) {
      colors[i] = 1; colors[i + 1] = 1; colors[i + 2] = 1;
    } else if (colorType < 0.9) {
      colors[i] = 0.8; colors[i + 1] = 0.9; colors[i + 2] = 1;
    } else {
      colors[i] = 1; colors[i + 1] = 0.9; colors[i + 2] = 0.7;
    }
  }
  
  starGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  starGeometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  
  const starMaterial = new THREE.PointsMaterial({
    size: 0.15,
    vertexColors: true,
    transparent: true,
    opacity: 0.8,
    sizeAttenuation: true
  });
  
  const stars = new THREE.Points(starGeometry, starMaterial);
  scene.add(stars);
}

/**
 * 加载卫星影像纹理（支持多源备用）
 * 使用 Canvas 拼接瓦片创建完整的地球纹理
 */
async function loadSatelliteTexture(loader) {
  // 尝试加载 NASA GIBS Blue Marble（等距柱状投影，最适合球体）
  const nasaUrl = 'https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&LAYERS=BlueMarble_NextGeneration&VERSION=1.3.0&FORMAT=image/jpeg&TRANSPARENT=false&WIDTH=2048&HEIGHT=1024&CRS=EPSG:4326&BBOX=-90,-180,90,180';
  
  try {
    return await Promise.race([
      new Promise((resolve, reject) => {
        loader.load(
          nasaUrl,
          (texture) => {
            // 兼容 Three.js r128 (使用 encoding 而非 colorSpace)
            if (THREE.sRGBEncoding !== undefined) {
              texture.encoding = THREE.sRGBEncoding;
            }
            console.log('✓ NASA Blue Marble 卫星影像加载成功');
            resolve(texture);
          },
          undefined,
          (error) => reject(error)
        );
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('纹理加载超时')), 15000))
    ]);
  } catch (e) {
    console.warn('NASA 纹理加载失败，尝试备用源...');
  }
  
  // 备用：创建基于 Canvas 的卫星影像纹理
  return await createCanvasSatelliteTexture();
}

/**
 * 使用 Canvas 创建卫星风格纹理（备用方案）
 */
async function createCanvasSatelliteTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  
  // 创建深海背景渐变
  const oceanGradient = ctx.createLinearGradient(0, 0, 0, canvas.height);
  oceanGradient.addColorStop(0, '#0a1628');   // 北极
  oceanGradient.addColorStop(0.5, '#0d1f35'); // 赤道
  oceanGradient.addColorStop(1, '#0a1628');   // 南极
  ctx.fillStyle = oceanGradient;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  
  // 绘制简化的大陆轮廓（基于粗略坐标）
  ctx.fillStyle = '#1a2f1a'; // 陆地基色
  
  // 简化的大陆多边形
  const continents = [
    // 亚洲
    { x: 0.55, y: 0.35, w: 0.25, h: 0.25 },
    // 欧洲
    { x: 0.48, y: 0.28, w: 0.08, h: 0.12 },
    // 非洲
    { x: 0.47, y: 0.40, w: 0.10, h: 0.25 },
    // 北美
    { x: 0.15, y: 0.25, w: 0.18, h: 0.25 },
    // 南美
    { x: 0.25, y: 0.52, w: 0.08, h: 0.25 },
    // 澳洲
    { x: 0.78, y: 0.65, w: 0.08, h: 0.10 },
    // 南极
    { x: 0, y: 0.88, w: 1, h: 0.12 }
  ];
  
  continents.forEach(c => {
    // 添加随机变化使大陆边缘不规则
    ctx.beginPath();
    const x = c.x * canvas.width;
    const y = c.y * canvas.height;
    const w = c.w * canvas.width;
    const h = c.h * canvas.height;
    
    // 绘制带噪点的大陆
    for (let i = 0; i < 50; i++) {
      const px = x + Math.random() * w;
      const py = y + Math.random() * h;
      const pw = Math.random() * w * 0.4;
      const ph = Math.random() * h * 0.4;
      ctx.fillStyle = `hsl(${100 + Math.random() * 40}, ${30 + Math.random() * 20}%, ${15 + Math.random() * 15}%)`;
      ctx.fillRect(px, py, pw, ph);
    }
  });
  
  // 添加云层效果
  ctx.globalAlpha = 0.1;
  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < 200; i++) {
    const x = Math.random() * canvas.width;
    const y = Math.random() * canvas.height;
    const r = Math.random() * 30 + 10;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  
  const texture = new THREE.CanvasTexture(canvas);
  // 兼容 Three.js r128
  if (THREE.sRGBEncoding !== undefined) {
    texture.encoding = THREE.sRGBEncoding;
  }
  console.log('✓ Canvas 卫星风格纹理创建成功');
  return texture;
}

/**
 * 异步为地球应用卫星影像、凹凸图和夜景层
 * 任何一张纹理失败或超时都不影响地球正常显示
 */
function applyEarthTextures(material, group, loader) {
  // 三张压缩 WebP 纹理本地同源部署（合计约 300KB），并行请求互不阻塞；
  // 保留远端地址作为极端情况下的快速兜底（超时缩短到 5s，避免长时间白等）
  const texturePromise = (localUrl, remoteUrls = []) => {
    return loadTexture(loader, [localUrl, ...remoteUrls], 5000);
  };

  // 1. 卫星主纹理（立即发起）
  texturePromise('./assets/textures/earth-blue-marble.webp', [
    'https://cdn.jsdelivr.net/gh/vasturiano/three-globe/example/img/earth-blue-marble.jpg',
    'https://unpkg.com/three-globe/example/img/earth-blue-marble.jpg'
  ]).then((texture) => {
    if (!texture || !material) return;
    material.map = texture;
    material.color.set(0xffffff);
    material.emissive.set(0x1a1a2e);
    material.emissiveIntensity = 0.1;
    material.needsUpdate = true;
  }).catch((e) => console.warn('卫星影像纹理加载失败，保留纯色地球:', e?.message));

  // 2. 凹凸纹理（与主纹理同时并行发起，不等待主纹理完成）
  texturePromise('./assets/textures/earth-topology.webp', [
    'https://cdn.jsdelivr.net/gh/vasturiano/three-globe/master/example/img/earth-topology.png'
  ]).then((bumpMap) => {
    if (!bumpMap || !material) return;
    material.bumpMap = bumpMap;
    material.bumpScale = 0.02;
    material.needsUpdate = true;
  }).catch(() => {});

  // 3. 夜景纹理（与主纹理同时并行发起）
  texturePromise('./assets/textures/earth-night.webp', [
    'https://cdn.jsdelivr.net/gh/vasturiano/three-globe/master/example/img/earth-night.jpg'
  ]).then((nightTexture) => {
    if (!nightTexture) return;
    const nightLayer = new THREE.Mesh(
      new THREE.SphereGeometry(1.001, 64, 64),
      new THREE.MeshBasicMaterial({
        map: nightTexture,
        transparent: true,
        opacity: 0.6,
        blending: THREE.AdditiveBlending
      })
    );
    group.add(nightLayer);
  }).catch(() => {});
}

/**
 * 加载纹理（带备用源 + 单个源超时）
 */
function loadTexture(loader, urls, timeoutMs = 12000) {
  return new Promise((resolve, reject) => {
    let index = 0;
    
    function tryLoad() {
      if (index >= urls.length) {
        reject(new Error('所有纹理源都失败'));
        return;
      }

      let settled = false;
      const finish = (fn, arg) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        fn(arg);
      };
      const timer = setTimeout(() => {
        console.warn(`纹理源 ${index + 1} 超时，尝试下一个...`);
        if (settled) return;
        settled = true;
        index++;
        tryLoad();
      }, timeoutMs);

      loader.load(
        urls[index],
        (texture) => {
          if (settled) return;
          // 兼容 Three.js r128
          if (THREE.sRGBEncoding !== undefined) {
            texture.encoding = THREE.sRGBEncoding;
          }
          finish(resolve, texture);
        },
        undefined,
        () => {
          console.warn(`纹理源 ${index + 1} 失败，尝试下一个...`);
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          index++;
          tryLoad();
        }
      );
    }
    
    tryLoad();
  });
}

/**
 * 设置地球交互
 */
function setupGlobeInteractions(container, camera, earth, controls) {
  const raycaster = new THREE.Raycaster();
  const mouse = new THREE.Vector2();
  
  // 鼠标移动显示经纬度（仅桌面端）
  container.addEventListener('mousemove', (event) => {
    // 移动端不显示经纬度
    if (checkMobile()) return;

    const rect = container.getBoundingClientRect();
    mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(mouse, camera);
    const intersects = raycaster.intersectObject(earth);

    if (intersects.length > 0) {
      const point = intersects[0].point;
      const lat = 90 - (Math.acos(Math.max(-1, Math.min(1, point.y))) * 180 / Math.PI);
      const lng = ((Math.atan2(point.x, -point.z) * 180 / Math.PI) + 180) % 360 - 180;

      const latStr = lat >= 0 ? `${lat.toFixed(2)}N` : `${Math.abs(lat).toFixed(2)}S`;
      const lngStr = lng >= 0 ? `${lng.toFixed(2)}E` : `${Math.abs(lng).toFixed(2)}W`;

      const coordsEl = document.getElementById('mouse-coords');
      if (coordsEl) {
        coordsEl.innerHTML = `<span>${latStr}</span>, <span>${lngStr}</span>`;
      }

      container.style.cursor = 'crosshair';
    } else {
      container.style.cursor = 'default';
    }
  });

  // 点击/触摸震中标记显示详情
  function handleMarkerInteraction(event) {
    event.preventDefault();

    const rect = container.getBoundingClientRect();
    let clientX, clientY;

    // 支持鼠标和触摸事件
    if (event.changedTouches && event.changedTouches.length > 0) {
      clientX = event.changedTouches[0].clientX;
      clientY = event.changedTouches[0].clientY;
    } else {
      clientX = event.clientX;
      clientY = event.clientY;
    }

    mouse.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    mouse.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(mouse, camera);

    // 收集所有可点击的标记对象
    const clickableObjects = [];
    state.globe.markers.forEach(group => {
      group.children.forEach(child => {
        if (child.userData.isClickable) {
          clickableObjects.push(child);
        }
      });
    });

    const intersects = raycaster.intersectObjects(clickableObjects);

    if (intersects.length > 0) {
      const clicked = intersects[0].object;
      const eq = clicked.userData.eq;

      if (eq) {
        controls.autoRotate = false;
        const isMobile = checkMobile();
        // 移动端使用底部详情弹窗，桌面端使用浮动弹窗
        if (isMobile) {
          showMobileDetail(eq);
        } else {
          showDetail(eq);
        }
        // 调整相机位置，使震中点不被详情遮挡
        flyToLocationWithOffset(eq.latitude, eq.longitude, 2.2, isMobile);
      }
    }
  }

  // 桌面端点击事件
  container.addEventListener('click', handleMarkerInteraction);
  // 移动端触摸事件
  container.addEventListener('touchend', handleMarkerInteraction, { passive: false });
}

/**
 * 检查是否聚焦中国区域
 */
function checkChinaFocus() {
  if (!state.globe) return;
  
  const camera = state.globe.camera;
  const distance = camera.position.length();
  
  // 相机所在的球面方向（从地心指向相机），与「聚焦区域」比较
  const cameraDirection = camera.position.clone().normalize();

  // 中国中心点
  const chinaCenter = latLngToVector3(35, 105, 1);
  const angle = cameraDirection.angleTo(chinaCenter.clone().normalize());

  const isFocusedOnChina = distance < 2.8 && angle < 0.6;
  
  if (state.globe.chinaBordersGroup.visible !== isFocusedOnChina) {
    state.globe.chinaBordersGroup.visible = isFocusedOnChina;
    
    // 如果显示中国边界，加载省份数据
    if (isFocusedOnChina && state.globe.chinaBordersGroup.children.length === 0) {
      loadChinaProvinces();
    }
  }
}

/**
 * 加载中国省份边界
 */
let chinaProvincesLoadPromise = null;
function loadChinaProvinces() {
  if (!state.globe) return Promise.resolve();
  if (state.globe.chinaBordersGroup.children.length > 0) return Promise.resolve();
  if (chinaProvincesLoadPromise) return chinaProvincesLoadPromise;

  chinaProvincesLoadPromise = (async () => {
    try {
      const response = await fetch(API_CONFIG.chinaProvinces);
      if (!response.ok) return;

      const data = await response.json();
      const positions = [];
      const pushRing = (ring) => {
        if (!ring || ring.length < 2) return;
        let prev = latLngToVector3(ring[0][1], ring[0][0], 1.002);
        for (let i = 1; i < ring.length; i++) {
          const curr = latLngToVector3(ring[i][1], ring[i][0], 1.002);
          positions.push(prev.x, prev.y, prev.z, curr.x, curr.y, curr.z);
          prev = curr;
        }
      };

      (data.features || []).forEach(feature => {
        const g = feature.geometry;
        if (!g) return;
        if (g.type === 'Polygon') {
          g.coordinates.forEach(pushRing);
        } else if (g.type === 'MultiPolygon') {
          g.coordinates.forEach(poly => poly.forEach(pushRing));
        }
      });

      if (positions.length) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        const material = new THREE.LineBasicMaterial({
          color: 0x6e849b,
          transparent: true,
          opacity: 0.45
        });
        // 合并为单个 LineSegments（含国界、省界与南海断续线），只占 1 次 draw call
        state.globe.chinaBordersGroup.add(new THREE.LineSegments(geometry, material));
      }
    } catch (e) {
      console.warn('加载省份数据失败:', e);
    } finally {
      chinaProvincesLoadPromise = null;
    }
  })();

  return chinaProvincesLoadPromise;
}

/**
 * 更新3D地球标记
 */
function updateGlobeMarkers(earthquakes) {
  if (!state.globe) return;

  // 清除旧标记（涟漪是标记的子对象；同步释放几何体和材质，避免反复筛选造成 GPU 显存泄漏）
  state.globe.markers.forEach(marker => {
    marker.traverse(obj => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (Array.isArray(obj.material)) obj.material.forEach(m => m.dispose());
        else obj.material.dispose();
      }
    });
    state.globe.markersGroup.remove(marker);
  });
  state.globe.markers = [];
  state.globe.ripples = [];

  earthquakes.forEach((eq, index) => {
    if (!isValidCoordinate(eq.latitude, eq.longitude)) return;

    const marker = createGlobeMarker(eq, index);
    if (marker) {
      state.globe.markersGroup.add(marker);
      state.globe.markers.push(marker);
    }
  });
}

/**
 * 创建3D地球标记
 */
function createGlobeMarker(eq, index) {
  const lat = eq.latitude;
  const lng = eq.longitude;
  const mag = eq.mag || 0;

  // 计算位置（稍微抬高一点，避免与地球表面重叠）
  const surfacePos = latLngToVector3(lat, lng, 1);
  const elevatedPos = latLngToVector3(lat, lng, 1.005);
  const color = new THREE.Color(getMagColor(mag));
  // 固定大小，不随震级变化；比之前缩小约 1/4，避免密集区域糊成一片
  const size = 0.011;

  // 标记组 - 放在抬高后的位置
  const group = new THREE.Group();
  group.position.copy(elevatedPos);
  group.userData = { id: eq.id, eq, lat, lng };

  // 计算朝向 - 让标记平贴在地球表面（切平面方向）
  const normal = surfacePos.clone().normalize();
  const defaultUp = new THREE.Vector3(0, 0, 1);
  const quaternion = new THREE.Quaternion();
  quaternion.setFromUnitVectors(defaultUp, normal);
  group.quaternion.copy(quaternion);

  // 中心点 - 2D圆盘（平贴在地球表面）
  const dotGeometry = new THREE.CircleGeometry(size, 32);
  const dotMaterial = new THREE.MeshBasicMaterial({
    color: color,
    transparent: true,
    opacity: 0.95,
    side: THREE.DoubleSide
  });
  const dot = new THREE.Mesh(dotGeometry, dotMaterial);
  dot.userData = { isClickable: true, eq };
  group.add(dot);

  // 外圈仅作为点击热区，视觉上保持极淡
  const ringGeometry = new THREE.RingGeometry(size * 1.25, size * 2.1, 24);
  const ringMaterial = new THREE.MeshBasicMaterial({
    color: color,
    transparent: true,
    opacity: 0.16,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const ring = new THREE.Mesh(ringGeometry, ringMaterial);
  ring.userData = { isClickable: true, eq };
  group.add(ring);

  // 所有点都显示涟漪，允许相互遮挡；震级越大扩散半径越大
  createFlatRipple(group, size, color, mag);

  return group;
}

/**
 * 创建平贴涟漪：与 2D 地图一致的两道扩散环
 * 环色与点位一致，但透明度压低，避免密集区域互相干扰
 */
function createFlatRipple(parentGroup, baseSize, color, mag) {
  const innerRadius = baseSize * 1.35;
  const outerRadius = innerRadius + baseSize * 0.14;
  // 震级越大，涟漪最大扩散半径越大（M1 约 3 倍，M8 约 6 倍）
  const maxScale = 2.6 + Math.min(Math.max(mag, 0), 8) * 0.42;

  if (!state.globe.ripples) state.globe.ripples = [];

  // 两道错开相位的环，模拟 2D 的 rippleExpand 交错扩散
  [0, 0.5].forEach((phase) => {
    const geometry = new THREE.RingGeometry(innerRadius, outerRadius, 48);
    const material = new THREE.MeshBasicMaterial({
      color: color,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false
    });

    const ring = new THREE.Mesh(geometry, material);
    ring.userData.phase = phase;
    ring.userData.maxScale = maxScale;
    parentGroup.add(ring);
    state.globe.ripples.push(ring);
  });
}

/**
 * 更新涟漪动画：外扩 + 淡出，节奏与 2D 的 ease-out 扩散一致
 */
function updateRippleAnimations() {
  if (!state.globe || !state.globe.ripples) return;

  const duration = 2200;
  const time = Date.now() % duration;

  state.globe.ripples.forEach((ring) => {
    const progress = (time / duration + ring.userData.phase) % 1;
    // ease-out：前段扩散快，后段放缓
    const eased = 1 - Math.pow(1 - progress, 3);
    const scale = 1 + eased * (ring.userData.maxScale - 1);
    ring.scale.set(scale, scale, 1);
    ring.material.opacity = 0.42 * Math.pow(1 - progress, 1.4);
  });
}

/**
 * 更新标记大小，保持固定的屏幕像素大小
 * @param {THREE.Camera} camera - 相机
 * @param {HTMLElement} container - 容器
 */
function updateMarkerSizes(camera, container) {
  if (!state.globe || !state.globe.markers) return;

  const targetPixelSize = 7; // 目标像素大小
  const height = container.clientHeight;

  state.globe.markers.forEach(marker => {
    // 计算标记到相机的距离
    const distance = marker.position.distanceTo(camera.position);

    // 计算视锥体高度（在标记距离处）
    const vFOV = THREE.MathUtils.degToRad(camera.fov);
    const frustumHeight = 2 * distance * Math.tan(vFOV / 2);

    // 计算世界单位到像素的转换比例
    const worldToPixel = height / frustumHeight;

    // 计算需要的缩放比例，使标记保持固定像素大小
    const baseSize = 0.015; // 基础大小
    const currentPixelSize = baseSize * worldToPixel;
    const scale = targetPixelSize / currentPixelSize;

    // 应用缩放
    marker.scale.setScalar(scale);
  });
}

/**
 * 飞行到指定位置
 */
function flyToLocation(lat, lng, zoom = 2.5) {
  if (!state.globe) return;

  const pos = latLngToVector3(lat, lng, zoom);

  const startPos = state.globe.camera.position.clone();
  const endPos = pos;

  let progress = 0;
  const duration = 1200;
  const startTime = Date.now();

  state.globe.controls.autoRotate = false;

  function animate() {
    const elapsed = Date.now() - startTime;
    progress = Math.min(elapsed / duration, 1);

    const ease = 1 - Math.pow(1 - progress, 4);

    state.globe.camera.position.lerpVectors(startPos, endPos, ease);
    state.globe.camera.lookAt(0, 0, 0);

    if (progress < 1) {
      requestAnimationFrame(animate);
    } else {
      // 飞行结束后，重新按「5秒无操作再旋转」计时
      scheduleAutoRotate(5000);
    }
  }
  animate();
}

/**
 * 保存当前地图视角
 */
function saveCurrentViewPosition() {
  if (state.mapMode === '2d' && state.map2d) {
    const center = state.map2d.getCenter();
    state.viewPosition2d = {
      lat: center.lat,
      lng: center.lng,
      zoom: state.map2d.getZoom()
    };
  }
  // 3D模式不需要保存视角，切换时始终聚焦中国
}

/**
 * 更新地图模式按钮状态
 */
function updateMapModeButtons() {
  const btn3d = document.getElementById('map-mode-3d');
  const btn2d = document.getElementById('map-mode-2d');

  if (btn3d) {
    btn3d.classList.toggle('active', state.mapMode === '3d');
  }
  if (btn2d) {
    btn2d.classList.toggle('active', state.mapMode === '2d');
  }

  // 更新主容器的类名
  const mapWrapper = document.querySelector('.map-wrapper');
  if (mapWrapper) {
    mapWrapper.classList.toggle('map-mode-2d', state.mapMode === '2d');
  }
}

/**
 * 切换地图模式（3D/2D）
 * @param {string} mode - '3d' 或 '2d'
 */
async function switchMapMode(mode) {
  if (mode === state.mapMode) return;

  console.log(`切换地图模式: ${state.mapMode} -> ${mode}`);

  // 保存当前视角
  saveCurrentViewPosition();

  state.mapMode = mode;
  updateMapModeButtons();

  if (mode === '3d') {
    // 3D模式：始终聚焦中国区域
    console.log('切换到3D模式，聚焦中国区域');
    flyToLocation(35, 105, 2.5);
  } else {
    // 2D模式：首次进入时按需加载地图引擎
    if (!state.map2d) {
      const container = document.getElementById('map-2d-container');
      if (container) {
        container.innerHTML = '<div style="display:flex;justify-content:center;align-items:center;height:100%;color:rgba(255,255,255,0.5);font-size:13px;">正在加载 2D 地图...</div>';
      }
      try {
        await loadMapboxScript();
        await initMap2D();
      } catch (error) {
        console.error('2D 地图加载失败:', error);
        showError('2D 地图加载失败: ' + error.message);
        return;
      }
    }

    // 2D模式：恢复保存的视角或默认视角
    const pos = state.viewPosition2d;
    console.log('切换到2D模式，恢复视角:', pos);
    if (state.map2d) {
      // 使用 setTimeout 确保 DOM 更新后再调整地图
      setTimeout(() => {
        state.map2d.resize();
        state.map2d.flyTo({ center: [pos.lng, pos.lat], zoom: pos.zoom, duration: 0 });
        // 渲染2D地图标记
        const allQuakes = [...state.domesticQuakes, ...state.overseasQuakes];
        renderMap2DMarkers(allQuakes);
      }, 100);
    }
  }
}

/**
 * 计算把指定经纬度投影到屏幕指定纵向比例（0=顶部，1=底部）所需的相机位置
 * 通过绕"垂直于目标点与地轴"的轴旋转相机并二分求解，比固定角度偏移更准确
 */
function solveCameraPositionForScreenRatio(lat, lng, distance, targetRatio) {
  const dir = latLngToVector3(lat, lng, 1).normalize();
  const markerWorld = latLngToVector3(lat, lng, 1.005);
  const probeCamera = state.globe.camera.clone();

  const up = new THREE.Vector3(0, 1, 0);
  let axis = new THREE.Vector3().crossVectors(dir, up);
  if (axis.lengthSq() < 1e-6) axis.set(1, 0, 0);
  axis.normalize();

  const ratioAt = (angle) => {
    const pos = dir.clone().applyAxisAngle(axis, angle).multiplyScalar(distance);
    probeCamera.position.copy(pos);
    probeCamera.up.set(0, 1, 0);
    probeCamera.lookAt(0, 0, 0);
    probeCamera.updateMatrixWorld(true);
    const projected = markerWorld.clone().project(probeCamera);
    return -projected.y * 0.5 + 0.5;
  };

  // 判断哪个旋转方向能让震中在屏幕上移（屏幕纵向比例变小）
  const sign = ratioAt(0.3) < 0.5 ? 1 : -1;

  // 二分求解
  let lo = 0;
  let hi = 1.2;
  for (let i = 0; i < 26; i++) {
    const mid = (lo + hi) / 2;
    if (ratioAt(sign * mid) > targetRatio) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  return dir.clone().applyAxisAngle(axis, sign * ((lo + hi) / 2)).multiplyScalar(distance);
}

/**
 * 计算移动端弹窗打开后，地图可视区域中心对应的纵向比例
 */
function getMobileVisibleRatio() {
  const container = document.getElementById('globe-container');
  if (!container) return 0.2;

  const rect = container.getBoundingClientRect();
  const popup = document.getElementById('mobile-detail-popup');
  // 弹窗为 fixed + 高 66.67%，transform 不影响 offsetHeight
  const popupHeight = popup ? popup.offsetHeight : window.innerHeight * (2 / 3);
  const popupTop = window.innerHeight - popupHeight;
  const visibleHeight = Math.max(80, popupTop - rect.top);
  const targetY = visibleHeight * 0.5;

  return Math.max(0.08, Math.min(0.45, targetY / rect.height));
}

/**
 * 飞行到指定位置，使震中点落在屏幕的目标纵向位置
 * @param {number} lat - 纬度
 * @param {number} lng - 经度
 * @param {number} zoom - 相机距离
 * @param {boolean} isMobile - 是否为移动端
 */
function flyToLocationWithOffset(lat, lng, zoom = 2.2, isMobile = true) {
  if (!state.globe) return;

  const targetRatio = isMobile ? getMobileVisibleRatio() : 0.5;
  const endPos = solveCameraPositionForScreenRatio(lat, lng, zoom, targetRatio);
  const startPos = state.globe.camera.position.clone();

  const duration = 1100;
  const startTime = Date.now();

  // 停止自动旋转
  state.globe.controls.autoRotate = false;

  function animate() {
    const elapsed = Date.now() - startTime;
    const progress = Math.min(elapsed / duration, 1);
    const ease = 1 - Math.pow(1 - progress, 4);

    state.globe.camera.position.lerpVectors(startPos, endPos, ease);
    state.globe.camera.lookAt(0, 0, 0);

    if (progress < 1) {
      requestAnimationFrame(animate);
    }
  }
  animate();
}

/**
 * 2D 地图聚焦震中
 * 移动端通过 offset 把震中放到上方可视区域，避免被底部弹窗遮挡
 */
function focusMap2D(eq, isMobile) {
  if (!state.map2d || !eq) return;

  const map = state.map2d;
  const zoom = isMobile ? Math.max(map.getZoom(), 4.5) : 8;

  if (!isMobile) {
    map.flyTo({ center: [eq.longitude, eq.latitude], zoom, duration: 900 });
    return;
  }

  const container = map.getContainer();
  const containerRect = container.getBoundingClientRect();
  const popup = document.getElementById('mobile-detail-popup');
  const popupHeight = popup ? popup.offsetHeight : window.innerHeight * (2 / 3);
  const popupTop = window.innerHeight - popupHeight;
  const visibleHeight = Math.max(80, popupTop - containerRect.top);
  const targetY = visibleHeight * 0.5;
  const offsetY = targetY - container.clientHeight / 2;

  map.flyTo({
    center: [eq.longitude, eq.latitude],
    zoom,
    offset: [0, offsetY],
    duration: 900
  });
}

/**
 * 获取震中在当前地图上的屏幕坐标（相对地图容器）
 */
function getEpicenterScreenPoint(eq) {
  if (!eq) return null;

  if (state.mapMode === '3d' && state.globe) {
    const { camera, renderer } = state.globe;
    const worldPos = latLngToVector3(eq.latitude, eq.longitude, 1.005);
    const normal = worldPos.clone().normalize();
    const cameraDir = camera.position.clone().normalize();
    const facing = normal.dot(cameraDir);

    const projected = worldPos.clone().project(camera);
    return {
      x: (projected.x * 0.5 + 0.5) * renderer.domElement.clientWidth,
      y: (-projected.y * 0.5 + 0.5) * renderer.domElement.clientHeight,
      visible: facing > 0.08 && projected.z < 1
    };
  }

  if (state.mapMode === '2d' && state.map2d) {
    const point = state.map2d.project([eq.longitude, eq.latitude]);
    return { x: point.x, y: point.y, visible: true };
  }

  return null;
}

/**
 * 把详情弹窗定位到震中点旁边（带指向箭头）
 */
function positionDetailPopup(eq) {
  const popup = document.getElementById('detail-popup');
  const wrapper = document.querySelector('.map-wrapper');
  if (!popup || !wrapper || !eq) return;

  const point = getEpicenterScreenPoint(eq);
  if (!point) return;

  const wrapRect = wrapper.getBoundingClientRect();
  const parentRect = popup.offsetParent
    ? popup.offsetParent.getBoundingClientRect()
    : wrapRect;

  const pw = popup.offsetWidth || 380;
  const ph = popup.offsetHeight || 320;
  const gap = 20;
  const edge = 12;

  const clamp = (v, min, max) => Math.max(min, Math.min(v, max));
  // 只要弹窗能完整放下且不压住震中点即可，间隙可以按空间自动压缩
  const spaceAbove = point.y - edge;
  const spaceBelow = wrapRect.height - point.y - edge;
  const spaceLeft = point.x - edge;
  const spaceRight = wrapRect.width - point.x - edge;

  let placement;
  if (spaceAbove >= ph) {
    placement = 'top';
  } else if (spaceBelow >= ph) {
    placement = 'bottom';
  } else if (spaceLeft >= pw) {
    placement = 'left';
  } else if (spaceRight >= pw) {
    placement = 'right';
  } else {
    placement = spaceAbove >= spaceBelow ? 'top' : 'bottom';
  }

  let left;
  let top;

  if (placement === 'top' || placement === 'bottom') {
    left = clamp(point.x - pw / 2, edge, wrapRect.width - pw - edge);
    top = placement === 'top' ? point.y - ph - gap : point.y + gap;
    top = clamp(top, edge, wrapRect.height - ph - edge);
    popup.style.setProperty('--arrow-x', `${clamp(point.x - left, 24, pw - 24)}px`);
  } else {
    top = clamp(point.y - ph / 2, edge, wrapRect.height - ph - edge);
    left = placement === 'left' ? point.x - pw - gap : point.x + gap;
    left = clamp(left, edge, wrapRect.width - pw - edge);
    popup.style.setProperty('--arrow-y', `${clamp(point.y - top, 24, ph - 24)}px`);
  }

  popup.style.left = `${left + (wrapRect.left - parentRect.left)}px`;
  popup.style.top = `${top + (wrapRect.top - parentRect.top)}px`;
  popup.dataset.placement = placement;
  popup.style.opacity = point.visible ? '' : '0';
  popup.style.pointerEvents = point.visible ? '' : 'none';
}

/**
 * 开始让详情弹窗跟随震中（相机旋转 / 地图平移时保持贴合）
 */
function startDetailTracking(eq) {
  stopDetailTracking();
  state.selectedEq = eq;

  const tick = () => {
    if (!state.isDetailOpen || !state.selectedEq) {
      state.popupTrackerId = null;
      return;
    }
    positionDetailPopup(state.selectedEq);
    state.popupTrackerId = requestAnimationFrame(tick);
  };
  state.popupTrackerId = requestAnimationFrame(tick);
}

/**
 * 停止详情弹窗跟随
 */
function stopDetailTracking() {
  if (state.popupTrackerId) {
    cancelAnimationFrame(state.popupTrackerId);
    state.popupTrackerId = null;
  }
}

/**
 * 延迟恢复地球自动旋转
 * @param {number} delay 无操作多久后恢复旋转（毫秒）
 * 详情弹窗打开时不恢复；重复调用会重置计时，保证「最后一次操作后 delay 毫秒」才旋转
 */
function scheduleAutoRotate(delay = 5000) {
  if (state.autoRotateTimeout) {
    clearTimeout(state.autoRotateTimeout);
    state.autoRotateTimeout = null;
  }
  state.autoRotateTimeout = setTimeout(() => {
    state.autoRotateTimeout = null;
    if (!state.isDetailOpen && state.globe && state.globe.controls) {
      state.globe.controls.autoRotate = true;
    }
  }, delay);
}

/**
 * 立即恢复地球自动旋转（例如关闭详情弹窗时）
 */
function resumeAutoRotate() {
  if (state.autoRotateTimeout) {
    clearTimeout(state.autoRotateTimeout);
    state.autoRotateTimeout = null;
  }
  if (state.globe && state.globe.controls) {
    state.globe.controls.autoRotate = true;
  }
}

/**
 * 绑定事件
 */
function bindEvents() {
  state.isMobile = checkMobile();

  // 官方报道开关（桌面右下角按钮 / 移动端顶部按钮 / 面板内关闭）
  document.getElementById('news-toggle')?.addEventListener('click', () => setNewsOpen(!state.newsOpen));
  document.getElementById('mobile-news-toggle')?.addEventListener('click', () => setNewsOpen(!state.newsOpen));
  document.getElementById('news-close')?.addEventListener('click', () => setNewsOpen(false));

  // 桌面端：快捷筛选
  document.querySelectorAll('.quick-filter-item').forEach(item => {
    item.addEventListener('click', () => {
      document.querySelectorAll('.quick-filter-item').forEach(i => i.classList.remove('active'));
      item.classList.add('active');

      // 根据选择的类型更新日期范围
      const period = item.dataset.period;
      updateDateRangeByPeriod(period);

      loadEarthquakeData();
    });
  });

  // 桌面端：日期筛选
  const applyFilterBtn = document.getElementById('apply-filter');
  const resetFilterBtn = document.getElementById('reset-filter');
  if (applyFilterBtn) {
    applyFilterBtn.addEventListener('click', loadEarthquakeData);
  }
  if (resetFilterBtn) {
    resetFilterBtn.addEventListener('click', () => {
      state.activePeriod = 'week';
      setDefaultDates();
      document.querySelectorAll('.quick-filter-item').forEach(i => i.classList.remove('active'));
      const weekFilter = document.querySelector('[data-period="week"]');
      if (weekFilter) weekFilter.classList.add('active');
      loadEarthquakeData();
    });
  }

  // 桌面端：震级筛选
  const magMin = document.getElementById('mag-min');
  const magMax = document.getElementById('mag-max');
  if (magMin) {
    magMin.addEventListener('change', () => {
      updateTimeRangeCounts();
      filterAndDisplay();
    });
  }
  if (magMax) {
    magMax.addEventListener('change', () => {
      updateTimeRangeCounts();
      filterAndDisplay();
    });
  }

  // 烈度筛选（桌面端 + 移动端抽屉）
  ['intensity-min', 'intensity-max', 'mobile-intensity-min', 'mobile-intensity-max'].forEach(id => {
    document.getElementById(id)?.addEventListener('change', () => {
      syncIntensityInputs(id);
      filterAndDisplay();
    });
  });

  // 日期输入：打开自定义日历（只列出有数据的日期）
  ['start-date', 'end-date', 'mobile-start-date', 'mobile-end-date'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      // 再次点击当前已展开的选择框：收起面板
      if (state.datePickerTarget === el && document.getElementById('date-picker-popup')) {
        closeDatePicker();
        return;
      }
      openDatePicker(el);
    });
  });
  document.addEventListener('click', (e) => {
    if (state.datePickerTarget && !e.target.closest('#date-picker-popup') && !e.target.closest('.date-field')) {
      closeDatePicker();
    }
  });

  // 桌面端：刷新按钮
  const refreshBtn = document.getElementById('refresh-btn');
  if (refreshBtn) {
    refreshBtn.addEventListener('click', refreshData);
  }

  // 桌面端：Tab切换
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.currentTab = btn.dataset.tab;
      displayQuakeList();
    });
  });

  // 桌面端：排序
  const sortSelect = document.getElementById('sort-select');
  if (sortSelect) {
    sortSelect.addEventListener('change', (e) => {
      state.currentSort = e.target.value;
      displayQuakeList();
    });
  }

  // 桌面端：详情弹窗关闭
  const detailClose = document.getElementById('detail-close');
  const overlay = document.getElementById('overlay');
  if (detailClose) {
    detailClose.addEventListener('click', closeDetail);
  }
  if (overlay) {
    overlay.addEventListener('click', closeDetail);
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeDetail();
  });

  // 地图控制
  const zoomInBtn = document.getElementById('map-zoom-in');
  const zoomOutBtn = document.getElementById('map-zoom-out');
  const resetBtn = document.getElementById('map-reset');
  const mode3dBtn = document.getElementById('map-mode-3d');
  const mode2dBtn = document.getElementById('map-mode-2d');
  const faultToggleBtn = document.getElementById('map-fault-toggle');
  const intensityToggleBtn = document.getElementById('map-intensity-toggle');

  if (faultToggleBtn) {
    faultToggleBtn.addEventListener('click', () => {
      toggleFaultLayer();
      if (state.faultsVisible) ensureFaultData();
    });
  }
  if (intensityToggleBtn) {
    intensityToggleBtn.addEventListener('click', async () => {
      const opening = !state.intensityVisible;
      if (opening && !state.intensityData) await loadIntensityData();
      toggleIntensityLayer();
      if (opening && !isIntensityLayerShown()) {
        showIntensityToast();
      }
    });
  }
  document.getElementById('intensity-toast')?.addEventListener('click', hideIntensityToast);

  // 断层图例：点击某个活动时代类型切换该类型的显示/隐藏
  document.querySelectorAll('[data-fault-grade]').forEach(el => {
    const activate = () => toggleFaultGrade(Number(el.dataset.faultGrade));
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      activate();
    });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        activate();
      }
    });
  });

  // 数据说明弹窗：图标按钮打开，关闭按钮 / 遮罩 / Esc 关闭
  const dataInfoBtn = document.getElementById('data-info-btn');
  const dataInfoClose = document.getElementById('data-info-close');
  const dataInfoBackdrop = document.getElementById('data-info-backdrop');
  if (dataInfoBtn) {
    dataInfoBtn.addEventListener('click', () => {
      const modal = document.getElementById('data-info-modal');
      if (modal && modal.hidden) openDataInfoModal();
      else closeDataInfoModal();
    });
  }
  if (dataInfoClose) dataInfoClose.addEventListener('click', closeDataInfoModal);
  if (dataInfoBackdrop) dataInfoBackdrop.addEventListener('click', closeDataInfoModal);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeDataInfoModal();
  });

  // 地图模式切换
  if (mode3dBtn) {
    mode3dBtn.addEventListener('click', () => switchMapMode('3d'));
  }
  if (mode2dBtn) {
    mode2dBtn.addEventListener('click', () => switchMapMode('2d'));
  }

  if (zoomInBtn) {
    zoomInBtn.addEventListener('click', () => {
      if (state.mapMode === '3d' && state.globe) {
        const current = state.globe.camera.position.length();
        const target = Math.max(1.3, current * 0.85);
        state.globe.camera.position.setLength(target);
      } else if (state.mapMode === '2d' && state.map2d) {
        const currentZoom = state.map2d.getZoom();
        state.map2d.setZoom(currentZoom + 1);
      }
    });
  }

  if (zoomOutBtn) {
    zoomOutBtn.addEventListener('click', () => {
      if (state.mapMode === '3d' && state.globe) {
        const current = state.globe.camera.position.length();
        const target = Math.min(5, current * 1.15);
        state.globe.camera.position.setLength(target);
      } else if (state.mapMode === '2d' && state.map2d) {
        const currentZoom = state.map2d.getZoom();
        state.map2d.setZoom(currentZoom - 1);
      }
    });
  }

  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      if (state.mapMode === '3d' && state.globe) {
        flyToLocation(35, 105, 3.2);
      } else if (state.mapMode === '2d' && state.map2d) {
        // Mapbox GL JS 使用 flyTo 聚焦到中国
        state.map2d.flyTo({
          center: [105, 35],
          zoom: 3.5,
          duration: 1000
        });
        state.viewPosition2d = { lat: 35, lng: 105, zoom: 3.5 };
      }
    });
  }

  // 绑定移动端事件
  bindMobileEvents();

  // 窗口大小变化时重新检测
  window.addEventListener('resize', () => {
    const newIsMobile = checkMobile();
    if (newIsMobile !== state.isMobile) {
      state.isMobile = newIsMobile;
      location.reload();
    }
  });
}

/**
 * 绑定移动端事件
 */
function bindMobileEvents() {
  // 移动端：菜单按钮
  const mobileMenuBtn = document.getElementById('mobile-menu-btn');
  const mobileDrawer = document.getElementById('mobile-drawer');
  const mobileDrawerOverlay = document.getElementById('mobile-drawer-overlay');
  const mobileDrawerClose = document.getElementById('mobile-drawer-close');

  if (mobileMenuBtn) {
    mobileMenuBtn.addEventListener('click', () => {
      mobileDrawer.classList.add('open');
      mobileDrawerOverlay.classList.add('open');
    });
  }

  if (mobileDrawerClose) {
    mobileDrawerClose.addEventListener('click', closeMobileDrawer);
  }

  if (mobileDrawerOverlay) {
    mobileDrawerOverlay.addEventListener('click', closeMobileDrawer);
  }

  // 移动端：时间筛选（快捷按钮）
  document.querySelectorAll('.mobile-filter-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.mobile-filter-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');

      const period = btn.dataset.period;
      updateDateRangeByPeriod(period);

      // 同步更新日期选择器
      syncMobileDates();
      loadEarthquakeData();
    });
  });

  // 移动端：日期选择器
  const mobileStartDate = document.getElementById('mobile-start-date');
  const mobileEndDate = document.getElementById('mobile-end-date');
  const mobileApplyFilter = document.getElementById('mobile-apply-filter');

  if (mobileStartDate && mobileEndDate) {
    // 初始化日期值
    const today = new Date();
    const yesterday = new Date(today - 24 * 60 * 60 * 1000);
    mobileEndDate.value = formatDate(today);
    mobileStartDate.value = formatDate(yesterday);

    mobileStartDate.addEventListener('change', () => {
      // 同步到桌面端
      const desktopStart = document.getElementById('start-date');
      if (desktopStart) desktopStart.value = mobileStartDate.value;
      // 取消快捷按钮选中状态
      document.querySelectorAll('.mobile-filter-btn').forEach(b => b.classList.remove('active'));
    });

    mobileEndDate.addEventListener('change', () => {
      // 同步到桌面端
      const desktopEnd = document.getElementById('end-date');
      if (desktopEnd) desktopEnd.value = mobileEndDate.value;
      // 取消快捷按钮选中状态
      document.querySelectorAll('.mobile-filter-btn').forEach(b => b.classList.remove('active'));
    });
  }

  if (mobileApplyFilter) {
    mobileApplyFilter.addEventListener('click', () => {
      loadEarthquakeData();
      closeMobileDrawer();
    });
  }

  // 移动端：重置按钮
  const mobileResetFilter = document.getElementById('mobile-reset-filter');
  if (mobileResetFilter) {
    mobileResetFilter.addEventListener('click', () => {
      state.activePeriod = 'week';
      setDefaultDates();
      document.querySelectorAll('.mobile-filter-btn').forEach(b => b.classList.remove('active'));
      const weekFilter = document.querySelector('.mobile-filter-btn[data-period="week"]');
      if (weekFilter) weekFilter.classList.add('active');
      loadEarthquakeData();
    });
  }

  // 移动端：震级筛选
  const mobileMagMin = document.getElementById('mobile-mag-min');
  const mobileMagMax = document.getElementById('mobile-mag-max');

  if (mobileMagMin) {
    mobileMagMin.addEventListener('change', () => {
      const desktopMagMin = document.getElementById('mag-min');
      if (desktopMagMin) desktopMagMin.value = mobileMagMin.value;
      filterAndDisplay();
    });
  }

  if (mobileMagMax) {
    mobileMagMax.addEventListener('change', () => {
      const desktopMagMax = document.getElementById('mag-max');
      if (desktopMagMax) desktopMagMax.value = mobileMagMax.value;
      filterAndDisplay();
    });
  }

  // 移动端：底部列表按钮
  const mobileListBtn = document.getElementById('mobile-list-btn');
  const mobileBottomSheet = document.getElementById('mobile-bottom-sheet');

  if (mobileListBtn) {
    mobileListBtn.addEventListener('click', () => {
      mobileBottomSheet.classList.add('open');
    });
  }

  // 移动端：底部面板关闭
  const mobileSheetClose = document.getElementById('mobile-sheet-close');
  if (mobileSheetClose) {
    mobileSheetClose.addEventListener('click', () => {
      mobileBottomSheet.classList.remove('open');
    });
  }

  // 移动端：Tab切换
  document.querySelectorAll('.mobile-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.mobile-tab').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.currentTab = btn.dataset.tab;
      displayQuakeList();
    });
  });

  // 移动端：排序
  const mobileSortSelect = document.getElementById('mobile-sort-select');
  if (mobileSortSelect) {
    mobileSortSelect.addEventListener('change', (e) => {
      state.currentSort = e.target.value;
      displayQuakeList();
    });
  }

  // 移动端：详情弹窗关闭
  const mobileDetailClose = document.getElementById('mobile-detail-close');
  const mobileDetailOverlay = document.getElementById('mobile-detail-popup-overlay');
  const mobileDetailBack = document.getElementById('mobile-detail-back');

  if (mobileDetailClose) {
    mobileDetailClose.addEventListener('click', closeMobileDetail);
  }

  if (mobileDetailOverlay) {
    mobileDetailOverlay.addEventListener('click', closeMobileDetail);
  }

  // 移动端：详情返回按钮 - 返回地震列表
  if (mobileDetailBack) {
    mobileDetailBack.addEventListener('click', () => {
      closeMobileDetail();
      // 打开地震列表
      const mobileBottomSheet = document.getElementById('mobile-bottom-sheet');
      if (mobileBottomSheet) {
        mobileBottomSheet.classList.add('open');
      }
    });
  }
}

/**
 * 同步移动端日期选择器与桌面端
 */
function syncMobileDates() {
  const mobileStartDate = document.getElementById('mobile-start-date');
  const mobileEndDate = document.getElementById('mobile-end-date');
  const desktopStartDate = document.getElementById('start-date');
  const desktopEndDate = document.getElementById('end-date');

  if (mobileStartDate && desktopStartDate) {
    mobileStartDate.value = desktopStartDate.value;
  }
  if (mobileEndDate && desktopEndDate) {
    mobileEndDate.value = desktopEndDate.value;
  }
}

/**
 * 关闭移动端抽屉
 */
function closeMobileDrawer() {
  const mobileDrawer = document.getElementById('mobile-drawer');
  const mobileDrawerOverlay = document.getElementById('mobile-drawer-overlay');
  if (mobileDrawer) mobileDrawer.classList.remove('open');
  if (mobileDrawerOverlay) mobileDrawerOverlay.classList.remove('open');
}

/**
 * 关闭移动端详情弹窗
 */
function closeMobileDetail() {
  const mobileDetailPopup = document.getElementById('mobile-detail-popup');
  const mobileDetailOverlay = document.getElementById('mobile-detail-popup-overlay');
  if (mobileDetailPopup) mobileDetailPopup.classList.remove('open');
  if (mobileDetailOverlay) mobileDetailOverlay.classList.remove('open');
  state.selectedId = null;
  state.isDetailOpen = false;
  // 恢复地球自动旋转
  resumeAutoRotate();
}

/**
 * 显示地震列表骨架屏（数据加载期间，地球保持可见）
 */
function showQuakeSkeleton() {
  const desktopItem = `
    <div class="skeleton-item">
      <div class="skeleton-block skeleton-rank"></div>
      <div class="skeleton-lines">
        <div class="skeleton-block skeleton-line long"></div>
        <div class="skeleton-block skeleton-line short"></div>
      </div>
    </div>`;
  const mobileItem = `
    <div class="skeleton-item">
      <div class="skeleton-block skeleton-mag"></div>
      <div class="skeleton-lines">
        <div class="skeleton-block skeleton-line long"></div>
        <div class="skeleton-block skeleton-line short"></div>
      </div>
    </div>`;

  const panel = document.getElementById('latest-quakes-panel');
  if (panel) panel.innerHTML = desktopItem.repeat(8);

  const mobileList = document.getElementById('mobile-quakes-list');
  if (mobileList) mobileList.innerHTML = mobileItem.repeat(8);
}

/**
 * 加载地震数据
 * 不再使用全屏遮罩：地球先展示，列表用骨架屏占位
 */
async function loadEarthquakeData() {
  showQuakeSkeleton();

  try {
    const data = await fetchWolfxData();
    state.earthquakes = data;

    // 根据本次实际目录重算可选日期（无数据的日期不可选）
    refreshAvailableDates();

    // 计算各时间范围的地震数量统计
    updateTimeRangeCounts();

    classifyQuakes();
    filterAndDisplay();
    updateStats();

  } catch (error) {
    console.error('Wolfx API加载失败:', error);
    // 使用模拟数据作为降级方案
    console.log('[降级] 使用模拟数据');
    state.earthquakes = getMockEarthquakeData();

    // 离线示例数据同样按实际日期约束日期选择器
    refreshAvailableDates();

    // 计算各时间范围的地震数量统计
    updateTimeRangeCounts();

    classifyQuakes();
    filterAndDisplay();
    updateStats();
    showError(`API错误: ${error.message}（使用离线数据）`);
  }
}

/**
 * 模拟地震数据（降级方案）
 */
function getMockEarthquakeData() {
  const now = Date.now();
  const oneHour = 60 * 60 * 1000;
  const oneDay = 24 * oneHour;
  
  return [
    {
      id: 'mock-1',
      mag: 5.2,
      place: '四川甘孜州泸定县',
      time: now - 2 * oneHour,
      timeStr: new Date(now - 2 * oneHour).toISOString(),
      depth: 12.5,
      latitude: 29.6,
      longitude: 102.1,
      source: 'mock'
    },
    {
      id: 'mock-2',
      mag: 3.8,
      place: '云南大理州洱源县',
      time: now - 5 * oneHour,
      timeStr: new Date(now - 5 * oneHour).toISOString(),
      depth: 8.0,
      latitude: 26.1,
      longitude: 99.9,
      source: 'mock'
    },
    {
      id: 'mock-3',
      mag: 4.5,
      place: '台湾花莲县海域',
      time: now - 8 * oneHour,
      timeStr: new Date(now - 8 * oneHour).toISOString(),
      depth: 25.3,
      latitude: 24.0,
      longitude: 122.3,
      source: 'mock'
    },
    {
      id: 'mock-4',
      mag: 6.8,
      place: '日本本州东岸近海',
      time: now - 12 * oneHour,
      timeStr: new Date(now - 12 * oneHour).toISOString(),
      depth: 45.0,
      latitude: 37.5,
      longitude: 141.8,
      source: 'mock'
    },
    {
      id: 'mock-5',
      mag: 2.9,
      place: '新疆阿克苏地区',
      time: now - 18 * oneHour,
      timeStr: new Date(now - 18 * oneHour).toISOString(),
      depth: 15.2,
      latitude: 41.2,
      longitude: 80.3,
      source: 'mock'
    },
    {
      id: 'mock-6',
      mag: 5.5,
      place: '印度尼西亚苏门答腊岛',
      time: now - oneDay,
      timeStr: new Date(now - oneDay).toISOString(),
      depth: 35.0,
      latitude: 0.8,
      longitude: 99.5,
      source: 'mock'
    }
  ];
}

/**
 * 获取Wolfx数据（支持多源备用）
 */
async function fetchWolfxData() {
  console.log('=== fetchWolfxData 开始 ===');
  
  // 方案1：直接调用（CORS 允许时最快）
  try {
    console.log('尝试方案1：直接调用 Wolfx API');
    const response = await fetch(API_CONFIG.wolfxDirect, {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
        'User-Agent': 'Mozilla/5.0 (compatible; QuakeMonitor/1.0)'
      }
    });
    
    if (response.ok) {
      const data = await response.json();
      console.log('✅ 方案1成功, 条目数:', Object.keys(data).length);
      return parseWolfxData(data);
    }
  } catch (error) {
    console.warn('方案1失败:', error.message);
  }
  
  // 方案2：通过 Vercel 代理
  try {
    console.log('尝试方案2：Vercel 代理');
    const response = await fetch(API_CONFIG.wolfx, {
      method: 'GET',
      headers: { 'Accept': 'application/json' }
    });
    
    if (response.ok) {
      const data = await response.json();
      console.log('✅ 方案2成功, 条目数:', Object.keys(data).length);
      return parseWolfxData(data);
    }
  } catch (error) {
    console.warn('方案2失败:', error.message);
  }
  
  // 都失败了
  throw new Error('所有数据源均不可用');
}

/**
 * 解析 Wolfx 数据
 */
function parseWolfxData(data) {
  console.log('解析数据, 条目数:', Object.keys(data).length);
  const earthquakes = [];

  Object.keys(data).forEach(key => {
    if (key.startsWith('No')) {
      const item = data[key];
      const timeStr = item.time || item.ReportTime;
      const timestamp = new Date(timeStr).getTime();

      // 不在这一步做日期筛选，保留所有数据，筛选在 filterAndDisplay 中进行
      // intensity 为 CENC「最大烈度」（中国源为 1-12 的整数），缺失时保留 null，不用估算值冒充实测
      const intensityValue = parseInt(item.intensity, 10);
      const intensity = Number.isFinite(intensityValue) && intensityValue >= 1 && intensityValue <= 12
        ? intensityValue
        : null;

      earthquakes.push({
        id: item.EventID || key,
        mag: parseFloat(item.magnitude) || 0,
        place: item.location || item.placeName || '未知地点',
        time: timestamp,
        timeStr: timeStr,
        depth: parseFloat(item.depth) || 0,
        latitude: parseFloat(item.latitude) || 0,
        longitude: parseFloat(item.longitude) || 0,
        intensity,
        type: item.type,
        source: 'cenc'
      });
    }
  });

  return earthquakes.sort((a, b) => b.time - a.time);
}

/**
 * 分类国内/海外地震
 */
function classifyQuakes() {
  state.domesticQuakes = [];
  state.overseasQuakes = [];

  state.earthquakes.forEach(eq => {
    if (isDomestic(eq.place)) {
      state.domesticQuakes.push(eq);
    } else {
      state.overseasQuakes.push(eq);
    }
  });

  // 桌面端计数
  const countDomestic = document.getElementById('count-domestic');
  const countOverseas = document.getElementById('count-overseas');
  if (countDomestic) countDomestic.textContent = state.domesticQuakes.length;
  if (countOverseas) countOverseas.textContent = state.overseasQuakes.length;

  // 移动端计数
  const mobileCountDomestic = document.getElementById('mobile-count-domestic');
  const mobileCountOverseas = document.getElementById('mobile-count-overseas');
  if (mobileCountDomestic) mobileCountDomestic.textContent = state.domesticQuakes.length;
  if (mobileCountOverseas) mobileCountOverseas.textContent = state.overseasQuakes.length;
}

/**
 * 判断是否国内地震
 */
function isDomestic(place) {
  if (!place) return false;
  
  const domesticKeywords = [
    '北京', '天津', '上海', '重庆',
    '河北', '山西', '辽宁', '吉林', '黑龙江',
    '江苏', '浙江', '安徽', '福建', '江西', '山东',
    '河南', '湖北', '湖南', '广东', '海南',
    '四川', '贵州', '云南', '陕西', '甘肃',
    '青海', '台湾', '内蒙古', '广西', '西藏', '宁夏', '新疆',
    '香港', '澳门', '西沙', '南沙', '中沙', '黄岩岛'
  ];
  
  return domesticKeywords.some(keyword => place.includes(keyword));
}

/**
 * 筛选并显示
 */
function filterAndDisplay() {
  // 获取震级范围（优先使用移动端输入，如果不存在则使用桌面端）
  const mobileMagMin = document.getElementById('mobile-mag-min');
  const mobileMagMax = document.getElementById('mobile-mag-max');
  const desktopMagMin = document.getElementById('mag-min');
  const desktopMagMax = document.getElementById('mag-max');

  const minMag = parseFloat(mobileMagMin?.value ?? desktopMagMin?.value ?? 0) || 0;
  const maxMag = parseFloat(mobileMagMax?.value ?? desktopMagMax?.value ?? 10) || 10;

  // 同步震级值
  if (mobileMagMin && desktopMagMin) mobileMagMin.value = desktopMagMin.value;
  if (mobileMagMax && desktopMagMax) mobileMagMax.value = desktopMagMax.value;
  if (desktopMagMin && mobileMagMin) desktopMagMin.value = mobileMagMin.value;
  if (desktopMagMax && mobileMagMax) desktopMagMax.value = mobileMagMax.value;

  // 烈度输入两端同步（数据源为 CENC 最大烈度）
  syncIntensityInputs();

  // 获取日期范围（按本地时区解析，避免 UTC 偏移）
  const startDateInput = document.getElementById('start-date');
  const endDateInput = document.getElementById('end-date');
  const startTime = parseDateInput(startDateInput?.value) ?? 0;
  const endTime = parseDateInput(endDateInput?.value, true) ?? Date.now();

  const filterByMag = (eq) => {
    const mag = eq.mag || 0;
    return mag >= minMag && mag <= maxMag;
  };

  const filterByDate = (eq) => {
    const eqTime = new Date(eq.time || eq.timeStr).getTime();
    return eqTime >= startTime && eqTime <= endTime;
  };

  const allQuakes = [...state.earthquakes];
  state.domesticQuakes = allQuakes.filter(eq => isDomestic(eq.place) && filterByMag(eq) && filterByDate(eq) && passesIntensity(eq));
  state.overseasQuakes = allQuakes.filter(eq => !isDomestic(eq.place) && filterByMag(eq) && filterByDate(eq) && passesIntensity(eq));

  // 更新地球标记
  const allFiltered = [...state.domesticQuakes, ...state.overseasQuakes];
  state.filteredEarthquakes = allFiltered;
  updateGlobeMarkers(allFiltered);

  // 更新2D地图标记
  if (state.map2d) {
    renderMap2DMarkers(allFiltered);
  }

  // 点位显隐变化后同步烈度等值线：对应点位不显示时不显示烈度
  syncIntensityVisibility();
  updateIntensityToggleUI();

  displayQuakeList();
  updateStats();
}

/**
 * 显示地震列表
 */
function displayQuakeList() {
  let data = state.currentTab === 'domestic'
    ? [...state.domesticQuakes]
    : [...state.overseasQuakes];

  // 排序
  data.sort((a, b) => {
    switch (state.currentSort) {
      case 'time-desc': return b.time - a.time;
      case 'time-asc': return a.time - b.time;
      case 'mag-desc': return b.mag - a.mag;
      case 'mag-asc': return a.mag - b.mag;
      default: return b.time - a.time;
    }
  });

  // 桌面端列表
  const panel = document.getElementById('latest-quakes-panel');
  if (panel) {
    const totalQuakesEl = document.getElementById('total-quakes');
    if (totalQuakesEl) totalQuakesEl.textContent = data.length;

    if (data.length === 0) {
      panel.innerHTML = '<div style="padding: 40px; text-align: center; color: rgba(255,255,255,0.4);">暂无数据</div>';
    } else {
      panel.innerHTML = data.map((eq, index) => {
        const magColor = getMagColor(eq.mag);
        const isRecent = (Date.now() - eq.time) < 60 * 60 * 1000;
        const timeDisplay = formatTime(eq.time);
        const province = extractProvince(eq.place);
        const isDomestic = state.currentTab === 'domestic';

        return `
          <div class="latest-quake-item ${index < 3 ? 'highlight' : ''} ${state.selectedId === eq.id ? 'active' : ''}"
               data-id="${eq.id}"
               style="animation-delay: ${index * 0.05}s">
            <div class="latest-quake-rank">${index + 1}</div>
            <div class="latest-quake-content">
              <div class="latest-quake-header">
                <div class="latest-quake-place" title="${eq.place}">
                  ${isDomestic ? `<span class="province-tag">${province}</span>` : ''}
                  ${eq.place}
                </div>
                <div class="latest-quake-mag" style="color: ${magColor}">
                  M${Number(eq.mag ?? 0).toFixed(1)}
                </div>
              </div>
              <div class="latest-quake-bar">
                <div class="latest-quake-bar-fill" style="width: ${Math.min(100, (eq.mag / 8) * 100)}%; background: ${magColor};"></div>
              </div>
              <div class="latest-quake-meta">
                <span class="latest-quake-time ${isRecent ? 'recent' : ''}">${timeDisplay}</span>
                <span>深度 ${Number(eq.depth ?? 0).toFixed(0)}km</span>
              </div>
            </div>
            <div class="latest-quake-glow" style="background: radial-gradient(circle at center, ${magColor}15, transparent 70%);"></div>
          </div>
        `;
      }).join('');

      // 绑定桌面端点击事件
      panel.querySelectorAll('.latest-quake-item').forEach(item => {
        item.addEventListener('click', () => {
          const id = item.dataset.id;
          const allQuakes = [...state.domesticQuakes, ...state.overseasQuakes];
          const eq = allQuakes.find(e => e.id === id);
          if (eq) {
            showDetail(eq);
            // 根据当前地图模式进行定位
            if (state.mapMode === '3d') {
              // 3D：调整相机位置（PC端偏移），使震中点不被右侧列表面板遮挡
              flyToLocationWithOffset(eq.latitude, eq.longitude, 2.2, false);
            } else if (state.map2d) {
              // 2D：飞行到震中位置，弹窗会自动锚定在点位旁边
              focusMap2D(eq, false);
            }
          }
        });
      });
    }
  }

  // 移动端列表
  const mobileList = document.getElementById('mobile-quakes-list');
  if (mobileList) {
    const mobileTotalEl = document.getElementById('mobile-total-quakes');
    const mobileBadgeEl = document.getElementById('mobile-total-badge');
    if (mobileTotalEl) mobileTotalEl.textContent = data.length;
    if (mobileBadgeEl) mobileBadgeEl.textContent = data.length;

    if (data.length === 0) {
      mobileList.innerHTML = '<div style="padding: 40px; text-align: center; color: rgba(255,255,255,0.4);">暂无数据</div>';
    } else {
      mobileList.innerHTML = data.map((eq, index) => {
        const magColor = getMagColor(eq.mag);
        const isRecent = (Date.now() - eq.time) < 60 * 60 * 1000;
        const timeDisplay = formatTime(eq.time);

        return `
          <div class="mobile-quake-item ${state.selectedId === eq.id ? 'active' : ''}"
               data-id="${eq.id}"
               style="animation-delay: ${index * 0.05}s">
            <div class="mobile-quake-mag" style="background: ${magColor}20; color: ${magColor}; border: 1px solid ${magColor}40;">
              ${Number(eq.mag ?? 0).toFixed(1)}
            </div>
            <div class="mobile-quake-info">
              <div class="mobile-quake-place" title="${eq.place}">${eq.place}</div>
              <div class="mobile-quake-meta">
                <span class="mobile-quake-time ${isRecent ? 'recent' : ''}">${timeDisplay}</span>
                <span>深度 ${Number(eq.depth ?? 0).toFixed(0)}km</span>
              </div>
            </div>
          </div>
        `;
      }).join('');

      // 绑定移动端点击事件
      mobileList.querySelectorAll('.mobile-quake-item').forEach(item => {
        item.addEventListener('click', () => {
          const id = item.dataset.id;
          const allQuakes = [...state.domesticQuakes, ...state.overseasQuakes];
          const eq = allQuakes.find(e => e.id === id);
          if (eq) {
            showMobileDetail(eq);
            // 根据当前地图模式进行定位
            if (state.mapMode === '3d') {
              // 3D：调整相机位置（移动端偏移），使震中点不被详情遮挡
              flyToLocationWithOffset(eq.latitude, eq.longitude, 2.2, true);
            } else if (state.map2d) {
              // 2D：调整地图视角，使震中点不被底部弹窗遮挡
              focusMap2D(eq, true);
            }
            // 关闭底部面板
            const mobileBottomSheet = document.getElementById('mobile-bottom-sheet');
            if (mobileBottomSheet) mobileBottomSheet.classList.remove('open');
          }
        });
      });
    }
  }
}

/**
 * 格式化时间
 */
function formatTime(timestamp) {
  const now = Date.now();
  const diff = now - timestamp;
  
  if (diff < 60 * 60 * 1000) {
    const minutes = Math.floor(diff / (60 * 1000));
    return minutes < 1 ? '刚刚' : `${minutes}分钟前`;
  }
  
  const date = new Date(timestamp);
  const today = new Date();
  
  if (date.toDateString() === today.toDateString()) {
    return `今天 ${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`;
  }
  
  return `${date.getMonth() + 1}月${date.getDate()}日 ${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`;
}

/**
 * 提取省份
 */
function extractProvince(place) {
  if (!place) return '未知';
  
  const patterns = [
    /^(北京|天津|上海|重庆)/,
    /^(河北|山西|辽宁|吉林|黑龙江|江苏|浙江|安徽|福建|江西|山东|河南|湖北|湖南|广东|海南|四川|贵州|云南|陕西|甘肃|青海|台湾)/,
    /^(内蒙古|广西|西藏|宁夏|新疆)/,
    /^(香港|澳门)/
  ];
  
  for (const pattern of patterns) {
    const match = place.match(pattern);
    if (match) return match[1];
  }
  
  return '国内';
}

/**
 * 显示详情（桌面端）
 */
function showDetail(eq) {
  state.selectedId = eq.id;

  document.querySelectorAll('.latest-quake-item').forEach(item => {
    item.classList.toggle('active', item.dataset.id === eq.id);
  });

  const magColor = getMagColor(eq.mag);
  const timeStr = new Date(eq.time).toLocaleString('zh-CN');
  const province = extractProvince(eq.place);
  const isDomestic = isDomesticQuake(eq.place);

  const detailBody = document.getElementById('detail-body');
  if (detailBody) {
    detailBody.innerHTML = `
      <div class="detail-mag-section">
        <div class="detail-mag-main">
          <div class="detail-mag-value" style="color: ${magColor}">${Number(eq.mag ?? 0).toFixed(1)}</div>
          <div class="detail-mag-type">${getMagLabel(eq.mag)}</div>
        </div>
        <div class="detail-mag-desc">${getMagDesc(eq.mag)}</div>
      </div>

      <div class="detail-info-grid">
        <div class="detail-info-item span-2">
          <div class="detail-info-icon">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/>
              <circle cx="12" cy="10" r="3"/>
            </svg>
          </div>
          <div class="detail-info-content">
            <div class="detail-info-label">震中位置</div>
            <div class="detail-info-value">
              ${isDomestic ? `<span class="province-tag" style="display: inline-block; margin-right: 8px;">${province}</span>` : ''}
              ${eq.place}
            </div>
          </div>
        </div>

        <div class="detail-info-item">
          <div class="detail-info-icon">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="12" cy="12" r="10"/>
              <path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/>
              <path d="M2 12h20"/>
            </svg>
          </div>
          <div class="detail-info-content">
            <div class="detail-info-label">经纬度</div>
            <div class="detail-info-value">${Number(eq.latitude ?? 0).toFixed(4)}, ${Number(eq.longitude ?? 0).toFixed(4)}</div>
          </div>
        </div>

        <div class="detail-info-item">
          <div class="detail-info-icon">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M12 2L12 22M12 22L18 16M12 22L6 16"/>
            </svg>
          </div>
          <div class="detail-info-content">
            <div class="detail-info-label">震源深度</div>
            <div class="detail-info-value">${Number(eq.depth ?? 0).toFixed(1)} 公里</div>
          </div>
        </div>

        <div class="detail-info-item">
          <div class="detail-info-icon">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M3 20h18M6 20V8m6 12V4m6 16v-9"/>
            </svg>
          </div>
          <div class="detail-info-content">
            <div class="detail-info-label">最大烈度</div>
            <div class="detail-info-value">${eq.intensity != null ? `${eq.intensity} 度（CENC 速报）` : '未测定'}</div>
          </div>
        </div>

        <div class="detail-info-item">
          <div class="detail-info-icon">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="12" cy="12" r="10"/>
              <polyline points="12 6 12 12 16 14"/>
            </svg>
          </div>
          <div class="detail-info-content">
            <div class="detail-info-label">发震时刻</div>
            <div class="detail-info-value time-value">${timeStr}</div>
          </div>
        </div>
      </div>
    `;

    const detailPopup = document.getElementById('detail-popup');
    const overlay = document.getElementById('overlay');
    if (detailPopup) {
      // 先定位到震中点旁边，再显示，避免从屏幕中间跳过去
      positionDetailPopup(eq);
      detailPopup.classList.add('open');
    }
    if (overlay) overlay.classList.add('show');
  }

  // 停止地球自动旋转
  if (state.globe && state.globe.controls) {
    state.globe.controls.autoRotate = false;
  }

  state.isDetailOpen = true;
  startDetailTracking(eq);
}

/**
 * 显示移动端详情
 */
function showMobileDetail(eq) {
  state.selectedId = eq.id;

  document.querySelectorAll('.mobile-quake-item').forEach(item => {
    item.classList.toggle('active', item.dataset.id === eq.id);
  });

  const magColor = getMagColor(eq.mag);
  const timeStr = new Date(eq.time).toLocaleString('zh-CN');
  const province = extractProvince(eq.place);
  const isDomestic = isDomesticQuake(eq.place);

  const mobileDetailBody = document.getElementById('mobile-detail-body');
  if (mobileDetailBody) {
    mobileDetailBody.innerHTML = `
      <div class="mobile-detail-mag">
        <div class="mobile-detail-mag-value" style="color: ${magColor}">${Number(eq.mag ?? 0).toFixed(1)}</div>
        <div class="mobile-detail-mag-info">
          <div class="mobile-detail-mag-label">${getMagLabel(eq.mag)}</div>
          <div class="mobile-detail-mag-desc">${getMagDesc(eq.mag)}</div>
        </div>
      </div>

      <div class="mobile-detail-grid">
        <div class="mobile-detail-info-item span-2">
          <div class="mobile-detail-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/>
              <circle cx="12" cy="10" r="3"/>
            </svg>
          </div>
          <div class="mobile-detail-content">
            <div class="mobile-detail-label">震中位置</div>
            <div class="mobile-detail-value">
              ${isDomestic ? `<span style="color: #00d9a5;">${province}</span> ` : ''}
              ${eq.place}
            </div>
          </div>
        </div>

        <div class="mobile-detail-info-item">
          <div class="mobile-detail-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="12" cy="12" r="10"/>
              <path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/>
              <path d="M2 12h20"/>
            </svg>
          </div>
          <div class="mobile-detail-content">
            <div class="mobile-detail-label">经纬度</div>
            <div class="mobile-detail-value">${Number(eq.latitude ?? 0).toFixed(2)}°, ${Number(eq.longitude ?? 0).toFixed(2)}°</div>
          </div>
        </div>

        <div class="mobile-detail-info-item">
          <div class="mobile-detail-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M12 2L12 22M12 22L18 16M12 22L6 16"/>
            </svg>
          </div>
          <div class="mobile-detail-content">
            <div class="mobile-detail-label">震源深度</div>
            <div class="mobile-detail-value">${Number(eq.depth ?? 0).toFixed(1)} 公里</div>
          </div>
        </div>

        <div class="mobile-detail-info-item">
          <div class="mobile-detail-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M3 20h18M6 20V8m6 12V4m6 16v-9"/>
            </svg>
          </div>
          <div class="mobile-detail-content">
            <div class="mobile-detail-label">最大烈度</div>
            <div class="mobile-detail-value">${eq.intensity != null ? `${eq.intensity} 度（CENC 速报）` : '未测定'}</div>
          </div>
        </div>

        <div class="mobile-detail-info-item">
          <div class="mobile-detail-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="12" cy="12" r="10"/>
              <polyline points="12 6 12 12 16 14"/>
            </svg>
          </div>
          <div class="mobile-detail-content">
            <div class="mobile-detail-label">发震时刻</div>
            <div class="mobile-detail-value time-value">${timeStr}</div>
          </div>
        </div>
      </div>
    `;

    const mobileDetailPopup = document.getElementById('mobile-detail-popup');
    const mobileDetailOverlay = document.getElementById('mobile-detail-popup-overlay');
    if (mobileDetailPopup) mobileDetailPopup.classList.add('open');
    if (mobileDetailOverlay) mobileDetailOverlay.classList.add('open');
  }

  // 停止地球自动旋转，并标记详情弹窗已打开
  if (state.globe && state.globe.controls) {
    state.globe.controls.autoRotate = false;
  }
  state.isDetailOpen = true;
  // 清除可能存在的自动旋转恢复计时器
  if (state.autoRotateTimeout) {
    clearTimeout(state.autoRotateTimeout);
    state.autoRotateTimeout = null;
  }
}

function isDomesticQuake(place) {
  return isDomestic(place);
}

function closeDetail() {
  state.selectedId = null;
  state.selectedEq = null;
  state.isDetailOpen = false;
  stopDetailTracking();
  const detailPopup = document.getElementById('detail-popup');
  const overlay = document.getElementById('overlay');
  if (detailPopup) {
    detailPopup.classList.remove('open');
    detailPopup.style.opacity = '';
    detailPopup.style.pointerEvents = '';
  }
  if (overlay) overlay.classList.remove('show');
  document.querySelectorAll('.latest-quake-item').forEach(item => {
    item.classList.remove('active');
  });
  // 恢复地球自动旋转
  resumeAutoRotate();
}

/**
 * 更新统计
 */
function updateStats() {
  const domestic = state.domesticQuakes.length;
  const overseas = state.overseasQuakes.length;
  const total = domestic + overseas;

  const all = [...state.domesticQuakes, ...state.overseasQuakes];
  const maxMag = all.length > 0 ? Math.max(...all.map(e => e.mag || 0)) : 0;
  const avgMag = all.length > 0 ? all.reduce((a, b) => a + (b.mag || 0), 0) / all.length : 0;
  const avgDepth = all.length > 0 ? all.reduce((a, b) => a + (b.depth || 0), 0) / all.length : 0;

  // 桌面端统计
  const statTotal = document.getElementById('stat-total');
  const statMax = document.getElementById('stat-max');
  const statAvg = document.getElementById('stat-avg');
  const statDepth = document.getElementById('stat-depth');
  const countDomestic = document.getElementById('count-domestic');
  const countOverseas = document.getElementById('count-overseas');

  if (statTotal) statTotal.textContent = total;
  if (statMax) statMax.textContent = maxMag.toFixed(1);
  if (statAvg) statAvg.textContent = avgMag.toFixed(1);
  if (statDepth) statDepth.textContent = avgDepth.toFixed(0) + 'km';
  if (countDomestic) countDomestic.textContent = domestic;
  if (countOverseas) countOverseas.textContent = overseas;

  // 移动端统计
  const mobileStatTotal = document.getElementById('mobile-stat-total');
  const mobileStatMax = document.getElementById('mobile-stat-max');
  const mobileStatAvg = document.getElementById('mobile-stat-avg');
  const mobileStatDepth = document.getElementById('mobile-stat-depth');
  const mobileCountDomestic = document.getElementById('mobile-count-domestic');
  const mobileCountOverseas = document.getElementById('mobile-count-overseas');

  if (mobileStatTotal) mobileStatTotal.textContent = total;
  if (mobileStatMax) mobileStatMax.textContent = maxMag.toFixed(1);
  if (mobileStatAvg) mobileStatAvg.textContent = avgMag.toFixed(1);
  if (mobileStatDepth) mobileStatDepth.textContent = avgDepth.toFixed(0) + 'km';
  if (mobileCountDomestic) mobileCountDomestic.textContent = domestic;
  if (mobileCountOverseas) mobileCountOverseas.textContent = overseas;

  // 更新各时间范围的地震数量统计
  updateTimeRangeCounts();
}

/**
 * 更新各时间范围的地震数量统计（基于日期输入框的时间，考虑震级筛选）
 */
function updateTimeRangeCounts() {
  const endDateInput = document.getElementById('end-date');
  // 使用结束日期作为基准时间（通常是"今天"），按本地时区解析
  const baseTime = parseDateInput(endDateInput?.value, true) ?? Date.now();
  const oneDay = 24 * 60 * 60 * 1000;

  // 获取当前震级筛选条件
  const minMag = parseFloat(document.getElementById('mag-min')?.value ?? document.getElementById('mobile-mag-min')?.value ?? 0) || 0;
  const maxMag = parseFloat(document.getElementById('mag-max')?.value ?? document.getElementById('mobile-mag-max')?.value ?? 10) || 10;

  const filterByMag = (eq) => {
    const mag = eq.mag || 0;
    return mag >= minMag && mag <= maxMag;
  };

  // 计算过去24小时的地震数量（考虑震级筛选）
  const dayCount = state.earthquakes.filter(eq => {
    const eqTime = new Date(eq.time || eq.timeStr).getTime();
    return (baseTime - eqTime <= oneDay) && filterByMag(eq) && passesIntensity(eq);
  }).length;

  // 计算过去7天的地震数量（考虑震级筛选）
  const weekCount = state.earthquakes.filter(eq => {
    const eqTime = new Date(eq.time || eq.timeStr).getTime();
    return (baseTime - eqTime <= 7 * oneDay) && filterByMag(eq) && passesIntensity(eq);
  }).length;

  // 计算过去30天的地震数量（考虑震级筛选）
  const monthCount = state.earthquakes.filter(eq => {
    const eqTime = new Date(eq.time || eq.timeStr).getTime();
    return (baseTime - eqTime <= 30 * oneDay) && filterByMag(eq) && passesIntensity(eq);
  }).length;

  // 更新DOM
  const dayEl = document.getElementById('count-day');
  const weekEl = document.getElementById('count-week');
  const monthEl = document.getElementById('count-month');

  if (dayEl) dayEl.textContent = dayCount;
  if (weekEl) weekEl.textContent = weekCount;
  if (monthEl) monthEl.textContent = monthCount;
}

/**
 * 刷新数据
 */
async function refreshData() {
  const btn = document.getElementById('refresh-btn');
  btn.style.animation = 'spin 1s linear';
  await loadEarthquakeData();
  setTimeout(() => btn.style.animation = '', 1000);
}

/**
 * 启动自动刷新
 */
function startAutoRefresh() {
  state.refreshInterval = setInterval(() => {
    loadEarthquakeData();
  }, 60000);
}

function showLoading(show) {
  state.isLoading = show;
  document.getElementById('loading-overlay').style.display = show ? 'flex' : 'none';
}

/**
 * HTML 转义，避免外部抓取内容注入页面
 */
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[ch]));
}

/**
 * 加载国家级媒体官方报道（人民网 / 中国地震局）
 * 接口不可用时静默隐藏面板，不影响主流程
 */
/**
 * 展开 / 收起官方报道面板
 */
function setNewsOpen(open) {
  state.newsOpen = open;
  const panel = document.getElementById('news-panel');
  if (panel) panel.hidden = !open;

  ['news-toggle', 'mobile-news-toggle'].forEach((id) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.classList.toggle('active', open);
    btn.setAttribute('aria-pressed', String(open));
  });
  if (open) loadNews(); // 打开时按需加载一次，避免首屏就请求
}

/**
 * 更新新闻按钮上的条数提示
 */
function updateNewsBadge(count) {
  state.newsCount = count;

  ['news-badge', 'mobile-news-badge'].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = count > 99 ? '99+' : String(count);
    el.hidden = count === 0;
  });

  // 按钮始终可点：即使暂无报道，也能打开面板看到空状态提示
  ['news-toggle', 'mobile-news-toggle'].forEach((id) => {
    const btn = document.getElementById(id);
    if (btn) btn.disabled = false;
  });
}

async function loadNews() {
  const list = document.getElementById('news-list');
  if (!list) return;

  try {
    const response = await fetch('/api/news', {
      headers: { Accept: 'application/json' }
    });
    if (!response.ok) throw new Error('HTTP ' + response.status);

    const data = await response.json();
    const items = Array.isArray(data.items) ? data.items : [];

    if (items.length === 0) {
      list.innerHTML = '<div class="news-empty">暂无相关灾情报道<br><span>将自动持续更新</span></div>';
      updateNewsBadge(0);
      return;
    }

    list.innerHTML = items.map((item) => `
      <a class="news-item" href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">
        <div class="news-item-title">${escapeHtml(item.title)}</div>
        <div class="news-item-meta">
          <span class="news-source-badge">${escapeHtml(item.source)}</span>
          <span>${escapeHtml(formatTime(item.publishedAt))}</span>
        </div>
      </a>
    `).join('');

    updateNewsBadge(items.length);
  } catch (error) {
    console.warn('官方报道加载失败:', error.message);
    list.innerHTML = '<div class="news-empty">报道暂时不可用<br><span>请稍后重试</span></div>';
    updateNewsBadge(0);
  }
}

function showError(message) {
  console.error(message);
  const errorDiv = document.createElement('div');
  errorDiv.style.cssText = `
    position: fixed;
    top: 80px;
    left: 50%;
    transform: translateX(-50%);
    background: #ff2d55;
    color: white;
    padding: 12px 24px;
    border-radius: 8px;
    z-index: 10000;
    font-size: 14px;
    box-shadow: 0 4px 20px rgba(255,45,85,0.4);
  `;
  errorDiv.textContent = message;
  document.body.appendChild(errorDiv);
  setTimeout(() => errorDiv.remove(), 3000);
}

// 工具函数
/**
 * 震级分类（依据中国地震局公布的震级划分口径）
 * 弱震 < 3.0 ≤ 有感地震 < 4.5 ≤ 中强震 < 6.0 ≤ 强震 < 7.0 ≤ 大地震 < 8.0 ≤ 巨大地震
 */
const MAGNITUDE_LEVELS = [
  { min: 0,   label: '弱震',     color: '#00d9a5', desc: '震级小于 3.0 级，人们一般不易觉察' },
  { min: 3.0, label: '有感地震', color: '#00a8e8', desc: '3.0–4.5 级，室内多数人能感觉到，一般不会造成破坏' },
  { min: 4.5, label: '中强震',   color: '#ffcc00', desc: '4.5–6.0 级，可造成器皿倾倒、房屋轻微损坏' },
  { min: 6.0, label: '强震',     color: '#ff9500', desc: '6.0–7.0 级，可造成地面裂缝、房屋破坏' },
  { min: 7.0, label: '大地震',   color: '#ff6b35', desc: '7.0–8.0 级，可造成房屋倒塌、地面严重破坏' },
  { min: 8.0, label: '巨大地震', color: '#ff2d55', desc: '8.0 级及以上，可造成毁灭性破坏' }
];

function getMagnitudeLevel(mag) {
  const m = Number(mag) || 0;
  for (let i = MAGNITUDE_LEVELS.length - 1; i >= 0; i--) {
    if (m >= MAGNITUDE_LEVELS[i].min) return MAGNITUDE_LEVELS[i];
  }
  return MAGNITUDE_LEVELS[0];
}

function getMagColor(mag) {
  return getMagnitudeLevel(mag).color;
}

function getMagLabel(mag) {
  return getMagnitudeLevel(mag).label;
}

function getMagDesc(mag) {
  return getMagnitudeLevel(mag).desc;
}

/**
 * 获取2D地图标记大小（根据震级）
 */
function getMap2DMarkerSize(mag) {
  const m = mag || 0;
  if (m < 3.0) return 6;
  if (m < 4.5) return 8;
  if (m < 6.0) return 10;
  if (m < 7.0) return 12;
  if (m < 8.0) return 14;
  return 18;
}

/**
 * 创建2D地图标记HTML
 */
function createMap2DMarkerHTML(eq, size, color, animDuration) {
  const mag = eq.mag || 0;
  const ringCount = mag >= 5 ? 3 : mag >= 4 ? 2 : 1;

  let ringsHtml = '';
  for (let i = 0; i < ringCount; i++) {
    const delay = (i * 0.8).toFixed(1);
    ringsHtml += `
      <div class="quake-ripple"
           style="--ripple-color: ${color};
                  --anim-duration: ${animDuration}s;
                  --anim-delay: ${delay}s;">
      </div>
    `;
  }

  return `
    <div style="position: relative; width: 100%; height: 100%;">
      <div style="
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        width: ${size}px;
        height: ${size}px;
        background: ${color};
        border-radius: 50%;
        box-shadow: 0 0 10px ${color}80;
        z-index: 2;
      "></div>
      ${ringsHtml}
    </div>
  `;
}

/**
 * 创建2D地图标记
 */
function createMap2DMarker(eq) {
  if (!isValidCoordinate(eq.latitude, eq.longitude)) return null;

  const mag = eq.mag || 0;
  const color = getMagColor(mag);
  const size = getMap2DMarkerSize(mag);

  // 计算时间因子
  const hoursAgo = (Date.now() - eq.time) / (1000 * 60 * 60);
  const timeFactor = Math.max(0.3, Math.min(1, 1 - hoursAgo / 24));
  const animDuration = (3 - timeFactor * 2).toFixed(1);

  // 创建标记DOM元素
  const el = document.createElement('div');
  el.className = 'earthquake-marker';
  el.style.width = `${size * 2.5}px`;
  el.style.height = `${size * 2.5}px`;
  el.innerHTML = createMap2DMarkerHTML(eq, size, color, animDuration);

  // 创建 Mapbox 标记
  const marker = new mapboxgl.Marker({
    element: el,
    anchor: 'center'
  }).setLngLat([eq.longitude, eq.latitude]);

  // 绑定点击事件
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    state.selectedId = eq.id;

    // 高亮列表项
    document.querySelectorAll('.latest-quake-item, .mobile-quake-item').forEach(item => {
      item.classList.toggle('active', item.dataset.id === eq.id);
    });

    // 显示详情
    const isMobile = checkMobile();
    if (isMobile) {
      showMobileDetail(eq);
      // 移动端：调整地图视角，使震中点不被底部弹窗遮挡
      focusMap2D(eq, true);
    } else {
      showDetail(eq);
    }
  });

  return marker;
}

/**
 * 渲染2D地图标记
 */
function renderMap2DMarkers(quakes) {
  if (!state.map2d) return;

  const map = state.map2d;

  // 清除所有现有标记
  map.markers.forEach(marker => {
    marker.remove();
  });
  map.markers = [];

  // 添加新标记
  const sorted = [...quakes].sort((a, b) => (b.mag || 0) - (a.mag || 0));

  sorted.forEach(eq => {
    if (!isValidCoordinate(eq.latitude, eq.longitude)) return;

    const marker = createMap2DMarker(eq);
    if (marker) {
      marker.addTo(map);
      map.markers.push(marker);
    }
  });
}

// 启动
init();
