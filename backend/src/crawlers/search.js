import { chromium } from 'playwright'
import { getDb } from '../models/db.js'

const PLATFORM_CONFIG_KEY = 'platform_search_enabled'

const DEFAULT_TIMEOUT = 15000
const MAX_RETRIES = 2
const RATE_LIMIT_DELAY = 2000
const CONCURRENCY_LIMIT = 3

function now() {
  return new Date().toISOString()
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function normalizeUrl(url, base) {
  if (!url) return ''
  if (url.startsWith('http://') || url.startsWith('https://')) return url
  if (url.startsWith('//')) return `https:${url}`
  return `${base}${url.startsWith('/') ? '' : '/'}${url}`
}

async function getPlatformEnabledStatus() {
  try {
    const db = getDb()
    const result = await db.execute({
      sql: 'SELECT value FROM settings WHERE key = ?',
      args: [PLATFORM_CONFIG_KEY],
    })
    if (result.rows && result.rows.length > 0) {
      return JSON.parse(result.rows[0].value)
    }
  } catch (e) {
    // 默认全部启用
  }
  return { douyin: true, bilibili: true, baidu: true, bing: true, sogou: true }
}

export async function isPlatformEnabled(platform) {
  const config = await getPlatformEnabledStatus()
  return config[platform] !== false
}

async function launchBrowser(monitorFn) {
  const browser = await chromium.launch({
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

  return { browser, context }
}

async function executeWithRetry(fn, keyword, platform, maxRetries = MAX_RETRIES) {
  let lastError = null

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      if (attempt > 0) {
        console.log(`[搜索] ${platform} 重试第 ${attempt}/${maxRetries} 次: ${keyword}`)
        await sleep(RATE_LIMIT_DELAY * attempt)
      }
      const results = await fn()
      if (results.length > 0) return results
      console.warn(`[搜索] ${platform} 第 ${attempt + 1} 次返回空结果`)
    } catch (err) {
      lastError = err
      console.warn(`[搜索] ${platform} 第 ${attempt + 1} 次失败: ${err.message}`)
      if (attempt < maxRetries) await sleep(RATE_LIMIT_DELAY * (attempt + 1))
    }
  }

  if (lastError) console.error(`[搜索] ${platform} 全部重试失败: ${lastError.message}`)
  return []
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 10000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const res = await fetch(url, { ...options, signal: controller.signal })
    return res
  } finally {
    clearTimeout(timer)
  }
}

export async function searchDouyin(keyword) {
  const encodedKeyword = encodeURIComponent(keyword)
  const results = []

  const execute = async () => {
    let browser = null
    try {
      const { browser: b, context } = await launchBrowser()
      browser = b
      const page = await context.newPage()

      console.log(`[搜索] 抖音API搜索: ${keyword}`)
      await page.goto('https://www.douyin.com', {
        waitUntil: 'domcontentloaded',
        timeout: DEFAULT_TIMEOUT,
      })
      await page.waitForTimeout(2000)

      const searchApiUrl = `https://www.douyin.com/aweme/v1/web/search/item/?device_platform=webapp&aid=6383&keyword=${encodedKeyword}&count=10&type=1`

      const apiResponse = await page.evaluate(async (url) => {
        try {
          const res = await fetch(url, {
            headers: {
              'accept': 'application/json, text/plain, */*',
              'referer': 'https://www.douyin.com/',
            },
            credentials: 'include',
          })
          return await res.json()
        } catch (e) {
          return { error: e.message }
        }
      }, searchApiUrl)

      if (apiResponse.data && Array.isArray(apiResponse.data)) {
        apiResponse.data.forEach((item, index) => {
          const video = item.video || item.aweme_info || {}
          const desc = video.desc || item.desc || ''
          const author = video.author?.nickname || item.author?.nickname || ''
          const stats = video.statistics || {}
          if (desc && desc.length > 2) {
            results.push({
              title: desc.trim(),
              content: author ? `作者: ${author}` : '',
              url: `https://www.douyin.com/video/${video.aweme_id || item.aweme_id || ''}`,
              source: 'douyin',
              heat_rank: index + 1,
              heat_score: ((stats.digg_count || item.digg_count || 0) * 10) + (50 - index) * 100,
              crawled_at: now(),
              published_at: video.create_time ? new Date(video.create_time * 1000).toISOString() : null,
              like_count: stats.digg_count || item.digg_count || 0,
              comment_count: stats.comment_count || item.comment_count || 0,
              share_count: stats.share_count || item.share_count || 0,
              view_count: stats.play_count || item.play_count || 0,
              copyright: author,
            })
          }
        })
      }

      if (results.length === 0) {
        console.log(`[搜索] 抖音API无结果，回退到页面抓取: ${keyword}`)
        await page.goto(`https://www.douyin.com/search/${encodedKeyword}`, {
          waitUntil: 'domcontentloaded',
          timeout: DEFAULT_TIMEOUT,
        })
        await page.waitForTimeout(3000)

        const pageResults = await page.evaluate(() => {
          const items = []
          const cards = document.querySelectorAll('[data-e2e="search-card-video"], .xgplayer-video, .search-result-card')

          cards.forEach((el, index) => {
            const titleEl = el.querySelector('.title, span[title], [class*="title"]')
            const linkEl = el.querySelector('a[href]')

            if (titleEl) {
              const title = titleEl.textContent?.trim() || ''
              let url = linkEl?.getAttribute('href') || ''
              if (url && !url.startsWith('http')) url = `https://www.douyin.com${url}`

              if (title && title.length > 2) {
                items.push({
                  title,
                  url,
                  source: 'douyin',
                  heat_rank: index + 1,
                  heat_score: Math.max(9500 - index * 450, 1000),
                  crawled_at: new Date().toISOString(),
                })
              }
            }
          })
          return items
        })
        results.push(...pageResults.slice(0, 5))
      }

      return results
    } catch (err) {
      console.error(`[搜索] 抖音搜索异常: ${err.message}`)
      return results
    } finally {
      if (browser) await browser.close()
    }
  }

  return executeWithRetry(execute, keyword, 'douyin')
}

export async function searchBilibili(keyword) {
  const encodedKeyword = encodeURIComponent(keyword)
  const results = []

  const execute = async () => {
    let browser = null
    try {
      const { browser: b, context } = await launchBrowser()
      browser = b
      const page = await context.newPage()

      console.log(`[搜索] B站API搜索: ${keyword}`)
      await page.goto('https://www.bilibili.com', {
        waitUntil: 'domcontentloaded',
        timeout: DEFAULT_TIMEOUT,
      })
      await page.waitForTimeout(2000)

      const searchApiUrl = `https://api.bilibili.com/x/web-interface/search/all/v2?keyword=${encodedKeyword}&page=1&pagesize=10`

      const apiResponse = await page.evaluate(async (url) => {
        try {
          const res = await fetch(url, {
            headers: {
              'accept': 'application/json, text/plain, */*',
              'referer': 'https://search.bilibili.com/',
            },
            credentials: 'include',
          })
          return await res.json()
        } catch (e) {
          return { error: e.message }
        }
      }, searchApiUrl)

      if (apiResponse.code === 0 && apiResponse.data) {
        const sections = apiResponse.data.result || []
        for (const section of sections) {
          if (section.items) {
            section.items.forEach((item, index) => {
              const title = item.title?.replace(/<[^>]+>/g, '')?.trim() || ''
              const author = item.author || item.up_name || ''
              const desc = (item.description || '').replace(/<[^>]+>/g, '').trim().substring(0, 120)
              if (title && title.length > 2) {
                results.push({
                  title,
                  content: desc || (author ? `UP主: ${author}` : ''),
                  url: item.arcurl || item.link || `https://www.bilibili.com/video/${item.bvid || ''}`,
                  source: 'bilibili',
                  heat_rank: index + 1,
                  heat_score: (item.play || item.view || 0) + (50 - index) * 100,
                  crawled_at: now(),
                  published_at: item.pubdate ? new Date(item.pubdate * 1000).toISOString() : null,
                  view_count: item.play || item.video_review || 0,
                  like_count: item.like || 0,
                  comment_count: item.review || 0,
                  copyright: author,
                })
              }
            })
          }
        }
      }

      if (results.length === 0) {
        console.log(`[搜索] B站API无结果，回退到页面抓取: ${keyword}`)
        await page.goto(`https://search.bilibili.com/all?keyword=${encodedKeyword}`, {
          waitUntil: 'domcontentloaded',
          timeout: DEFAULT_TIMEOUT,
        })
        await page.waitForTimeout(3000)

        const pageResults = await page.evaluate(() => {
          const items = []
          const cards = document.querySelectorAll('.video-list-item, .bili-video-card, [class*="video-card"]')

          cards.forEach((el, index) => {
            const titleEl = el.querySelector('.title, a[title], .bili-video-card__info--tit a, h3 a')
            const linkEl = el.querySelector('a[href]')

            if (titleEl) {
              const title = titleEl.textContent?.trim() || titleEl.getAttribute('title')?.trim() || ''
              let url = linkEl?.getAttribute('href') || ''
              if (url && !url.startsWith('http')) url = `https:${url}`

              if (title && title.length > 2) {
                items.push({
                  title,
                  url,
                  source: 'bilibili',
                  heat_rank: index + 1,
                  heat_score: Math.max(9200 - index * 420, 1000),
                  crawled_at: new Date().toISOString(),
                })
              }
            }
          })
          return items
        })
        results.push(...pageResults.slice(0, 5))
      }

      return results
    } catch (err) {
      console.error(`[搜索] B站搜索异常: ${err.message}`)
      return results
    } finally {
      if (browser) await browser.close()
    }
  }

  return executeWithRetry(execute, keyword, 'bilibili')
}

export async function searchAll(keyword) {
  const config = await getPlatformEnabledStatus()

  const tasks = []

  if (config.douyin !== false) {
    tasks.push(searchDouyin(keyword))
  } else {
    tasks.push(Promise.resolve([]))
  }

  if (config.bilibili !== false) {
    tasks.push(searchBilibili(keyword))
  } else {
    tasks.push(Promise.resolve([]))
  }

  const results = await Promise.all(tasks)

  return {
    douyin: results[0],
    bilibili: results[1],
  }
}