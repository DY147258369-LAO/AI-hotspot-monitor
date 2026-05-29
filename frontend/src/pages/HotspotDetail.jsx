import { useEffect, useState } from 'react'
import { useParams, useNavigate, useLocation } from 'react-router-dom'
import {
  ArrowLeft, ExternalLink, Clock, TrendingUp, Heart, MessageCircle,
  Share2, Eye, User, Sparkles, X, ChevronDown, ChevronUp, Bot, Info,
} from 'lucide-react'
import { formatDistanceToNow, format } from 'date-fns'
import { zhCN } from 'date-fns/locale'
import { hotspotApi, searchApi } from '../services/api'

function formatNumber(n) {
  if (!n || n === 0) return null
  if (n >= 100000000) return (n / 100000000).toFixed(1) + '亿'
  if (n >= 10000) return (n / 10000).toFixed(1) + '万'
  return n.toLocaleString()
}

function HotspotDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const [hotspot, setHotspot] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [relevanceExpanded, setRelevanceExpanded] = useState(false)
  const [relevanceLoading, setRelevanceLoading] = useState(false)
  const [aiRelevance, setAiRelevance] = useState(null)

  const fromSearch = location.state?.from === 'search'
  const searchQuery = location.state?.query || ''

  useEffect(() => {
    fetchHotspot()
  }, [id])

  const fetchHotspot = async () => {
    try {
      setLoading(true)
      setLoadError(null)
      const res = await hotspotApi.getById(id)
      setHotspot(res.data)
      if (res.data.ai_relevance) {
        setAiRelevance(res.data.ai_relevance)
      }
    } catch (error) {
      console.error('获取热点详情失败:', error)
      setLoadError(error.response?.data?.error || error.message || '获取热点详情失败')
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

  const handleToggleRelevance = async () => {
    if (relevanceExpanded) {
      setRelevanceExpanded(false)
      return
    }

    setRelevanceExpanded(true)

    if (aiRelevance) return

    try {
      setRelevanceLoading(true)
      const res = await searchApi.getRelevance(hotspot.id, searchQuery)
      if (res.data.ai_relevance) {
        setAiRelevance(res.data.ai_relevance)
        setHotspot(prev => ({ ...prev, ai_relevance: res.data.ai_relevance }))
      }
    } catch (e) {
      console.error('获取AI相关性分析失败:', e)
    } finally {
      setRelevanceLoading(false)
    }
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

  if (loadError) {
    return (
      <div className="max-w-4xl mx-auto text-center py-20">
        <p className="text-red-400 text-lg mb-2">内容加载失败</p>
        <p className="text-gray-500 text-sm mb-6">{loadError}</p>
        <div className="flex items-center justify-center gap-4">
          <button onClick={() => { setLoadError(null); fetchHotspot(); }} className="btn-primary">
            重新加载
          </button>
          <button onClick={() => navigate(-1)} className="px-4 py-2 bg-cyber-card border border-cyber-border rounded-lg hover:border-neon-blue/30 text-gray-400 hover:text-white transition-all">
            返回
          </button>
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

  const publishedDate = hotspot.published_at ? new Date(hotspot.published_at) : null

  return (
    <div className="max-w-4xl mx-auto space-y-6">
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
              {hotspot.sentiment && (
                <span className={`text-sm ${sentimentColors[hotspot.sentiment] || 'text-gray-400'}`}>
                  {sentimentLabels[hotspot.sentiment] || hotspot.sentiment}
                </span>
              )}
            </div>
            <h1 className="text-2xl md:text-3xl font-bold text-white">{hotspot.title}</h1>
          </div>
          <div className="flex items-center space-x-2 text-neon-green">
            <TrendingUp className="w-5 h-5" />
            <span className="text-xl font-bold">{formatNumber(hotspot.heat_score) || 0}</span>
          </div>
        </div>

        {/* Interaction Stats */}
        <div className="flex flex-wrap items-center gap-4 mb-6 pb-6 border-b border-cyber-border">
          {publishedDate && (
            <div className="flex items-center gap-1.5 text-gray-400 text-sm">
              <Clock className="w-4 h-4" />
              <span title={format(publishedDate, 'yyyy-MM-dd HH:mm:ss')}>
                {format(publishedDate, 'yyyy-MM-dd HH:mm')}
              </span>
            </div>
          )}
          {hotspot.copyright && (
            <div className="flex items-center gap-1.5 text-gray-400 text-sm" title={hotspot.copyright}>
              <User className="w-4 h-4" />
              <span>{hotspot.copyright}</span>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3 ml-auto">
            {hotspot.view_count > 0 && (
              <div className="flex items-center gap-1.5 text-gray-400 text-sm">
                <Eye className="w-4 h-4" />
                <span>{formatNumber(hotspot.view_count)}</span>
              </div>
            )}
            {hotspot.like_count > 0 && (
              <div className="flex items-center gap-1.5 text-neon-pink/80 text-sm">
                <Heart className="w-4 h-4" />
                <span>{formatNumber(hotspot.like_count)}</span>
              </div>
            )}
            {hotspot.comment_count > 0 && (
              <div className="flex items-center gap-1.5 text-neon-blue/80 text-sm">
                <MessageCircle className="w-4 h-4" />
                <span>{formatNumber(hotspot.comment_count)}</span>
              </div>
            )}
            {hotspot.share_count > 0 && (
              <div className="flex items-center gap-1.5 text-neon-green/80 text-sm">
                <Share2 className="w-4 h-4" />
                <span>{formatNumber(hotspot.share_count)}</span>
              </div>
            )}
          </div>
          {!hotspot.view_count && !hotspot.like_count && !hotspot.comment_count && !hotspot.share_count && (
            <div className="w-full flex items-center gap-1.5 text-gray-600 text-xs">
              <Info className="w-3.5 h-3.5" />
              <span>
                {hotspot.source === 'weibo' ? '微博热搜暂不提供点赞、转发数据；阅读和讨论数据将在下次抓取时更新'
                  : hotspot.source === 'baidu' ? '百度热搜暂不提供详细互动数据'
                  : hotspot.source === 'bing' ? '必应搜索热榜不提供互动数据'
                  : '该平台暂不提供互动数据'}
              </span>
            </div>
          )}
        </div>

        {/* Meta Info */}
        <div className="flex flex-wrap items-center gap-4 mb-6">
          <div className="flex items-center space-x-2">
            <Clock className="w-4 h-4 text-gray-400" />
            <span className="text-gray-400 text-sm">
              更新于 {formatDistanceToNow(new Date(hotspot.crawled_at || hotspot.created_at), { addSuffix: true, locale: zhCN })}
            </span>
          </div>
          {hotspot.url && (
            <a
              href={hotspot.url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center space-x-1 text-neon-blue hover:underline ml-auto"
            >
              <ExternalLink className="w-4 h-4" />
              <span>查看原文</span>
            </a>
          )}
        </div>

        {/* AI Summary - 热点总结 */}
        {hotspot.summary && (
          <div className="mb-6">
            <div className="flex items-center space-x-2 mb-4">
              <Sparkles className="w-5 h-5 text-neon-purple" />
              <h2 className="text-xl font-semibold text-white">AI 热点总结</h2>
            </div>
            <div className="bg-gradient-to-r from-neon-purple/10 to-neon-blue/10 rounded-lg p-5 border border-neon-purple/30">
              <p className="text-gray-200 leading-relaxed text-base">{hotspot.summary}</p>
            </div>
          </div>
        )}

        {/* Original Content */}
        <div className="mb-6">
          <h2 className="text-xl font-semibold text-white mb-4">原始内容</h2>
          {hotspot.content && hotspot.content !== '-' && hotspot.content.length > 2 ? (
            <div className="bg-cyber-dark/50 rounded-lg p-6 border border-cyber-border">
              <p className="text-gray-300 leading-relaxed whitespace-pre-wrap">{hotspot.content}</p>
            </div>
          ) : (
            <div className="bg-cyber-dark/30 rounded-lg p-6 border border-cyber-border border-dashed">
              <p className="text-gray-500 text-sm text-center">
                {platformNames[hotspot.source] === '微博' ? '来自微博热搜榜单，该话题暂无详细内容描述。'
                  : platformNames[hotspot.source] === '抖音' ? '来自抖音热榜，该话题暂无详细内容描述。'
                  : platformNames[hotspot.source] === '百度' ? '来自百度热搜，该话题暂无详细内容描述。'
                  : platformNames[hotspot.source] === '必应' ? '来自必应热搜，该话题暂无详细内容描述。'
                  : '该来源暂无详细内容描述。'}
              </p>
            </div>
          )}
        </div>

        {/* AI Relevance Analysis */}
        {fromSearch && searchQuery && (
          <div className="mb-6">
            <button
              onClick={handleToggleRelevance}
              className={`w-full flex items-center justify-between p-4 rounded-lg border transition-all ${
                relevanceExpanded
                  ? 'bg-neon-purple/10 border-neon-purple/30'
                  : 'bg-cyber-card border-cyber-border hover:border-neon-purple/30'
              }`}
            >
              <div className="flex items-center gap-2">
                <Bot className="w-5 h-5 text-neon-purple" />
                <span className="text-white font-medium">AI 相关性分析</span>
                <span className="text-gray-500 text-sm">— 与关键词「{searchQuery}」的关联</span>
              </div>
              {relevanceExpanded ? (
                <ChevronUp className="w-5 h-5 text-neon-purple" />
              ) : (
                <ChevronDown className="w-5 h-5 text-gray-400" />
              )}
            </button>

            {relevanceExpanded && (
              <div className="mt-3 bg-cyber-dark/50 rounded-lg p-5 border border-neon-purple/20">
                {relevanceLoading ? (
                  <div className="flex items-center gap-3 text-gray-400">
                    <Bot className="w-4 h-4 animate-pulse text-neon-purple" />
                    <span>AI 正在分析相关性...</span>
                  </div>
                ) : aiRelevance ? (
                  <p className="text-gray-200 leading-relaxed">{aiRelevance}</p>
                ) : (
                  <p className="text-gray-500">暂无法分析</p>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export default HotspotDetail