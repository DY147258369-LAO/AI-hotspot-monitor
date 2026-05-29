import { useEffect, useState, useRef } from 'react'
import { useLocation, useNavigate, Link } from 'react-router-dom'
import { ArrowLeft, ExternalLink, TrendingUp, Heart, MessageCircle, Share2, Eye, User, Clock, Globe, X, CheckCircle } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import { zhCN } from 'date-fns/locale'
import { searchApi } from '../services/api'
import useScrollMemory from '../hooks/useScrollMemory'

const CACHE_PREFIX = 'search_cache_'

function getCacheKey(query) {
  return CACHE_PREFIX + query.toLowerCase().trim()
}

function loadFromCache(query) {
  try {
    const key = getCacheKey(query)
    const cached = sessionStorage.getItem(key)
    if (cached) {
      const parsed = JSON.parse(cached)
      const age = Date.now() - parsed.timestamp
      if (age < 5 * 60 * 1000) {
        return parsed.results
      }
      sessionStorage.removeItem(key)
    }
  } catch (e) {
    /* ignore */
  }
  return null
}

function saveToCache(query, results) {
  try {
    const key = getCacheKey(query)
    sessionStorage.setItem(key, JSON.stringify({
      results,
      timestamp: Date.now(),
    }))
  } catch (e) {
    /* ignore quota errors */
  }
}

function formatNumber(n) {
  if (!n || n === 0) return null
  if (n >= 100000000) return (n / 100000000).toFixed(1) + '亿'
  if (n >= 10000) return (n / 10000).toFixed(1) + '万'
  return n.toLocaleString()
}

function SearchResults() {
  const location = useLocation()
  const navigate = useNavigate()

  useScrollMemory()

  const [results, setResults] = useState([])
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [searchProgress, setSearchProgress] = useState(0)
  const [searchStatus, setSearchStatus] = useState('')
  const [searchPhase, setSearchPhase] = useState('')
  const initialLoadDone = useRef(false)
  const progressIntervalRef = useRef(null)

  useEffect(() => {
    return () => {
      if (progressIntervalRef.current) {
        clearInterval(progressIntervalRef.current)
      }
    }
  }, [])

  useEffect(() => {
    if (initialLoadDone.current) return
    initialLoadDone.current = true

    const stateQuery = location.state?.query
    if (!stateQuery) {
      navigate('/hotspots', { replace: true })
      return
    }

    setQuery(stateQuery)

    const stateResults = location.state?.results
    if (stateResults && stateResults.length > 0) {
      setResults(stateResults)
      setLoading(false)
      saveToCache(stateQuery, stateResults)
      return
    }

    const cached = loadFromCache(stateQuery)
    if (cached) {
      setResults(cached)
      setLoading(false)
      return
    }

    performSearch(stateQuery)
  }, [])

  const startSearchProgress = () => {
    setSearchProgress(0)
    setSearchPhase('progress')
    setSearchStatus('正在搜索...')
    if (progressIntervalRef.current) {
      clearInterval(progressIntervalRef.current)
    }
    progressIntervalRef.current = setInterval(() => {
      setSearchProgress(prev => {
        if (prev >= 90) return prev
        return prev + Math.random() * 15
      })
    }, 1000)
  }

  const stopSearchProgress = (success) => {
    if (progressIntervalRef.current) {
      clearInterval(progressIntervalRef.current)
      progressIntervalRef.current = null
    }
    setSearchProgress(100)
    setSearchPhase('complete')
    setSearchStatus(success ? '搜索完成！' : '搜索失败')

    setTimeout(() => {
      setSearchPhase('')
      setSearchStatus('')
      setSearchProgress(0)
    }, 3000)
  }

  const performSearch = async (keyword) => {
    setLoading(true)
    setError('')
    startSearchProgress()
    try {
      const res = await searchApi.crawlAndSearch(keyword)
      const data = res.data
      if (data.success) {
        const items = data.results || []
        setResults(items)
        saveToCache(keyword, items)
        stopSearchProgress(true)
      } else {
        setError('搜索未返回有效结果')
        stopSearchProgress(false)
      }
    } catch (err) {
      setError('搜索失败: ' + (err.response?.data?.error || err.message))
      stopSearchProgress(false)
    } finally {
      setLoading(false)
    }
  }

  const platformNames = {
    weibo: '微博', douyin: '抖音', baidu: '百度',
    bilibili: 'B站', bing: '必应',
    baidu_search: '百度搜索', bing_search: '必应搜索', sogou_search: '搜狗搜索',
  }

  const platformColors = {
    weibo: 'text-red-400', douyin: 'text-pink-400', baidu: 'text-blue-500',
    bilibili: 'text-pink-500', bing: 'text-green-400',
    baidu_search: 'text-blue-500', bing_search: 'text-green-400', sogou_search: 'text-yellow-400',
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate('/hotspots')}
            className="flex items-center gap-2 px-4 py-2 bg-cyber-card border border-cyber-border rounded-lg
                       hover:border-neon-blue/30 text-gray-400 hover:text-white transition-all"
          >
            <X className="w-4 h-4" />
            <span>退出</span>
          </button>
          <div className="h-6 w-px bg-cyber-border" />
          <div className="flex items-center gap-2 text-gray-400">
            <Globe className="w-4 h-4 text-neon-blue" />
            <span className="text-white font-medium">"{query}"</span>
            <span className="text-gray-500">的搜索结果</span>
            {!loading && (
              <span className="text-neon-blue text-sm">· {results.length} 条结果</span>
            )}
          </div>
        </div>
      </div>

      {/* 搜索进度条 */}
      {loading && searchPhase === 'progress' && (
        <div className="max-w-md mx-auto mt-12">
          <div className="h-2 bg-gray-700 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-neon-blue to-neon-purple transition-all duration-500"
              style={{ width: `${searchProgress}%` }}
            />
          </div>
          <p className="text-sm text-neon-blue mt-2">{searchStatus}</p>
        </div>
      )}

      {/* 搜索完成提示 */}
      {!loading && searchPhase === 'complete' && (
        <div className="flex items-center gap-2 text-neon-green text-sm mb-4">
          <CheckCircle className="w-4 h-4" />
          <span>{searchStatus}</span>
        </div>
      )}

      {/* 搜索结果列表 */}
      {loading && searchPhase === 'progress' ? null : error ? (
        <div className="text-center py-20">
          <p className="text-red-400 text-lg mb-2">搜索出错</p>
          <p className="text-gray-500 text-sm">{error}</p>
          <button
            onClick={() => navigate('/hotspots')}
            className="mt-4 px-6 py-2 bg-cyber-card border border-cyber-border rounded-lg
                       hover:border-neon-blue/30 text-gray-400 hover:text-white transition-all"
          >
            返回热点列表
          </button>
        </div>
      ) : results.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
          {results.map((item, index) => (
            <div
              key={`${item.id || item.url || index}-${index}`}
              className="cyber-card p-6 h-full flex flex-col group relative"
            >
              <div className="flex items-start justify-between mb-3">
                <span className={`text-xs font-medium ${platformColors[item.source] || 'text-gray-400'}`}>
                  {platformNames[item.source] || item.source}
                </span>
                <div className="flex items-center gap-1 text-neon-green">
                  <TrendingUp className="w-3 h-3" />
                  <span className="text-xs">{item.heat_score || 0}</span>
                </div>
              </div>

              <Link
                to={`/hotspots/${item.id}`}
                state={{ from: 'search', query }}
                className="block flex-grow"
              >
                <h3 className="text-base font-semibold text-white mb-2 line-clamp-2 group-hover:text-neon-blue transition-colors">
                  {item.title}
                </h3>
                {item.content && (
                  <p className="text-gray-400 text-sm line-clamp-3 mb-3">
                    {item.content}
                  </p>
                )}
              </Link>

              <div className="flex items-center justify-between text-xs text-gray-500 mt-auto pt-3 border-t border-cyber-border">
                {item.published_at && (
                  <span className="flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {formatDistanceToNow(new Date(item.published_at), { addSuffix: true, locale: zhCN })}
                  </span>
                )}
                {item.copyright && (
                  <span className="flex items-center gap-1 truncate max-w-[80px]" title={item.copyright}>
                    <User className="w-3 h-3 flex-shrink-0" />
                    <span className="truncate">{item.copyright}</span>
                  </span>
                )}
                <div className="flex items-center gap-1.5 ml-auto">
                  {item.view_count > 0 && (
                    <span className="flex items-center gap-0.5">
                      <Eye className="w-3 h-3" />
                      <span>{formatNumber(item.view_count)}</span>
                    </span>
                  )}
                  {item.like_count > 0 && (
                    <span className="flex items-center gap-0.5">
                      <Heart className="w-3 h-3" />
                      <span>{formatNumber(item.like_count)}</span>
                    </span>
                  )}
                  {item.comment_count > 0 && (
                    <span className="flex items-center gap-0.5">
                      <MessageCircle className="w-3 h-3" />
                      <span>{formatNumber(item.comment_count)}</span>
                    </span>
                  )}
                </div>
                {item.url && (
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="flex items-center gap-1 text-neon-blue hover:underline"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>原文</span>
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="text-center py-20">
          <p className="text-gray-400 text-lg mb-2">未找到相关结果</p>
          <p className="text-gray-600 text-sm">请尝试其他关键词</p>
          <button
            onClick={() => navigate('/hotspots')}
            className="mt-4 px-6 py-2 bg-cyber-card border border-cyber-border rounded-lg
                       hover:border-neon-blue/30 text-gray-400 hover:text-white transition-all"
          >
            返回热点列表
          </button>
        </div>
      )}
    </div>
  )
}

export default SearchResults