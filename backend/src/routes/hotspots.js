import express from 'express'
import { getDb } from '../models/db.js'

const router = express.Router()

// 获取统计数据 - 必须放在 /:id 前面
router.get('/stats', async (req, res) => {
  try {
    const db = getDb()

    console.log('[API /hotspots/stats] 收到统计请求')

    const total = await db.execute('SELECT COUNT(*) as count FROM hotspots')
    const todayCount = await db.execute("SELECT COUNT(*) as count FROM hotspots WHERE date(crawled_at) = date('now')")
    const platforms = await db.execute('SELECT DISTINCT source FROM hotspots')
    // 使用 crawled_at 作为最后更新时间（更准确反映抓取时间）
    const lastUpdate = await db.execute('SELECT MAX(crawled_at) as last_update FROM hotspots')

    const stats = {
      total: total.rows[0].count,
      today: todayCount.rows[0].count,
      platforms: platforms.rows.length,
      lastUpdate: lastUpdate.rows[0].last_update,
    }

    console.log(`[API /hotspots/stats] 统计数据: total=${stats.total}, today=${stats.today}, platforms=${stats.platforms}, lastUpdate=${stats.lastUpdate}`)
    res.json(stats)
  } catch (error) {
    console.error('[API /hotspots/stats] 获取统计数据失败:', error)
    res.status(500).json({ error: '获取失败' })
  }
})

// 获取热点列表
router.get('/', async (req, res) => {
  try {
    const db = getDb()
    const { page = 1, limit = 12, source, search } = req.query
    const offset = (page - 1) * limit

    console.log(`[API /hotspots] 收到请求: page=${page}, limit=${limit}, source=${source || 'all'}, search=${search || '无'}`)

    let whereClause = 'WHERE 1=1'
    const params = []

    // 添加3个月时间过滤
    const threeMonthsAgo = new Date()
    threeMonthsAgo.setMonth(threeMonthsAgo.getMonth() - 3)
    const threeMonthsAgoStr = threeMonthsAgo.toISOString().split('T')[0]
    whereClause += " AND (crawled_at >= ? OR created_at >= ?)"
    params.push(threeMonthsAgoStr, threeMonthsAgoStr)
    console.log(`[API /hotspots] 时间过滤条件: >= ${threeMonthsAgoStr}`)

    // 全部标签页仅展示5个指定平台，排除搜索结果
    if (!source || source === 'all') {
      whereClause += " AND source IN ('weibo', 'douyin', 'baidu', 'bilibili', 'bing')"
    }

    if (source && source !== 'all') {
      whereClause += ' AND source = ?'
      params.push(source)
    }

    if (search) {
      whereClause += ' AND (title LIKE ? OR content LIKE ?)'
      params.push(`%${search}%`, `%${search}%`)
    }

    console.log(`[API /hotspots] 执行查询: WHERE ${whereClause}, params=${JSON.stringify(params)}`)

    const hotspotsResult = await db.execute({
      sql: `SELECT * FROM hotspots ${whereClause} ORDER BY crawled_at DESC, created_at DESC LIMIT ? OFFSET ?`,
      args: [...params, parseInt(limit), parseInt(offset)],
    })
    console.log(`[API /hotspots] 查询完成，返回 ${hotspotsResult.rows.length} 条数据`)

    const totalResult = await db.execute({
      sql: `SELECT COUNT(*) as count FROM hotspots ${whereClause}`,
      args: params,
    })
    console.log(`[API /hotspots] 总记录数: ${totalResult.rows[0].count}`)

    if (hotspotsResult.rows.length > 0) {
      console.log(`[API /hotspots] 前3条数据:`, hotspotsResult.rows.slice(0, 3).map(r => ({
        id: r.id,
        title: r.title?.substring(0, 20),
        source: r.source,
        crawled_at: r.crawled_at,
        created_at: r.created_at
      })))
    }

    res.json({
      hotspots: hotspotsResult.rows,
      total: totalResult.rows[0].count,
      page: parseInt(page),
      totalPages: Math.ceil(totalResult.rows[0].count / limit),
    })
    console.log(`[API /hotspots] 响应已发送`)
  } catch (error) {
    console.error('[API /hotspots] 获取热点列表失败:', error)
    res.status(500).json({ error: '获取失败' })
  }
})

// 获取热点详情
router.get('/:id', async (req, res) => {
  try {
    const db = getDb()
    const { id } = req.params

    console.log(`[API /hotspots/:id] 收到详情请求: id=${id}`)

    const result = await db.execute({
      sql: 'SELECT * FROM hotspots WHERE id = ?',
      args: [id],
    })

    const hotspot = result.rows[0]

    if (!hotspot) {
      console.warn(`[API /hotspots/:id] 热点不存在: id=${id}`)
      return res.status(404).json({ error: '热点不存在' })
    }

    console.log(`[API /hotspots/:id] 返回热点详情: id=${hotspot.id}, title=${hotspot.title?.substring(0, 30)}, source=${hotspot.source}, crawled_at=${hotspot.crawled_at}`)
    res.json(hotspot)
  } catch (error) {
    console.error(`[API /hotspots/:id] 获取热点详情失败: id=${req.params.id}, error=`, error)
    res.status(500).json({ error: '获取失败' })
  }
})

export default router
