import { randomUUID } from 'node:crypto';
/**
 * 存储优化服务
 *
 * 策略：缩略图浏览 + 原图按需解压
 *   1. 上传时提取缩略图 → 存 thumbnails/ 目录（~5-30KB/张）
 *   2. 聚类完成后 → 将 Trip 原图打包为 .zip 归档（节省 inode + 少量压缩）
 *   3. 查看大图时 → 按需从 zip 中提取，缓存 10 分钟
 *   4. 空间统计 → 随时查看存储占用
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync, readdirSync, statSync, createReadStream } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { getDb, persistDb } from '../db/connection.js';
import { extractThumbnail } from './exif.service.js';
import AdmZip from 'adm-zip';
import { DIRS, ensureDir } from '../core/storage.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

// 缩略图和归档目录
const THUMBS_DIR = join(__dirname, '..', '..', 'thumbnails');
const ARCHIVE_DIR = join(__dirname, '..', '..', 'archives');
// 解压缓存（内存，10分钟过期）
const extractCache = new Map<string, { buffer: Buffer; mime: string; expires: number }>();
const CACHE_TTL = 10 * 60 * 1000; // 10 分钟

ensureDir(THUMBS_DIR);
ensureDir(ARCHIVE_DIR);

// ==================== Thumbnail ====================

/**
 * 为单张照片生成缩略图并保存
 * @returns 缩略图的 web 路径
 */
export async function generateThumbnail(filePath: string, photoId: string): Promise<string | null> {
  try {
    const thumb = await extractThumbnail(filePath);
    if (!thumb) return null;

    const thumbName = `${photoId}.${thumb.format}`;
    const thumbPath = join(THUMBS_DIR, thumbName);
    writeFileSync(thumbPath, thumb.buffer);

    // 返回相对于 server 的 web 路径
    return `/thumbnails/${thumbName}`;
  } catch (err) {
    console.error(`[Storage] Thumbnail failed for ${photoId}:`, err);
    return null;
  }
}

/**
 * 批量生成缩略图
 */
export async function generateThumbnails(
  photos: Array<{ id: string; file_path: string }>
): Promise<Map<string, string>> {
  const results = new Map<string, string>();
  for (const photo of photos) {
    const thumbPath = await generateThumbnail(`.${photo.file_path}`, photo.id);
    if (thumbPath) results.set(photo.id, thumbPath);
  }
  return results;
}

// ==================== Trip Archive ====================

/**
 * 将 Trip 中所有原图打包为 zip 归档，并删除原文件
 * 仅在用户主动归档时调用
 */
export async function archiveTripPhotos(tripId: string): Promise<{
  success: boolean;
  originalSize: number;
  archiveSize: number;
  savedBytes: number;
  archivedCount: number;
}> {
  const db = await getDb();

  // 查询该 Trip 下所有照片
  const result = db.exec(
    `SELECT p.id, p.file_path, p.filename FROM photos p
     INNER JOIN stops s ON p.stop_id = s.id
     WHERE s.trip_id = ? AND NOT EXISTS (SELECT 1 FROM photo_archives a WHERE a.photo_id = p.id)`,
    [tripId]
  );
  if (!result.length || !result[0].values.length) {
    return { success: false, originalSize: 0, archiveSize: 0, savedBytes: 0, archivedCount: 0 };
  }

  const photos = result[0].values.map(row => ({
    id: row[0] as string,
    file_path: row[1] as string,
    filename: row[2] as string,
  }));

  const zip = new AdmZip();
  let originalSize = 0;
  let archivedCount = 0;

  for (const photo of photos) {
    const absolutePath = join(__dirname, '..', '..', photo.file_path.replace(/^\//, ''));
    if (!existsSync(absolutePath)) throw new Error('缺少原图，已停止归档');

    const buffer = readFileSync(absolutePath);
    originalSize += buffer.length;
    zip.addFile(photo.id, buffer);
    archivedCount++;
  }

  if (archivedCount === 0) {
    return { success: false, originalSize: 0, archiveSize: 0, savedBytes: 0, archivedCount: 0 };
  }

  // 写入 zip
  const zipName = `trip-${randomUUID()}.zip`;
  const zipPath = join(ARCHIVE_DIR, zipName);
  zip.writeZip(zipPath);

  const archiveSize = statSync(zipPath).size;

  // 先校验归档中的每张照片，再持久化索引，最后清理已验证的副本。
  const verified = new AdmZip(zipPath);
  const paths = photos.map(photo => {
    const path = join(__dirname, '..', '..', photo.file_path.replace(/^\//, ''));
    if (!verified.getEntry(photo.id)?.getData().equals(readFileSync(path))) {
      throw new Error('归档校验失败，原图已保留');
    }
    return path;
  });
  db.run('BEGIN');
  try {
    for (const photo of photos) {
      db.run('INSERT INTO photo_archives (photo_id, zip_path, entry_name) VALUES (?,?,?)',
        [photo.id, zipPath, photo.id]);
    }
    db.run('UPDATE trips SET archived_at = datetime(\'now\') WHERE id = ?', [tripId]);
    db.run('COMMIT');
  } catch (error) {
    db.run('ROLLBACK');
    throw error;
  }
  persistDb();
  for (const path of paths) {
    try { unlinkSync(path); } catch (error) { console.warn('[Storage] 已保留原图', error); }
  }

  const savedBytes = originalSize - archiveSize;
  console.log(`[Storage] Trip ${tripId.slice(0, 8)} archived: ${formatBytes(originalSize)} → ${formatBytes(archiveSize)} (saved ${formatBytes(savedBytes)})`);

  return {
    success: true,
    originalSize,
    archiveSize,
    savedBytes: Math.max(0, savedBytes),
    archivedCount,
  };
}

/**
 * 按需从 Trip 归档中提取单张照片
 * 带内存缓存（10 分钟 TTL）
 */
export async function extractPhotoFromArchive(
  photoId: string,
  filename: string
): Promise<{ buffer: Buffer; mimeType: string } | null> {
  const cacheKey = photoId;

  // 检查缓存
  const cached = extractCache.get(cacheKey);
  if (cached && cached.expires > Date.now()) {
    return { buffer: cached.buffer, mimeType: cached.mime };
  }

  // 清理过期缓存
  for (const [key, val] of extractCache) {
    if (val.expires <= Date.now()) extractCache.delete(key);
  }

  const db = await getDb();
  const [result] = db.exec('SELECT zip_path, entry_name FROM photo_archives WHERE photo_id = ?', [photoId]);
  if (!result) return null;
  const [archivePath, entryName] = result.values[0] as string[];
  if (!archivePath || !existsSync(archivePath)) return null;

  try {
    const zip = new AdmZip(archivePath);
    const entry = zip.getEntry(entryName);
    if (!entry) return null;

    const buffer = entry.getData();
    const ext = filename.split('.').pop()?.toLowerCase() || 'jpg';
    const mimeMap: Record<string, string> = {
      jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
      webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp',
    };
    const mimeType = mimeMap[ext] || 'image/jpeg';

    // 缓存
    extractCache.set(cacheKey, { buffer, mime: mimeType, expires: Date.now() + CACHE_TTL });

    return { buffer, mimeType };
  } catch (err) {
    console.error(`[Storage] Failed to extract ${filename} from archive:`, err);
    return null;
  }
}

// ==================== Storage Stats ====================

export interface StorageStats {
  photosDir: { path: string; size: number; fileCount: number };
  uploadsDir: { path: string; size: number; fileCount: number };
  thumbnailsDir: { path: string; size: number; fileCount: number };
  archivesDir: { path: string; size: number; fileCount: number };
  documentsDir: { path: string; size: number; fileCount: number };
  totalBytes: number;
  formatted: string;
}

/** 获取存储空间统计 */
export function getStorageStats(): StorageStats {
  const dirs = [
    { key: 'photosDir' as const, path: DIRS.photos },
    { key: 'uploadsDir' as const, path: DIRS.uploads },
    { key: 'thumbnailsDir' as const, path: THUMBS_DIR },
    { key: 'archivesDir' as const, path: ARCHIVE_DIR },
    { key: 'documentsDir' as const, path: DIRS.documents },
  ];

  const stats: any = {};
  let totalBytes = 0;

  for (const d of dirs) {
    const info = getDirSize(d.path);
    stats[d.key] = { path: d.path, ...info };
    totalBytes += info.size;
  }

  return { ...stats, totalBytes, formatted: formatBytes(totalBytes) };
}

/** 计算目录大小 */
function getDirSize(dirPath: string): { size: number; fileCount: number } {
  let size = 0;
  let fileCount = 0;
  try {
    if (!existsSync(dirPath)) return { size: 0, fileCount: 0 };
    const entries = readdirSync(dirPath);
    for (const entry of entries) {
      const full = join(dirPath, entry);
      try {
        const s = statSync(full);
        if (s.isDirectory()) {
          const sub = getDirSize(full);
          size += sub.size;
          fileCount += sub.fileCount;
        } else {
          size += s.size;
          fileCount++;
        }
      } catch {}
    }
  } catch {}
  return { size, fileCount };
}

/** 检查是否有未归档的 Trip */
export async function getUnarchivedTrips(): Promise<Array<{ id: string; photoCount: number; estimatedSize: number }>> {
  const db = await getDb();
  // 有照片但未归档的 Trip
  const result = db.exec(`
    SELECT t.id, t.total_photos,
      NOT EXISTS (SELECT 1 FROM photos p LEFT JOIN photo_archives a ON p.id = a.photo_id
                  WHERE p.trip_id = t.id AND a.photo_id IS NULL) AS archived
    FROM trips t
    WHERE t.total_photos > 0
  `);
  if (!result.length) return [];

  return result[0].values
    .filter(row => !row[2]) // 未归档
    .map(row => ({
      id: row[0] as string,
      photoCount: row[1] as number,
      estimatedSize: (row[1] as number) * 5 * 1024 * 1024, // 估算 5MB/张
    }));
}

/** 归档所有未归档的 Trip */
export async function archiveAllTrips(): Promise<{
  archived: number;
  totalOriginal: number;
  totalArchive: number;
  savedBytes: number;
  errors: string[];
}> {
  const unarchived = await getUnarchivedTrips();
  let totalOriginal = 0;
  let totalArchive = 0;
  let archived = 0;
  const errors: string[] = [];

  for (const trip of unarchived) {
    try {
      const result = await archiveTripPhotos(trip.id);
      if (result.success) {
        totalOriginal += result.originalSize;
        totalArchive += result.archiveSize;
        archived++;
      }
    } catch (err: any) {
      errors.push(`Trip ${trip.id.slice(0, 8)}: ${err.message}`);
    }
  }

  return {
    archived,
    totalOriginal,
    totalArchive,
    savedBytes: totalOriginal - totalArchive,
    errors,
  };
}

// ==================== Helpers ====================

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`;
}
