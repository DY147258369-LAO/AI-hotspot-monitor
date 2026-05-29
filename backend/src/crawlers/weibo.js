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
        .filter(item => item.ad_type === undefined || item.ad_type === null)
        .map((item, index) => ({
          title: (item.word || item.note || '').trim(),
          content: (item.note || '').trim(),
          url: `https://s.weibo.com/weibo?q=${encodeURIComponent(item.word_scheme || item.word || '')}`,
          heat_rank: index + 1,
          heat_score: item.raw_hot || item.num || (50 - index) * 1000,
          crawled_at: new Date().toISOString(),
          published_at: item.onboard_time ? new Date(item.onboard_time * 1000).toISOString() : null,
          view_count: 0,
          like_count: 0,
          comment_count: 0,
          share_count: 0,
          copyright: null,
        }))
        .filter(item => item.title && item.title.length > 2)
    }

    // 第二步：从热搜页面抓取阅读量和讨论量（API不返回这些字段）
    if (hotspots.length > 0) {
      try {
        monitor.info('正在从热搜页面抓取互动数据')
        await monitoredGoto(page, 'https://s.weibo.com/top/summary', monitor, {
          waitUntil: 'domcontentloaded',
          timeout: 15000,
        })
        await page.waitForSelector('table tbody tr', { timeout: 5000 }).catch(() => {})

        const pageData = await page.evaluate(() => {
          const result = {}
          let sampleTexts = []
          const rows = document.querySelectorAll('#pl_top_realtimehot tbody tr, table tbody tr')

          rows.forEach((row, rowIdx) => {
            const titleEl = row.querySelector('td.td-02 a, td a')
            if (!titleEl) return
            const title = titleEl.textContent.trim()
            if (!title || title.length < 2) return

            if (rowIdx < 3) sampleTexts.push(row.textContent.trim().substring(0, 200))

            const allSpans = row.querySelectorAll('span')
            let readCount = 0
            let discussCount = 0

            allSpans.forEach(span => {
              const text = span.textContent.trim()
              const readMatch = text.match(/阅读\s*([\d.]+[万亿]?)/)
              if (readMatch) {
                let num = parseFloat(readMatch[1].replace(/[万亿]/g, ''))
                if (readMatch[1].includes('万')) num *= 10000
                if (readMatch[1].includes('亿')) num *= 100000000
                readCount = Math.round(num)
              }
            })

            const allTDs = row.querySelectorAll('td')
            allTDs.forEach(td => {
              const text = td.textContent.trim()
              const discussMatch = text.match(/讨论\s*([\d.]+[万亿]?)/)
              if (discussMatch) {
                let num = parseFloat(discussMatch[1].replace(/[万亿]/g, ''))
                if (discussMatch[1].includes('万')) num *= 10000
                if (discussMatch[1].includes('亿')) num *= 100000000
                discussCount = Math.round(num)
              }
            })

            if (readCount > 0 || discussCount > 0) {
              result[title] = { view_count: readCount, comment_count: discussCount }
            }
          })
          result.__samples = sampleTexts
          return result
        })

        if (pageData.__samples) {
          monitor.info('页面行文本样例', { samples: pageData.__samples })
          delete pageData.__samples
        }

        const mergedCount = hotspots.reduce((c, h) => {
          const exact = pageData[h.title]
          if (exact) { h.view_count = exact.view_count; h.comment_count = exact.comment_count; return c + 1 }
          for (const [key, val] of Object.entries(pageData)) {
            if (key.includes(h.title) || h.title.includes(key)) {
              h.view_count = val.view_count
              h.comment_count = val.comment_count
              return c + 1
            }
          }
          return c
        }, 0)

        monitor.info('互动数据合并完成', { merged: mergedCount, total: hotspots.length })
      } catch (pageErr) {
        monitor.warn('页面互动数据抓取失败，保持默认值', { error: pageErr.message })
      }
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
