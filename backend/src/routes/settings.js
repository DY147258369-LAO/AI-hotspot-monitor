import express from 'express'
import { getDb } from '../models/db.js'

const router = express.Router()

// 获取配置
router.get('/', async (req, res) => {
  try {
    const db = getDb()
    const result = await db.execute('SELECT * FROM settings')

    const settings = {}
    result.rows.forEach((s) => {
      settings[s.key] = s.value
    })

    res.json(settings)
  } catch (error) {
    console.error('获取配置失败:', error)
    res.status(500).json({ error: '获取失败' })
  }
})

// 更新配置
router.post('/', async (req, res) => {
  try {
    const db = getDb()
    const { openrouterApiKey, crawlInterval, monitorKeywords, platformSearchEnabled } = req.body

    const settings = [
      { key: 'openrouterApiKey', value: openrouterApiKey },
      { key: 'crawlInterval', value: crawlInterval },
      { key: 'monitorKeywords', value: monitorKeywords },
    ]

    if (platformSearchEnabled) {
      settings.push({
        key: 'platform_search_enabled',
        value: typeof platformSearchEnabled === 'string' ? platformSearchEnabled : JSON.stringify(platformSearchEnabled),
      })
    }

    for (const setting of settings) {
      await db.execute({
        sql: `INSERT INTO settings (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`,
        args: [setting.key, setting.value],
      })
    }

    res.json({ success: true })
  } catch (error) {
    console.error('保存配置失败:', error)
    res.status(500).json({ error: '保存失败' })
  }
})

// 获取单个配置
export async function getSetting(key) {
  const db = getDb()
  const result = await db.execute({
    sql: 'SELECT value FROM settings WHERE key = ?',
    args: [key],
  })
  return result.rows[0] ? result.rows[0].value : null
}

export default router
