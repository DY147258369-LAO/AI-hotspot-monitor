import { useState, useRef, useEffect } from 'react'
import { Search, Loader2, Globe, AlertCircle, CheckCircle, Clock, X } from 'lucide-react'
import { searchApi } from '../services/api'
import { useSearchHistory } from '../hooks/useSearchHistory'

function SearchBox({ onSearchResults }) {
  const [query, setQuery] = useState('')
  const [isSearching, setIsSearching] = useState(false)
  const [searchStatus, setSearchStatus] = useState('')
  const [searchStage, setSearchStage] = useState('') // 'checking' | 'crawling' | 'completed' | 'error'
  const [showHistory, setShowHistory] = useState(false)
  const inputRef = useRef(null)
  const historyRef = useRef(null)
  
  const { history, addToHistory, removeFromHistory, clearHistory, isLoaded } = useSearchHistory()

  // 点击外部关闭历史记录下拉框
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (historyRef.current && !historyRef.current.contains(event.target)) {
        setShowHistory(false)
      }
    }
    
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const handleSearch = async (e) => {
    e.preventDefault()
    
    if (!query.trim()) return
    
    const searchKeyword = query.trim()
    setIsSearching(true)
    setSearchStage('checking')
    setSearchStatus('正在搜索...')
    setShowHistory(false)

    try {
      // 统一调用后端搜索API，由后端决定本地或联网搜索
      const response = await searchApi.crawlAndSearch(searchKeyword)
      const data = response.data
      
      if (data.success && data.count > 0) {
        // 根据搜索策略显示不同状态
        if (data.search_strategy === '本地高匹配度优先') {
          setSearchStage('completed')
          setSearchStatus(`本地找到 ${data.count} 条高匹配结果`)
        } else {
          setSearchStage('completed')
          setSearchStatus(`共找到 ${data.count} 条结果（本地${data.local_count || 0} + 网络${data.crawled_count || 0}）`)
        }
        
        onSearchResults({
          query: searchKeyword,
          results: data.results,
          source: data.source,
          count: data.count,
          search_strategy: data.search_strategy,
          max_relevance: data.max_relevance
        })
      } else {
        setSearchStage('completed')
        setSearchStatus('未找到相关热点，请尝试其他关键词')
        onSearchResults({
          query: searchKeyword,
          results: [],
          source: 'empty',
          count: 0
        })
      }
      
      // 添加到搜索历史
      addToHistory(searchKeyword)

      setTimeout(() => {
        setSearchStatus('')
        setSearchStage('')
      }, 3000)

    } catch (error) {
      console.error('搜索失败:', error)
      setSearchStage('error')
      setSearchStatus('搜索失败: ' + (error.response?.data?.error || error.message))
      
      onSearchResults({
        query: searchKeyword,
        results: [],
        source: 'error',
        count: 0,
        error: error.message
      })

      setTimeout(() => {
        setSearchStatus('')
        setSearchStage('')
      }, 5000)
    } finally {
      setIsSearching(false)
    }
  }

  // 点击历史记录项
  const handleHistoryClick = (keyword) => {
    setQuery(keyword)
    setShowHistory(false)
    // 自动触发搜索
    setTimeout(() => {
      inputRef.current?.focus()
    }, 0)
  }

  // 删除单条历史记录
  const handleRemoveHistory = (e, keyword) => {
    e.stopPropagation()
    removeFromHistory(keyword)
  }

  const getStatusIcon = () => {
    switch (searchStage) {
      case 'checking':
      case 'crawling':
        return <Loader2 className="w-4 h-4 animate-spin text-neon-blue" />
      case 'completed':
        return <CheckCircle className="w-4 h-4 text-neon-green" />
      case 'error':
        return <AlertCircle className="w-4 h-4 text-red-500" />
      default:
        return null
    }
  }

  return (
    <div className="relative" ref={historyRef}>
      <form onSubmit={handleSearch} className="relative">
        <div className="relative flex items-center">
          <Search className="absolute left-4 w-5 h-5 text-gray-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onFocus={() => history.length > 0 && setShowHistory(true)}
            placeholder="输入关键词搜索热点..."
            className="w-full pl-12 pr-24 py-3 bg-white/90 border border-gray-300 rounded-xl 
                       text-gray-900 placeholder-gray-500
                       focus:outline-none focus:border-gray-400 focus:ring-1 focus:ring-gray-300
                       transition-all duration-300"
            disabled={isSearching}
          />
          <button
            type="submit"
            disabled={isSearching || !query.trim()}
            className="absolute right-2 px-4 py-1.5 bg-gray-600 hover:bg-gray-700 
                       disabled:opacity-50 disabled:cursor-not-allowed
                       text-white rounded-lg text-sm font-medium
                       transition-all duration-300 flex items-center gap-2"
          >
            {isSearching ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                搜索中
              </>
            ) : (
              <>
                <Globe className="w-4 h-4" />
                搜索
              </>
            )}
          </button>
        </div>
      </form>

      {/* 搜索状态提示 */}
      {searchStatus && (
        <div className={`mt-3 flex items-center gap-2 text-sm ${
          searchStage === 'error' ? 'text-red-400' : 'text-neon-blue'
        }`}>
          {getStatusIcon()}
          <span>{searchStatus}</span>
        </div>
      )}

      {/* 搜索历史下拉框 */}
      {showHistory && history.length > 0 && (
        <div className="absolute top-full left-0 right-0 mt-2 bg-white border border-gray-200 
                        rounded-xl shadow-2xl shadow-gray-400/30 z-50 overflow-hidden">
          <div className="flex items-center justify-between px-4 py-2 border-b border-gray-100">
            <div className="flex items-center gap-2 text-gray-500 text-sm">
              <Clock className="w-4 h-4" />
              <span>搜索历史</span>
            </div>
            <button
              onClick={clearHistory}
              className="text-xs text-gray-500 hover:text-red-500 transition-colors"
            >
              清空
            </button>
          </div>
          <div className="max-h-48 overflow-y-auto">
            {history.map((item, index) => (
              <div
                key={`${item.keyword}-${index}`}
                onClick={() => handleHistoryClick(item.keyword)}
                className="flex items-center justify-between px-4 py-2.5 hover:bg-gray-100 
                           cursor-pointer transition-colors group"
              >
                <div className="flex items-center gap-3">
                  <span className="text-gray-400 text-sm w-5">{index + 1}</span>
                  <span className="text-gray-700 group-hover:text-gray-900">{item.keyword}</span>
                </div>
                <button
                  onClick={(e) => handleRemoveHistory(e, item.keyword)}
                  className="opacity-0 group-hover:opacity-100 p-1 hover:bg-red-50 
                             rounded transition-all"
                >
                  <X className="w-3 h-3 text-red-500" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

export default SearchBox
