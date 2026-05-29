import { useEffect, useState, useRef, useCallback } from 'react'
import { TrendingUp, Globe, Cpu, Clock, CheckCircle } from 'lucide-react'
import { hotspotApi, crawlApi } from '../services/api'
import HotspotCard from '../components/HotspotCard'
import useScrollMemory from '../hooks/useScrollMemory'

function Dashboard() {
  useScrollMemory()

  const [stats, setStats] = useState({
    total: 0,
    today: 0,
    platforms: 0,
    lastUpdate: null,
  })
  const [hotspots, setHotspots] = useState([])
  const [loading, setLoading] = useState(true)
  const [crawling, setCrawling] = useState(false)
  const [crawlStatus, setCrawlStatus] = useState('')
  const [crawlProgress, setCrawlProgress] = useState(0)
  const crawlingRef = useRef(false)
  const progressIntervalRef = useRef(null)

  // 获取数据
  const fetchData = useCallback(async (showLoading = true) => {
    try {
      if (showLoading) setLoading(true)
      const [statsRes, hotspotsRes] = await Promise.all([
        hotspotApi.getStats(),
        hotspotApi.getList({ limit: 6 }),
      ])
      setStats(statsRes.data)
      setHotspots(hotspotsRes.data.hotspots || [])
    } catch (error) {
      console.error('获取数据失败:', error)
    } finally {
      if (showLoading) setLoading(false)
    }
  }, [])

  // 初始加载
  useEffect(() => {
    fetchData()
    // 轮询抓取状态
    const interval = setInterval(checkCrawlStatus, 3000)
    return () => {
      clearInterval(interval)
      if (progressIntervalRef.current) {
        clearInterval(progressIntervalRef.current)
      }
    }
  }, [])

  // 同步 ref 和 state
  useEffect(() => {
    crawlingRef.current = crawling
  }, [crawling])

  // 检查抓取状态
  const checkCrawlStatus = async () => {
    try {
      const res = await crawlApi.getStatus()
      const wasCrawling = crawlingRef.current
      const isNowCrawling = res.data.isCrawling

      if (wasCrawling && !isNowCrawling) {
        // 抓取完成
        setCrawling(false)
        setCrawlProgress(100)
        setCrawlStatus('抓取完成！正在刷新数据...')
        
        // 清除进度条动画
        if (progressIntervalRef.current) {
          clearInterval(progressIntervalRef.current)
          progressIntervalRef.current = null
        }
        
        // 立即刷新数据
        await fetchData(false)
        
        setCrawlStatus('数据已更新！')
        setTimeout(() => {
          setCrawlStatus('')
          setCrawlProgress(0)
        }, 3000)
      }
    } catch (error) {
      console.error('检查状态失败:', error)
    }
  }

  // 启动进度条动画
  const startProgressAnimation = () => {
    setCrawlProgress(0)
    if (progressIntervalRef.current) {
      clearInterval(progressIntervalRef.current)
    }
    
    progressIntervalRef.current = setInterval(() => {
      setCrawlProgress(prev => {
        if (prev >= 90) return prev // 暂停在90%，等待实际完成
        return prev + Math.random() * 15 // 随机增长速度
      })
    }, 1000)
  }

  const handleCrawl = async () => {
    try {
      await crawlApi.start()
      setCrawling(true)
      setCrawlStatus('抓取任务已启动，正在获取最新热点...')
      startProgressAnimation()
    } catch (error) {
      if (error.response?.data?.error === '抓取任务正在进行中') {
        setCrawling(true)
        setCrawlStatus('抓取任务正在进行中...')
        startProgressAnimation()
      } else {
        alert('启动失败: ' + error.message)
      }
    }
  }

  const statCards = [
    { label: '总热点数', value: stats.total, icon: TrendingUp, color: 'neon-blue' },
    { label: '今日新增', value: stats.today, icon: Clock, color: 'neon-green' },
    { label: '监控平台', value: stats.platforms || 5, icon: Globe, color: 'neon-purple' },
    { label: 'AI 分析', value: '运行中', icon: Cpu, color: 'neon-pink' },
  ]

  // 格式化时间显示
  const formatLastUpdate = (dateString) => {
    if (!dateString) return '暂无'
    const date = new Date(dateString)
    const now = new Date()
    const diffMs = now - date
    const diffMins = Math.floor(diffMs / 60000)
    const diffHours = Math.floor(diffMs / 3600000)
    
    if (diffMins < 1) return '刚刚'
    if (diffMins < 60) return `${diffMins}分钟前`
    if (diffHours < 24) return `${diffHours}小时前`
    return date.toLocaleString()
  }

  return (
    <div className="space-y-8">
      {/* Hero Section */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-cyber-card to-cyber-dark border border-cyber-border p-8">
        <div className="absolute top-0 right-0 w-96 h-96 bg-neon-blue/10 rounded-full blur-3xl -translate-y-1/2 translate-x-1/2" />
        <div className="absolute bottom-0 left-0 w-64 h-64 bg-neon-purple/10 rounded-full blur-3xl translate-y-1/2 -translate-x-1/2" />

        <div className="relative z-10">
          <h1 className="text-4xl font-bold mb-4">
            <span className="text-gradient">AI 智能热点监控</span>
          </h1>
          <p className="text-gray-400 text-lg max-w-2xl mb-6">
            实时监控全网热点，AI 智能分析总结，助你快速掌握信息脉搏
          </p>
          
          {/* 抓取控制区域 */}
          <div className="space-y-4">
            <div className="flex items-center space-x-4">
              <button
                onClick={handleCrawl}
                disabled={crawling}
                className={`btn-primary ${crawling ? 'opacity-50 cursor-not-allowed' : ''}`}
              >
                {crawling ? (
                  <span className="flex items-center gap-2">
                    <Clock className="w-4 h-4 animate-spin" />
                    抓取中...
                  </span>
                ) : (
                  <span className="flex items-center gap-2">
                    <Globe className="w-4 h-4" />
                    立即抓取
                  </span>
                )}
              </button>
              
              <div className="flex items-center gap-2 text-sm text-gray-400">
                <Clock className="w-4 h-4" />
                <span>
                  {crawling ? '正在更新...' : `上次更新: ${formatLastUpdate(stats.lastUpdate)}`}
                </span>
              </div>
            </div>
            
            {/* 进度条 */}
            {crawling && (
              <div className="max-w-md">
                <div className="h-2 bg-gray-700 rounded-full overflow-hidden">
                  <div 
                    className="h-full bg-gradient-to-r from-neon-blue to-neon-purple transition-all duration-500"
                    style={{ width: `${crawlProgress}%` }}
                  />
                </div>
                <p className="text-sm text-neon-blue mt-2">{crawlStatus}</p>
              </div>
            )}
            
            {/* 完成提示 */}
            {!crawling && crawlStatus && (
              <div className="flex items-center gap-2 text-neon-green text-sm">
                <CheckCircle className="w-4 h-4" />
                <span>{crawlStatus}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {statCards.map((card) => {
          const Icon = card.icon
          return (
            <div key={card.label} className="cyber-card p-6">
              <div className="flex items-center justify-between mb-4">
                <Icon className={`w-6 h-6 text-${card.color}`} />
                <span className={`text-2xl font-bold text-${card.color}`}>
                  {card.value}
                </span>
              </div>
              <p className="text-gray-400 text-sm">{card.label}</p>
            </div>
          )
        })}
      </div>

      {/* Latest Hotspots */}
      <div>
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-2xl font-bold text-white">最新热点</h2>
          <a href="/hotspots" className="text-neon-blue hover:text-neon-blue/80 text-sm">
            查看全部 →
          </a>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="cyber-card p-6 animate-pulse">
                <div className="h-4 bg-cyber-border rounded w-3/4 mb-4" />
                <div className="h-3 bg-cyber-border rounded w-full mb-2" />
                <div className="h-3 bg-cyber-border rounded w-2/3" />
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {hotspots.map((hotspot) => (
              <HotspotCard key={hotspot.id} hotspot={hotspot} />
            ))}
          </div>
        )}
        
        {!loading && hotspots.length === 0 && (
          <div className="text-center py-12 text-gray-500">
            <Globe className="w-12 h-12 mx-auto mb-4 opacity-50" />
            <p>暂无热点数据，点击"立即抓取"获取最新热点</p>
          </div>
        )}
      </div>
    </div>
  )
}

export default Dashboard
