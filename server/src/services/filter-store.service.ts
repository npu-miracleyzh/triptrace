/**
 * 过滤器配置存储
 * 管理：家/公司位置、过滤阈值、用户反馈样本、照片分类
 */
import { getDb, persistDb } from '../db/connection.js';

export interface HomeLocation {
  id: string;
  name: string;         // "家" | "公司" | ...
  latitude: number;
  longitude: number;
  radius_km: number;    // 日常活动半径
  created_at: string;
}

export interface FilterConfig {
  // 基础过滤
  home_radius_km: number;           // 离家半径阈值，默认 2
  min_photos_per_day: number;       // 单日最低照片数，默认 5
  enable_content_filter: boolean;   // 启用内容识别过滤

  // 三重评分
  overnight_distance_km: number;    // 深夜外地判定距离，默认 10
  daily_trajectory_km: number;      // 日间累计轨迹阈值，默认 15
  spread_area_km2: number;          // 覆盖面积阈值，默认 5
  travel_pass_score: number;        // 旅行判定及格线，默认 60
  travel_doubt_score: number;       // 存疑分数线，默认 30

  // 连拍去重
  burst_time_seconds: number;       // 连拍时间窗口，默认 5
  burst_max_count: number;          // 窗口内最多保留，默认 1
}

export interface FeedbackSample {
  id: string;
  date: string;          // 日期 YYYY-MM-DD
  features: string;      // JSON: {overnight, distance, spread, score}
  is_travel: boolean;    // 用户判定结果
  created_at: string;
}

export const DEFAULT_FILTER_CONFIG: FilterConfig = {
  home_radius_km: 15,
  min_photos_per_day: 5,
  enable_content_filter: true,
  overnight_distance_km: 10,
  daily_trajectory_km: 15,
  spread_area_km2: 5,
  travel_pass_score: 40,
  travel_doubt_score: 20,
  burst_time_seconds: 5,
  burst_max_count: 1,
};

/** 初始化过滤相关表 */
export async function initFilterSchema(): Promise<void> {
  const db = await getDb();

  db.run(`
    CREATE TABLE IF NOT EXISTS home_locations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL DEFAULT '家',
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      radius_km REAL DEFAULT 2,
      created_at TEXT DEFAULT (datetime('now'))
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS filter_config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS feedback_samples (
      id TEXT PRIMARY KEY,
      date TEXT NOT NULL,
      features TEXT NOT NULL,
      is_travel INTEGER NOT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS photo_classifications (
      photo_id TEXT PRIMARY KEY REFERENCES photos(id) ON DELETE CASCADE,
      category TEXT NOT NULL DEFAULT 'pending',  -- 'travel' | 'daily' | 'document' | 'burst_dup' | 'pending'
      filter_reason TEXT,
      score REAL,
      classified_at TEXT DEFAULT (datetime('now'))
    )
  `);

  // 初始化默认配置
  for (const [key, value] of Object.entries(DEFAULT_FILTER_CONFIG)) {
    db.run(
      `INSERT OR IGNORE INTO filter_config (key, value) VALUES (?, ?)`,
      [key, String(value)]
    );
  }

  persistDb();
}

// ==================== Home Locations ====================

export async function getHomeLocations(): Promise<HomeLocation[]> {
  const db = await getDb();
  const result = db.exec(`SELECT * FROM home_locations ORDER BY created_at DESC`);
  if (!result.length) return [];
  return result[0].values.map(row => ({
    id: row[0] as string,
    name: row[1] as string,
    latitude: row[2] as number,
    longitude: row[3] as number,
    radius_km: row[4] as number,
    created_at: row[5] as string,
  }));
}

export async function addHomeLocation(loc: Omit<HomeLocation, 'id' | 'created_at'>): Promise<HomeLocation> {
  const db = await getDb();
  const { v4: uuid } = await import('uuid');
  const id = uuid();
  const now = new Date().toISOString();
  db.run(
    `INSERT INTO home_locations (id, name, latitude, longitude, radius_km, created_at) VALUES (?,?,?,?,?,?)`,
    [id, loc.name, loc.latitude, loc.longitude, loc.radius_km, now]
  );
  persistDb();
  return { id, ...loc, created_at: now };
}

export async function deleteHomeLocation(id: string): Promise<void> {
  const db = await getDb();
  db.run(`DELETE FROM home_locations WHERE id = ?`, [id]);
  persistDb();
}

// ==================== Config ====================

export async function getFilterConfig(): Promise<FilterConfig> {
  const db = await getDb();
  const result = db.exec(`SELECT key, value FROM filter_config`);
  const config = { ...DEFAULT_FILTER_CONFIG };
  if (result.length) {
    for (const row of result[0].values) {
      const key = row[0] as string;
      const val = row[1] as string;
      if (key in config) {
        (config as any)[key] = parseFloat(val);
      }
    }
  }
  return config;
}

export async function updateFilterConfig(updates: Partial<FilterConfig>): Promise<FilterConfig> {
  const db = await getDb();
  for (const [key, value] of Object.entries(updates)) {
    if (key in DEFAULT_FILTER_CONFIG) {
      db.run(
        `INSERT OR REPLACE INTO filter_config (key, value) VALUES (?, ?)`,
        [key, String(value)]
      );
    }
  }
  persistDb();
  return getFilterConfig();
}

// ==================== Feedback ====================

export async function addFeedback(date: string, features: Record<string, number>, isTravel: boolean): Promise<void> {
  const db = await getDb();
  const { v4: uuid } = await import('uuid');
  db.run(
    `INSERT INTO feedback_samples (id, date, features, is_travel) VALUES (?,?,?,?)`,
    [uuid(), date, JSON.stringify(features), isTravel ? 1 : 0]
  );
  persistDb();
}

export async function getFeedbackSamples(): Promise<FeedbackSample[]> {
  const db = await getDb();
  const result = db.exec(`SELECT * FROM feedback_samples ORDER BY created_at DESC LIMIT 200`);
  if (!result.length) return [];
  return result[0].values.map(row => ({
    id: row[0] as string,
    date: row[1] as string,
    features: row[2] as string,
    is_travel: (row[3] as number) === 1,
    created_at: row[4] as string,
  }));
}

/** 根据反馈样本，微调用户个性化阈值 */
export async function getPersonalizedThresholds(): Promise<Partial<FilterConfig>> {
  const samples = await getFeedbackSamples();
  if (samples.length < 5) return {}; // 样本不足，使用默认值

  const travelSamples = samples.filter(s => s.is_travel);
  const dailySamples = samples.filter(s => !s.is_travel);

  if (dailySamples.length === 0) return {};

  // 分析日常样本的特征，微调阈值
  const dailyScores: number[] = [];
  for (const s of dailySamples) {
    try {
      const f = JSON.parse(s.features);
      if (f.score != null) dailyScores.push(f.score);
    } catch {}
  }

  if (dailyScores.length < 3) return {};

  // 日常样本平均分 + 1个标准差 = 新的及格线（但不超过默认值±20）
  const avg = dailyScores.reduce((a, b) => a + b, 0) / dailyScores.length;
  const variance = dailyScores.reduce((s, v) => s + (v - avg) ** 2, 0) / dailyScores.length;
  const std = Math.sqrt(variance);
  const personalizedScore = Math.min(80, Math.max(40, Math.round(avg + std)));

  return { travel_pass_score: personalizedScore };
}

// ==================== Photo Classification ====================

export async function classifyPhoto(photoId: string, category: string, reason?: string, score?: number): Promise<void> {
  const db = await getDb();
  db.run(
    `INSERT OR REPLACE INTO photo_classifications (photo_id, category, filter_reason, score, classified_at)
     VALUES (?,?,?,?,datetime('now'))`,
    [photoId, category, reason || null, score ?? null]
  );
  persistDb();
}

export async function getPhotoClassification(photoId: string): Promise<{ category: string; reason: string | null; score: number | null } | null> {
  const db = await getDb();
  const result = db.exec(`SELECT category, filter_reason, score FROM photo_classifications WHERE photo_id = ?`, [photoId]);
  if (!result.length || !result[0].values.length) return null;
  const row = result[0].values[0];
  return { category: row[0] as string, reason: row[1] as string | null, score: row[2] as number | null };
}

export async function getUnclassifiedPhotos(): Promise<string[]> {
  const db = await getDb();
  // Photos not yet in photo_classifications
  const result = db.exec(
    `SELECT p.id FROM photos p LEFT JOIN photo_classifications pc ON p.id = pc.photo_id WHERE pc.photo_id IS NULL`
  );
  if (!result.length) return [];
  return result[0].values.map(row => row[0] as string);
}

export async function getDailyPhotos(): Promise<string[]> {
  const db = await getDb();
  const result = db.exec(`SELECT photo_id FROM photo_classifications WHERE category = 'daily'`);
  if (!result.length) return [];
  return result[0].values.map(row => row[0] as string);
}

export async function getTravelPhotos(): Promise<string[]> {
  const db = await getDb();
  const result = db.exec(`SELECT photo_id FROM photo_classifications WHERE category = 'travel'`);
  if (!result.length) return [];
  return result[0].values.map(row => row[0] as string);
}

export async function reclassifyPhoto(photoId: string, newCategory: string, reason?: string): Promise<void> {
  const db = await getDb();
  db.run(
    `UPDATE photo_classifications SET category = ?, filter_reason = ?, classified_at = datetime('now') WHERE photo_id = ?`,
    [newCategory, reason || 'manual correction', photoId]
  );
  persistDb();
}
