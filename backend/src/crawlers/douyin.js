import { chromium } from 'playwright'
import { CrawlMonitor, createMonitoredBrowser, monitoredGoto, setupNetworkMonitoring } from '../utils/crawlMonitor.js'

/**
 * 爬取抖音热点 - 实时数据版
 * 使用抖音API获取实时热点数据
 * @returns {Array} - 热点列表
 */
export async function crawlDouyin() {
  const monitor = new CrawlMonitor('douyin')
  let browser = null
  let page = null

  try {
    monitor.info('开始抓取抖音实时热点')

    const { browser: b, context } = await createMonitoredBrowser(monitor)
    browser = b

    page = await context.newPage()
    await setupNetworkMonitoring(page, monitor)

    // 使用抖音热点API
    const apiUrl = 'https://www.douyin.com/aweme/v1/web/hot/search/list/?device_platform=webapp&aid=6383&channel=channel_pc_web&detail_list=1'

    // 先访问主站获取必要的cookie
    await monitoredGoto(page, 'https://www.douyin.com', monitor, {
      waitUntil: 'domcontentloaded',
      timeout: 15000,
    })

    await page.waitForTimeout(2000)

    // 通过API获取实时热点数据
    const apiResponse = await page.evaluate(async (url) => {
      try {
        const res = await fetch(url, {
          headers: {
            'accept': 'application/json, text/plain, */*',
            'accept-language': 'zh-CN,zh;q=0.9',
            'referer': 'https://www.douyin.com/',
          },
          credentials: 'include',
        })
        return await res.json()
      } catch (e) {
        return { error: e.message }
      }
    }, apiUrl)

    monitor.info('API响应状态', { 
      hasData: !!(apiResponse.data && apiResponse.data.word_list), 
      hasError: !!apiResponse.error 
    })

    let hotspots = []

    // 解析API数据
    if (apiResponse.data && apiResponse.data.word_list) {
      hotspots = apiResponse.data.word_list.map((item, index) => ({
        title: (item.word || '').trim(),
        url: `https://www.douyin.com/search/${encodeURIComponent(item.word || '')}`,
        heat_rank: index + 1,
        heat_score: item.hot_value || (50 - index) * 1000,
        crawled_at: new Date().toISOString(),
      })).filter(item => item.title && item.title.length > 2)
    }

    // 如果API获取失败，回退到页面抓取
    if (hotspots.length === 0) {
      monitor.warn('API获取失败，回退到页面抓取')
      hotspots = await crawlDouyinFallback(page, monitor)
    }

    monitor.info('数据提取完成', { count: hotspots.length })
    monitor.metrics.successCount = hotspots.length

    if (hotspots.length > 0 && page) {
      await monitor.saveScreenshot(page, '_success')
    }

    monitor.saveReport()
    return hotspots.slice(0, 20)

  } catch (error) {
    monitor.error('抖音爬虫异常', { error: error.message })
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
 * 抖音热点备用抓取方式
 */
async function crawlDouyinFallback(page, monitor) {
  try {
    monitor.info('使用备用方式抓取抖音热点')

    await page.goto('https://www.douyin.com/hot', {
      waitUntil: 'domcontentloaded',
      timeout: 20000,
    })

    await page.waitForTimeout(5000)
    await monitor.saveScreenshot(page, '_fallback')

    // 尝试提取页面数据
    const hotspots = await page.evaluate(() => {
      const items = []

      // 尝试多种选择器
      const selectors = [
        '.hot-list-item',
        '[data-testid="hot-item"]',
        '.trending-item',
        '.hot-item',
      ]

      let elements = []
      for (const sel of selectors) {
        elements = document.querySelectorAll(sel)
        if (elements.length > 0) break
      }

      elements.forEach((el, index) => {
        const titleSelectors = ['.title', 'h3', '.word', '.hot-title']
        let titleEl = null
        for (const sel of titleSelectors) {
          titleEl = el.querySelector(sel)
          if (titleEl && titleEl.textContent.trim()) break
        }

        const heatSelectors = ['.hot-value', '.count', '.heat', '[class*="hot"]']
        let heatEl = null
        for (const sel of heatSelectors) {
          heatEl = el.querySelector(sel)
          if (heatEl) break
        }

        if (titleEl) {
          const title = titleEl.textContent.trim()
          const heatText = heatEl ? heatEl.textContent : ''
          const heat = parseInt(heatText.replace(/[^\d]/g, '')) || 0

          if (title && title.length > 2) {
            items.push({
              title,
              url: `https://www.douyin.com/search/${encodeURIComponent(title)}`,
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

export default { crawlDouyin }
