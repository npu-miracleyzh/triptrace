import { Router, Request, Response } from 'express';
import {
  getFilterConfig, updateFilterConfig,
  getHomeLocations, addHomeLocation, deleteHomeLocation,
  addFeedback, getFeedbackSamples, getPersonalizedThresholds,
  getDailyPhotos, getTravelPhotos, reclassifyPhoto, classifyPhoto,
} from '../services/filter-store.service.js';
import { runNoiseFilter } from '../services/noise-filter.service.js';
import { getPhotoById, getAllPhotos } from '../db/queries.js';
import { runClustering } from '../services/cluster.service.js';
import { parseExif } from '../services/exif.service.js';
import { getDb, persistDb } from '../db/connection.js';
import { existsSync, readdirSync, statSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __filtername = dirname(fileURLToPath(import.meta.url));
const STORAGE_ROOT = join(__filtername, '..', '..');

/** 递归搜索文件名，返回完整路径 */
function findFile(dir: string, targetName: string, depth = 4): string | null {
  if (depth <= 0) return null;
  try {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (entry === targetName) return full;
      try {
        if (statSync(full).isDirectory()) {
          const found = findFile(full, targetName, depth - 1);
          if (found) return found;
        }
      } catch {}
    }
  } catch {}
  return null;
}

const router = Router();

// ==================== Config ====================

/** GET /api/filter/config */
router.get('/config', async (_req: Request, res: Response) => {
  try {
    const config = await getFilterConfig();
    const personalized = await getPersonalizedThresholds();
    res.json({ config, personalized });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

/** PATCH /api/filter/config */
router.patch('/config', async (req: Request, res: Response) => {
  try {
    const config = await updateFilterConfig(req.body);
    res.json(config);
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

// ==================== Home Locations ====================

/** GET /api/filter/homes */
router.get('/homes', async (_req: Request, res: Response) => {
  try {
    const homes = await getHomeLocations();
    res.json(homes);
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

/** POST /api/filter/homes */
router.post('/homes', async (req: Request, res: Response) => {
  try {
    const { name, latitude, longitude, radius_km } = req.body;
    if (!latitude || !longitude) {
      res.status(400).json({ error: 'latitude and longitude required' }); return;
    }
    const home = await addHomeLocation({
      name: name || '家',
      latitude: Number(latitude),
      longitude: Number(longitude),
      radius_km: Number(radius_km) || 10,
    });
    res.json(home);
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

/** PATCH /api/filter/homes/:id — 更新家的半径等 */
router.patch('/homes/:id', async (req: Request, res: Response) => {
  try {
    const db = await getDb();
    const { radius_km, name } = req.body;
    if (radius_km !== undefined) {
      db.run('UPDATE home_locations SET radius_km = ? WHERE id = ?', [Number(radius_km), req.params.id]);
    }
    if (name !== undefined) {
      db.run('UPDATE home_locations SET name = ? WHERE id = ?', [String(name), req.params.id]);
    }
    persistDb();
    res.json({ success: true });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

/** DELETE /api/filter/homes/:id */
router.delete('/homes/:id', async (req: Request, res: Response) => {
  try {
    await deleteHomeLocation(req.params.id);
    res.json({ success: true });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

// ==================== Filter Pipeline ====================

/** POST /api/filter/reset — 清空所有分类，重新开始 */
router.post('/reset', async (_req: Request, res: Response) => {
  try {
    const db = await getDb();
    db.run('DELETE FROM photo_classifications');
    persistDb();
    res.json({ success: true, message: '分类已清空，请重新执行过滤' });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

/** POST /api/filter/run — 执行过滤器 */
router.post('/run', async (_req: Request, res: Response) => {
  try {
    const result = await runNoiseFilter();
    res.json(result);
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

/** POST /api/filter/run-and-cluster — 过滤 + 聚类 */
router.post('/run-and-cluster', async (req: Request, res: Response) => {
  try {
    const filterResult = await runNoiseFilter(true);
    const tripCount = await runClustering();
    res.json({ filter: filterResult, clustering: { tripsCreated: tripCount } });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

/** POST /api/filter/reparse-gps — 重新解析所有照片的 EXIF GPS（修复旧数据） */
router.post('/reparse-gps', async (_req: Request, res: Response) => {
  try {
    const photos = await getAllPhotos();
    const db = await getDb();
    let updated = 0;
    let skipped = 0;

    for (const photo of photos) {
      try {
        // 先尝试原位查找，失败则在 photos/ 和 uploads/ 下递归搜索
        const relPath = photo.file_path.replace(/^\/+/, '');
        let absPath = join(STORAGE_ROOT, relPath);
        if (!existsSync(absPath)) {
          const fname = photo.file_path.split('/').pop()!;
          const found = findFile(join(STORAGE_ROOT, 'photos'), fname)
                    || findFile(join(STORAGE_ROOT, 'uploads'), fname);
          if (found) absPath = found;
          else { skipped++; continue; }
        }

        const exif = await parseExif(absPath);
        if (exif.hasGps && exif.latitude != null && exif.longitude != null) {
          db.run(
            `UPDATE photos SET latitude = ?, longitude = ?, has_gps = 1 WHERE id = ?`,
            [exif.latitude, exif.longitude, photo.id]
          );
          updated++;
        } else {
          skipped++;
        }
      } catch { skipped++; }
    }

    persistDb();
    res.json({ success: true, total: photos.length, updated, skipped });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

// ==================== Classified Photos ====================

/** GET /api/filter/photos/daily — 获取日常照片 */
router.get('/photos/daily', async (_req: Request, res: Response) => {
  try {
    const ids = await getDailyPhotos();
    const photos = [];
    for (const id of ids) {
      const p = await getPhotoById(id);
      if (p) photos.push(p);
    }
    res.json(photos);
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

/** GET /api/filter/photos/travel — 获取旅行照片 */
router.get('/photos/travel', async (_req: Request, res: Response) => {
  try {
    const ids = await getTravelPhotos();
    const photos = [];
    for (const id of ids) {
      const p = await getPhotoById(id);
      if (p) photos.push(p);
    }
    res.json(photos);
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

/** POST /api/filter/photos/:id/reclassify — 手动重新分类 */
router.post('/photos/:id/reclassify', async (req: Request, res: Response) => {
  try {
    const { category, reason } = req.body; // 'travel' | 'daily'
    await reclassifyPhoto(req.params.id, category, reason);
    res.json({ success: true });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

// ==================== Feedback ====================

/** POST /api/filter/feedback — 提交反馈 */
router.post('/feedback', async (req: Request, res: Response) => {
  try {
    const { date, features, isTravel } = req.body;
    await addFeedback(date, features, isTravel);
    res.json({ success: true });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

/** GET /api/filter/feedback */
router.get('/feedback', async (_req: Request, res: Response) => {
  try {
    const samples = await getFeedbackSamples();
    res.json(samples);
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

/** POST /api/filter/reset-all — 清空全部照片/旅行/分类数据 */
router.post('/reset-all', async (_req: Request, res: Response) => {
  try {
    const db = await getDb();
    db.run(`DELETE FROM photo_classifications`);
    db.run(`DELETE FROM photos`);
    db.run(`DELETE FROM stops`);
    db.run(`DELETE FROM trips`);
    db.run(`DELETE FROM documents`);
    db.run(`DELETE FROM filter_config`);
    db.run(`DELETE FROM home_locations`);
    db.run(`DELETE FROM feedback_samples`);
    persistDb();
    res.json({ success: true, message: 'All data cleared. Files in uploads/photos/videos/documents/ remain on disk.' });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

export default router;
