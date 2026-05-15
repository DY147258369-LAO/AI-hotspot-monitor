import { useState, useEffect, useCallback } from 'react'

const STORAGE_KEY = 'hotspot_search_history'
const MAX_HISTORY_ITEMS = 5

/**
 * 搜索历史管理 Hook
 * 功能：
 * 1. 最多保存5条搜索历史
 * 2. 重复搜索时移动到最新位置
 * 3. 使用 localStorage 持久化
 * 4. 提供添加、删除、清空功能
 */
export function useSearchHistory() {
  const [history, setHistory] = useState([])
  const [isLoaded, setIsLoaded] = useState(false)

  // 从 localStorage 加载历史记录
  useEffect(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY)
      if (stored) {
        const parsed = JSON.parse(stored)
        if (Array.isArray(parsed)) {
          // 兼容旧数据格式（字符串数组）
          const normalized = parsed.map(item => {
            if (typeof item === 'string') {
              return { keyword: item, timestamp: Date.now() }
            }
            return item
          })
          setHistory(normalized)
        }
      }
    } catch (error) {
      console.error('加载搜索历史失败:', error)
    }
    setIsLoaded(true)
  }, [])

  // 保存到 localStorage
  const saveToStorage = useCallback((newHistory) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(newHistory))
    } catch (error) {
      console.error('保存搜索历史失败:', error)
    }
  }, [])

  /**
   * 添加搜索关键词到历史
   * 规则：
   * 1. 如果已存在，移动到最前面
   * 2. 如果不存在，添加到最前面
   * 3. 超过5条时，删除最旧的一条
   */
  const addToHistory = useCallback((keyword) => {
    if (!keyword || !keyword.trim()) return

    const trimmedKeyword = keyword.trim()

    setHistory((prev) => {
      // 移除已存在的相同关键词
      const filtered = prev.filter((item) => item.keyword !== trimmedKeyword)
      
      // 添加到最前面（存储为对象格式）
      const newHistory = [{ keyword: trimmedKeyword, timestamp: Date.now() }, ...filtered]
      
      // 限制最多5条
      const limitedHistory = newHistory.slice(0, MAX_HISTORY_ITEMS)
      
      // 保存到 localStorage
      saveToStorage(limitedHistory)
      
      return limitedHistory
    })
  }, [saveToStorage])

  /**
   * 从历史中删除指定关键词
   */
  const removeFromHistory = useCallback((keyword) => {
    setHistory((prev) => {
      const newHistory = prev.filter((item) => item.keyword !== keyword)
      saveToStorage(newHistory)
      return newHistory
    })
  }, [saveToStorage])

  /**
   * 清空所有历史记录
   */
  const clearHistory = useCallback(() => {
    setHistory([])
    try {
      localStorage.removeItem(STORAGE_KEY)
    } catch (error) {
      console.error('清空搜索历史失败:', error)
    }
  }, [])

  return {
    history,
    isLoaded,
    addToHistory,
    removeFromHistory,
    clearHistory,
  }
}

export default useSearchHistory
