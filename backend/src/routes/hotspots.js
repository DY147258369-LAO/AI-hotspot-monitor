import express from 'express'
import { getDb } from '../models/db.js'

const router = express.Router()

// 获取统计数据 - 必须放在 /:id 前面
router.get('/stats', async (req, res) => {
  try {
    const db = getDb()

    const total = await db.execute('SELECT COUNT(*) as count FROM hotspots')
    const todayCount = await db.execute("SELECT COUNT(*) as count FROM hotspots WHERE date(crawled_at) = date('now')")
    const platforms = await db.execute('SELECT DISTINCT source FROM hotspots')
    // 使用 crawled_at 作为最后更新时间（更准确反映抓取时间）
    const lastUpdate = await db.execute('SELECT MAX(crawled_at) as last_update FROM hotspots')

    res.json({
      total: total.rows[0].count,
      today: todayCount.rows[0].count,
      platforms: platforms.rows.length,
      lastUpdate: lastUpdate.rows[0].last_update,
    })
  } catch (error) {
    console.error('获取统计数据失败:', error)
    res.status(500).json({ error: '获取失败' })
  }
})

// 获取热点列表
router.get('/', async (req, res) => {
  try {
    const db = getDb()
    const { page = 1, limit = 12, source, search } = req.query
    const offset = (page - 1) * limit

    let whereClause = 'WHERE 1=1'
    const params = []

    if (source && source !== 'all') {
      whereClause += ' AND source = ?'
      params.push(source)
    }

    if (search) {
      whereClause += ' AND (title LIKE ? OR content LIKE ?)'
      params.push(`%${search}%`, `%${search}%`)
    }

    const hotspotsResult = await db.execute({
      sql: `SELECT * FROM hotspots ${whereClause} ORDER BY crawled_at DESC LIMIT ? OFFSET ?`,
      args: [...params, parseInt(limit), parseInt(offset)],
    })

    const totalResult = await db.execute({
      sql: `SELECT COUNT(*) as count FROM hotspots ${whereClause}`,
      args: params,
    })

    res.json({
      hotspots: hotspotsResult.rows,
      total: totalResult.rows[0].count,
      page: parseInt(page),
      totalPages: Math.ceil(totalResult.rows[0].count / limit),
    })
  } catch (error) {
    console.error('获取热点列表失败:', error)
    res.status(500).json({ error: '获取失败' })
  }
})

// 获取热点详情
router.get('/:id', async (req, res) => {
  try {
    const db = getDb()
    const { id } = req.params

    const result = await db.execute({
      sql: 'SELECT * FROM hotspots WHERE id = ?',
      args: [id],
    })

    const hotspot = result.rows[0]

    if (!hotspot) {
      return res.status(404).json({ error: '热点不存在' })
    }

    res.json(hotspot)
  } catch (error) {
    console.error('获取热点详情失败:', error)
    res.status(500).json({ error: '获取失败' })
  }
})

export default router
