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
      if (card.content && card.content.length > 0) {
        const firstItem = card.content[0] || {}
        monitor.info('API返回字段', { fields: Object.keys(firstItem).join(',') })

        hotspots = card.content.map((item, index) => {
          const viewCount = Number(item.viewCount || item.view_count || item.clickCount || item.click_count
            || item.searchCount || item.search_count || item.readCount || item.read_count || 0)
          const discussCount = Number(item.commentCount || item.comment_count || item.discussCount || item.discuss_count || 0)

          return {
            title: (item.word || item.query || '').trim(),
            content: (item.desc || item.abstract || '').trim(),
            url: item.rawUrl || item.url || `https://www.baidu.com/s?wd=${encodeURIComponent(item.word || '')}`,
            heat_rank: index + 1,
            heat_score: item.hotScore || item.hot_score || (50 - index) * 1000,
            crawled_at: new Date().toISOString(),
            published_at: item.create_time ? new Date(item.create_time * 1000).toISOString() : null,
            view_count: viewCount,
            like_count: 0,
            comment_count: discussCount,
            share_count: 0,
            copyright: item.source || item.author || item.publisher || null,
          }
        }).filter(item => item.title && item.title.length > 2)
      }
    }

    // 第二步：从页面尝试获取搜索量/点击量
    if (hotspots.length > 0 && page) {
      try {
        monitor.info('尝试从百度热搜页面抓取额外数据')
        await page.waitForTimeout(2000)

        const pageData = await page.evaluate(() => {
          const result = {}
          const items = document.querySelectorAll('[class*="item"], [class*="card"], [class*="list"] li, [class*="row"]')

          items.forEach(item => {
            const titleEl = item.querySelector('[class*="title"], [class*="word"], a[href*="s?wd="], h3, span')
            if (!titleEl) return
            const title = titleEl.textContent.trim()
            if (!title || title.length < 2) return

            const countEls = item.querySelectorAll('[class*="count"], [class*="hot"], [class*="index"], [class*="score"]')
            let hotVal = 0
            countEls.forEach(el => {
              const t = el.textContent.trim()
              const m = t.match(/([\d.]+[万亿]?)/)
              if (m) {
                let n = parseFloat(m[1].replace(/[万亿]/g, ''))
                if (m[1].includes('万')) n *= 10000
                if (m[1].includes('亿')) n *= 100000000
                if (n > hotVal) hotVal = Math.round(n)
              }
            })

            if (title) result[title] = { view_count: hotVal }
          })
          return result
        })

        let merged = 0
        hotspots.forEach(h => {
          const exact = pageData[h.title]
          if (exact && exact.view_count > 0) { h.view_count = Math.max(h.view_count, exact.view_count); merged++ }
          if (!exact) {
            for (const [key, val] of Object.entries(pageData)) {
              if ((key.includes(h.title) || h.title.includes(key)) && val.view_count > 0) {
                h.view_count = Math.max(h.view_count, val.view_count)
                merged++
                break
              }
            }
          }
        })
        monitor.info('百度页面数据合并完成', { merged, total: hotspots.length })
      } catch (pageErr) {
        monitor.warn('百度页面抓取失败，使用API数据', { error: pageErr.message })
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
