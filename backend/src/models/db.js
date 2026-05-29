import { createClient } from '@libsql/client'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const DB_PATH = process.env.DATABASE_PATH || path.join(__dirname, '../../database.sqlite')

let db = null

export async function initDatabase() {
  db = createClient({
    url: `file:${DB_PATH}`,
  })

  // 创建热点表
  await db.execute(`
    CREATE TABLE IF NOT EXISTS hotspots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      content TEXT,
      summary TEXT,
      source TEXT NOT NULL,
      url TEXT,
      heat_score INTEGER DEFAULT 0,
      category TEXT,
      sentiment TEXT,
      fetched_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      crawled_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(title, source)
    )
  `)

  // 迁移：为旧表添加 crawled_at 字段（如果不存在）
  try {
    await db.execute(`ALTER TABLE hotspots ADD COLUMN crawled_at DATETIME`)
    // 为现有数据设置默认值
    await db.execute(`UPDATE hotspots SET crawled_at = created_at WHERE crawled_at IS NULL`)
    console.log('已添加 crawled_at 字段到 hotspots 表')
  } catch (err) {
    // 字段已存在，忽略错误
    if (!err.message.includes('duplicate column') && !err.message.includes('already exists')) {
      console.error('添加 crawled_at 字段失败:', err.message)
    }
  }

  // 迁移：为旧表添加 heat_rank 字段（如果不存在）
  try {
    await db.execute(`ALTER TABLE hotspots ADD COLUMN heat_rank INTEGER DEFAULT 0`)
    console.log('已添加 heat_rank 字段到 hotspots 表')
  } catch (err) {
    if (!err.message.includes('duplicate column') && !err.message.includes('already exists')) {
      console.error('添加 heat_rank 字段失败:', err.message)
    }
  }

  // 迁移：添加富内容展示字段（v1.2）
  const contentFields = [
    { name: 'published_at', def: 'TEXT' },
    { name: 'like_count', def: 'INTEGER DEFAULT 0' },
    { name: 'comment_count', def: 'INTEGER DEFAULT 0' },
    { name: 'share_count', def: 'INTEGER DEFAULT 0' },
    { name: 'view_count', def: 'INTEGER DEFAULT 0' },
    { name: 'copyright', def: 'TEXT' },
    { name: 'ai_relevance', def: 'TEXT' },
  ]

  for (const field of contentFields) {
    try {
      await db.execute(`ALTER TABLE hotspots ADD COLUMN ${field.name} ${field.def}`)
      console.log(`已添加 ${field.name} 字段到 hotspots 表`)
    } catch (err) {
      if (!err.message.includes('duplicate column') && !err.message.includes('already exists')) {
        console.error(`添加 ${field.name} 字段失败:`, err.message)
      }
    }
  }

  // 创建原始数据表
  await db.execute(`
    CREATE TABLE IF NOT EXISTS raw_data (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      platform TEXT NOT NULL,
      title TEXT NOT NULL,
      content TEXT,
      url TEXT,
      heat_rank INTEGER,
      raw_json TEXT,
      fetched_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `)

  // 创建配置表
  await db.execute(`
    CREATE TABLE IF NOT EXISTS settings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      key TEXT UNIQUE NOT NULL,
      value TEXT,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `)

  // 创建抓取日志表（增强版，含时间戳和性能指标）
  await db.execute(`
    CREATE TABLE IF NOT EXISTS crawl_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      platform TEXT NOT NULL,
      status TEXT NOT NULL,
      count INTEGER DEFAULT 0,
      duration INTEGER DEFAULT 0,
      error_message TEXT,
      crawled_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `)

  // 创建告警表
  await db.execute(`
    CREATE TABLE IF NOT EXISTS alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      platform TEXT NOT NULL,
      severity TEXT NOT NULL,
      message TEXT,
      details TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `)

  console.log('数据库初始化完成')
  return db
}

export function getDb() {
  if (!db) {
    throw new Error('数据库未初始化')
  }
  return db
}

export default { initDatabase, getDb }
