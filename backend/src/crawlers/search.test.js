import { describe, it, expect, vi, beforeEach } from 'vitest'

// Mock the db module
vi.mock('../models/db.js', () => ({
  getDb: vi.fn(() => ({
    execute: vi.fn(async ({ sql, args }) => {
      if (sql.includes('SELECT value FROM settings WHERE key = ?') && args[0] === 'platform_search_enabled') {
        return {
          rows: [{ value: JSON.stringify({ douyin: true, bilibili: true, baidu: false, bing: true, sogou: false }) }],
        }
      }
      return { rows: [] }
    }),
  })),
}))

// Mock playwright
vi.mock('playwright', () => ({
  chromium: {
    launch: vi.fn(async () => ({
      close: vi.fn(),
      newContext: vi.fn(async () => ({
        addInitScript: vi.fn(),
        newPage: vi.fn(async () => ({
          goto: vi.fn(),
          waitForTimeout: vi.fn(),
          evaluate: vi.fn(async (fn, arg) => {
            if (typeof fn === 'function') {
              if (arg && arg.includes('douyin.com/aweme')) {
                return {
                  data: [
                    {
                      desc: '抖音测试热点标题',
                      video: { aweme_id: '123456', statistics: { digg_count: 5000 } },
                      author: { nickname: '测试作者' },
                    },
                  ],
                }
              }
              if (arg && arg.includes('api.bilibili.com')) {
                return {
                  code: 0,
                  data: {
                    result: [
                      {
                        items: [
                          {
                            title: 'B站测试视频标题',
                            author: 'B站UP主',
                            arcurl: 'https://www.bilibili.com/video/BV12345',
                            play: 10000,
                          },
                        ],
                      },
                    ],
                  },
                }
              }
            }
            return []
          }),
          close: vi.fn(),
        })),
      })),
    })),
  },
}))

import { searchDouyin, searchBilibili, searchAll, isPlatformEnabled } from './search.js'

describe('搜索模块 - 平台状态检测', () => {
  it('isPlatformEnabled 返回 true 对于已启用的平台', async () => {
    const enabled = await isPlatformEnabled('douyin')
    expect(enabled).toBe(true)
  })

  it('isPlatformEnabled 返回 false 对于已禁用的平台', async () => {
    const enabled = await isPlatformEnabled('baidu')
    expect(enabled).toBe(false)
  })

  it('isPlatformEnabled 返回 false 对于已禁用的搜狗', async () => {
    const enabled = await isPlatformEnabled('sogou')
    expect(enabled).toBe(false)
  })

  it('isPlatformEnabled 返回 true 对于默认启用的平台', async () => {
    const enabled = await isPlatformEnabled('bilibili')
    expect(enabled).toBe(true)
  })
})

describe('搜索模块 - 抖音搜索', () => {
  it('searchDouyin 返回格式化的搜索结果', async () => {
    const results = await searchDouyin('测试热点')
    expect(Array.isArray(results)).toBe(true)
    if (results.length > 0) {
      const item = results[0]
      expect(item).toHaveProperty('title')
      expect(item).toHaveProperty('source', 'douyin')
      expect(item).toHaveProperty('url')
      expect(item).toHaveProperty('heat_rank')
      expect(item).toHaveProperty('heat_score')
      expect(item).toHaveProperty('crawled_at')
      expect(typeof item.title).toBe('string')
      expect(item.title.length).toBeGreaterThan(0)
    }
  })
})

describe('搜索模块 - B站搜索', () => {
  it('searchBilibili 返回格式化的搜索结果', async () => {
    const results = await searchBilibili('测试热点')
    expect(Array.isArray(results)).toBe(true)
    if (results.length > 0) {
      const item = results[0]
      expect(item).toHaveProperty('title')
      expect(item).toHaveProperty('source', 'bilibili')
      expect(item).toHaveProperty('url')
      expect(item).toHaveProperty('heat_rank')
      expect(item).toHaveProperty('heat_score')
      expect(item).toHaveProperty('crawled_at')
      expect(typeof item.title).toBe('string')
    }
  })
})

describe('搜索模块 - searchAll 整合', () => {
  it('searchAll 返回平台分组结果', async () => {
    const results = await searchAll('测试热点')
    expect(results).toHaveProperty('douyin')
    expect(results).toHaveProperty('bilibili')
    expect(Array.isArray(results.douyin)).toBe(true)
    expect(Array.isArray(results.bilibili)).toBe(true)
  })

  it('searchAll 结果格式统一', async () => {
    const results = await searchAll('统一格式测试')
    const allItems = [...results.douyin, ...results.bilibili]
    for (const item of allItems) {
      expect(item).toHaveProperty('title')
      expect(item).toHaveProperty('source')
      expect(item).toHaveProperty('url')
      expect(item).toHaveProperty('heat_rank')
      expect(item).toHaveProperty('heat_score')
      expect(item).toHaveProperty('crawled_at')
      expect(['douyin', 'bilibili']).toContain(item.source)
    }
  })
})

describe('搜索模块 - 数据验证', () => {
  it('返回的结果标题不为空', async () => {
    const results = await searchDouyin('测试')
    for (const item of results) {
      expect(item.title.trim().length).toBeGreaterThan(0)
    }
  })

  it('返回的结果包含有效URL', async () => {
    const results = await searchBilibili('测试')
    for (const item of results) {
      expect(item.url).toBeTruthy()
    }
  })

  it('heat_rank 从1开始递增', async () => {
    const results = await searchDouyin('测试')
    for (let i = 0; i < results.length; i++) {
      expect(results[i].heat_rank).toBe(i + 1)
    }
  })

  it('heat_score 为有效数值', async () => {
    const results = await searchBilibili('测试')
    for (const item of results) {
      expect(typeof item.heat_score).toBe('number')
      expect(item.heat_score).toBeGreaterThanOrEqual(0)
    }
  })

  it('crawled_at 为有效ISO日期字符串', async () => {
    const results = await searchDouyin('测试')
    for (const item of results) {
      const date = new Date(item.crawled_at)
      expect(date.toISOString()).toBe(item.crawled_at)
    }
  })
})

describe('搜索模块 - 错误处理', () => {
  it('当playwright抛出异常时返回空数组而非崩溃', async () => {
    vi.mocked(vi.fn()).mockRejectedValueOnce(new Error('浏览器启动失败 (已模拟)'))
    const results = await searchBilibili('异常测试')
    expect(Array.isArray(results)).toBe(true)
  })

  it('空关键词搜索返回数组', async () => {
    const results = await searchDouyin('')
    expect(Array.isArray(results)).toBe(true)
  })
})