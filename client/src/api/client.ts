import type { Photo, Trip, TripWithStops, Stop, UploadResponse, Document, BatchClassifyResponse, ClassificationRule } from '../types';

const BASE = '/api';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${url}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || `HTTP ${res.status}`);
  }
  return res.json();
}

// ==================== Photos ====================

export function fetchPhotos(): Promise<Photo[]> {
  return request<Photo[]>('/photos');
}

export function fetchGeotaggedPhotos(): Promise<Photo[]> {
  return request<Photo[]>('/photos/geotagged');
}

export function fetchPhoto(id: string): Promise<Photo> {
  return request<Photo>(`/photos/${id}`);
}

export function updatePhoto(id: string, data: {
  latitude?: number;
  longitude?: number;
  shoot_time?: string;
}): Promise<Photo> {
  return request<Photo>(`/photos/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
}

export function deletePhoto(id: string): Promise<{ success: boolean }> {
  return request(`/photos/${id}`, { method: 'DELETE' });
}

// ==================== Trips ====================

export interface MapData {
  trips: Trip[];
  stops: Stop[];
  photos: Photo[];
}

export function fetchMapData(signal: AbortSignal) {
  return request<MapData>('/trips/map', { signal });
}

export function fetchTrips(): Promise<Trip[]> {
  return request<Trip[]>('/trips');
}

export function fetchTripWithStops(id: string): Promise<TripWithStops> {
  return request<TripWithStops>(`/trips/${id}`);
}

export function deleteTrip(id: string): Promise<{ success: boolean }> {
  return request(`/trips/${id}`, { method: 'DELETE' });
}

export function recluster(config?: {
  tripGapHours?: number;
  stopRadiusKm?: number;
  geocode?: boolean;
  summarize?: boolean;
}): Promise<{ success: boolean; tripsCreated: number }> {
  return request('/trips/recluster', {
    method: 'POST',
    body: JSON.stringify(config || {}),
  });
}

export function splitTrip(tripId: string, stopIndex: number): Promise<{ success: boolean; newTripId: string }> {
  return request(`/trips/${tripId}/split`, {
    method: 'POST',
    body: JSON.stringify({ stopIndex }),
  });
}

export function mergeStops(tripId: string, stopIdA: string, stopIdB: string): Promise<{ success: boolean; mergedStopId: string }> {
  return request(`/trips/${tripId}/merge`, {
    method: 'POST',
    body: JSON.stringify({ stopIdA, stopIdB }),
  });
}

// ==================== Stops ====================

export function fetchStops(tripId: string): Promise<Stop[]> {
  return request<Stop[]>(`/stops?tripId=${tripId}`);
}

export function fetchStopPhotos(stopId: string): Promise<Photo[]> {
  return request<Photo[]>(`/stops/${stopId}/photos`);
}

// ==================== Upload ====================

/** 列出 uploads 目录中已有的文件（跳过上传用） */
export function fetchLocalFiles(): Promise<{
  files: Array<{ name: string; size: number; sizeFormatted: string; modified: string; isZip: boolean }>;
  dir: string;
}> {
  return request('/upload/local-files');
}

/** 直接处理 uploads 中已有的文件，无需重新上传 */
export function processLocalFile(filename: string, signal?: AbortSignal): Promise<UploadResponse> {
  return request<UploadResponse>('/upload/process-local', {
    method: 'POST',
    body: JSON.stringify({ filename }),
    signal,
  });
}

/** 批量处理 uploads 中已有的多个文件 */
export function processLocalFiles(filenames: string[], signal?: AbortSignal): Promise<UploadResponse> {
  return request<UploadResponse>('/upload/process-local', {
    method: 'POST',
    body: JSON.stringify({ filenames }),
    signal,
  });
}

/** 带真实进度回调的上传函数 — fetch 不支持上传进度事件，必须用 XHR */
export function uploadPhotosWithProgress(
  files: FileList | File[],
  onProgress: (percent: number) => void,
  signal?: AbortSignal,
): Promise<UploadResponse> {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    const fileArray = Array.from(files);
    fileArray.forEach(file => formData.append('photos', file));

    const xhr = new XMLHttpRequest();

    xhr.upload.addEventListener('progress', (e) => {
      if (e.lengthComputable) {
        const percent = Math.round((e.loaded / e.total) * 100);
        onProgress(percent);
      }
    });

    xhr.addEventListener('load', () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText));
        } catch {
          reject(new Error('Invalid server response'));
        }
      } else {
        // 调试：打印完整的错误响应到控制台
        console.error(`[Upload] Server returned ${xhr.status}:`, {
          status: xhr.status,
          statusText: xhr.statusText,
          responseText: xhr.responseText?.substring(0, 500),
          responseType: xhr.responseType,
          contentType: xhr.getResponseHeader('Content-Type'),
        });

        try {
          const body = JSON.parse(xhr.responseText);
          const msg = body.error || body.message || `HTTP ${xhr.status}`;
          reject(new Error(msg));
        } catch {
          // 响应体不是有效的 JSON
          if (xhr.responseText) {
            // 有内容但不是 JSON — 直接显示
            reject(new Error(`服务器错误 (${xhr.status}): ${xhr.responseText.substring(0, 200)}`));
          } else {
            // 空响应体
            reject(new Error(`服务器返回 ${xhr.status} ${xhr.statusText}（响应体为空）。请查看服务端窗口的错误日志。`));
          }
        }
      }
    });

    xhr.addEventListener('error', () => {
      reject(new Error(
        '网络连接失败 — 可能是文件过大导致超时，请检查网络或拆分压缩包后重试',
      ));
    });

    xhr.addEventListener('abort', () => {
      reject(new Error('上传已取消'));
    });

    if (signal) {
      signal.addEventListener('abort', () => xhr.abort());
    }

    xhr.open('POST', `${BASE}/upload`);
    // 不设置 Content-Type，让浏览器自动设置 multipart/form-data 的 boundary
    xhr.send(formData);
  });
}

export function uploadPhotos(files: FileList | File[]): Promise<UploadResponse> {
  const formData = new FormData();
  const fileArray = Array.from(files);
  fileArray.forEach(file => formData.append('photos', file));
  return request<UploadResponse>('/upload', {
    method: 'POST',
    headers: {},
    body: formData,
  });
}

// ==================== Filter ====================

export function fetchFilterConfig(): Promise<{ config: any; personalized: any }> {
  return request('/filter/config');
}

export function updateFilterConfig(updates: Record<string, number | boolean>): Promise<any> {
  return request('/filter/config', { method: 'PATCH', body: JSON.stringify(updates) });
}

export function fetchHomeLocations(): Promise<any[]> {
  return request('/filter/homes');
}

export function addHomeLocation(data: { name: string; latitude: number; longitude: number; radius_km: number }): Promise<any> {
  return request('/filter/homes', { method: 'POST', body: JSON.stringify(data) });
}

export function deleteHomeLocation(id: string): Promise<any> {
  return request(`/filter/homes/${id}`, { method: 'DELETE' });
}

export function runFilter(): Promise<any> {
  return request('/filter/run', { method: 'POST' });
}

export function runFilterAndCluster(): Promise<any> {
  return request('/filter/run-and-cluster', { method: 'POST' });
}

export function fetchDailyPhotos(): Promise<Photo[]> {
  return request<Photo[]>('/filter/photos/daily');
}

export function reclassifyPhoto(photoId: string, category: string, reason?: string): Promise<any> {
  return request(`/filter/photos/${photoId}/reclassify`, {
    method: 'POST',
    body: JSON.stringify({ category, reason }),
  });
}

export function submitFeedback(date: string, features: Record<string, number>, isTravel: boolean): Promise<any> {
  return request('/filter/feedback', {
    method: 'POST',
    body: JSON.stringify({ date, features, isTravel }),
  });
}

// ==================== OCR ====================

export function recognizePhotoScene(photoId: string): Promise<any> {
  return request(`/ocr/photo/${photoId}`, { method: 'POST' });
}

export function recognizeStopScenes(stopId: string): Promise<{ results: Record<string, any> }> {
  return request(`/ocr/stop/${stopId}`, { method: 'POST' });
}

// ==================== DocuClassify ====================

/** 单张图片分类 */
export function classifyImage(file: File, returnOcr = false): Promise<{ code: number; data: any }> {
  const formData = new FormData();
  formData.append('image', file);
  return request('/classify', {
    method: 'POST',
    headers: {},
    body: formData,
  });
}

/** 批量分类 */
export function classifyBatch(files: FileList | File[]): Promise<BatchClassifyResponse> {
  const formData = new FormData();
  const fileArray = Array.from(files);
  fileArray.forEach(f => formData.append('images', f));
  return request<BatchClassifyResponse>('/classify/batch', {
    method: 'POST',
    headers: {},
    body: formData,
  });
}

/** 获取分类规则 */
export function fetchClassifyRules(): Promise<{ rules: ClassificationRule[] }> {
  return request('/classify/rules');
}

/** 添加自定义规则 */
export function addClassifyRule(category: string, keywords: string[]): Promise<{ success: boolean }> {
  return request('/classify/rules', {
    method: 'POST',
    body: JSON.stringify({ category, keywords }),
  });
}

/** 获取分类统计 */
export function fetchClassifyStats(): Promise<Record<string, number>> {
  return request('/classify/stats');
}

/** 获取所有文档 */
export function fetchDocuments(category?: string): Promise<Document[]> {
  const query = category ? `?category=${encodeURIComponent(category)}` : '';
  return request(`/documents${query}`);
}

/** 获取文档统计 */
export function fetchDocumentStats(): Promise<Record<string, number>> {
  return request('/documents/stats');
}

/** 删除文档 */
export function deleteDocument(id: string): Promise<{ success: boolean }> {
  return request(`/documents/${id}`, { method: 'DELETE' });
}

// ==================== Storage ====================

export interface StorageStats {
  photosDir: { path: string; size: number; fileCount: number };
  uploadsDir: { path: string; size: number; fileCount: number };
  thumbnailsDir: { path: string; size: number; fileCount: number };
  archivesDir: { path: string; size: number; fileCount: number };
  documentsDir: { path: string; size: number; fileCount: number };
  totalBytes: number;
  formatted: string;
}

/** 获取存储统计 */
export function fetchStorageStats(): Promise<StorageStats> {
  return request('/storage/stats');
}

/** 归档单个 Trip */
export function archiveTrip(tripId: string): Promise<{
  success: boolean;
  originalSize: number;
  archiveSize: number;
  savedBytes: number;
  archivedCount: number;
}> {
  return request(`/storage/archive/${tripId}`, { method: 'POST' });
}

/** 归档全部 Trip */
export function archiveAllTrips(): Promise<{
  archived: number;
  totalOriginal: number;
  totalArchive: number;
  savedBytes: number;
  errors: string[];
}> {
  return request('/storage/archive-all', { method: 'POST' });
}

/** 获取未归档 Trip 列表 */
export function fetchUnarchivedTrips(): Promise<Array<{
  id: string;
  photoCount: number;
  estimatedSize: number;
}>> {
  return request('/storage/unarchived');
}

/** 获取缩略图 URL */
export function getThumbnailUrl(photoId: string): string {
  return `/api/storage/photo/${photoId}/thumb`;
}

/** 获取原图 URL（按需解压） */
export function getFullPhotoUrl(photoId: string): string {
  return `/api/storage/photo/${photoId}/full`;
}
