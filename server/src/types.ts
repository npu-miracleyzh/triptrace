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

/** EXIF 解析结果 */
export interface ExifData {
  latitude: number | null;
  longitude: number | null;
  shootTime: string | null;
  device: string | null;
  hasGps: boolean;
}

/** 聚类输入 — 带坐标和时间的照片 */
export interface ClusterInput {
  id: string;
  latitude: number;
  longitude: number;
  shootTime: string; // ISO string
}

/** 聚类结果 — Stop */
export interface ClusterStop {
  photoIds: string[];
  centerLat: number;
  centerLng: number;
  timeStart: string;
  timeEnd: string;
}

/** 聚类结果 — Trip */
export interface ClusterTrip {
  photoIds: string[];
  stops: ClusterStop[];
  timeStart: string;
  timeEnd: string;
}

/** 聚类配置 */
export interface ClusterConfig {
  tripGapHours: number;   // 旅行分割阈值（小时），默认 72
  stopRadiusKm: number;   // 站点聚合半径（公里），默认 50
}

/** 上传响应 */
export interface UploadResponse {
  success: boolean;
  uploaded: number;
  photos: Photo[];
  errors?: { filename: string; error: string }[];
  filter?: { travelPhotos: number; dailyPhotos: number; doubtPhotos: number; };
  clustering?: { tripsCreated: number };
}
