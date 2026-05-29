import { chromium } from 'playwright'
import { CrawlMonitor, createMonitoredBrowser, monitoredGoto, setupNetworkMonitoring } from '../utils/crawlMonitor.js'

/**
 * 爬取B站热门 - 实时数据版
 * 使用B站API获取实时热门数据
 * @returns {Array} - 热点列表
 */
export async function crawlBilibili() {
  const monitor = new CrawlMonitor('bilibili')
  let browser = null
  let page = null

  try {
    monitor.info('开始抓取B站实时热门')

    const { browser: b, context } = await createMonitoredBrowser(monitor)
    browser = b

    page = await context.newPage()
    await setupNetworkMonitoring(page, monitor)

    // 使用B站热门API
    const apiUrl = 'https://api.bilibili.com/x/web-interface/popular?ps=20&pn=1'

    // 先访问主站获取必要的cookie
    await monitoredGoto(page, 'https://www.bilibili.com', monitor, {
      waitUntil: 'domcontentloaded',
      timeout: 15000,
    })

    await page.waitForTimeout(2000)

    // 通过API获取实时热门数据
    const apiResponse = await page.evaluate(async (url) => {
      try {
        const res = await fetch(url, {
          headers: {
            'accept': 'application/json, text/plain, */*',
            'accept-language': 'zh-CN,zh;q=0.9',
            'referer': 'https://www.bilibili.com/',
          },
          credentials: 'include',
        })
        return await res.json()
      } catch (e) {
        return { error: e.message }
      }
    }, apiUrl)

    monitor.info('API响应状态', { 
      hasData: !!(apiResponse.data && apiResponse.data.list), 
      hasError: !!apiResponse.error,
      code: apiResponse.code 
    })

    let hotspots = []

    // 解析API数据
    if (apiResponse.data && apiResponse.data.list) {
      hotspots = apiResponse.data.list.map((item, index) => {
        const title = item.title || ''
        const owner = item.owner ? item.owner.name : ''
        const stat = item.stat || {}
        const desc = (item.desc || '').replace(/<[^>]+>/g, '').trim().substring(0, 120)

        return {
          title: title.trim(),
          content: desc || `UP主: ${owner}`,
          url: item.short_link || item.short_link_v2 || `https://www.bilibili.com/video/${item.bvid}`,
          heat_rank: index + 1,
          heat_score: stat.view || stat.coin || (50 - index) * 1000,
          crawled_at: new Date().toISOString(),
          published_at: item.pubdate ? new Date(item.pubdate * 1000).toISOString() : null,
          view_count: stat.view || 0,
          like_count: stat.like || 0,
          comment_count: stat.reply || 0,
          share_count: stat.share || 0,
          copyright: owner,
        }
      }).filter(item => item.title && item.title.length > 2)
    }

    // 如果API获取失败，回退到页面抓取
    if (hotspots.length === 0) {
      monitor.warn('API获取失败，回退到页面抓取')
      hotspots = await crawlBilibiliFallback(page, monitor)
    }

    monitor.info('数据提取完成', { count: hotspots.length })
    monitor.metrics.successCount = hotspots.length

    if (hotspots.length > 0 && page) {
      await monitor.saveScreenshot(page, '_success')
    }

    monitor.saveReport()
    return hotspots.slice(0, 20)

  } catch (error) {
    monitor.error('B站爬虫异常', { error: error.message })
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
 * B站热门备用抓取方式
 */
async function crawlBilibiliFallback(page, monitor) {
  try {
    monitor.info('使用备用方式抓取B站热门')

    await page.goto('https://www.bilibili.com/v/popular/all', {
      waitUntil: 'networkidle',
      timeout: 30000,
    })

    await page.waitForTimeout(3000)
    await monitor.saveScreenshot(page, '_fallback')

    // 尝试多个选择器
    const selectors = [
      '.card-list .video-card',
      '.video-list .video-card',
      '[data-testid="video-card"]',
      '.popular-list .video-card',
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

    // 滚动页面加载更多内容
    monitor.info('开始滚动页面加载内容')
    for (let i = 0; i < 3; i++) {
      await page.evaluate(() => window.scrollBy(0, 800))
      await page.waitForTimeout(1000)
    }

    // 提取数据
    const hotspots = await page.evaluate(() => {
      const items = []

      const selectors = [
        '.card-list .video-card',
        '.video-list .video-card',
        '.popular-list .video-card',
      ]

      let cards = []
      for (const sel of selectors) {
        cards = document.querySelectorAll(sel)
        if (cards.length > 0) break
      }

      cards.forEach((card, index) => {
        const titleSelectors = ['.video-name', '.title', 'h3', '.bili-video-card__info--tit']
        const upSelectors = ['.up-name', '.up-name__text', '.bili-video-card__info--author', '[class*="up"]']
        const playSelectors = ['.play-text', '.play-count', '.bili-video-card__stats--item', '[class*="play"]']
        const linkSelectors = ['a', '.video-name a', 'h3 a']

        let titleEl = null
        for (const sel of titleSelectors) {
          titleEl = card.querySelector(sel)
          if (titleEl && titleEl.textContent.trim()) break
        }

        let upEl = null
        for (const sel of upSelectors) {
          upEl = card.querySelector(sel)
          if (upEl) break
        }

        let playEl = null
        for (const sel of playSelectors) {
          playEl = card.querySelector(sel)
          if (playEl && /\d/.test(playEl.textContent)) break
        }

        let linkEl = null
        for (const sel of linkSelectors) {
          linkEl = card.querySelector(sel)
          if (linkEl) break
        }

        if (titleEl) {
          const title = titleEl.textContent.trim()
          const upName = upEl ? upEl.textContent.trim() : ''
          const content = upName ? `UP主: ${upName}` : ''
          const url = linkEl ? linkEl.href : ''
          const playText = playEl ? playEl.textContent : ''

          let heat = 0
          const numMatch = playText.match(/([\d.]+)/)
          if (numMatch) {
            const num = parseFloat(numMatch[1])
            if (playText.includes('万')) {
              heat = num * 10000
            } else if (playText.includes('亿')) {
              heat = num * 100000000
            } else {
              heat = num
            }
          }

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

export default { crawlBilibili }
