import { chromium } from 'playwright'
import { CrawlMonitor, createMonitoredBrowser, monitoredGoto, setupNetworkMonitoring } from '../utils/crawlMonitor.js'

/**
 * 爬取微博热搜榜 - 实时数据版
 * 使用微博API获取实时热搜数据
 * @returns {Array} - 热点列表
 */
export async function crawlWeibo() {
  const monitor = new CrawlMonitor('weibo')
  let browser = null
  let page = null

  try {
    monitor.info('开始抓取微博实时热搜')

    const { browser: b, context } = await createMonitoredBrowser(monitor)
    browser = b

    page = await context.newPage()
    await setupNetworkMonitoring(page, monitor)

    // 使用微博热搜API
    const apiUrl = 'https://weibo.com/ajax/side/hotSearch'

    // 先访问主站获取必要的cookie
    await monitoredGoto(page, 'https://weibo.com', monitor, {
      waitUntil: 'domcontentloaded',
      timeout: 15000,
    })

    await page.waitForTimeout(2000)

    // 通过API获取实时热搜数据
    const apiResponse = await page.evaluate(async (url) => {
      try {
        const res = await fetch(url, {
          headers: {
            'accept': 'application/json, text/plain, */*',
            'accept-language': 'zh-CN,zh;q=0.9',
            'referer': 'https://weibo.com/',
          },
          credentials: 'include',
        })
        return await res.json()
      } catch (e) {
        return { error: e.message }
      }
    }, apiUrl)

    monitor.info('API响应状态', { 
      hasData: !!(apiResponse.data && apiResponse.data.realtime), 
      hasError: !!apiResponse.error 
    })

    let hotspots = []

    // 解析API数据
    if (apiResponse.data && apiResponse.data.realtime) {
      hotspots = apiResponse.data.realtime
        .filter(item => item.ad_type === undefined || item.ad_type === null) // 过滤广告
        .map((item, index) => ({
          title: (item.word || item.note || '').trim(),
          content: (item.word_scheme || '').trim(),
          url: `https://s.weibo.com/weibo?q=${encodeURIComponent(item.word_scheme || item.word || '')}`,
          heat_rank: index + 1,
          heat_score: item.raw_hot || item.num || (50 - index) * 1000,
          crawled_at: new Date().toISOString(),
        }))
        .filter(item => item.title && item.title.length > 2)
    }

    // 如果API获取失败，回退到页面抓取
    if (hotspots.length === 0) {
      monitor.warn('API获取失败，回退到页面抓取')
      hotspots = await crawlWeiboFallback(page, monitor)
    }

    monitor.info('数据提取完成', { count: hotspots.length })
    monitor.metrics.successCount = hotspots.length

    if (hotspots.length > 0 && page) {
      await monitor.saveScreenshot(page, '_success')
    }

    monitor.saveReport()
    return hotspots.slice(0, 20)

  } catch (error) {
    monitor.error('微博爬虫异常', { error: error.message })
    if (page) {
      await monitor.saveScreenshot(page, '_exception')
    }
    monitor.saveReport()
    return []

  } finally {
    if (browser) await browser.close()
    monitor.info('浏览器已关闭')
  }
}

/**
 * 微博热搜备用抓取方式
 */
async function crawlWeiboFallback(page, monitor) {
  try {
    monitor.info('使用备用方式抓取微博热搜')

    await page.goto('https://s.weibo.com/top/summary', {
      waitUntil: 'domcontentloaded',
      timeout: 30000,
    })

    await page.waitForTimeout(5000)
    await monitor.saveScreenshot(page, '_fallback')

    // 尝试多种选择器
    const selectors = [
      '#pl_top_realtimehot tbody tr',
      '.hot-rank-item',
      '[data-testid="hot-item"]',
      'table tbody tr',
    ]

    let foundSelector = null
    for (const selector of selectors) {
      const found = await page.$(selector)
      if (found) {
        foundSelector = selector
        break
      }
    }

    if (!foundSelector) {
      monitor.error('备用方式未找到数据')
      return []
    }

    // 提取数据
    const hotspots = await page.evaluate(() => {
      const items = []

      const selectors = [
        '#pl_top_realtimehot tbody tr',
        '.hot-rank-item',
        '[data-testid="hot-item"]',
        'table tbody tr',
      ]

      let rows = []
      for (const sel of selectors) {
        rows = document.querySelectorAll(sel)
        if (rows.length > 0) break
      }

      rows.forEach((row, index) => {
        if (index === 0) return

        const titleSelectors = ['td a', '.hot-title', 'a', 'h3']
        let titleEl = null
        for (const sel of titleSelectors) {
          titleEl = row.querySelector(sel)
          if (titleEl && titleEl.textContent.trim()) break
        }

        const rankSelectors = ['.ranktop', '.rank', '.hot-rank', 'td:first-child']
        let rankEl = null
        for (const sel of rankSelectors) {
          rankEl = row.querySelector(sel)
          if (rankEl) break
        }

        const heatSelectors = ['td span', '.hot-count', '.heat', '[class*="hot"]']
        let hotEl = null
        for (const sel of heatSelectors) {
          hotEl = row.querySelector(sel)
          if (hotEl && /\d/.test(hotEl.textContent)) break
        }

        if (titleEl) {
          const title = titleEl.textContent.trim()
          const url = titleEl.href || ''
          const rankText = rankEl ? rankEl.textContent : ''
          const rank = parseInt(rankText) || index
          const heatText = hotEl ? hotEl.textContent : ''
          const heat = parseInt(heatText.replace(/[^\d]/g, '')) || 0

          if (title && title.length > 2) {
            items.push({
              title,
              url,
              heat_rank: rank,
              heat_score: heat || (50 - rank) * 1000,
              crawled_at: new Date().toISOString(),
            })
          }
        }
      })

      return items
    })

    monitor.info('备用方式提取完成', { count: hotspots.length })
    return hotspots

  } catch (error) {
    monitor.error('备用抓取失败', { error: error.message })
    return []
  }
}

export default { crawlWeibo }
