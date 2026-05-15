import express from 'express'
import { getDb } from '../models/db.js'
import { chromium } from 'playwright'

const router = express.Router()

/**
 * 搜索API - 智能信息检索流程
 * 
 * 流程：
 * 1. 本地数据库模糊匹配（优先）
 * 2. 计算相关性评分
 * 3. 高匹配度结果直接返回
 * 4. 低匹配度/无结果时触发联网搜索
 * 5. 整合、排序、标识来源后返回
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

    // ========== 第一步：本地数据库模糊匹配 ==========
    console.log(`[搜索] 步骤1: 本地数据库模糊匹配`)
    
    // 使用多种匹配策略
    const localResult = await db.execute({
      sql: `SELECT * FROM hotspots
            WHERE title LIKE ? OR content LIKE ? OR summary LIKE ?
            ORDER BY created_at DESC`,
      args: [`%${searchKeyword}%`, `%${searchKeyword}%`, `%${searchKeyword}%`]
    })

    let localResults = localResult.rows || []
    console.log(`[搜索] 本地原始匹配: ${localResults.length} 条`)

    // ========== 第二步：计算相关性评分 ==========
    console.log(`[搜索] 步骤2: 计算相关性评分`)
    
    localResults = localResults.map(item => {
      const relevanceScore = calculateRelevance(item, searchKeyword)
      return {
        ...item,
        relevance_score: relevanceScore,
        source_type: 'local_database'
      }
    })

    // 按相关性排序
    localResults.sort((a, b) => b.relevance_score - a.relevance_score)

    // ========== 第三步：判断是否需要联网搜索 ==========
    // 条件：高相关性结果≥3条且最高分≥80，直接返回
    const highRelevanceResults = localResults.filter(r => r.relevance_score >= 80)
    const maxRelevance = localResults.length > 0 ? localResults[0].relevance_score : 0
    
    console.log(`[搜索] 高相关性结果(≥80分): ${highRelevanceResults.length} 条, 最高分: ${maxRelevance}`)

    // 如果本地有高匹配度结果，直接返回
    if (highRelevanceResults.length >= 3 && maxRelevance >= 80) {
      console.log(`[搜索] 本地匹配度足够高，直接返回结果`)
      
      const topResults = highRelevanceResults.slice(0, 20)
      
      return res.json({
        success: true,
        source: 'local_database',
        keyword: searchKeyword,
        count: topResults.length,
        max_relevance: maxRelevance,
        search_strategy: '本地高匹配度优先',
        results: topResults.map(r => formatResult(r))
      })
    }

    // ========== 第四步：触发联网搜索 ==========
    console.log(`[搜索] 步骤4: 本地匹配度不足，触发联网搜索`)
    
    const crawledResults = await crawlByKeyword(searchKeyword)
    console.log(`[搜索] 联网搜索获取: ${crawledResults.length} 条`)

    // ========== 第五步：保存并整合数据 ==========
    console.log(`[搜索] 步骤5: 保存并整合数据`)
    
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
            [
              item.title,
              item.content || '',
              item.url,
              item.source,
              item.heat_rank || 0,
              item.heat_score || 0,
            ]
          )

          // 查询保存后的完整记录
          const saved = await db.execute({
            sql: 'SELECT * FROM hotspots WHERE title = ? AND source = ?',
            args: [item.title, item.source],
          })

          if (saved.rows && saved.rows.length > 0) {
            const savedItem = saved.rows[0]
            const relevanceScore = calculateRelevance(savedItem, searchKeyword)
            savedCrawledResults.push({
              ...savedItem,
              relevance_score: relevanceScore,
              source_type: 'web_crawled'
            })
          }
        } catch (dbError) {
          console.error(`[搜索] 保存数据失败:`, dbError.message)
        }
      }
    }

    // ========== 第六步：合并、去重、排序 ==========
    console.log(`[搜索] 步骤6: 合并本地和网络数据`)
    
    // 合并所有结果
    let allResults = [...localResults]
    
    // 添加网络数据（去重）
    for (const crawledItem of savedCrawledResults) {
      const exists = allResults.some(item => 
        item.title === crawledItem.title && item.source === crawledItem.source
      )
      if (!exists) {
        allResults.push(crawledItem)
      }
    }

    // 按相关性重新排序
    allResults.sort((a, b) => b.relevance_score - a.relevance_score)

    // 取前20条最相关的结果
    const finalResults = allResults.slice(0, 20)

    console.log(`[搜索] 完成，共返回 ${finalResults.length} 条结果`)

    res.json({
      success: true,
      source: finalResults.length > 0 ? 'combined' : 'empty',
      keyword: searchKeyword,
      count: finalResults.length,
      local_count: localResults.length,
      crawled_count: savedCrawledResults.length,
      max_relevance: finalResults.length > 0 ? finalResults[0].relevance_score : 0,
      search_strategy: '本地+网络综合检索',
      results: finalResults.map(r => formatResult(r))
    })

  } catch (error) {
    console.error('[搜索] 搜索失败:', error)
    res.status(500).json({
      error: '搜索失败',
      message: error.message
    })
  }
})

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
    sentiment: item.sentiment,
    created_at: item.created_at,
    crawled_at: item.crawled_at
  }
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
 */
async function crawlByKeyword(keyword) {
  const encodedKeyword = encodeURIComponent(keyword)

  // 并行抓取3个搜索引擎
  const [baiduResults, bingResults, sogouResults] = await Promise.all([
    crawlBaidu(encodedKeyword, keyword),
    crawlBing(encodedKeyword, keyword),
    crawlSogou(encodedKeyword, keyword),
  ])

  const results = [
    ...baiduResults,
    ...bingResults,
    ...sogouResults,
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

export default router
