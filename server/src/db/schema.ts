import { getDb, persistDb } from './connection.js';

/** 初始化数据库表结构 */
export async function initSchema(): Promise<void> {
  const db = await getDb();

  db.run(`
    CREATE TABLE IF NOT EXISTS trips (
      id TEXT PRIMARY KEY,
      time_start TEXT NOT NULL,
      time_end TEXT NOT NULL,
      total_photos INTEGER DEFAULT 0,
      overall_summary TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS stops (
      id TEXT PRIMARY KEY,
      trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
      city_name TEXT,
      center_lat REAL NOT NULL,
      center_lng REAL NOT NULL,
      time_start TEXT,
      time_end TEXT,
      photo_count INTEGER DEFAULT 0,
      stop_summary TEXT,
      stop_order INTEGER DEFAULT 0
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS photos (
      id TEXT PRIMARY KEY,
      filename TEXT NOT NULL,
      file_path TEXT NOT NULL,
      upload_time TEXT DEFAULT (datetime('now')),
      latitude REAL,
      longitude REAL,
      shoot_time TEXT,
      device TEXT,
      trip_id TEXT REFERENCES trips(id) ON DELETE SET NULL,
      stop_id TEXT REFERENCES stops(id) ON DELETE SET NULL,
      has_gps INTEGER DEFAULT 0
    )
  `);

  // 迁移：为旧表添加新列（如果不存在）
  const migrations = [
    `ALTER TABLE trips ADD COLUMN archive_path TEXT`,
    `ALTER TABLE trips ADD COLUMN archived_at TEXT`,
    `ALTER TABLE photos ADD COLUMN thumbnail_path TEXT`,
  ];
  for (const sql of migrations) {
    try { db.run(sql); } catch { /* 列可能已存在 */ }
  }

  // 聚类会重建旅行 ID，归档定位必须随照片保留。
  db.run(`CREATE TABLE IF NOT EXISTS photo_archives (
    photo_id TEXT PRIMARY KEY REFERENCES photos(id) ON DELETE CASCADE,
    zip_path TEXT NOT NULL, entry_name TEXT NOT NULL
  )`);
  db.run(`INSERT OR IGNORE INTO photo_archives (photo_id, zip_path, entry_name)
    SELECT p.id, t.archive_path, p.filename FROM photos p JOIN trips t ON p.trip_id = t.id
    WHERE t.archive_path IS NOT NULL AND t.archive_path != ''`);

  // 处理流水线检查点（断点续传）
  db.run(`
    CREATE TABLE IF NOT EXISTS processing_checkpoints (
      file_path TEXT PRIMARY KEY,
      stage TEXT NOT NULL DEFAULT 'pending',
      stage_data TEXT,
      error_message TEXT,
      updated_at TEXT DEFAULT (datetime('now'))
    )
  `);

  // 索引
  db.run(`CREATE INDEX IF NOT EXISTS idx_checkpoints_stage ON processing_checkpoints(stage)`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_photos_trip ON photos(trip_id)`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_photos_stop ON photos(stop_id)`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_stops_trip ON stops(trip_id)`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_photos_shoot_time ON photos(shoot_time)`);
  persistDb();
  console.log('[DB] Schema initialized');
}
