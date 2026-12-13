/** 照片记录 */
export interface Photo {
  id: string;
  filename: string;
  file_path: string;
  upload_time: string;
  latitude: number | null;
  longitude: number | null;
  shoot_time: string | null;
  device: string | null;
  trip_id: string | null;
  stop_id: string | null;
  has_gps: boolean;
}

/** 旅行（顶层） */
export interface Trip {
  id: string;
  time_start: string;
  time_end: string;
  total_photos: number;
  overall_summary: string | null;
  created_at: string;
}

/** 站点（中层） */
export interface Stop {
  id: string;
  trip_id: string;
  city_name: string | null;
  center_lat: number;
  center_lng: number;
  time_start: string | null;
  time_end: string | null;
  photo_count: number;
  stop_summary: string | null;
  stop_order: number;
}

/** Trip 包含其 Stop 列表 */
export interface TripWithStops extends Trip {
  stops: StopWithPhotos[];
}

/** Stop 包含其 Photo 列表 */
export interface StopWithPhotos extends Stop {
  photos: Photo[];
}

/** 上传响应（异步模式 — 202 Accepted） */
export interface UploadAcceptedResponse {
  accepted: boolean;
  fileCount: number;
  videoCount?: number;
  message: string;
  progressUrl: string;
  statusUrl: string;
}

/** 上传响应（同步模式，保留兼容） */
export interface UploadResponse {
  success?: boolean;
  accepted?: boolean;
  jobId?: string;
  skipped?: number;
  uploaded?: number;
  fileCount?: number;
  organized?: number;
  videoCount?: number;
  docClassified?: number;
  docStats?: Record<string, number>;
  photos?: Photo[];
  errors?: { filename: string; error: string }[];
  filter?: {
    travelPhotos: number;
    dailyPhotos: number;
    doubtPhotos: number;
  };
  clustering?: { tripsCreated: number };
  message?: string;
  progressUrl?: string;
  statusUrl?: string;
}

// ==================== DocuClassify Types ====================

/** 文档记录 */
export interface Document {
  id: string;
  filename: string;
  original_name: string;
  file_path: string;
  category: string;
  confidence: number;
  ocr_text: string | null;
  tags: string;
  created_at: string;
}

/** 单张分类结果 */
export interface ClassifyResult {
  id: string;
  category: string;
  confidence: number;
  ocr_text?: string;
  tags: string[];
  suggested_name: string;
  original_name: string;
}

/** 批量分类结果 */
export interface BatchClassifyResponse {
  code: number;
  data: {
    total: number;
    results: Array<{
      id: string;
      filename: string;
      original_name: string;
      category: string;
      confidence: number;
      suggested_name: string;
      error?: string;
    }>;
    statistics: Record<string, number>;
  };
}

/** 分类规则 */
export interface ClassificationRule {
  category: string;
  keywords: string[];
}
