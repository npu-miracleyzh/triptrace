# 旅迹 · TripTrace

把带定位的照片整理成旅行地图。照片、EXIF 解析、生活圈过滤和城市匹配都在本地处理。地图底图需要联网，瓦片服务商会收到浏览区域的请求。

## 运行当前版本

项目根目录下首次安装运行 `npm run install:all`，已有依赖时运行 `npm run dev`。Windows 也可以双击 [start.bat](./start.bat)。前端使用 [localhost:5173](http://localhost:5173/tripmap)，后端使用 3001 端口。本次验证使用 Node.js 24。

1. 在「设置」中添加家、公司等常去地点，按需调整各自的半径。也可以先跳过。
2. 导入原图、文件夹或 ZIP。无定位的照片跳过，缺失拍摄时间时使用文件修改时间。单次表单最多 500 个文件。直接处理服务器 uploads 里的 ZIP 会保留原包，重复处理会产生重复照片。
3. 相邻照片相隔超过 72 小时会拆成两段旅行。默认站点聚合半径 50 km，每站至少保留两张照片。连续同名且距离小于 80 km 的站点会合并。调整聚类参数仅影响本次手动重建。
4. 按城市搜索完整行程，按日期缩小照片范围。选中卡片查看站点，点击缩略图浏览大图。合并操作影响完整站点。
5. 修改生活圈后，在设置中选择「重新分类并生成行程」。圈内照片划入日常，同日的圈外照片仍可参与旅行。重算会保留手动标记的照片。导入新照片、手动纠正和重新聚类都会重建行程，之前手动合并的站点可能被拆开。

## 数据与验证

- 首次运行新版前建议备份 `server/data`、`server/photos`、`server/uploads` 和 `server/archives`。新版会为有记录的旧 ZIP 补建按照片查询的索引。归档为可选操作，校验 ZIP 并保存索引后才会移除已打包的散装副本。
- `GET /api/trips/map` 一次返回行程、站点和关联的旅行照片。上传接口返回 202 后，用任务 ID 核对进度，收到最终结果才算完成。
- 构建前后端分别运行 `npm --prefix client run build` 和 `npm --prefix server run build`。运行 `npm --prefix server test` 执行回归测试，测试数据库在内存中。

---

## 历史设计文档

以下为旧版 PhotoGallery 方案，供追溯设计使用。文档分类、OCR、AI 总结、游记导出和加权评分不属于当前版本。启动方式、参数及行为以本文开头为准。

# 📸 PhotoGallery

> 智能照片管理套件：旅行地图(TripMap) + 文档分类(DocuClassify)  
> *基于 Vibe Coding 方式开发 | AI 驱动 · 隐私优先*

---

## 目录

1. [项目概述](#1-项目概述)
2. [核心目标](#2-核心目标)
3. [技术架构](#3-技术架构)
4. [实现过程](#4-实现过程)
5. [核心算法](#5-核心算法)
6. [功能模块](#6-功能模块)
7. [API 文档](#7-api-文档)
8. [数据库设计](#8-数据库设计)
9. [快速启动](#9-快速启动)
10. [配置说明](#10-配置说明)
11. [开发路线](#11-开发路线)

---

## 1. 项目概述

### 1.1 项目定位

**PhotoGallery** 是一个智能照片管理工具，包含两个子功能：

- **🗺️ TripMap（旅行地图）**：用户上传旅行照片后，系统自动从 EXIF 数据中提取经纬度和拍摄时间，通过**生活噪音过滤器**筛除日常照片，再通过**双层时空聚类算法**将旅行照片按事件自动分组，在地图上可视化展示旅行路线，并由 AI 自动生成旅行文字总结。
- **📄 DocuClassify（文档分类）**：上传文档类图片（发票、合同、证件等），系统自动 OCR 提取文字，通过**关键词规则 + AI** 智能分类，生成语义化文件名并按类别归档。

### 1.2 核心价值

| 价值点 | 说明 |
|--------|------|
| 🤖 **自动化** | 无需手动整理，上传即归类 |
| 🗺️ **可视化** | 地图上直观呈现旅行足迹与路线 |
| ✍️ **智能化** | AI 生成旅行总结，赋予照片叙事性 |
| 🔍 **差异化** | 超越普通图库的"只看不组织"，真正做到"看完即懂" |
| 🔒 **隐私优先** | 所有处理在本地完成，不上传照片到第三方 |

### 1.3 设计理念 — Vibe Coding

按照 Vibe Coding 的理念，开发主体是 AI，人负责提出需求和审核结果。技术栈选择以 **AI 擅长、生态成熟、快速迭代** 为标准：

- 全栈 TypeScript，单一语言降低复杂度
- 纯 JS 依赖，零原生编译（sql.js 替代 better-sqlite3）
- 模块化架构，服务层与路由层分离
- 所有算法参数可调，用户可干预纠错

---

## 2. 核心目标

### 2.1 解决的核心问题

1. **照片混乱**：旅行照片与日常拍照混在一起，无法自动区分
2. **缺乏叙事**：普通图库只看缩略图，看不到"旅程故事"
3. **手动整理耗时**：手动分类照片是重复劳动
4. **空间记忆模糊**：记不清某张照片是在哪个城市拍的

### 2.2 项目目标

```
目标 1: 自动从 EXIF 中提取 GPS 坐标和拍摄时间
目标 2: 智能过滤日常噪音，只保留真正的旅行照片
目标 3: 按时间和空间自动将照片聚类为"旅行事件"
目标 4: 在地图上可视化旅行路线和照片分布
目标 5: AI 自动生成每段旅行的文字总结
目标 6: 支持用户手动纠错和个性化调参
```

---

## 3. 技术架构

### 3.1 技术栈

| 层级 | 技术 | 选型理由 |
|------|------|----------|
| 前端框架 | React 18 + TypeScript | AI 生成效率高，生态丰富 |
| 构建工具 | Vite 6 | 极速 HMR |
| 地图渲染 | Leaflet.js + react-leaflet | 开源轻量，聚类插件成熟 |
| 地图聚合 | leaflet.markercluster | 缩放时自动聚合/展开标记 |
| 后端框架 | Express 4 + TypeScript | 统一语言，生态成熟 |
| 运行时 | tsx (TypeScript Execute) | 开发时热重载 |
| 数据库 | SQLite (sql.js) | 零配置，纯 JS，无原生依赖 |
| EXIF 解析 | exifreader | 纯 JS，支持 HEIC/WebP |
| ZIP 解压 | adm-zip | 纯 JS |
| 逆地理编码 | OpenStreetMap Nominatim | 免费，无需 API Key |
| AI 总结 | DeepSeek API | 高性价比中文模型 |
| 场景识别 | ONNX / DeepSeek Vision | 支持本地 GPU + 云端 |

### 3.2 系统架构图

```
┌──────────────────────────────────────────────────────────────────┐
│                          前端层 (React + Vite)                    │
│  ┌────────┐ ┌────────┐ ┌──────────┐ ┌────────┐ ┌───────────┐  │
│  │ 上传页 │ │ 地图页 │ │ 旅行列表 │ │ 相册页 │ │ 日常存档  │  │
│  │ DropZone│ │Leaflet │ │TripCards │ │PhotoGrid│ │DailyArchive│  │
│  └────────┘ └────────┘ └──────────┘ └────────┘ └───────────┘  │
└──────────────────────────────────────────────────────────────────┘
                                │ HTTP / WebSocket
                                ▼
┌──────────────────────────────────────────────────────────────────┐
│                        API 网关层 (Express)                       │
│   /api/upload  /api/photos  /api/trips  /api/stops               │
│   /api/filter  /api/ocr                                          │
└──────────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌──────────────────────────────────────────────────────────────────┐
│                         业务逻辑层 (Services)                     │
│  ┌──────────┐ ┌──────────┐ ┌───────────┐ ┌──────────┐          │
│  │ EXIF解析 │ │ 噪音过滤 │ │ 时空聚类  │ │ AI总结   │          │
│  │exifreader│ │三重评分  │ │DBSCAN+Hav │ │DeepSeek  │          │
│  └──────────┘ └──────────┘ └───────────┘ └──────────┘          │
│  ┌──────────┐ ┌──────────┐ ┌───────────┐ ┌──────────┐          │
│  │ 逆地理   │ │ OCR/场景 │ │ 游记导出  │ │ 去重服务 │          │
│  │Nominatim │ │ONNX/Vis  │ │HTML生成   │ │连拍过滤  │          │
│  └──────────┘ └──────────┘ └───────────┘ └──────────┘          │
└──────────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌──────────────────────────────────────────────────────────────────┐
│                          数据层 (SQLite)                          │
│  ┌─────────┐ ┌──────────┐ ┌────────────┐ ┌──────────────────┐  │
│  │ photos  │ │  trips   │ │   stops    │ │photo_classifi…   │  │
│  │          │ │          │ │            │ │(travel/daily)    │  │
│  └─────────┘ └──────────┘ └────────────┘ └──────────────────┘  │
│  ┌──────────────┐ ┌────────────┐ ┌───────────────┐              │
│  │ filter_config│ │home_loc…   │ │feedback_samples│             │
│  └──────────────┘ └────────────┘ └───────────────┘              │
└──────────────────────────────────────────────────────────────────┘
```

### 3.3 数据流

```
1. 用户拖入照片/ZIP/文件夹
2. 后端接收 → 存为临时文件
3. 若为 ZIP → 解压提取所有图片
4. 异步解析 EXIF → 提取 {lat, lng, time, device}
5. 生活噪音过滤器 → 三重评分 → 分类为 travel/daily/doubt
6. 旅行照片进入聚类 → Trip 边界切割 → DBSCAN Stop 分组
7. 逆地理编码 → 获取每个 Stop 的城市名
8. AI 生成两级总结 → Trip 全程 + Stop 站点
9. 前端实时更新 → 地图标记 + 路线 + 侧边栏列表
10. 用户可手动纠错 → 合并/拆分/重新分类 → 系统学习
```

---

## 4. 实现过程

### 4.1 开发方法

本项目采用 **Vibe Coding** 方法：AI 作为主要编码者，人类负责需求定义、设计审核和结果验证。开发过程分为四个阶段，每阶段聚焦一组可验证的功能。

### 4.2 Phase 1 — MVP 基础功能

**时间**: 1 个会话  
**目标**: 跑通上传 → 解析 → 聚类 → 展示的完整链路

| 步骤 | 实现内容 | 关键文件 |
|------|----------|----------|
| 项目脚手架 | monorepo + tsconfig + 依赖安装 | `package.json`, `tsconfig.base.json` |
| 数据库 | SQLite schema (trips/stops/photos) | `server/src/db/schema.ts` |
| 文件上传 | multer + 临时存储 | `server/src/routes/upload.ts` |
| EXIF 解析 | GPS 坐标 + 拍摄时间 + 设备 | `server/src/services/exif.service.ts` |
| 时空聚类 | 双层聚类（时间切分 + DBSCAN） | `server/src/services/cluster.service.ts` |
| 前端框架 | Vite + React + Router | `client/src/App.tsx` |
| 地图展示 | Leaflet + MarkerCluster + 路线连线 | `client/src/components/Map/TripMap.tsx` |
| 上传页面 | 拖拽上传 + 进度条 | `client/src/pages/UploadPage.tsx` |
| 侧边栏 | Trip 卡片 + Stop 展开 | `client/src/components/Sidebar/` |

**验证标准**: 上传含 GPS 的照片 → 自动聚类 → 地图显示标记和路线 → 侧边栏显示旅行列表

### 4.3 Phase 2 — 核心功能完善

**时间**: 1 个会话  
**目标**: 逆地理编码 + AI 总结 + 可调参数 + ZIP/文件夹支持

| 步骤 | 实现内容 | 关键文件 |
|------|----------|----------|
| 逆地理编码 | OpenStreetMap Nominatim (免费) | `server/src/services/geocode.service.ts` |
| AI 总结 | DeepSeek API 两级生成 (Trip + Stop) | `server/src/services/summary.service.ts` |
| 聚类参数 | UI 滑块 (T_gap: 4h~7天, radius: 5~200km) | `client/src/components/Settings/ClusterSettings.tsx` |
| ZIP 上传 | adm-zip 解压 + 递归提取图片 | `server/src/routes/upload.ts` |
| 文件夹上传 | webkitGetAsEntry 递归读取 | `client/src/components/Upload/DropZone.tsx` |
| 场景识别 | 本地 ONNX + DeepSeek Vision 回退 | `server/src/services/ocr.service.ts` |

**验证标准**: 上传 ZIP → 自动解压聚类 → Stop 显示城市名 → AI 生成总结 → 参数滑块可调

### 4.4 Phase 3 — 体验优化

**时间**: 1 个会话  
**目标**: 手动纠错 + 导出 + 时间筛选 + 响应式

| 步骤 | 实现内容 | 关键文件 |
|------|----------|----------|
| 合并 Stop | 点击合并 + 数据库更新 | `server/src/routes/trips.ts` (merge) |
| 拆分 Trip | 右键菜单拆分 | `client/src/components/Sidebar/TripCard.tsx` |
| 编辑 GPS | 照片编辑弹窗 (经纬度 + 时间) | `client/src/pages/AlbumDetail.tsx` |
| HTML 导出 | 完整游记 HTML 页面生成 | `server/src/services/export.service.ts` |
| 时间滑块 | 地图上按时间段筛选照片 | `client/src/components/Map/TripMap.tsx` (TimeSlider) |
| 响应式 | 移动端适配 (768px + 480px) | `client/src/styles/index.css` |

**验证标准**: 手动合并两个 Stop → 拆分 Trip → 编辑照片 GPS → 导出游记 HTML → 手机端可用

### 4.5 Phase 4 — 生活噪音过滤器 (增强功能)

**时间**: 1 个会话  
**目标**: 智能区分旅行与日常 + 个性化学习 + 闭环反馈

| 步骤 | 实现内容 | 关键文件 |
|------|----------|----------|
| 过滤器配置 | 7 个可调参数 (距离/数量/评分) | `server/src/services/filter-store.service.ts` |
| 三重评分引擎 | 过夜锚点(50%) + 轨迹(30%) + 面积(20%) | `server/src/services/noise-filter.service.ts` |
| 凸包面积 | Graham Scan + Shoelace 公式 | `noise-filter.service.ts:calcConvexHullArea` |
| 连拍去重 | 5s 同位置 → 只保留代表 | `noise-filter.service.ts:deduplicateBursts` |
| 家位置标注 | 地图点击标注家/公司 | `client/src/components/Settings/HomePicker.tsx` |
| 日常存档 | 按日期分组缩略图 + 纠错按钮 | `client/src/components/Sidebar/DailyArchive.tsx` |
| 反馈学习 | 保存用户判定 → 个性化阈值微调 | `server/src/routes/filter.ts` |
| 旅行照片重命名 | `travel_20260622_001_IMG_1234.jpg` | `noise-filter.service.ts:renameTravelPhotos` |

**验证标准**: 上传混合照片 → 自动过滤日常 → 旅行照片进入地图 → 日常照片在存档中 → 纠错后系统学习

---

## 5. 核心算法

### 5.1 双层时空聚类

#### 第一层：旅行边界划分（宏观）

**目标**: 判断哪些照片属于"同一趟出门"  
**依据**: 仅时间大间隔，不参考距离

```
输入: 所有照片按时间排序
遍历: 相邻照片间隔 Δt
  if Δt > T_gap (默认 48h) → 切分为新的 Trip
  if Δt ≤ T_gap → 归为同一 Trip
```

**效果**: 即使一天内从广州飞到哈尔滨（几千公里），只要当天有拍照，仍算同一趟"南北大穿越"。

#### 第二层：城市/站点划分（微观）

**目标**: 在同一 Trip 内按地理位置分为"XX站"  
**算法**: DBSCAN 密度聚类（洪水填充实现）

```
for each Trip:
  对 Trip 内所有照片的 (lat, lng) 做密度聚类
  设定半径 R = 30km (可调)
  落在同一半径簇 → 归为同一个 Stop
  孤立远距离点 → 单独成为 Stop
```

**距离计算**: Haversine 球面距离公式

```
a = sin²(Δlat/2) + cos(lat1)·cos(lat2)·sin²(Δlng/2)
c = 2·atan2(√a, √(1−a))
d = R·c   (R = 6371 km)
```

### 5.2 三重加权评分制（噪音过滤）

#### 评分维度

| 维度 | 权重 | 判定逻辑 | 场景举例 |
|------|------|----------|----------|
| ① 过夜锚点 | **50%** | 22:00~05:00 拍摄位置离所有"家/公司" > 10km | 出差住酒店，深夜拍夜景 → 高置信度触发 |
| ② 日间累计轨迹 | **30%** | 按时间排序累加相邻点球面距离，> 15km | 上午西湖 → 下午灵隐寺 → 傍晚钱江新城，累计 > 15km |
| ③ 凸包面积 | **20%** | 计算所有拍摄点围成的多边形面积，> 5km² | 在大型植物园或古镇里转悠，覆盖面积大 |

#### 伪代码

```
每天凌晨自动执行:

1. 提取该天所有照片的 GPS 坐标及拍摄时间
2. 计算三个指标:
   overnight_score = (深夜是否在外地) ? 100 : 0
   distance_score = min(累计公里数 / 15km, 1) × 100
   spread_score = min(凸包面积 / 5km², 1) × 100

3. 加权总分 = overnight_score × 0.5 + distance_score × 0.3 + spread_score × 0.2

4. 额外降权:
   - 离"家" < 设定半径 → 总分 × 0.3
   - 单日照片 < 最低数量 → 总分 × (实际/最低)

5. 决策:
   - 总分 ≥ 60 → 【旅行日】→ 进入聚类
   - 总分 30~60 → 【存疑】→ 提示用户确认
   - 总分 < 30 → 【日常】→ 归入日常存档
```

#### 凸包面积算法 (Graham Scan + Shoelace)

```
1. 去重：收集所有唯一点
2. Graham Scan 求凸包:
   - 找最低点作为基准
   - 按极角排序
   - 逐点检查叉积，维护凸壳
3. Shoelace 公式求面积:
   Area = ½|Σ(xᵢyᵢ₊₁ − xᵢ₊₁yᵢ)|
4. 转换为 km²:
   1° lat ≈ 111.32 km
   1° lng ≈ 111.32 × cos(lat) km
```

### 5.3 个性化学习

```
反馈样本收集:
  用户标记"这其实是旅行" → 记录该天特征值 (夜间/距离/面积/评分)
  用户标记"这不是旅行"   → 记录为反例

阈值微调:
  当样本 ≥ 5 个时:
    personalized_score = 日常样本评分均值 + 1σ
    限制在 [40, 80] 范围内

效果:
  用了一周后，系统完全摸清用户的生活习惯
  例如: 每周三固定去健身房拍照 → 系统自动无视
```

---

## 6. 功能模块

### 6.1 图片上传模块

| 特性 | 实现 |
|------|------|
| 拖拽上传 | ✅ 拖入照片 / 文件夹 / ZIP |
| 文件夹解析 | ✅ `webkitGetAsEntry` 递归扫描子目录 |
| ZIP 解压 | ✅ adm-zip 自动解压提取图片 |
| 批量上传 | ✅ 单次最多 500 张 |
| 格式支持 | JPEG / PNG / HEIC / HEIF / WebP |
| 大小限制 | 单文件 500MB (ZIP) |

### 6.2 EXIF 元数据解析

| 提取字段 | 来源 | 降级方案 |
|----------|------|----------|
| GPSLatitude, GPSLongitude | EXIF GPS 标签 | 标记为"未定位" |
| DateTimeOriginal | EXIF 时间标签 | 使用文件修改时间 |
| Make, Model | EXIF 设备标签 | null |

### 6.3 生活噪音过滤器

```
照片导入 → 连拍去重 → 内容识别 → 三重评分 → 分类决策
                                              ↓
                              ┌───────────────┼───────────────┐
                              ↓               ↓               ↓
                           旅行日           存疑            日常
                           进入聚类        用户确认       日常存档
```

### 6.4 地图展示

| 交互 | 说明 |
|------|------|
| 点聚合 | 缩小时邻近点聚合成数字标记，放大展开 |
| 路线连线 | 按时间顺序用彩色虚线连接各 Stop 中心 |
| 点击标记 | 弹出照片缩略图 + 时间 + 城市名 |
| 颜色区分 | 不同 Trip 用不同颜色标记 |
| 时间滑块 | 底部滑块按时间段筛选显示 |
| 聚焦定位 | 点击侧边栏 Trip → 地图自动飞行到该区域 |

### 6.5 AI 旅行总结（两级）

| 级别 | 内容 | 触发 |
|------|------|------|
| Trip 全程总结 | 路线概览 + 总天数 + 城市数 + 叙事 | 聚类完成后自动 |
| Stop 站点小结 | 城市停留天数 + 照片数 + 城市印象 | 聚类完成后自动 |
| 手动重新生成 | 编辑后可重新生成 | 点击按钮 |

### 6.6 用户纠错机制

| 操作 | 方式 | 效果 |
|------|------|------|
| 合并 Stop | 点击第一个 → 点击第二个 | 两个站点合并，AI 重新总结 |
| 拆分 Trip | 右键 Stop → "从此处拆分为新旅行" | Trip 一分为二 |
| 编辑 GPS | 照片上点击 ✏️ → 输入经纬度/时间 | 手动补充缺失数据 |
| 标记为旅行 | 日常存档中点击 ✈️ | 照片重新进入聚类 |
| 反馈学习 | 系统记录用户判定特征 | 个性化阈值自动调整 |

### 6.7 导出功能

| 格式 | 内容 |
|------|------|
| HTML 游记 | 完整旅行日志页面，含封面/总结/各站照片/路线 |

---

## 7. API 文档

### 7.1 照片

| 方法 | 端点 | 说明 |
|------|------|------|
| `GET` | `/api/photos` | 所有照片 |
| `GET` | `/api/photos/geotagged` | 有 GPS 的照片 |
| `GET` | `/api/photos/:id` | 单张照片 |
| `PATCH` | `/api/photos/:id` | 编辑 GPS/时间 |
| `DELETE` | `/api/photos/:id` | 删除照片 |

### 7.2 上传

| 方法 | 端点 | 说明 |
|------|------|------|
| `POST` | `/api/upload` | 批量上传 (multipart, field: `photos`) |

### 7.3 旅行

| 方法 | 端点 | 说明 |
|------|------|------|
| `GET` | `/api/trips` | 所有旅行 |
| `GET` | `/api/trips/:id` | 旅行详情 (含 Stops + Photos) |
| `DELETE` | `/api/trips/:id` | 删除旅行 |
| `POST` | `/api/trips/recluster` | 重新聚类 |
| `POST` | `/api/trips/:id/split` | 拆分旅行 |
| `POST` | `/api/trips/:id/merge` | 合并站点 |
| `POST` | `/api/trips/:id/regenerate-summaries` | 重新生成总结 |
| `GET` | `/api/trips/:id/export` | 导出 HTML 游记 |

### 7.4 站点

| 方法 | 端点 | 说明 |
|------|------|------|
| `GET` | `/api/stops?tripId=xxx` | Trip 下的站点 |
| `GET` | `/api/stops/:id/photos` | 站点下的照片 |

### 7.5 过滤器

| 方法 | 端点 | 说明 |
|------|------|------|
| `GET` | `/api/filter/config` | 获取过滤器配置 |
| `PATCH` | `/api/filter/config` | 更新过滤器配置 |
| `GET` | `/api/filter/homes` | 获取家/公司位置 |
| `POST` | `/api/filter/homes` | 添加家/公司位置 |
| `DELETE` | `/api/filter/homes/:id` | 删除家/公司位置 |
| `POST` | `/api/filter/run` | 执行过滤器 |
| `POST` | `/api/filter/run-and-cluster` | 过滤 + 聚类 |
| `GET` | `/api/filter/photos/daily` | 获取日常照片 |
| `POST` | `/api/filter/photos/:id/reclassify` | 手动重新分类 |
| `POST` | `/api/filter/feedback` | 提交反馈 |

### 7.6 OCR

| 方法 | 端点 | 说明 |
|------|------|------|
| `POST` | `/api/ocr/photo/:id` | 识别单张照片场景 |
| `POST` | `/api/ocr/stop/:id` | 批量识别站点照片 |

---

## 8. 数据库设计

### 8.1 核心表

```sql
-- 旅行（顶层）
CREATE TABLE trips (
  id TEXT PRIMARY KEY,
  time_start TEXT NOT NULL,
  time_end TEXT NOT NULL,
  total_photos INTEGER DEFAULT 0,
  overall_summary TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

-- 站点（中层）
CREATE TABLE stops (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  city_name TEXT,
  center_lat REAL NOT NULL,
  center_lng REAL NOT NULL,
  time_start TEXT,
  time_end TEXT,
  photo_count INTEGER DEFAULT 0,
  stop_summary TEXT,
  stop_order INTEGER DEFAULT 0
);

-- 照片（底层）
CREATE TABLE photos (
  id TEXT PRIMARY KEY,
  filename TEXT NOT NULL,
  file_path TEXT NOT NULL,
  upload_time TEXT DEFAULT (datetime('now')),
  latitude REAL,
  longitude REAL,
  shoot_time TEXT,
  device TEXT,
  trip_id TEXT REFERENCES trips(id) ON DELETE SET NULL,
  stop_id TEXT REFERENCES stops(id) ON DELETE SET NULL,
  has_gps INTEGER DEFAULT 0
);
```

### 8.2 过滤器表

```sql
-- 照片分类
CREATE TABLE photo_classifications (
  photo_id TEXT PRIMARY KEY REFERENCES photos(id),
  category TEXT NOT NULL DEFAULT 'pending',  -- travel | daily | doubt | document | burst_dup
  filter_reason TEXT,
  score REAL,
  classified_at TEXT
);

-- 家/公司位置
CREATE TABLE home_locations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  radius_km REAL DEFAULT 2
);

-- 过滤器配置
CREATE TABLE filter_config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- 用户反馈样本
CREATE TABLE feedback_samples (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  features TEXT NOT NULL,  -- JSON
  is_travel INTEGER NOT NULL
);
```

### 8.3 ER 关系

```
trips 1 ──── * stops 1 ──── * photos
  │                            │
  │                            │
  └── photo_classifications ───┘
  
home_locations (独立)
filter_config (独立)
feedback_samples (独立)
```

---

## 9. 快速启动

### 9.1 环境要求

- **Node.js** ≥ 18
- **npm** ≥ 9

### 9.2 安装 & 启动

```bash
# 1. 进入项目目录
cd app

# 2. 安装所有依赖
npm run install:all

# 3. 启动 (前后端同时)
npm run dev
```

### 9.3 一键启动

双击项目根目录的 **`start.bat`**

### 9.4 访问地址

| 服务 | 地址 |
|------|------|
| 🌐 前端页面 | http://localhost:5173 |
| 📡 后端 API | http://localhost:3001 |
| ❤️ 健康检查 | http://localhost:3001/api/health |

### 9.5 AI 功能配置 (可选)

```bash
# Windows PowerShell
$env:DEEPSEEK_API_KEY = "sk-your-key-here"

# Linux / macOS
export DEEPSEEK_API_KEY="sk-your-key-here"
```

无 API Key 时，AI 总结和场景识别使用内置回退文案，不影响其他功能。

---

## 10. 配置说明

### 10.1 过滤器参数

| 参数 | 默认值 | 范围 | 说明 |
|------|--------|------|------|
| `home_radius_km` | 2 | 0.5~20 | 日常活动圈半径 |
| `min_photos_per_day` | 5 | 1~30 | 单日最低照片数 |
| `overnight_distance_km` | 10 | 3~50 | 深夜外地判定距离 |
| `daily_trajectory_km` | 15 | 5~100 | 日间累计轨迹阈值 |
| `spread_area_km2` | 5 | 1~50 | 覆盖面积阈值 |
| `travel_pass_score` | 60 | 40~80 | 旅行判定及格线 |
| `travel_doubt_score` | 30 | 20~60 | 存疑分数线 |
| `burst_time_seconds` | 5 | 1~30 | 连拍时间窗口 |
| `burst_max_count` | 1 | 1~5 | 窗口内最多保留数 |

### 10.2 聚类参数

| 参数 | 默认值 | 范围 | 说明 |
|------|--------|------|------|
| `tripGapHours` | 48 | 4~168 | 旅行分割阈值 |
| `stopRadiusKm` | 30 | 5~200 | 城市聚合半径 |

---

## 11. 开发路线

### ✅ 已完成

| 阶段 | 功能 | 状态 |
|------|------|------|
| Phase 1 | 上传 + EXIF + 地图 + 聚类 + 列表 | ✅ |
| Phase 2 | 逆地理 + AI总结 + 可调参数 + ZIP/文件夹 | ✅ |
| Phase 3 | 合并拆分 + 编辑GPS + 导出 + 时间筛选 + 响应式 | ✅ |
| Phase 4 | 噪音过滤器 + 三重评分 + 个性化学习 + 日常存档 | ✅ |

### 🔮 未来规划

| 功能 | 说明 |
|------|------|
| 🔐 多用户支持 | 用户账户 + 数据隔离 |
| 📱 PWA 移动端 | 离线使用 + 拍照即归类 |
| 🎬 轨迹动画 | 按时间线动画回放旅行路线 |
| 🏷️ 地标数据库 | 接入 Wikipedia / 百度百科地标 |
| 🤖 端侧模型 | ONNX 本地推理，完全离线场景识别 |
| 📊 旅行统计 | 年度旅行报告 / 城市解锁图 |

---

## 附录 A: 项目文件结构

```
app/
├── README.md                       # 本文档
├── docs/                           # 设计文档
│   ├── triptrace-design.md         # TripTrace 原始设计文档
│   ├── phototype-design.md         # PhotoType 文档分类设计文档
│   └── noise-filter-design.md      # 噪音过滤器需求文档
├── start.bat                       # 一键启动脚本
├── package.json                    # 根工作区
├── tsconfig.base.json              # 共享 TS 配置
├── .gitignore
│
├── server/                         # 后端
│   ├── package.json
│   ├── tsconfig.json
│   ├── src/
│   │   ├── index.ts                # Express 入口
│   │   ├── types.ts                # 类型定义
│   │   ├── core/                   # 共享核心层
│   │   │   ├── storage.ts          # 统一文件存储
│   │   │   └── image-utils.ts      # 图片格式检测/预处理
│   │   ├── db/
│   │   │   ├── connection.ts       # SQLite 连接 (sql.js)
│   │   │   ├── schema.ts           # 核心表 DDL
│   │   │   └── queries.ts          # 数据访问层
│   │   ├── services/
│   │   │   ├── exif.service.ts     # EXIF 解析
│   │   │   ├── cluster.service.ts  # 双层时空聚类
│   │   │   ├── geocode.service.ts  # 逆地理编码
│   │   │   ├── summary.service.ts  # AI 总结 (DeepSeek)
│   │   │   ├── ocr.service.ts      # 场景识别 (TripMap)
│   │   │   ├── ocr-text.service.ts # OCR 文字提取 (DocuClassify)
│   │   │   ├── classifier.service.ts # 组合分类器 (规则+AI)
│   │   │   ├── naming.service.ts   # 语义化文件名生成
│   │   │   ├── export.service.ts   # HTML 游记导出
│   │   │   ├── noise-filter.service.ts  # 三重评分引擎
│   │   │   └── filter-store.service.ts  # 过滤器存储
│   │   └── routes/
│   │       ├── upload.ts           # TripMap 上传 (含 ZIP)
│   │       ├── photos.ts           # 照片 CRUD
│   │       ├── trips.ts            # 旅行 + 聚类 + 合并拆分
│   │       ├── stops.ts            # 站点
│   │       ├── ocr.ts              # 场景识别
│   │       ├── filter.ts           # 过滤器配置
│   │       ├── classify.ts         # DocuClassify 分类 API
│   │       └── documents.ts        # DocuClassify 文档管理
│   ├── uploads/                    # TripMap 图片存储
│   ├── documents/                  # DocuClassify 归档目录
│   └── data/                       # SQLite 数据库文件
│
├── client/                         # 前端
│   ├── package.json
│   ├── tsconfig.json
│   ├── vite.config.ts
│   ├── index.html
│   └── src/
│       ├── main.tsx / App.tsx
│       ├── types.ts
│       ├── api/client.ts           # API 调用封装
│       ├── hooks/
│       │   ├── useTrips.ts
│       │   ├── usePhotos.ts
│       │   └── useUpload.ts
│       ├── pages/
│       │   ├── MapView.tsx         # TripMap 地图主页
│       │   ├── UploadPage.tsx      # TripMap 上传页
│       │   ├── AlbumDetail.tsx     # TripMap 相册详情
│       │   └── ClassifyPage.tsx    # DocuClassify 分类页
│       ├── components/
│       │   ├── Map/TripMap.tsx     # Leaflet 地图 + 时间滑块
│       │   ├── Sidebar/
│       │   │   ├── TripList.tsx
│       │   │   ├── TripCard.tsx    # 右键拆分菜单
│       │   │   └── DailyArchive.tsx
│       │   ├── Upload/
│       │   │   ├── DropZone.tsx    # 拖拽 + 文件夹 + ZIP
│       │   │   └── ProgressBar.tsx
│       │   ├── Album/
│       │   │   ├── PhotoGrid.tsx
│       │   │   └── TripSummary.tsx
│       │   ├── Classify/
│       │   │   └── DocumentGrid.tsx # 分类归档网格
│       │   └── Settings/
│       │       ├── ClusterSettings.tsx
│       │       ├── FilterConfig.tsx
│       │       └── HomePicker.tsx
│       └── styles/index.css        # 响应式样式
```

## 附录 B: 许可证 & 致谢

- **地图数据**: &copy; OpenStreetMap contributors
- **逆地理编码**: Nominatim (OpenStreetMap Foundation)
- **AI 模型**: DeepSeek
- **图标**: Emoji (系统原生)
