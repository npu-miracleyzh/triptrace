/**
 * 统一文件存储服务
 * 为 TripMap 和 DocuClassify 两个子功能提供共享的文件存储能力
 */
import { existsSync, mkdirSync, writeFileSync, unlinkSync, readdirSync, statSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { v4 as uuid } from 'uuid';

const __dirname = dirname(fileURLToPath(import.meta.url));

/** 存储根目录 */
const STORAGE_ROOT = join(__dirname, '..', '..');

/** 子目录 */
export const DIRS = {
  uploads: join(STORAGE_ROOT, 'uploads'),       // TripMap 上传图片（暂存）
  photos: join(STORAGE_ROOT, 'photos'),         // 已处理照片归档
  videos: join(STORAGE_ROOT, 'videos'),         // 视频（待后续接入）
  documents: join(STORAGE_ROOT, 'documents'),   // DocuClassify 文档归档
  temp: join(STORAGE_ROOT, 'temp'),             // 临时文件
  exports: join(STORAGE_ROOT, 'exports'),       // 导出文件
} as const;

/** 初始化所有存储目录 */
export function initStorage(): void {
  for (const dir of Object.values(DIRS)) {
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }
  }
  console.log('[Storage] All directories initialized');
}

/** 确保指定目录存在 */
export function ensureDir(dir: string): void {
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
}

/** 支持的图片格式 */
export const IMAGE_EXTS = new Set([
  '.jpg', '.jpeg', '.png', '.heic', '.heif', '.webp', '.gif', '.bmp', '.tiff', '.tif',
]);

/** 支持的视频格式 */
export const VIDEO_EXTS = new Set(['.mp4', '.mov', '.avi', '.mkv', '.webm', '.3gp', '.hevc']);

/** 支持的压缩包格式 */
export const ARCHIVE_EXTS = new Set(['.zip']);

/** 检查是否为图片文件 */
export function isImageFile(filename: string): boolean {
  const ext = filename.slice(filename.lastIndexOf('.')).toLowerCase();
  return IMAGE_EXTS.has(ext);
}

/** 检查是否为视频文件 */
export function isVideoFile(filename: string): boolean {
  const ext = filename.slice(filename.lastIndexOf('.')).toLowerCase();
  return VIDEO_EXTS.has(ext);
}

/** 检查是否为压缩包 */
export function isArchiveFile(filename: string): boolean {
  const ext = filename.slice(filename.lastIndexOf('.')).toLowerCase();
  return ARCHIVE_EXTS.has(ext);
}

/** 递归收集目录下所有图片文件路径 */
export function gatherImagesFromDir(dir: string, maxDepth = 5): string[] {
  const images: string[] = [];
  if (maxDepth <= 0) return images;
  try {
    const entries = readdirSync(dir);
    for (const entry of entries) {
      const full = join(dir, entry);
      try {
        const s = statSync(full);
        if (s.isDirectory()) {
          images.push(...gatherImagesFromDir(full, maxDepth - 1));
        } else if (isImageFile(entry)) {
          images.push(full);
        }
      } catch { /* skip unreadable */ }
    }
  } catch { /* skip unreadable dir */ }
  return images;
}

/** 生成唯一的存储文件名 */
export function generateStoredName(originalName: string): string {
  const ext = originalName.split('.').pop()?.toLowerCase() || 'jpg';
  return `${uuid()}.${ext}`;
}

/** 获取文件相对于 uploads 的 web 路径 */
export function toWebPath(absolutePath: string, baseDir: string = DIRS.uploads): string {
  const relative = absolutePath.replace(baseDir, '').replace(/\\/g, '/');
  return relative.startsWith('/') ? relative : `/${relative}`;
}

/** 获取文件的 MIME 类型 */
export function getMimeType(filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  const mimeMap: Record<string, string> = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
    heic: 'image/heic', heif: 'image/heif', webp: 'image/webp',
    gif: 'image/gif', bmp: 'image/bmp', tiff: 'image/tiff', tif: 'image/tiff',
  };
  return mimeMap[ext] || 'application/octet-stream';
}

/** 安全删除文件 */
export function safeDelete(filePath: string): boolean {
  try {
    if (existsSync(filePath)) {
      unlinkSync(filePath);
      return true;
    }
  } catch (err) {
    console.error(`[Storage] Failed to delete ${filePath}:`, err);
  }
  return false;
}

/** 清理临时目录 */
export function cleanTemp(): void {
  try {
    const files = readdirSync(DIRS.temp);
    for (const file of files) {
      safeDelete(join(DIRS.temp, file));
    }
  } catch { /* ignore */ }
}
