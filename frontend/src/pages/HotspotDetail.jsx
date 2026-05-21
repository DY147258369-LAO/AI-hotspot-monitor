import { useEffect, useState } from 'react'
import { useParams, useNavigate, useLocation } from 'react-router-dom'
import { ArrowLeft, ExternalLink, Clock, TrendingUp, MessageSquare, Sparkles, X } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import { zhCN } from 'date-fns/locale'
import { hotspotApi } from '../services/api'

function HotspotDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const [hotspot, setHotspot] = useState(null)
  const [loading, setLoading] = useState(true)

  const fromSearch = location.state?.from === 'search'
  const searchQuery = location.state?.query || ''

  useEffect(() => {
    fetchHotspot()
  }, [id])

  const fetchHotspot = async () => {
    try {
      setLoading(true)
      const res = await hotspotApi.getById(id)
      setHotspot(res.data)
    } catch (error) {
      console.error('获取热点详情失败:', error)
    } finally {
      setLoading(false)
    }
  }

  const handleBack = () => {
    navigate(-1)
  }

  const handleExit = () => {
    navigate('/hotspots', { replace: false })
  }
  
  const platformNames = {
    weibo: '微博',
    zhihu: '知乎',
    douyin: '抖音',
    baidu: '百度',
    bilibili: 'B站',
    bing: '必应',
  }
  
  const sentimentColors = {
    positive: 'text-neon-green',
    negative: 'text-neon-pink',
    neutral: 'text-gray-400',
  }
  
  const sentimentLabels = {
    positive: '正面',
    negative: '负面',
    neutral: '中性',
  }
  
  if (loading) {
    return (
      <div className="max-w-4xl mx-auto">
        <div className="cyber-card p-8 animate-pulse">
          <div className="h-6 bg-cyber-border rounded w-3/4 mb-6" />
          <div className="h-4 bg-cyber-border rounded w-full mb-4" />
          <div className="h-4 bg-cyber-border rounded w-2/3" />
        </div>
      </div>
    )
  }
  
  if (!hotspot) {
    return (
      <div className="text-center py-20">
        <p className="text-gray-500">热点不存在</p>
        <button onClick={() => navigate(-1)} className="btn-primary mt-4">
          返回
        </button>
      </div>
    )
  }
  
  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Back & Exit Buttons */}
      <div className="flex items-center justify-between">
        <button
          onClick={handleBack}
          className="flex items-center space-x-2 text-gray-400 hover:text-white transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>返回</span>
        </button>
        {fromSearch && (
          <button
            onClick={handleExit}
            className="flex items-center gap-2 px-4 py-2 bg-cyber-card border border-cyber-border rounded-lg
                       hover:border-neon-blue/30 text-gray-400 hover:text-white transition-all"
          >
            <X className="w-4 h-4" />
            <span>退出</span>
          </button>
        )}
      </div>
      
      {/* Main Content */}
      <div className="cyber-card p-8">
        {/* Header */}
        <div className="flex items-start justify-between mb-6">
          <div>
            <div className="flex items-center space-x-3 mb-3">
              <span className="px-3 py-1 bg-neon-blue/10 text-neon-blue text-sm rounded-full border border-neon-blue/30">
                {platformNames[hotspot.source] || hotspot.source}
              </span>
              {hotspot.category && (
                <span className="px-3 py-1 bg-neon-purple/10 text-neon-purple text-sm rounded-full border border-neon-purple/30">
                  {hotspot.category}
                </span>
              )}
            </div>
            <h1 className="text-2xl md:text-3xl font-bold text-white">{hotspot.title}</h1>
          </div>
          <div className="flex items-center space-x-2 text-neon-green">
            <TrendingUp className="w-5 h-5" />
            <span className="text-xl font-bold">{hotspot.heat_score || 0}</span>
          </div>
        </div>
        
        {/* Meta Info */}
        <div className="flex items-center space-x-6 text-sm text-gray-500 mb-8 pb-6 border-b border-cyber-border">
          <span className="flex items-center space-x-1">
            <Clock className="w-4 h-4" />
            <span>
              {hotspot.created_at && formatDistanceToNow(new Date(hotspot.created_at), { addSuffix: true, locale: zhCN })}
            </span>
          </span>
          {hotspot.sentiment && (
            <span className="flex items-center space-x-1">
              <MessageSquare className="w-4 h-4" />
              <span className={sentimentColors[hotspot.sentiment]}>
                情感: {sentimentLabels[hotspot.sentiment]}
              </span>
            </span>
          )}
          {hotspot.url && (
            <a
              href={hotspot.url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center space-x-1 text-neon-blue hover:underline"
            >
              <ExternalLink className="w-4 h-4" />
              <span>查看原文</span>
            </a>
          )}
        </div>
        
        {/* AI Summary */}
        {hotspot.summary && (
          <div className="mb-8">
            <div className="flex items-center space-x-2 mb-4">
              <Sparkles className="w-5 h-5 text-neon-purple" />
              <h2 className="text-xl font-semibold text-white">热点总结</h2>
            </div>
            <div className="bg-gradient-to-r from-neon-purple/10 to-neon-blue/10 rounded-lg p-5 border border-neon-purple/30">
              <p className="text-gray-200 leading-relaxed text-base">{hotspot.summary}</p>
            </div>
          </div>
        )}
        
        {/* Original Content */}
        {hotspot.content && (
          <div>
            <h2 className="text-xl font-semibold text-white mb-4">原始内容</h2>
            <div className="bg-cyber-dark/50 rounded-lg p-6 border border-cyber-border">
              <p className="text-gray-400 leading-relaxed whitespace-pre-wrap">{hotspot.content}</p>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default HotspotDetail
