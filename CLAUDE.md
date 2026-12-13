# TripTrace — 旅行照片地图

> 自动提取 GPS → 噪音过滤 → 时空聚类 → 交互地图。精简为纯旅行地图核心。

## 当前实现补充

- 地图页通过 `GET /api/trips/map` 读取行程快照，在 `client/src/utils/journeys.ts` 统一筛选站点、照片和路线。
- 生活圈逐张判断，修改地点后可手动重新分类。聚类使用配置的距离和时间间隔，单次事务替换行程。
- 归档通过 `photo_archives` 按照片 ID 关联。上传以任务 ID 区分进度，后台分类、聚类和整理结束后才发送最终结果。
- 测试命令为 `npm --prefix server test`。历史更新记录中的旧版计划或参数仅供参考。

## 架构

```
app/
├── client/              # React + Vite 前端 (port 5173)
│   └── src/
│       ├── api/client.ts         # 后端 API 调用
│       ├── utils/coord.ts        # WGS-84 → GCJ-02 坐标转换
│       ├── components/
│       │   ├── Map/TripMap.tsx    # 地图主组件 (Leaflet + 高德/OSM 双层瓦片)
│       │   ├── Sidebar/          # TripCard, TripList, PhotoLightbox
│       │   ├── Settings/         # HomePicker, FilterConfig, ClusterSettings, StoragePanel
│       │   ├── Album/            # PhotoGrid, TripSummary
│       │   └── Upload/           # DropZone, ProgressBar
│       ├── pages/                # MapView, UploadPage, AlbumDetail
│       └── hooks/                # usePhotos, useTrips, useUpload
├── server/              # Express + TypeScript 后端 (port 3001)
│   └── src/
│       ├── index.ts
│       ├── routes/               # upload, photos, trips, stops, filter, storage
│       ├── services/
│       │   ├── exif.service.ts        # EXIF/GPS 解析 (exifreader v4)
│       │   ├── cluster.service.ts     # 时空聚类 + 同城合并 + 中转过滤
│       │   ├── noise-filter.service.ts # 噪音过滤 (圈内日常/圈外旅行)
│       │   ├── filter-store.service.ts # 家位置 + 过滤配置存储
│       │   ├── geocode.service.ts     # 离线逆地理 (~450中国城市 + ~80国外)
│       │   └── storage-optimizer.service.ts
│       ├── core/
│       │   ├── storage.ts
│       │   └── image-utils.ts     # 图片格式检测 + 尺寸解析
│       ├── db/
│       │   ├── connection.ts      # sql.js WASM 数据库
│       │   ├── schema.ts
│       │   └── queries.ts
│       └── types.ts
└── start.bat             # 一键启动
```

## 数据流

```
上传 → 解压 → EXIF解析 → GPS预检(无GPS丢弃) → 入库
                                                    ↓
地图展示 ← 聚类 ← 同城合并(80km) ← 噪音过滤(圈内日常/圈外旅行)
              ↓                            ↓
         离线城市匹配                   家位置(多圈层)
         (450+中国城市)                 (家/学校/公司/老家)
```

## 核心技术

| 层 | 技术 |
|----|------|
| 前端 | React 18, Leaflet + react-leaflet, 高德+OSM双层瓦片, EventSource(SSE) |
| 后端 | Express 4, TypeScript 5, tsx |
| 数据库 | sql.js (SQLite WASM, `server/data/triptrace.db`) |
| EXIF | exifreader 4.24 |
| 坐标 | WGS-84 → GCJ-02 自动转换 |
| 地图 | 高德(国内) + OpenStreetMap(国外后备) |

## 关键配置

- **家位置**: `home_locations` 表，支持多个，每个可单独设半径(1~30km)
- **过滤规则**: 圈内=日常，圈外=旅行（简洁二分法）
- **聚类**: tripGapHours=72, stopRadiusKm=50, 中转<2张过滤, 同名80km内合并
- **SSE进度**: `/api/upload/progress` (实时) + `/api/upload/progress/status` (JSON轮询)

---

## 更新日志

### 2026-06-24 — 坐标转换 + 国际地图

- **WGS→GCJ**: 新增 `utils/coord.ts`，全地图组件应用转换（TripMap, AlbumDetail）
- **双层瓦片**: OSM底层(全球) + 高德顶层(中国)，出国自动切换
- **简化过滤**: 噪音过滤从三重评分制改为简单二分（圈内日常/圈外旅行）
- **同城合并**: 加80km距离限制，避免海南环岛被合并成一站
- **中转过滤**: 从<3张降到<2张，武汉等数据恢复
- **默认阈值**: travel_pass_score: 40, travel_doubt_score: 20

### 2026-06-24 — UI 交互改进

- **PhotoLightbox**: 点缩略图→全屏大图，键盘←→切换，Esc关闭
- **年份显示**: TripCard 日期格式改为 `2025/12/26 - 1/3`
- **合并站点**: 从单击改为右键触发，避免误触
- **地图高亮**: 选中trip线条粗亮(opacity 1)，其他极淡(opacity 0.08)；标记点大小/颜色区分
- **删除旧右键菜单**: 拆分旅行功能暂时移除

### 2026-06-24 — 精简为纯旅行地图

- 删除 classify/documents/ocr/checkpoint 路由
- 删除 ocr/classifier/naming/checkpoint/summary/export 服务
- 删除前端 ClassifyPage + Classify 组件 + 顶部导航
- 重写 upload.ts: GPS预检(无GPS丢弃)，去OCR/文档分类
- 卸载 tesseract.js

### 2026-06-24 — GPS 解析修复 (关键)

- exifreader v4 `description` 字段是数字而非字符串 → 所有GPS静默失败
- 新增处理: `typeof description === 'number'`、有理数对、十进制字符串
- GPS方向ref兼容 `"North latitude"` 全称
- `POST /api/photos/rescan-gps` 一键重扫
- `GET /api/trips/diag` 诊断端点

### 2026-06-24 — 离线城市库

- 中国城市 ~450个（所有地级市+主要县级市+景点）
- 国外城市 ~80个（首都+旅游城市），显示 "日本 · 东京"
- 纯离线匹配，0.5°阈值
- 西安郊区坐标(长安/鄠邑/临潼)全部映射为"西安"

### 2026-06-24 — 地图修复

- Leaflet CSS 引入
- 瓦片源: OSM → 高德
- 默认 stopRadiusKm: 30→50, tripGapHours: 48→72

### 2026-06-23 — 基础设施

- sql.js PRAGMA 内存优化 (cache_size, mmap_size)
- Node.js --max-old-space-size=4096
- SSE 快照回放 + JSON 轮询兜底
- worker池并行创建(4个/批)
- releaseWorker finally修复
- 解压进度日志
