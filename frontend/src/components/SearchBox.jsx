import { useState, useRef, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search, Loader2, Globe, AlertCircle, CheckCircle, Clock, X } from 'lucide-react'
import { useSearchHistory } from '../hooks/useSearchHistory'

function SearchBox() {
  const [query, setQuery] = useState('')
  const [isSearching, setIsSearching] = useState(false)
  const [searchStatus, setSearchStatus] = useState('')
  const [searchStage, setSearchStage] = useState('')
  const [showHistory, setShowHistory] = useState(false)

  const inputRef = useRef(null)
  const historyRef = useRef(null)

  const navigate = useNavigate()
  const { history, addToHistory, removeFromHistory, clearHistory } = useSearchHistory()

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
      navigate('/search-results', {
        state: { query: searchKeyword },
        replace: false,
      })

      addToHistory(searchKeyword)
    } catch (error) {
      setSearchStage('error')
      setSearchStatus('搜索失败: ' + error.message)
      setTimeout(() => {
        setSearchStatus('')
        setSearchStage('')
      }, 5000)
    } finally {
      setIsSearching(false)
    }
  }

  const handleHistoryClick = (keyword) => {
    setQuery(keyword)
    setShowHistory(false)
    setTimeout(() => {
      inputRef.current?.focus()
    }, 0)
  }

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
            className="w-full pl-12 pr-32 py-3 bg-white/90 border border-gray-300 rounded-xl
                       text-gray-900 placeholder-gray-500
                       focus:outline-none focus:border-gray-400 focus:ring-1 focus:ring-gray-300
                       transition-all duration-300"
            disabled={isSearching}
          />
          <div className="absolute right-2 flex items-center gap-1">
            <button
              type="submit"
              disabled={isSearching || !query.trim()}
              className="px-4 py-1.5 bg-gray-600 hover:bg-gray-700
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
        </div>
      </form>

      {searchStatus && (
        <div className={`mt-3 flex items-center gap-2 text-sm ${
          searchStage === 'error' ? 'text-red-400' : 'text-neon-blue'
        }`}>
          {getStatusIcon()}
          <span>{searchStatus}</span>
        </div>
      )}

      {showHistory && history.length > 0 && (
        <div className="absolute top-full left-0 right-0 mt-2 bg-white border border-gray-200
                        rounded-xl shadow-2xl shadow-gray-400/30 z-40 overflow-hidden">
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