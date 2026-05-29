import axios from 'axios'

const api = axios.create({
  baseURL: '/api',
  timeout: 60000,
  headers: {
    'Content-Type': 'application/json',
  },
})

// 热点相关 API
export const hotspotApi = {
  // 获取热点列表
  getList: (params = {}) => api.get('/hotspots', { params }),

  // 获取热点详情
  getById: (id) => api.get(`/hotspots/${id}`),

  // 获取统计数据
  getStats: () => api.get('/hotspots/stats'),
}

// 爬虫相关 API
export const crawlApi = {
  // 手动触发抓取
  start: () => api.post('/crawl/start'),
  
  // 获取抓取状态
  getStatus: () => api.get('/crawl/status'),
  
  // 获取抓取日志
  getLogs: () => api.get('/crawl/logs'),
}

// 设置相关 API
export const settingsApi = {
  // 获取配置
  get: () => api.get('/settings'),
  
  // 更新配置
  update: (data) => api.post('/settings', data),
}

// 搜索相关 API
export const searchApi = {
  // 搜索热点（固定3个月内，按热度+时间排序）
  crawlAndSearch: (keyword) => api.post('/search', { keyword }),
  // AI 相关性分析
  getRelevance: (hotspotId, keyword) => api.post('/search/relevance', { hotspotId, keyword }),
}

export default api
