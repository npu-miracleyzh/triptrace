/**
 * 存储管理 API 路由
 *
 *   GET  /api/storage/stats         — 存储空间统计
 *   POST /api/storage/archive/:id   — 归档指定 Trip
 *   POST /api/storage/archive-all   — 归档所有未归档 Trip
 *   GET  /api/storage/unarchived    — 列出未归档 Trip
 *   GET  /api/storage/photo/:id/full — 按需从归档提取原图
 *   GET  /api/storage/photo/:id/thumb — 获取缩略图
 */
import { Router, Request, Response } from 'express';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { existsSync } from 'fs';
import {
  getStorageStats,
  archiveTripPhotos,
  archiveAllTrips,
  getUnarchivedTrips,
  extractPhotoFromArchive,
  generateThumbnail,
} from '../services/storage-optimizer.service.js';
import { getPhotoById } from '../db/queries.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const router = Router();

// ==================== GET /api/storage/stats ====================

router.get('/stats', (_req: Request, res: Response) => {
  try {
    const stats = getStorageStats();
    res.json(stats);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== GET /api/storage/unarchived ====================

router.get('/unarchived', async (_req: Request, res: Response) => {
  try {
    const trips = await getUnarchivedTrips();
    res.json(trips);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== POST /api/storage/archive/:id ====================

router.post('/archive/:id', async (req: Request, res: Response) => {
  try {
    const tripId = req.params.id;
    const result = await archiveTripPhotos(tripId);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== POST /api/storage/archive-all ====================

router.post('/archive-all', async (_req: Request, res: Response) => {
  try {
    const result = await archiveAllTrips();
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== GET /api/storage/photo/:id/full ====================

/** 按需获取原图（如果已归档则从 zip 提取） */
router.get('/photo/:id/full', async (req: Request, res: Response) => {
  try {
    const photo = await getPhotoById(req.params.id);
    if (!photo) {
      res.status(404).json({ error: 'Photo not found' });
      return;
    }

    // 先尝试直接读取文件
    const absolutePath = join(__dirname, '..', '..', photo.file_path.replace(/^\//, ''));
    if (existsSync(absolutePath)) {
      res.sendFile(absolutePath);
      return;
    }

    const extracted = await extractPhotoFromArchive(photo.id, photo.filename);
    if (extracted) {
      res.setHeader('Content-Type', extracted.mimeType);
      res.setHeader('Cache-Control', 'private, max-age=600');
      res.send(extracted.buffer);
      return;
    }

    res.status(404).json({ error: 'Photo file not found on disk or in archive' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== GET /api/storage/photo/:id/thumb ====================

/** 获取缩略图（缺失时自动生成） */
router.get('/photo/:id/thumb', async (req: Request, res: Response) => {
  try {
    const photoId = req.params.id;
    const thumbDir = join(__dirname, '..', '..', 'thumbnails');

    // 尝试已缓存的缩略图
    for (const ext of ['jpg', 'png', 'webp']) {
      const thumbPath = join(thumbDir, `${photoId}.${ext}`);
      if (existsSync(thumbPath)) {
        res.setHeader('Cache-Control', 'public, max-age=86400'); // 24h
        res.sendFile(thumbPath);
        return;
      }
    }

    // 🔧 缺失 → 从原图生成缩略图
    const photo = await getPhotoById(photoId);
    if (photo) {
      const absolutePath = join(__dirname, '..', '..', photo.file_path.replace(/^\//, ''));
      if (existsSync(absolutePath)) {
        try {
          const result = await generateThumbnail(absolutePath, photoId);
          if (result) {
            // 生成成功 → 从磁盘读取发送
            for (const ext of ['jpg', 'png', 'webp']) {
              const thumbPath = join(thumbDir, `${photoId}.${ext}`);
              if (existsSync(thumbPath)) {
                res.setHeader('Cache-Control', 'public, max-age=86400');
                res.sendFile(thumbPath);
                return;
              }
            }
          }
        } catch (genErr: any) {
          console.error(`[Storage] Thumbnail generation failed for ${photoId}:`, genErr?.message);
        }
      }

      // 无嵌入预览时回退到完整文件，截断 JPEG 会破坏图像。
      res.redirect('/api/storage/photo/' + encodeURIComponent(photoId) + '/full');
      return;
    }

    res.status(404).json({ error: 'Thumbnail not available' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
