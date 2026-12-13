import { Router, Request, Response } from 'express';
import { getAllPhotos, getPhotoById, getPhotosWithGps } from '../db/queries.js';
import { getDb, persistDb } from '../db/connection.js';
import { parseExif } from '../services/exif.service.js';
import { existsSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import { DIRS } from '../core/storage.js';

const router = Router();

/**
 * 在目录树中递归查找文件（广度优先，最多 3 层）
 * DIRS.photos 结构: photos/travel/YYYY-MM-DD/xxx.jpg
 */
function findFileInDir(rootDir: string, filename: string, maxDepth: number = 3): string | null {
  if (!existsSync(rootDir)) return null;

  // Level 0: 直接在根下
  const direct = join(rootDir, filename);
  if (existsSync(direct)) return direct;

  if (maxDepth <= 0) return null;

  try {
    const entries = readdirSync(rootDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory()) {
        const found = findFileInDir(join(rootDir, entry.name), filename, maxDepth - 1);
        if (found) return found;
      }
    }
  } catch { /* 权限不足等 */ }

  return null;
}

/** POST /api/photos/rescan-gps — 重新扫描所有照片的 GPS（修复 EXIF 解析 bug 后一键回填） */
router.post('/rescan-gps', async (_req: Request, res: Response) => {
  try {
    const db = await getDb();
    const result = db.exec('SELECT id, file_path FROM photos');
    if (!result.length) { res.json({ updated: 0, total: 0 }); return; }

    const rows = result[0].values as any[];
    let updated = 0;
    let notFound = 0;

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const [id, webPath] = [row[0] as string, row[1] as string];

      // /photos/travel/2024-01-15/xxx.jpg → 在 photos/ 树中搜
      // /uploads/xxx.jpg → 在 uploads/ 树中搜
      const isPhotos = webPath.startsWith('/photos/');
      const filename = webPath.split('/').pop()!;
      const searchDir = isPhotos ? DIRS.photos : DIRS.uploads;
      const realPath = findFileInDir(searchDir, filename, isPhotos ? 3 : 1);

      if (realPath) {
        const exif = await parseExif(realPath).catch(() => null);
        if (!exif) { notFound++; continue; }
        if (exif.hasGps && exif.latitude != null && exif.longitude != null) {
          db.run('UPDATE photos SET latitude = ?, longitude = ?, has_gps = 1, shoot_time = COALESCE(shoot_time, ?) WHERE id = ?',
            [exif.latitude, exif.longitude, exif.shootTime, id]);
          updated++;
        } else if (exif.shootTime) {
          db.run('UPDATE photos SET shoot_time = COALESCE(shoot_time, ?) WHERE id = ?', [exif.shootTime, id]);
        }
      } else {
        notFound++;
      }

      // 每 1000 张汇报一次进度
      if ((i + 1) % 1000 === 0) {
        console.log(`[RescanGPS] 进度: ${i + 1}/${rows.length} (updated: ${updated}, notFound: ${notFound})`);
      }
    }

    persistDb();
    const gpsTotal = db.exec('SELECT COUNT(*) FROM photos WHERE has_gps = 1')[0].values[0][0];
    console.log(`[RescanGPS] 完成: ${updated}/${rows.length} 张更新, GPS 照片总数: ${gpsTotal}`);
    res.json({ updated, total: rows.length, gpsPhotosNow: gpsTotal, notFound });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/** GET /api/photos — 获取所有照片 */
router.get('/', async (_req: Request, res: Response) => {
  try {
    const photos = await getAllPhotos();
    res.json(photos);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/** GET /api/photos/geotagged — 获取有 GPS 的照片 */
router.get('/geotagged', async (_req: Request, res: Response) => {
  try {
    const photos = await getPhotosWithGps();
    res.json(photos);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/** GET /api/photos/:id — 获取单张照片 */
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const photo = await getPhotoById(req.params.id);
    if (!photo) { res.status(404).json({ error: 'Photo not found' }); return; }
    res.json(photo);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/** PATCH /api/photos/:id — 手动编辑照片元数据（GPS、时间） */
router.patch('/:id', async (req: Request, res: Response) => {
  try {
    const db = await getDb();
    const { latitude, longitude, shoot_time } = req.body;
    const photoId = req.params.id;

    const existing = await getPhotoById(photoId);
    if (!existing) { res.status(404).json({ error: 'Photo not found' }); return; }

    // 构建更新
    const updates: string[] = [];
    const values: any[] = [];

    if (latitude !== undefined && longitude !== undefined) {
      updates.push('latitude = ?', 'longitude = ?', 'has_gps = 1');
      values.push(Number(latitude), Number(longitude));
    }
    if (shoot_time !== undefined) {
      updates.push('shoot_time = ?');
      values.push(String(shoot_time));
    }

    if (updates.length === 0) {
      res.status(400).json({ error: 'No fields to update' }); return;
    }

    values.push(photoId);
    db.run(`UPDATE photos SET ${updates.join(', ')} WHERE id = ?`, values);
    persistDb();

    const updated = await getPhotoById(photoId);
    res.json(updated);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/** DELETE /api/photos/:id — 删除单张照片 */
router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const db = await getDb();
    db.run(`DELETE FROM photos WHERE id = ?`, [req.params.id]);
    persistDb();
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
