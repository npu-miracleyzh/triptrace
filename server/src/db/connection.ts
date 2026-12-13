import initSqlJs, { Database as SqlJsDatabase } from 'sql.js';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DB_PATH = process.env.TRIPTRACE_DB_PATH || join(__dirname, '..', '..', 'data', 'triptrace.db');

let db: SqlJsDatabase | null = null;

/** 获取数据库实例（单例） */
export async function getDb(): Promise<SqlJsDatabase> {
  if (db) return db;

  const SQL = await initSqlJs();

  if (DB_PATH !== ':memory:' && existsSync(DB_PATH)) {
    const buffer = readFileSync(DB_PATH);
    // 22MB+ DB 需足够 WASM heap，sql.js 需加载整个文件到内存
    db = new SQL.Database(buffer);
  } else {
    db = new SQL.Database();
  }

  // 执行 PRAGMA 优化内存和缓存
  db.run('PRAGMA cache_size = -64000');     // 64MB 缓存
  db.run('PRAGMA mmap_size = 268435456');    // 256MB memory-mapped I/O
  db.run('PRAGMA temp_store = MEMORY');      // 临时表放内存

  db.run('PRAGMA foreign_keys = ON');

  return db;
}

/** 持久化数据库到文件 */
export function persistDb(): void {
  if (!db || DB_PATH === ':memory:') return;
  const dir = dirname(DB_PATH);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  writeFileSync(DB_PATH, Buffer.from(db.export()));
}
