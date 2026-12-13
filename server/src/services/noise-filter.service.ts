import { getHomeLocations } from './filter-store.service.js';
import { getDb, persistDb } from '../db/connection.js';
import { haversineDistance } from './cluster.service.js';

export interface DayScore {
  date: string;                    // YYYY-MM-DD
  photoIds: string[];
  photoCount: number;
  overnightScore: number;          // 0-100
  distanceScore: number;           // 0-100
  spreadScore: number;             // 0-100
  totalScore: number;              // 加权总分
  verdict: 'travel' | 'doubt' | 'daily';
  details: {
    hasOvernightAway: boolean;
    totalDistanceKm: number;
    convexAreaKm2: number;
    nearestHomeKm: number;
  };
}

export interface FilterResult {
  travelDays: DayScore[];
  doubtDays: DayScore[];
  dailyDays: DayScore[];
  burstRemoved: string[];          // photo IDs removed as burst
  contentFiltered: string[];        // photo IDs filtered as documents
  stats: {
    totalPhotos: number;
    travelPhotos: number;
    dailyPhotos: number;
    doubtPhotos: number;
    removedPhotos: number;
  };
}

// 分类按照片判断，按日汇总仅用于兼容原有 API。
export async function runNoiseFilter(recheck = false): Promise<FilterResult> {
  const homes = await getHomeLocations();
  const db = await getDb();
  const [rows] = db.exec(`
    SELECT p.id, p.latitude, p.longitude, p.shoot_time, p.has_gps FROM photos p
    LEFT JOIN photo_classifications c ON p.id = c.photo_id
    WHERE c.photo_id IS NULL OR (? = 1 AND c.filter_reason IN ('圈内-日常','圈外-旅行'))
    ORDER BY p.shoot_time
  `, [Number(recheck)]);
  const result = emptyResult();
  if (!rows) return result;

  const days = new Map<string, DayScore>();
  db.run('BEGIN');
  try {
    const write = db.prepare(`INSERT OR REPLACE INTO photo_classifications
      (photo_id, category, filter_reason, score) VALUES (?,?,?,?)`);
    try {
      for (const [id, lat, lng, time, gps] of rows.values) {
        const daily = !gps || lat == null || lng == null || homes.some(home =>
          haversineDistance(Number(lat), Number(lng), home.latitude, home.longitude) <= home.radius_km);
        const verdict = daily ? 'daily' : 'travel';
        const date = String(time ?? '').slice(0, 10);
        const key = date + verdict;
        let day = days.get(key);
        if (!day) {
          day = { date, verdict, photoIds: [], photoCount: 0, totalScore: daily ? 0 : 100,
            overnightScore: 0, distanceScore: 0, spreadScore: 0,
            details: { hasOvernightAway: false, totalDistanceKm: 0, convexAreaKm2: 0, nearestHomeKm: 0 } };
          days.set(key, day);
          (daily ? result.dailyDays : result.travelDays).push(day);
        }
        day.photoIds.push(String(id));
        day.photoCount++;
        result.stats.totalPhotos++;
        result.stats[daily ? 'dailyPhotos' : 'travelPhotos']++;
        write.run([id, verdict, daily ? '圈内-日常' : '圈外-旅行', day.totalScore]);
      }
    } finally {
      write.free();
    }
    db.run('COMMIT');
  } catch (error) {
    db.run('ROLLBACK');
    throw error;
  }
  persistDb();
  return result;
}

function emptyResult(): FilterResult {
  return {
    travelDays: [], doubtDays: [], dailyDays: [],
    burstRemoved: [], contentFiltered: [],
    stats: { totalPhotos: 0, travelPhotos: 0, dailyPhotos: 0, doubtPhotos: 0, removedPhotos: 0 },
  };
}
