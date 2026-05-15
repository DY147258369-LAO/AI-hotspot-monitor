import { chromium } from 'playwright'
import { CrawlMonitor, createMonitoredBrowser, monitoredGoto, monitoredWaitForSelector, setupNetworkMonitoring } from '../utils/crawlMonitor.js'

/**
 * 爬取百度热搜榜 - 实时数据版
 * 使用百度实时榜API确保获取最新热点
 * @returns {Array} - 热点列表
 */
export async function crawlBaidu() {
  const monitor = new CrawlMonitor('baidu')
  let browser = null
  let page = null

  try {
    monitor.info('开始抓取百度实时热搜')

    const { browser: b, context } = await createMonitoredBrowser(monitor)
    browser = b

    page = await context.newPage()
    await setupNetworkMonitoring(page, monitor)

    // 使用百度热搜API获取实时数据
    const apiUrl = 'https://top.baidu.com/api/board?platform=wise&tab=realtime'

    // 先访问主站获取必要的cookie和token
    await monitoredGoto(page, 'https://top.baidu.com/board?tab=realtime', monitor, {
      waitUntil: 'domcontentloaded',
      timeout: 20000,
    })

    await page.waitForTimeout(2000)

    // 通过API获取实时数据
    const apiResponse = await page.evaluate(async (url) => {
      try {
        const res = await fetch(url, {
          headers: {
            'accept': 'application/json, text/plain, */*',
            'accept-language': 'zh-CN,zh;q=0.9',
            'referer': 'https://top.baidu.com/',
          },
          credentials: 'include',
        })
        return await res.json()
      } catch (e) {
        return { error: e.message }
      }
    }, apiUrl)

    monitor.info('API响应状态', { 
      hasData: !!(apiResponse.data && apiResponse.data.cards), 
      hasError: !!apiResponse.error,
      code: apiResponse.code 
    })

    let hotspots = []

    // 解析API数据
    if (apiResponse.data && apiResponse.data.cards && apiResponse.data.cards.length > 0) {
      const card = apiResponse.data.cards[0]
      if (card.content) {
        hotspots = card.content.map((item, index) => ({
          title: (item.word || item.query || '').trim(),
          content: (item.desc || '').trim(),
          url: item.rawUrl || item.url || `https://www.baidu.com/s?wd=${encodeURIComponent(item.word || '')}`,
          heat_rank: index + 1,
          heat_score: item.hotScore || item.hot_score || (50 - index) * 1000,
          crawled_at: new Date().toISOString(),
        })).filter(item => item.title && item.title.length > 2)
      }
    }

    // 如果API获取失败，回退到页面抓取
    if (hotspots.length === 0) {
      monitor.warn('API获取失败，回退到页面抓取')
      hotspots = await crawlBaiduFallback(page, monitor)
    }

    monitor.info('数据提取完成', { count: hotspots.length })
    monitor.metrics.successCount = hotspots.length

    // 保存截图用于验证
    if (hotspots.length > 0 && page) {
      await monitor.saveScreenshot(page, '_success')
    }

    monitor.saveReport()
    return hotspots.slice(0, 20)

  } catch (error) {
    monitor.error('百度爬虫异常', { error: error.message })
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
 * 百度热搜备用抓取方式
 */
async function crawlBaiduFallback(page, monitor) {
  try {
    monitor.info('使用备用方式抓取百度热搜')

    await page.goto('https://top.baidu.com/board?tab=realtime', {
      waitUntil: 'networkidle',
      timeout: 30000,
    })

    await page.waitForTimeout(3000)
    await monitor.saveScreenshot(page, '_fallback')

    // 尝试多个选择器
    const selectors = [
      '.category-wrap_iQLoo',
      '[data-testid="hot-list"]',
      '.hot-list-item',
      '.board-item',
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
        '.category-wrap_iQLoo',
        '.hot-list-item',
        '.board-item',
      ]

      let cards = []
      for (const sel of selectors) {
        cards = document.querySelectorAll(sel)
        if (cards.length > 0) break
      }

      cards.forEach((card, index) => {
        const titleSelectors = ['.c-single-text-ellipsis', '.title', 'h3', '.content-title']
        const descSelectors = ['.contentDesc_1_RIB', '.desc', '.content-desc', '[class*="desc"]']
        const heatSelectors = ['.hot-index_1Bl1a', '.hot-index', '.heat', '[class*="hot"]']
        const linkSelectors = ['a', '.title a', 'h3 a']

        let titleEl = null
        for (const sel of titleSelectors) {
          titleEl = card.querySelector(sel)
          if (titleEl && titleEl.textContent.trim()) break
        }

        let descEl = null
        for (const sel of descSelectors) {
          descEl = card.querySelector(sel)
          if (descEl) break
        }

        let heatEl = null
        for (const sel of heatSelectors) {
          heatEl = card.querySelector(sel)
          if (heatEl && /\d/.test(heatEl.textContent)) break
        }

        let linkEl = null
        for (const sel of linkSelectors) {
          linkEl = card.querySelector(sel)
          if (linkEl) break
        }

        if (titleEl) {
          const title = titleEl.textContent.trim()
          const content = descEl ? descEl.textContent.trim() : ''
          const url = linkEl ? linkEl.href : ''
          const heatText = heatEl ? heatEl.textContent : ''
          const heat = parseInt(heatText.replace(/[^\d]/g, '')) || 0

          if (title && title.length > 2) {
            items.push({
              title,
              content,
              url,
              heat_rank: index + 1,
              heat_score: heat || (50 - index) * 1000,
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

export default { crawlBaidu }
