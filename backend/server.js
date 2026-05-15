import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import path from 'path'
import { fileURLToPath } from 'url'
import { initDatabase } from './src/models/db.js'
import hotspotRoutes from './src/routes/hotspots.js'
import crawlRoutes from './src/routes/crawl.js'
import settingsRoutes from './src/routes/settings.js'
import searchRoutes from './src/routes/search.js'
import { initCronJobs } from './src/services/cronService.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const app = express()
const PORT = process.env.PORT || 3001

// 中间件
app.use(cors())
app.use(express.json())

// API 路由
app.use('/api/hotspots', hotspotRoutes)
app.use('/api/crawl', crawlRoutes)
app.use('/api/settings', settingsRoutes)
app.use('/api/search', searchRoutes)

// 静态文件服务（生产环境）
if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(__dirname, '../frontend/dist')))
  
  app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, '../frontend/dist/index.html'))
  })
}

// 错误处理
app.use((err, req, res, next) => {
  console.error(err.stack)
  res.status(500).json({ error: '服务器内部错误' })
})

// 启动服务器
async function startServer() {
  try {
    // 初始化数据库
    await initDatabase()

    // 启动定时任务
    initCronJobs()

    app.listen(PORT, () => {
      console.log(`服务器运行在 http://localhost:${PORT}`)
    })
  } catch (error) {
    console.error('启动失败:', error)
    process.exit(1)
  }
}

startServer()
