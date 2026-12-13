import { getDb, persistDb } from './connection.js';
import { Photo, Trip, Stop, TripWithStops, StopWithPhotos } from '../types.js';

// ==================== PHOTOS ====================

/** 插入单张照片 */
export async function insertPhoto(photo: Photo): Promise<void> {
  const db = await getDb();
  db.run(
    `INSERT INTO photos (id, filename, file_path, upload_time, latitude, longitude, shoot_time, device, trip_id, stop_id, has_gps)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      photo.id, photo.filename, photo.file_path, photo.upload_time,
      photo.latitude, photo.longitude, photo.shoot_time, photo.device,
      photo.trip_id, photo.stop_id, photo.has_gps ? 1 : 0,
    ]
  );
  persistDb();
}

/** 批量插入照片 */
export async function insertPhotos(photos: Photo[]): Promise<void> {
  const db = await getDb();
  const stmt = db.prepare(
    `INSERT INTO photos (id, filename, file_path, upload_time, latitude, longitude, shoot_time, device, trip_id, stop_id, has_gps)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const p of photos) {
    stmt.run([
      p.id, p.filename, p.file_path, p.upload_time,
      p.latitude, p.longitude, p.shoot_time, p.device,
      p.trip_id, p.stop_id, p.has_gps ? 1 : 0,
    ]);
  }
  stmt.free();
  persistDb();
}

/** 获取所有照片 */
export async function getAllPhotos(): Promise<Photo[]> {
  const db = await getDb();
  const result = db.exec(`SELECT * FROM photos ORDER BY shoot_time ASC`);
  if (!result.length) return [];
  return rowsToPhotos(result[0].values, result[0].columns);
}

/** 获取有 GPS 的照片 */
export async function getPhotosWithGps(): Promise<Photo[]> {
  const db = await getDb();
  const result = db.exec(`SELECT * FROM photos WHERE has_gps = 1 AND shoot_time IS NOT NULL ORDER BY shoot_time ASC`);
  if (!result.length) return [];
  return rowsToPhotos(result[0].values, result[0].columns);
}

/** 获取有 GPS 且未被标记为 daily 的照片（用于聚类） */
export async function getPhotosForClustering(): Promise<Photo[]> {
  const db = await getDb();
  const result = db.exec(`
    SELECT p.* FROM photos p
    LEFT JOIN photo_classifications pc ON p.id = pc.photo_id
    WHERE p.has_gps = 1 AND p.shoot_time IS NOT NULL
      AND (pc.category IS NULL OR pc.category IN ('travel', 'doubt'))
    ORDER BY p.shoot_time ASC
  `);
  if (!result.length) return [];
  return rowsToPhotos(result[0].values, result[0].columns);
}

/** 批量记录已成功移动的照片路径。 */
export async function updatePhotoFilePaths(paths: Map<string, string>): Promise<void> {
  if (!paths.size) return;
  const db = await getDb();
  const stmt = db.prepare('UPDATE photos SET file_path = ? WHERE id = ?');
  try {
    for (const [id, path] of paths) stmt.run([path, id]);
  } finally {
    stmt.free();
  }
  persistDb();
}

/** 批量获取照片分类 */
export async function getPhotoClassifications(photoIds: string[]): Promise<Map<string, string>> {
  const db = await getDb();
  const map = new Map<string, string>();
  if (photoIds.length === 0) return map;
  if (photoIds.length > 900) {
    for (let i = 0; i < photoIds.length; i += 900) {
      const chunk = await getPhotoClassifications(photoIds.slice(i, i + 900));
      for (const [id, category] of chunk) map.set(id, category);
    }
    return map;
  }
  const placeholders = photoIds.map(() => '?').join(',');
  const result = db.exec(
    `SELECT photo_id, category FROM photo_classifications WHERE photo_id IN (${placeholders})`,
    photoIds,
  );
  if (result.length) {
    for (const row of result[0].values) {
      map.set(row[0] as string, row[1] as string);
    }
  }
  return map;
}

/** 获取单张照片 */
export async function getPhotoById(id: string): Promise<Photo | null> {
  const db = await getDb();
  const result = db.exec(`SELECT * FROM photos WHERE id = ?`, [id]);
  if (!result.length) return null;
  const rows = rowsToPhotos(result[0].values, result[0].columns);
  return rows[0] || null;
}

/** 按 file_path 查照片（去重用） */
export async function getPhotoByFilePath(filePath: string): Promise<Photo | null> {
  const db = await getDb();
  const result = db.exec(`SELECT * FROM photos WHERE file_path = ?`, [filePath]);
  if (!result.length) return null;
  const rows = rowsToPhotos(result[0].values, result[0].columns);
  return rows[0] || null;
}

/** 获取所有已入库照片的 file_path 集合（去重用） */
export async function getAllPhotoFilePaths(): Promise<Set<string>> {
  const db = await getDb();
  const result = db.exec(`SELECT file_path FROM photos`);
  if (!result.length) return new Set();
  const paths = new Set<string>();
  for (const row of result[0].values) {
    paths.add(row[0] as string);
  }
  return paths;
}

/** 获取所有 Trips */
export async function getAllTrips(): Promise<Trip[]> {
  const db = await getDb();
  const result = db.exec(`SELECT * FROM trips ORDER BY time_start DESC`);
  if (!result.length) return [];
  return rowsToTrips(result[0].values, result[0].columns);
}

/** 获取单个 Trip */
export async function getTripById(id: string): Promise<Trip | null> {
  const db = await getDb();
  const result = db.exec(`SELECT * FROM trips WHERE id = ?`, [id]);
  if (!result.length) return null;
  const rows = rowsToTrips(result[0].values, result[0].columns);
  return rows[0] || null;
}

/** 获取 Trip 及其 Stops 和 Photos */
export async function getTripWithStops(id: string): Promise<TripWithStops | null> {
  const trip = await getTripById(id);
  if (!trip) return null;
  const stops = await getStopsByTripId(id);
  const stopsWithPhotos: StopWithPhotos[] = [];
  for (const stop of stops) {
    const photos = await getPhotosByStopId(stop.id);
    stopsWithPhotos.push({ ...stop, photos });
  }
  return { ...trip, stops: stopsWithPhotos };
}

/** 更新 Trip 统计 */
export async function updateTripStats(tripId: string): Promise<void> {
  const db = await getDb();
  const result = db.exec(`SELECT COUNT(*) as cnt, MIN(shoot_time) as t1, MAX(shoot_time) as t2 FROM photos WHERE trip_id = ?`, [tripId]);
  if (!result.length || !result[0].values.length) return;
  const row = result[0].values[0];
  const count = row[0] as number;
  const tStart = row[1] as string | null;
  const tEnd = row[2] as string | null;
  db.run(`UPDATE trips SET total_photos = ?, time_start = COALESCE(?, time_start), time_end = COALESCE(?, time_end) WHERE id = ?`,
    [count, tStart, tEnd, tripId]);
  persistDb();
}

/** 删除 Trip 及其关联 */
export async function deleteTrip(id: string): Promise<void> {
  const db = await getDb();
  db.run(`UPDATE photos SET trip_id = NULL, stop_id = NULL WHERE trip_id = ?`, [id]);
  db.run(`DELETE FROM stops WHERE trip_id = ?`, [id]);
  db.run(`DELETE FROM trips WHERE id = ?`, [id]);
  persistDb();
}

// ==================== STOPS ====================

/** 获取 Trip 下的所有 Stops */
export async function getStopsByTripId(tripId: string): Promise<Stop[]> {
  const db = await getDb();
  const result = db.exec(`SELECT * FROM stops WHERE trip_id = ? ORDER BY stop_order ASC`, [tripId]);
  if (!result.length) return [];
  return rowsToStops(result[0].values, result[0].columns);
}

/** 获取 Stop 下的所有 Photos */
export async function getPhotosByStopId(stopId: string): Promise<Photo[]> {
  const db = await getDb();
  const result = db.exec(`SELECT * FROM photos WHERE stop_id = ? ORDER BY shoot_time ASC`, [stopId]);
  if (!result.length) return [];
  return rowsToPhotos(result[0].values, result[0].columns);
}

/** 一次读取地图快照，只返回已分配站点的旅行照片。 */
export async function getMapData() {
  const db = await getDb();
  const [trips] = db.exec('SELECT * FROM trips ORDER BY time_start DESC');
  const [stops] = db.exec('SELECT * FROM stops ORDER BY trip_id, stop_order');
  const [photos] = db.exec(`
    SELECT p.* FROM photos p JOIN stops s ON p.stop_id = s.id AND p.trip_id = s.trip_id
    LEFT JOIN photo_classifications c ON p.id = c.photo_id
    WHERE p.has_gps = 1 AND p.shoot_time IS NOT NULL AND COALESCE(c.category, '') != 'daily'
    ORDER BY p.shoot_time ASC
  `);
  return {
    trips: trips ? rowsToTrips(trips.values, trips.columns) : [],
    stops: stops ? rowsToStops(stops.values, stops.columns) : [],
    photos: photos ? rowsToPhotos(photos.values, photos.columns) : [],
  };
}

// ==================== HELPERS ====================

function rowToObj<T>(values: any[], columns: string[]): T {
  const obj: any = {};
  columns.forEach((col, i) => {
    obj[col] = values[i];
  });
  // Convert has_gps integer to boolean
  if ('has_gps' in obj) obj.has_gps = obj.has_gps === 1;
  return obj as T;
}

function rowsToPhotos(values: any[][], columns: string[]): Photo[] {
  return values.map(row => rowToObj<Photo>(row, columns));
}

function rowsToTrips(values: any[][], columns: string[]): Trip[] {
  return values.map(row => rowToObj<Trip>(row, columns));
}

function rowsToStops(values: any[][], columns: string[]): Stop[] {
  return values.map(row => rowToObj<Stop>(row, columns));
}
