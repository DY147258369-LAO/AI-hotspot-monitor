import { useEffect, useState } from 'react'
import { Filter, RefreshCw, Database, Globe, Sparkles } from 'lucide-react'
import { hotspotApi } from '../services/api'
import HotspotCard from '../components/HotspotCard'
import SearchBox from '../components/SearchBox'

function HotspotList() {
  const [hotspots, setHotspots] = useState([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState('all')
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(true)
  const [searchInfo, setSearchInfo] = useState(null)
  
  const platforms = [
    { value: 'all', label: '全部' },
    { value: 'weibo', label: '微博' },
    { value: 'douyin', label: '抖音' },
    { value: 'baidu', label: '百度' },
    { value: 'bilibili', label: 'B站' },
    { value: 'bing', label: '必应' },
  ]
  
  // 初始加载
  useEffect(() => {
    fetchHotspots()
  }, [filter, page])
  
  const fetchHotspots = async () => {
    try {
      setLoading(true)
      const params = {
        page,
        limit: 12,
        ...(filter !== 'all' && { source: filter }),
      }
      const res = await hotspotApi.getList(params)
      const data = res.data.hotspots || []
      
      if (page === 1) {
        setHotspots(data)
      } else {
        setHotspots((prev) => [...prev, ...data])
      }
      
      setHasMore(data.length === 12)
      setSearchInfo(null)
    } catch (error) {
      console.error('获取热点列表失败:', error)
    } finally {
      setLoading(false)
    }
  }
  
  // 处理搜索结果
  const handleSearchResults = (searchData) => {
    setHotspots(searchData.results)
    setSearchInfo({
      query: searchData.query,
      source: searchData.source,
      count: searchData.count,
    })
    setHasMore(false)
    setLoading(false)
  }
  
  const handleLoadMore = () => {
    setPage((prev) => prev + 1)
  }
  
  const clearSearch = () => {
    setSearchInfo(null)
    setPage(1)
    fetchHotspots()
  }
  
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="text-center mb-8">
        <h1 className="text-3xl font-bold text-gradient mb-2">热点搜索</h1>
        <p className="text-gray-500">输入关键词，系统将自动搜索全网热点</p>
      </div>
      
      {/* Search Box */}
      <SearchBox onSearchResults={handleSearchResults} />
      
      {/* Search Result Info */}
      {searchInfo && (
        <div className="cyber-card p-4 flex items-center justify-between">
          <div className="flex items-center space-x-4">
            <div className="flex items-center space-x-2">
              {searchInfo.source === 'local' ? (
                <Database className="w-5 h-5 text-neon-blue" />
              ) : (
                <Globe className="w-5 h-5 text-neon-green" />
              )}
              <span className="text-white font-medium">
                "{searchInfo.query}"
              </span>
            </div>
            <div className="flex items-center space-x-2 text-sm">
              <span className="text-gray-400">
                {searchInfo.source === 'local' ? '来自本地数据库' : '全网实时抓取'}
              </span>
              <span className="text-neon-blue">·</span>
              <span className="text-neon-blue">{searchInfo.count} 条结果</span>
            </div>
          </div>
          <button
            onClick={clearSearch}
            className="text-sm text-gray-400 hover:text-white transition-colors"
          >
            清除搜索
          </button>
        </div>
      )}
      
      {/* Filters - 仅在非搜索模式下显示 */}
      {!searchInfo && (
        <div className="flex items-center space-x-2 overflow-x-auto pb-2 scrollbar-cyber">
          <Filter className="w-4 h-4 text-gray-500 flex-shrink-0" />
          {platforms.map((platform) => (
            <button
              key={platform.value}
              onClick={() => {
                setFilter(platform.value)
                setPage(1)
              }}
              className={`px-4 py-2 rounded-lg text-sm whitespace-nowrap transition-all ${
                filter === platform.value
                  ? 'bg-neon-blue/10 text-neon-blue border border-neon-blue/30'
                  : 'bg-cyber-card text-gray-400 border border-cyber-border hover:border-neon-blue/30'
              }`}
            >
              {platform.label}
            </button>
          ))}
        </div>
      )}
      
      {/* Hotspots Grid */}
      {loading && page === 1 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
            <div key={i} className="cyber-card p-6 animate-pulse">
              <div className="h-4 bg-cyber-border rounded w-3/4 mb-4" />
              <div className="h-3 bg-cyber-border rounded w-full mb-2" />
              <div className="h-3 bg-cyber-border rounded w-2/3" />
            </div>
          ))}
        </div>
      ) : hotspots.length > 0 ? (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
            {hotspots.map((hotspot, index) => (
              <HotspotCard key={`${hotspot.id || hotspot.url || index}-${index}`} hotspot={hotspot} />
            ))}
          </div>
          
          {/* Load More */}
          {hasMore && !searchInfo && (
            <div className="flex justify-center pt-8">
              <button
                onClick={handleLoadMore}
                disabled={loading}
                className="flex items-center space-x-2 px-6 py-3 bg-cyber-card border border-cyber-border rounded-lg hover:border-neon-blue/30 transition-all disabled:opacity-50"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                <span>{loading ? '加载中...' : '加载更多'}</span>
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="text-center py-20">
          <Sparkles className="w-16 h-16 text-gray-600 mx-auto mb-4" />
          <p className="text-gray-400 text-lg mb-2">
            {searchInfo ? '未找到相关热点' : '暂无热点数据'}
          </p>
          <p className="text-gray-600 text-sm">
            {searchInfo 
              ? '请尝试其他关键词，或检查网络连接' 
              : '请使用上方搜索框搜索热点，或执行全量抓取'}
          </p>
        </div>
      )}
    </div>
  )
}

export default HotspotList
