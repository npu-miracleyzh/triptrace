# PhotoGallery 项目设计文档

## 一、项目概述

### 1.1 项目名称
**PhotoGallery** —— 智能照片管理：旅行地图（TripMap）+ 文档分类（DocuClassify）

### 1.2 项目定位
智能照片/文档管理工具。上传文件后自动分流：
- **照片** → EXIF 解析 → 噪音过滤（旅行/日常） → 时空聚类 → 地图可视化 → AI 旅行总结
- **文档** → OCR 文字提取 → 关键词分类 → 归档到分类目录
- **视频** → 单独存放，待后续接入

### 1.3 实际技术栈

| 层级 | 技术 |
|------|------|
| 前端 | React 18 + TypeScript + Vite 6 |
| 地图 | Leaflet + react-leaflet + leaflet.markercluster |
| 后端 | Node.js + Express + TypeScript |
| 数据库 | SQLite (sql.js) |
| EXIF | exifreader（纯 JS） |
| OCR 在线 | DeepSeek Vision API（可选） |
| OCR 离线 | Umi-OCR（Paddle 版，本地命令行调用） |
| 图片处理 | sharp（缩略图） |
| AI 总结 | DeepSeek Chat API |

---

## 二、核心功能

### 2.1 上传处理管线

```
上传文件（/api/upload）
  ├─ zip? → 解压（adm-zip <2GB / tar >2GB）
  ├─ 视频? (.mp4/.mov/.avi ...) → 移到 videos/
  └─ 图片 → OCR 文字提取
              ├─ DeepSeek Vision API（有 Key 时）
              └─ Umi-OCR 本地（无 Key 时，D:\Tool\Umi-OCR_Paddle_v2.1.5\Umi-OCR.exe）
              ↓
              文档关键词匹配（发票/合同/证件/票据/笔记/报告 ...）
              ├─ 命中 → 归档到 documents/<类别>/
              └─ 未命中 → EXIF 解析 → photos 表 → 缩略图（thumbnails/）
                          ↓
                      全部图片处理完后：
                          ↓
                      噪音过滤 → travel / daily / doubt
                          ↓
                      时空聚类 → trips / stops（仅 travel 照片）
                          ↓
                      归档 photos/ → travel/日期/ 或 daily/日期/

处理已有文件（/api/upload/process-local）：
  - 支持单文件 { filename } 或批量 { filenames: [] }
  - 流程与上传相同（跳过上传传输步骤）
  - 自动去重：file_path 已入库则跳过
```

### 2.2 噪音过滤（旅行/日常分类）

三重加权评分，逐日计算（总分 0-100）：

| 维度 | 权重 | 逻辑 |
|------|------|------|
| 过夜检测 | 50% | 是否有照片在 22:00-05:00，且距离家位置 >10km |
| 日间轨迹 | 30% | 当日累计移动距离 vs 基准 15km |
| 地理分散度 | 20% | 凸包面积 vs 基准 5km² |

- 在家附近（<2km）→ 总分 × 0.3
- 照片数 < 5 → 按比例缩减
- 总分 ≥ 60 → travel / ≥ 30 → doubt / < 30 → daily

### 2.3 时空聚类（Trip/Stop 双层）

**第一层 - Trip（旅行边界）**：按时间间隔切分，相邻照片时间差 >48h → 新 Trip

**第二层 - Stop（城市/站点）**：Trip 内按空间密度聚类（DBSCAN，半径 30km）

数据结构：
- `trips` — id, time_start, time_end, total_photos, overall_summary
- `stops` — id, trip_id, city_name, center_lat/lng, photo_count, stop_summary
- `photos` — ... + trip_id + stop_id

### 2.4 文档分类（DocuClassify）

15 个预定义类别：发票、合同、证件、票据、笔记、报告、说明书、证书、银行、医疗、教育、交通、餐饮、名片、屏幕截图

分类策略（EnsembleClassifier）：
1. RuleBasedClassifier — 关键词匹配（始终可用）
2. ApiClassifier — DeepSeek API（可选）
3. 综合两者取最高置信度

归档：`documents/<类别>/YYYYMMDD_类别_关键词_序号.ext`

### 2.5 地图展示（TripMap）

- 全屏 Leaflet 地图 + 侧边栏旅行列表
- 不同 Trip 不同颜色
- 点聚合（MarkerCluster）
- 时间滑块筛选
- 照片 Lightbox 查看
- 手动合并/拆分 Stop、拆分 Trip

---

## 三、目录结构

```
app/
├── client/                  # React 前端 (Vite)
│   └── src/
│       ├── api/client.ts    # API 调用（XHR 上传 + fetch）
│       ├── hooks/useUpload.ts
│       ├── pages/           # UploadPage, TripMapPage, ClassifyPage ...
│       ├── components/      # DropZone, ProgressBar, ...
│       └── styles/index.css
├── server/                  # Express 后端
│   └── src/
│       ├── index.ts         # 入口
│       ├── routes/          # upload, photos, trips, classify, filter ...
│       ├── services/        # exif, ocr-text, classifier, noise-filter, cluster ...
│       ├── db/              # schema, queries, connection
│       ├── core/storage.ts  # 目录定义 + 工具函数
│       └── types.ts
├── uploads/                 # 上传暂存区（multer 写入 → 处理后移走）
├── photos/                  # 已处理照片归档
│   ├── travel/YYYY-MM-DD/
│   ├── daily/YYYY-MM-DD/
│   └── doubt/
├── videos/                  # 视频（待接入）
├── documents/               # 文档归档（按类别分目录）
├── thumbnails/              # 缩略图缓存
└── start.bat                # 一键启动
```

---

## 四、API 概要

| 方法 | 路径 | 说明 |
|------|------|------|
| POST | /api/upload | 上传文件（multipart, max 500 files） |
| POST | /api/upload/process-local | 处理 uploads/ 中已有文件（支持批量） |
| GET | /api/upload/local-files | 列出 uploads/ 中未处理的文件 |
| GET | /api/photos | 所有照片 |
| GET | /api/photos/geotagged | 有 GPS 的照片 |
| PATCH | /api/photos/:id | 手动修改经纬度/时间 |
| DELETE | /api/photos/:id | 删除照片 |
| GET | /api/trips | 所有旅行 |
| GET | /api/trips/:id | 旅行详情（含 stops + photos） |
| POST | /api/trips/recluster | 重新聚类（可调参数） |
| POST | /api/trips/:id/split | 拆分旅行 |
| POST | /api/trips/:id/merge | 合并两个 Stop |
| GET/PATCH | /api/filter/config | 噪音过滤配置 |
| POST | /api/filter/run | 执行噪音过滤 |
| POST | /api/classify | 单张文档分类 |
| POST | /api/classify/batch | 批量文档分类 |
| GET | /api/classify/stats | 文档分类统计 |
| GET | /api/storage/stats | 存储空间统计 |

---

## 五、环境变量

| 变量 | 说明 | 默认值 |
|------|------|--------|
| DEEPSEEK_API_KEY | DeepSeek API Key（OCR + AI总结） | 无 |
| DEEPSEEK_BASE_URL | API 地址 | https://api.deepseek.com |
| UMIOCR_PATH | Umi-OCR 可执行文件路径 | D:\Tool\Umi-OCR_Paddle_v2.1.5\Umi-OCR.exe |
| PORT | 后端端口 | 3001 |
