import express from 'express'
import { getDb } from '../models/db.js'
import { runAllCrawlers } from '../crawlers/index.js'
import { getRecentAlerts, getAlertStats } from '../utils/alertService.js'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const router = express.Router()
let isCrawling = false

// 启动时自动重置状态
setTimeout(() => {
  isCrawling = false
  console.log('抓取状态已自动重置')
}, 5000)

// 手动触发抓取
router.post('/start', async (req, res) => {
  try {
    if (isCrawling) {
      return res.status(400).json({ error: '抓取任务正在进行中', isCrawling: true })
    }

    isCrawling = true

    // 异步执行抓取
    runAllCrawlers()
      .then(() => {
        isCrawling = false
        console.log('抓取任务完成')
      })
      .catch((error) => {
        isCrawling = false
        console.error('抓取任务失败:', error)
      })

    res.json({ success: true, message: '抓取任务已启动' })
  } catch (error) {
    console.error('启动抓取失败:', error)
    res.status(500).json({ error: '启动失败' })
  }
})

// 强制重置抓取状态
router.post('/reset', (req, res) => {
  isCrawling = false
  res.json({ success: true, message: '抓取状态已重置' })
})

// 获取抓取状态
router.get('/status', (req, res) => {
  res.json({ isCrawling })
})

// 获取抓取日志
router.get('/logs', async (req, res) => {
  try {
    const db = getDb()
    const result = await db.execute('SELECT * FROM crawl_logs ORDER BY created_at DESC LIMIT 50')
    res.json(result.rows)
  } catch (error) {
    console.error('获取日志失败:', error)
    res.status(500).json({ error: '获取失败' })
  }
})

// 获取告警列表
router.get('/alerts', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 50
    const alerts = await getRecentAlerts(limit)
    res.json(alerts)
  } catch (error) {
    console.error('获取告警失败:', error)
    res.status(500).json({ error: '获取失败' })
  }
})

// 获取告警统计
router.get('/alerts/stats', async (req, res) => {
  try {
    const stats = await getAlertStats()
    res.json(stats)
  } catch (error) {
    console.error('获取告警统计失败:', error)
    res.status(500).json({ error: '获取失败' })
  }
})

// 获取监控报告文件列表
router.get('/reports', (req, res) => {
  try {
    const logsDir = path.join(__dirname, '../../logs')
    if (!fs.existsSync(logsDir)) {
      return res.json([])
    }

    const files = fs.readdirSync(logsDir)
      .filter(f => f.endsWith('_report.json'))
      .map(f => ({
        filename: f,
        created: fs.statSync(path.join(logsDir, f)).mtime,
      }))
      .sort((a, b) => b.created - a.created)

    res.json(files)
  } catch (error) {
    console.error('获取报告列表失败:', error)
    res.status(500).json({ error: '获取失败' })
  }
})

// 获取具体报告内容
router.get('/reports/:filename', (req, res) => {
  try {
    const filename = req.params.filename
    const filepath = path.join(__dirname, '../../logs', filename)

    // 安全检查：确保文件在logs目录内
    if (!filepath.startsWith(path.join(__dirname, '../../logs'))) {
      return res.status(403).json({ error: '非法路径' })
    }

    if (!fs.existsSync(filepath)) {
      return res.status(404).json({ error: '报告不存在' })
    }

    const content = fs.readFileSync(filepath, 'utf-8')
    res.json(JSON.parse(content))
  } catch (error) {
    console.error('获取报告失败:', error)
    res.status(500).json({ error: '获取失败' })
  }
})

export default router
