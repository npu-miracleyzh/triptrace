import { Router, Request, Response } from 'express';
import { v4 as uuid } from 'uuid';
import {
  getAllTrips, getMapData, getTripWithStops,
  deleteTrip, getStopsByTripId, getPhotosByStopId,
} from '../db/queries.js';
import { getDb, persistDb } from '../db/connection.js';
import { runClustering } from '../services/cluster.service.js';

const router = Router();

/** GET /api/trips/diag — 诊断：数据库状态概览 */
router.get('/diag', async (_req: Request, res: Response) => {
  try {
    const db = await getDb();
    const totalPhotos = db.exec('SELECT COUNT(*) FROM photos');
    const gpsPhotos = db.exec('SELECT COUNT(*) FROM photos WHERE has_gps = 1');
    const trips = db.exec('SELECT COUNT(*) FROM trips');
    const classified = db.exec("SELECT category, COUNT(*) as cnt FROM photo_classifications GROUP BY category");
    res.json({
      totalPhotos: totalPhotos[0]?.values?.[0]?.[0] || 0,
      gpsPhotos: gpsPhotos[0]?.values?.[0]?.[0] || 0,
      trips: trips[0]?.values?.[0]?.[0] || 0,
      classifications: classified[0]?.values?.map((r: any) => ({ category: r[0], count: r[1] })) || [],
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/** GET /api/trips — 获取所有旅行 */
router.get('/', async (_req: Request, res: Response) => {
  try {
    const trips = await getAllTrips();
    res.json(trips);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/map', async (_req, res) => {
  try {
    res.json(await getMapData());
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/** GET /api/trips/:id — 获取单个旅行（含 Stops 和 Photos） */
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const trip = await getTripWithStops(req.params.id);
    if (!trip) { res.status(404).json({ error: 'Trip not found' }); return; }
    res.json(trip);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/** DELETE /api/trips/:id — 删除旅行 */
router.delete('/:id', async (req: Request, res: Response) => {
  try {
    await deleteTrip(req.params.id);
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/** POST /api/trips/recluster — 手动触发重新聚类 */
router.post('/recluster', async (req: Request, res: Response) => {
  try {
    const { tripGapHours, stopRadiusKm, geocode } = req.body;
    const config: { tripGapHours?: number; stopRadiusKm?: number } = {};
    if ([tripGapHours, stopRadiusKm].some(n => n != null && (!Number.isFinite(n) || n <= 0))) {
      res.status(400).json({ error: '时间间隔与半径必须为正数' });
      return;
    }
    if (tripGapHours != null) config.tripGapHours = Number(tripGapHours);
    if (stopRadiusKm != null) config.stopRadiusKm = Number(stopRadiusKm);
    const count = await runClustering(config, { geocode });
    res.json({ success: true, tripsCreated: count });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/** POST /api/trips/geocode — 给所有 Stops 填充城市名（离线匹配，秒级） */
router.post('/geocode', async (_req: Request, res: Response) => {
  try {
    const db = await getDb();
    const stops = db.exec('SELECT id, center_lat, center_lng FROM stops');
    if (!stops.length || !stops[0].values.length) {
      res.json({ updated: 0, message: '所有 stops 已有城市名' }); return;
    }

    const { getCityName } = await import('../services/geocode.service.js');
    let updated = 0;
    const rows = stops[0].values as any[];

    for (const row of rows) {
      const [stopId, lat, lng] = [row[0] as string, row[1] as number, row[2] as number];
      const cityName = await getCityName(lat, lng);
      db.run('UPDATE stops SET city_name = ? WHERE id = ?', [cityName, stopId]);
      updated++;
    }

    persistDb();
    res.json({ updated, total: rows.length });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/** POST /api/trips/:id/split — 从指定位置拆分 Trip 为两个 */
router.post('/:id/split', async (req: Request, res: Response) => {
  try {
    const db = await getDb();
    const tripId = req.params.id;
    const { stopIndex } = req.body; // 从此 Stop 开始拆为新 Trip

    const trip = await getTripWithStops(tripId);
    if (!trip) { res.status(404).json({ error: 'Trip not found' }); return; }

    const sortedStops = trip.stops.sort((a, b) => a.stop_order - b.stop_order);
    const splitIdx = Number(stopIndex);
    if (!Number.isInteger(splitIdx) || splitIdx <= 0 || splitIdx >= sortedStops.length) {
      res.status(400).json({ error: 'Invalid split index' }); return;
    }

    const firstHalf = sortedStops.slice(0, splitIdx);
    const secondHalf = sortedStops.slice(splitIdx);

    // 创建新 Trip
    const newTripId = uuid();
    const newTripTimes = getMinMaxTimes(secondHalf);
    db.run(
      `INSERT INTO trips (id, time_start, time_end, total_photos, overall_summary, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [newTripId, newTripTimes.min, newTripTimes.max,
       secondHalf.reduce((s, st) => s + st.photo_count, 0), null, new Date().toISOString()]
    );

    // 移动 Stops 到新 Trip
    for (let i = 0; i < secondHalf.length; i++) {
      db.run(`UPDATE stops SET trip_id = ?, stop_order = ? WHERE id = ?`,
        [newTripId, i, secondHalf[i].id]);
      db.run(`UPDATE photos SET trip_id = ? WHERE stop_id = ?`,
        [newTripId, secondHalf[i].id]);
    }

    // 更新旧 Trip
    for (let i = 0; i < firstHalf.length; i++) {
      db.run(`UPDATE stops SET stop_order = ? WHERE id = ?`, [i, firstHalf[i].id]);
    }
    const oldTimes = getMinMaxTimes(firstHalf);
    const oldCount = firstHalf.reduce((s, st) => s + st.photo_count, 0);
    db.run(`UPDATE trips SET time_start = ?, time_end = ?, total_photos = ? WHERE id = ?`,
      [oldTimes.min, oldTimes.max, oldCount, tripId]);

    persistDb();

    res.json({ success: true, newTripId });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/** POST /api/trips/:id/merge — 合并两个 Stop */
router.post('/:id/merge', async (req: Request, res: Response) => {
  try {
    const db = await getDb();
    const { stopIdA, stopIdB } = req.body;

    if (!stopIdA || !stopIdB) {
      res.status(400).json({ error: 'stopIdA and stopIdB required' }); return;
    }

    const stops = await getStopsByTripId(req.params.id);
    if (stopIdA === stopIdB || ![stopIdA, stopIdB].every(id => stops.some(s => s.id === id))) {
      res.status(400).json({ error: '请选择同一旅行内的两个不同站点' });
      return;
    }

    // 获取两个 Stop 的照片
    const photosA = await getPhotosByStopId(stopIdA);
    const photosB = await getPhotosByStopId(stopIdB);
    const allPhotos = [...photosA, ...photosB];

    // 计算合并后的中心和时间
    const lats = allPhotos.filter(p => p.latitude != null).map(p => p.latitude!);
    const lngs = allPhotos.filter(p => p.longitude != null).map(p => p.longitude!);
    const times = allPhotos.filter(p => p.shoot_time != null).map(p => new Date(p.shoot_time!).getTime());

    const centerLat = lats.length > 0 ? lats.reduce((a, b) => a + b, 0) / lats.length : 0;
    const centerLng = lngs.length > 0 ? lngs.reduce((a, b) => a + b, 0) / lngs.length : 0;

    // 更新 Stop A 为合并后的数据
    db.run(`UPDATE stops SET center_lat = ?, center_lng = ?, photo_count = ?,
      time_start = ?, time_end = ? WHERE id = ?`, [
      centerLat, centerLng, allPhotos.length,
      times.length > 0 ? new Date(Math.min(...times)).toISOString() : null,
      times.length > 0 ? new Date(Math.max(...times)).toISOString() : null,
      stopIdA,
    ]);

    // 移动 Stop B 的照片到 Stop A
    db.run(`UPDATE photos SET stop_id = ? WHERE stop_id = ?`, [stopIdA, stopIdB]);

    // 删除 Stop B
    db.run(`DELETE FROM stops WHERE id = ?`, [stopIdB]);

    // 重新编号
    const trip = await getTripWithStops(req.params.id);
    if (trip) {
      const sorted = trip.stops
        .filter(s => s.id !== stopIdB)
        .sort((a, b) => a.stop_order - b.stop_order);
      for (let i = 0; i < sorted.length; i++) {
        db.run(`UPDATE stops SET stop_order = ? WHERE id = ?`, [i, sorted[i].id]);
      }
    }

    persistDb();

    res.json({ success: true, mergedStopId: stopIdA });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== Helpers ====================

function getMinMaxTimes(stops: Array<{ time_start: string | null; time_end: string | null }>) {
  const times = stops
    .flatMap(s => [s.time_start, s.time_end])
    .filter(Boolean) as string[];
  return {
    min: times.length > 0 ? new Date(Math.min(...times.map(t => new Date(t).getTime()))).toISOString() : new Date().toISOString(),
    max: times.length > 0 ? new Date(Math.max(...times.map(t => new Date(t).getTime()))).toISOString() : new Date().toISOString(),
  };
}

export default router;
