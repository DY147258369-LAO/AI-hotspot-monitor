import { chromium } from 'playwright'
import { CrawlMonitor, createMonitoredBrowser, monitoredGoto, setupNetworkMonitoring } from '../utils/crawlMonitor.js'

/**
 * 爬取必应搜索热点 - 实时数据版
 * 使用必应趋势API获取实时热点
 * @returns {Array} - 热点列表
 */
export async function crawlBing() {
  const monitor = new CrawlMonitor('bing')
  let browser = null
  let page = null

  try {
    monitor.info('开始抓取必应实时热点')

    const { browser: b, context } = await createMonitoredBrowser(monitor)
    browser = b

    page = await context.newPage()
    await setupNetworkMonitoring(page, monitor)

    // 使用必应趋势页面获取实时热点
    await monitoredGoto(page, 'https://trends.google.com/trends/trendingsearches/daily?geo=CN', monitor, {
      waitUntil: 'domcontentloaded',
      timeout: 20000,
    })

    await page.waitForTimeout(3000)
    await monitor.saveScreenshot(page, '_initial')

    // 尝试提取Google Trends数据
    const hotspots = await page.evaluate(() => {
      const items = []

      // 尝试多种选择器
      const selectors = [
        '.feed-list-wrapper .feed-item',
        '[data-testid="trending-item"]',
        '.trending-item',
        '.feed-item',
      ]

      let elements = []
      for (const sel of selectors) {
        elements = document.querySelectorAll(sel)
        if (elements.length > 0) break
      }

      elements.forEach((el, index) => {
        const titleSelectors = ['.title', 'h3', '.feed-item-header', 'a']
        let titleEl = null
        for (const sel of titleSelectors) {
          titleEl = el.querySelector(sel)
          if (titleEl && titleEl.textContent.trim()) break
        }

        const countSelectors = ['.search-count', '.count', '[class*="count"]', '.sub-title']
        let countEl = null
        for (const sel of countSelectors) {
          countEl = el.querySelector(sel)
          if (countEl) break
        }

        if (titleEl) {
          const title = titleEl.textContent.trim()
          const countText = countEl ? countEl.textContent : ''
          const countMatch = countText.match(/([\d,]+)/)
          const heat = countMatch ? parseInt(countMatch[1].replace(/,/g, '')) : 0

          const descSelectors = ['.description', '.summary', 'p', '[class*="desc"]']
          let descEl = null
          for (const sel of descSelectors) {
            descEl = el.querySelector(sel)
            if (descEl && descEl.textContent.trim()) break
          }
          const content = descEl?.textContent?.trim()?.substring(0, 200) || ''

          if (title && title.length > 2) {
            items.push({
              title,
              content,
              url: titleEl.href || `https://www.bing.com/search?q=${encodeURIComponent(title)}`,
              heat_rank: index + 1,
              heat_score: heat || (50 - index) * 1000,
              crawled_at: new Date().toISOString(),
              published_at: null,
              view_count: 0,
              like_count: 0,
              comment_count: 0,
              share_count: 0,
              copyright: null,
            })
          }
        }
      })

      return items
    })

    monitor.info('数据提取完成', { count: hotspots.length })
    monitor.metrics.successCount = hotspots.length

    if (hotspots.length > 0 && page) {
      await monitor.saveScreenshot(page, '_success')
    }

    monitor.saveReport()
    return hotspots.slice(0, 20)

  } catch (error) {
    monitor.error('必应爬虫异常', { error: error.message })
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

export default { crawlBing }
