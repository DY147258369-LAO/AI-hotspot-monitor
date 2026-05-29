import express from 'express'
import { getDb } from '../models/db.js'
import { chromium } from 'playwright'
import { searchDouyin, searchBilibili, isPlatformEnabled } from '../crawlers/search.js'
import { analyzeRelevance } from '../services/aiService.js'

const router = express.Router()

/**
 * 搜索API - 热点信息检索
 *
 * 流程：
 * 1. 接受关键词
 * 2. 本地数据库模糊匹配（3个月内数据）
 * 3. 计算相关性评分
 * 4. 按发布时间+热度综合排序
 * 5. 高匹配直接返回 / 低匹配触发联网搜索
 * 6. 整合、排序后返回
 */
router.post('/', async (req, res) => {
  const { keyword } = req.body

  if (!keyword || !keyword.trim()) {
    return res.status(400).json({ error: '搜索关键词不能为空' })
  }

  const searchKeyword = keyword.trim().toLowerCase()
  console.log(`[搜索] 开始搜索关键词: "${searchKeyword}"`)

  try {
    const db = getDb()

    // ========== 第一步：构建3个月时间过滤 ==========
    const threeMonthsAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
    console.log(`[搜索] 时间过滤: 最近3个月 (>= ${threeMonthsAgo})`)

    // ========== 第二步：本地数据库模糊匹配 ==========
    const localResult = await db.execute({
      sql: `SELECT * FROM hotspots
            WHERE (title LIKE ? OR content LIKE ? OR summary LIKE ?)
            AND (crawled_at >= ? OR created_at >= ?)
            ORDER BY COALESCE(heat_score, 0) DESC, crawled_at DESC`,
      args: [`%${searchKeyword}%`, `%${searchKeyword}%`, `%${searchKeyword}%`, threeMonthsAgo, threeMonthsAgo]
    })

    let localResults = localResult.rows || []
    console.log(`[搜索] 本地匹配: ${localResults.length} 条`)

    // 计算相关性评分
    localResults = localResults.map(item => {
      const relevanceScore = calculateRelevance(item, searchKeyword)
      const accuracyScore = calculateSearchAccuracy(item)
      return {
        ...item,
        relevance_score: relevanceScore,
        accuracy_score: accuracyScore,
        source_type: 'local_database'
      }
    })

    // 过滤低准确性数据
    const verifiedResults = localResults.filter(r => r.accuracy_score >= 40)

    // 综合排序：热度(70%) + 时间(30%)
    sortByHeatAndTime(verifiedResults)

    // ========== 第三步：判断是否需要联网搜索 ==========
    const highRelevanceResults = verifiedResults.filter(r => r.relevance_score >= 80)
    const maxRelevance = verifiedResults.length > 0 ? verifiedResults[0].relevance_score : 0

    console.log(`[搜索] 高相关性结果(≥80分): ${highRelevanceResults.length} 条, 最高分: ${maxRelevance}`)

    // 如果本地有足够高匹配度结果，直接返回
    if (highRelevanceResults.length >= 3 && maxRelevance >= 80) {
      console.log(`[搜索] 本地匹配度足够高，直接返回`)
      const topResults = highRelevanceResults.slice(0, 30)
      return res.json({
        success: true,
        source: 'local_database',
        keyword: searchKeyword,
        count: topResults.length,
        search_strategy: '本地高匹配度优先',
        results: topResults.map(r => formatResult(r))
      })
    }

    // ========== 第四步：触发联网搜索 ==========
    console.log(`[搜索] 触发联网搜索`)
    const crawledResults = await crawlByKeyword(searchKeyword)
    console.log(`[搜索] 联网获取: ${crawledResults.length} 条`)

    // ========== 第五步：保存并整合 ==========
    const savedCrawledResults = []
    if (crawledResults.length > 0) {
      for (const item of crawledResults) {
        try {
          await db.execute(
            `INSERT INTO hotspots (title, content, url, source, heat_rank, heat_score, crawled_at)
             VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
             ON CONFLICT(title, source) DO UPDATE SET
               content = excluded.content,
               heat_rank = excluded.heat_rank,
               heat_score = excluded.heat_score,
               crawled_at = excluded.crawled_at`,
            [item.title, item.content || '', item.url, item.source, item.heat_rank || 0, item.heat_score || 0]
          )

          const saved = await db.execute({
            sql: 'SELECT * FROM hotspots WHERE title = ? AND source = ?',
            args: [item.title, item.source],
          })

          if (saved.rows && saved.rows.length > 0) {
            const savedItem = saved.rows[0]
            savedCrawledResults.push({
              ...savedItem,
              relevance_score: calculateRelevance(savedItem, searchKeyword),
              accuracy_score: calculateSearchAccuracy(savedItem),
              source_type: 'web_crawled'
            })
          }
        } catch (dbError) {
          console.error(`[搜索] 保存失败:`, dbError.message)
        }
      }
    }

    // ========== 第六步：合并、去重、综合排序 ==========
    let allResults = [...verifiedResults]
    for (const crawledItem of savedCrawledResults) {
      const exists = allResults.some(item =>
        item.title === crawledItem.title && item.source === crawledItem.source
      )
      if (!exists) allResults.push(crawledItem)
    }

    sortByHeatAndTime(allResults)
    const finalResults = allResults.slice(0, 30)

    console.log(`[搜索] 完成，共返回 ${finalResults.length} 条结果`)

    res.json({
      success: true,
      source: finalResults.length > 0 ? 'combined' : 'empty',
      keyword: searchKeyword,
      count: finalResults.length,
      search_strategy: '本地+网络综合检索',
      results: finalResults.map(r => formatResult(r))
    })

  } catch (error) {
    console.error('[搜索] 失败:', error)
    res.status(500).json({ error: '搜索失败', message: error.message })
  }
})

/**
 * 综合排序：热度(70%) + 时间新鲜度(30%)
 * 确保最新最热的内容排在前面
 */
function sortByHeatAndTime(results) {
  const now = Date.now()

  results.sort((a, b) => {
    const heatA = a.heat_score || 0
    const heatB = b.heat_score || 0

    const timeA = new Date(a.crawled_at || a.created_at || now).getTime()
    const timeB = new Date(b.crawled_at || b.created_at || now).getTime()

    // 热度分：归一化到 0-100
    const maxHeat = Math.max(heatA, heatB, 1)
    const heatScoreA = (heatA / maxHeat) * 70
    const heatScoreB = (heatB / maxHeat) * 70

    // 时间分：越新越高，归一化到 0-30
    const maxTime = Math.max(timeA, timeB, now)
    const minTime = Math.min(timeA, timeB, now - 90 * 86400000)
    const timeRange = Math.max(maxTime - minTime, 1)
    const timeScoreA = ((timeA - minTime) / timeRange) * 30
    const timeScoreB = ((timeB - minTime) / timeRange) * 30

    return (heatScoreB + timeScoreB) - (heatScoreA + timeScoreA)
  })
}

/**
 * 计算相关性评分 (0-100)
 * 基于关键词匹配程度、字段权重、内容质量
 */
function calculateRelevance(item, keyword) {
  let score = 0
  const keywordLower = keyword.toLowerCase()

  // 标题匹配（权重最高）
  const title = (item.title || '').toLowerCase()
  if (title === keywordLower) {
    score += 40  // 完全匹配
  } else if (title.includes(keywordLower)) {
    score += 30  // 包含关键词
    // 关键词在标题开头额外加分
    if (title.startsWith(keywordLower)) {
      score += 5
    }
  }

  // 内容匹配
  const content = (item.content || '').toLowerCase()
  const contentMatches = (content.match(new RegExp(keywordLower, 'g')) || []).length
  if (contentMatches > 0) {
    score += Math.min(contentMatches * 3, 15)  // 最多15分
  }

  // 摘要匹配
  const summary = (item.summary || '').toLowerCase()
  if (summary.includes(keywordLower)) {
    score += 10
  }

  // 内容质量加分
  if (item.summary && item.summary.length > 50) {
    score += 5  // 有AI摘要
  }

  if (item.heat_score > 5000) {
    score += 5  // 高热度
  }

  // 时效性加分（最近7天）
  const createdAt = new Date(item.created_at)
  const daysDiff = (Date.now() - createdAt.getTime()) / (1000 * 60 * 60 * 24)
  if (daysDiff <= 7) {
    score += 5
  }

  return Math.min(score, 100)
}

/**
 * 计算搜索准确性评分 (0-100)
 * 评估信息真实性、时效性和相关性
 */
function calculateSearchAccuracy(item) {
  let score = 0
  const now = new Date()

  // 1. 来源可信度 (0-30分)
  const trustedSources = ['weibo', 'baidu', 'bilibili', 'bing', 'douyin']
  const mediumTrustSources = ['baidu_search', 'bing_search', 'sogou_search']
  if (trustedSources.includes(item.source)) {
    score += 30
  } else if (mediumTrustSources.includes(item.source)) {
    score += 20
  } else {
    score += 10
  }

  // 2. 时效性 (0-25分)
  const itemDate = new Date(item.crawled_at || item.created_at || now)
  const hoursDiff = (now - itemDate) / (1000 * 60 * 60)
  if (hoursDiff <= 24) score += 25
  else if (hoursDiff <= 72) score += 20
  else if (hoursDiff <= 168) score += 15
  else if (hoursDiff <= 720) score += 10
  else score += 5

  // 3. 内容完整性 (0-20分)
  const titleLength = (item.title || '').length
  const contentLength = (item.content || '').length
  if (titleLength >= 10 && contentLength >= 30) score += 20
  else if (titleLength >= 8 && contentLength >= 10) score += 15
  else if (titleLength >= 5) score += 10
  else score += 5

  // 4. URL有效性 (0-15分)
  if (item.url && item.url.startsWith('https')) score += 15
  else if (item.url && item.url.startsWith('http')) score += 10
  else if (item.url) score += 5

  // 5. 热度指标 (0-10分)
  if (item.heat_score > 100000) score += 10
  else if (item.heat_score > 10000) score += 7
  else if (item.heat_score > 1000) score += 5
  else score += 2

  return Math.min(score, 100)
}

/**
 * 格式化返回结果，添加来源标识
 */
function formatResult(item) {
  return {
    id: item.id,
    title: item.title,
    content: item.content,
    summary: item.summary,
    url: item.url,
    source: item.source,
    source_type: item.source_type || 'local_database',
    source_label: getSourceLabel(item.source, item.source_type),
    heat_rank: item.heat_rank,
    heat_score: item.heat_score,
    relevance_score: item.relevance_score,
    accuracy_score: item.accuracy_score,
    accuracy_level: getAccuracyLevel(item.accuracy_score),
    sentiment: item.sentiment,
    created_at: item.created_at,
    crawled_at: item.crawled_at,
    published_at: item.published_at,
    like_count: item.like_count || 0,
    comment_count: item.comment_count || 0,
    share_count: item.share_count || 0,
    view_count: item.view_count || 0,
    copyright: item.copyright,
    ai_relevance: item.ai_relevance,
  }
}

/**
 * 获取准确度等级
 */
function getAccuracyLevel(score) {
  if (score >= 70) return 'high'
  if (score >= 50) return 'medium'
  return 'low'
}

/**
 * 获取来源标签
 */
function getSourceLabel(source, sourceType) {
  const platformNames = {
    weibo: '微博',
    douyin: '抖音',
    baidu: '百度',
    bilibili: 'B站',
    bing: '必应',
    baidu_search: '百度搜索',
    bing_search: '必应搜索',
    sogou_search: '搜狗搜索'
  }

  const platform = platformNames[source] || source

  if (sourceType === 'web_crawled') {
    return `${platform} · 实时抓取`
  }

  return `${platform} · 历史数据`
}

/**
 * 根据关键词抓取全网热点
 * 自动检查各平台启停状态，仅抓取已启用的平台
 */
async function crawlByKeyword(keyword) {
  const encodedKeyword = encodeURIComponent(keyword)

  // 并行检查平台状态并抓取
  const crawlTasks = []

  // 百度（使用现有函数）
  crawlTasks.push(
    (async () => {
      if (await isPlatformEnabled('baidu')) {
        return crawlBaidu(encodedKeyword, keyword)
      }
      console.log('[搜索] 百度搜索已禁用，跳过')
      return []
    })()
  )

  // 必应（使用现有函数）
  crawlTasks.push(
    (async () => {
      if (await isPlatformEnabled('bing')) {
        return crawlBing(encodedKeyword, keyword)
      }
      console.log('[搜索] 必应搜索已禁用，跳过')
      return []
    })()
  )

  // 搜狗（使用现有函数）
  crawlTasks.push(
    (async () => {
      if (await isPlatformEnabled('sogou')) {
        return crawlSogou(encodedKeyword, keyword)
      }
      console.log('[搜索] 搜狗搜索已禁用，跳过')
      return []
    })()
  )

  // 抖音（使用独立搜索模块）
  crawlTasks.push(
    (async () => {
      if (await isPlatformEnabled('douyin')) {
        return searchDouyin(keyword)
      }
      console.log('[搜索] 抖音搜索已禁用，跳过')
      return []
    })()
  )

  // B站（使用独立搜索模块）
  crawlTasks.push(
    (async () => {
      if (await isPlatformEnabled('bilibili')) {
        return searchBilibili(keyword)
      }
      console.log('[搜索] B站搜索已禁用，跳过')
      return []
    })()
  )

  const [baiduResults, bingResults, sogouResults, douyinResults, bilibiliResults] = await Promise.all(crawlTasks)

  const results = [
    ...baiduResults,
    ...bingResults,
    ...sogouResults,
    ...douyinResults,
    ...bilibiliResults,
  ]

  // 过滤和排序结果
  const filtered = results
    .filter(item => item.title && item.title.length > 2)
    .filter((item, index, self) =>
      index === self.findIndex(t => t.title === item.title)
    )
    .sort((a, b) => b.heat_score - a.heat_score)
    .slice(0, 15)

  console.log(`[搜索] 过滤后共 ${filtered.length} 条结果`)
  return filtered
}

/**
 * 抓取百度搜索结果
 */
async function crawlBaidu(encodedKeyword, keyword) {
  let browser = null
  const results = []

  try {
    browser = await chromium.launch({
      headless: true,
      args: [
        '--disable-blink-features=AutomationControlled',
        '--disable-web-security',
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-gpu',
      ],
    })

    const context = await browser.newContext({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      viewport: { width: 1920, height: 1080 },
      locale: 'zh-CN',
    })

    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => undefined })
      window.chrome = { runtime: {} }
    })

    const page = await context.newPage()

    console.log(`[搜索] 抓取百度搜索: ${keyword}`)
    await page.goto(`https://www.baidu.com/s?wd=${encodedKeyword}`, {
      waitUntil: 'domcontentloaded',
      timeout: 15000,
    })
    await page.waitForTimeout(2000)

    const baiduResults = await page.evaluate(() => {
      const items = []
      const resultElements = document.querySelectorAll('#content_left .result, #content_left .c-container, .result')

      resultElements.forEach((el, index) => {
        const titleEl = el.querySelector('h3 a, .t a')
        const descEl = el.querySelector('.c-abstract, [class*="abstract"]')

        if (titleEl) {
          const title = titleEl.textContent?.trim() || ''
          const content = descEl?.textContent?.trim()?.substring(0, 200) || ''
          const url = titleEl.getAttribute('href') || ''

          if (title && title.length > 2) {
            items.push({
              title,
              content,
              url,
              source: 'baidu_search',
              heat_rank: index + 1,
              heat_score: Math.max(10000 - index * 500, 1000),
            })
          }
        }
      })
      return items
    })

    results.push(...baiduResults.slice(0, 5))
    console.log(`[搜索] 百度抓取 ${baiduResults.length} 条`)
  } catch (e) {
    console.error('[搜索] 百度抓取失败:', e.message)
  } finally {
    if (browser) await browser.close()
  }

  return results
}

/**
 * 抓取必应搜索结果
 */
async function crawlBing(encodedKeyword, keyword) {
  let browser = null
  const results = []

  try {
    browser = await chromium.launch({
      headless: true,
      args: [
        '--disable-blink-features=AutomationControlled',
        '--disable-web-security',
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-gpu',
      ],
    })

    const context = await browser.newContext({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0',
      viewport: { width: 1920, height: 1080 },
      locale: 'zh-CN',
    })

    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => undefined })
      window.chrome = { runtime: {} }
    })

    const page = await context.newPage()

    console.log(`[搜索] 抓取必应搜索: ${keyword}`)
    await page.goto(`https://cn.bing.com/search?q=${encodedKeyword}`, {
      waitUntil: 'domcontentloaded',
      timeout: 15000,
    })
    await page.waitForTimeout(2000)

    const bingResults = await page.evaluate(() => {
      const items = []
      const resultElements = document.querySelectorAll('#b_results .b_algo, .b_algo')

      resultElements.forEach((el, index) => {
        const titleEl = el.querySelector('h2 a')
        const descEl = el.querySelector('.b_caption p, p')

        if (titleEl) {
          const title = titleEl.textContent?.trim() || ''
          const content = descEl?.textContent?.trim()?.substring(0, 200) || ''
          const url = titleEl.getAttribute('href') || ''

          if (title && title.length > 2) {
            items.push({
              title,
              content,
              url,
              source: 'bing_search',
              heat_rank: index + 1,
              heat_score: Math.max(9000 - index * 400, 1000),
            })
          }
        }
      })
      return items
    })

    results.push(...bingResults.slice(0, 5))
    console.log(`[搜索] 必应抓取 ${bingResults.length} 条`)
  } catch (e) {
    console.error('[搜索] 必应抓取失败:', e.message)
  } finally {
    if (browser) await browser.close()
  }

  return results
}

/**
 * 抓取搜狗搜索结果
 */
async function crawlSogou(encodedKeyword, keyword) {
  let browser = null
  const results = []

  try {
    browser = await chromium.launch({
      headless: true,
      args: [
        '--disable-blink-features=AutomationControlled',
        '--disable-web-security',
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-gpu',
      ],
    })

    const context = await browser.newContext({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      viewport: { width: 1920, height: 1080 },
      locale: 'zh-CN',
    })

    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => undefined })
      window.chrome = { runtime: {} }
    })

    const page = await context.newPage()

    console.log(`[搜索] 抓取搜狗搜索: ${keyword}`)
    await page.goto(`https://www.sogou.com/web?query=${encodedKeyword}`, {
      waitUntil: 'domcontentloaded',
      timeout: 15000,
    })
    await page.waitForTimeout(2000)

    const sogouResults = await page.evaluate(() => {
      const items = []
      const resultElements = document.querySelectorAll('.vrwrap, .result')

      resultElements.forEach((el, index) => {
        const titleEl = el.querySelector('h3 a, .vr-title a')
        const descEl = el.querySelector('.str-text, .abstract')

        if (titleEl) {
          const title = titleEl.textContent?.trim() || ''
          const content = descEl?.textContent?.trim()?.substring(0, 200) || ''
          const url = titleEl.getAttribute('href') || ''

          if (title && title.length > 2) {
            items.push({
              title,
              content,
              url,
              source: 'sogou_search',
              heat_rank: index + 1,
              heat_score: Math.max(8500 - index * 350, 1000),
            })
          }
        }
      })
      return items
    })

    results.push(...sogouResults.slice(0, 5))
    console.log(`[搜索] 搜狗抓取 ${sogouResults.length} 条`)
  } catch (e) {
    console.error('[搜索] 搜狗抓取失败:', e.message)
  } finally {
    if (browser) await browser.close()
  }

  return results
}

/**
 * AI 相关性分析端点
 * POST /api/search/relevance
 * 为指定热点生成 AI 相关性分析文本，并保存到数据库
 */
router.post('/relevance', async (req, res) => {
  const { hotspotId, keyword } = req.body

  if (!hotspotId || !keyword) {
    return res.status(400).json({ error: '缺少 hotspotId 或 keyword 参数' })
  }

  try {
    const db = getDb()
    const result = await db.execute({
      sql: 'SELECT * FROM hotspots WHERE id = ?',
      args: [hotspotId],
    })

    const hotspot = result.rows[0]
    if (!hotspot) {
      return res.status(404).json({ error: '热点不存在' })
    }

    // 如果已有缓存，直接返回
    if (hotspot.ai_relevance) {
      return res.json({ success: true, ai_relevance: hotspot.ai_relevance, cached: true })
    }

    const aiRelevance = await analyzeRelevance(hotspot.title, hotspot.content, keyword)

    if (aiRelevance) {
      await db.execute(
        'UPDATE hotspots SET ai_relevance = ? WHERE id = ?',
        [aiRelevance, hotspotId]
      )
    }

    res.json({ success: true, ai_relevance: aiRelevance || '暂无法分析', cached: false })
  } catch (error) {
    console.error('[AI相关性] 分析失败:', error)
    res.status(500).json({ error: 'AI 分析失败', message: error.message })
  }
})

export default router
