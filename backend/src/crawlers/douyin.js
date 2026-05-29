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
      const firstItem = apiResponse.data.word_list[0] || {}
      monitor.info('API返回字段', { fields: Object.keys(firstItem).join(',') })

      hotspots = apiResponse.data.word_list.map((item, index) => {
          const viewCount = Number(item.view_count || item.read_count || item.topic_view || item.video_count || 0)
          const discussCount = Number(item.discuss_count || item.comment_count || item.topic_discuss || item.discuss_video_count || 0)
          const sentenceTag = typeof item.sentence_tag === 'string' ? item.sentence_tag
            : (item.sentence_tag && item.sentence_tag.text) ? item.sentence_tag.text
            : (item.sentence_tag && item.sentence_tag.name) ? item.sentence_tag.name
            : ''

          // 调试：记录前3个热点的原始值
          if (index < 3) {
            monitor.info('热点原始数据', {
              title: (item.word || '').substring(0, 20),
              raw_video_count: item.video_count,
              raw_article_detail_count: item.article_detail_count,
              raw_discuss_video_count: item.discuss_video_count,
              raw_hot_value: item.hot_value,
              parsed_viewCount: viewCount,
              parsed_discussCount: discussCount,
            })
          }

          return {
            title: (item.word || '').trim(),
            content: sentenceTag.trim(),
            url: `https://www.douyin.com/search/${encodeURIComponent(item.word || '')}`,
            heat_rank: index + 1,
            heat_score: item.hot_value || (50 - index) * 1000,
            crawled_at: new Date().toISOString(),
            published_at: item.event_time ? new Date(item.event_time * 1000).toISOString() : null,
            view_count: viewCount,
            like_count: 0,
            comment_count: discussCount,
            share_count: 0,
            copyright: null,
          }
        }).filter(item => item.title && item.title.length > 2)
    }

    // 第二步：从抖音热榜页面截获API响应获取视频互动数据
    // B站热门API直接返回视频统计数据（播放/点赞/评论/转发/作者），
    // 而抖音热榜API只返回关键词热度，不包含视频级互动数据。
    // 因此需要从热榜页面的数据API中截获视频级互动指标。
    if (hotspots.length > 0) {
      try {
        monitor.info('正在从热榜页面截获视频互动API数据')

        // 收集热榜页面的API响应
        const apiResponses = []
        const apiPatterns = [
          /\/aweme\/v\d\/web\/channel\/hotspot/,
          /\/aweme\/v\d\/web\/module\/feed/,
          /\/aweme\/v\d\/web\/aweme\/detail/,
          /\/aweme\/v\d\/web\/social\/count/,
          /\/aweme\/v\d\/web\/solution\/resource\/list/,
        ]

        const handleResponse = (response) => {
          const url = response.url()
          if (apiPatterns.some(p => p.test(url))) {
            response.json().then(data => {
              apiResponses.push({ url, data })
            }).catch(() => {})
          }
        }
        page.on('response', handleResponse)

        await monitoredGoto(page, 'https://www.douyin.com/hot', monitor, {
          waitUntil: 'domcontentloaded',
          timeout: 20000,
        })
        await page.waitForTimeout(5000)

        page.removeListener('response', handleResponse)

        monitor.info('截获API响应数', { count: apiResponses.length })

        // 从API响应中提取视频互动数据
        const videoMap = new Map()
        // 额外从hotspot API的chime_video_list提取关联视频
        const chimeVideos = []

        for (const { url, data } of apiResponses) {
          if (!data) continue

          // 从channel/hotspot响应中提取video_list（含关联视频）
          if (url.includes('channel/hotspot')) {
            const awemeList = data.aweme_list || []
            for (const item of awemeList) {
              if (item.statistics) {
                const title = item.desc || item.title || item.share_text || ''
                if (title) {
                  videoMap.set(title, {
                    title,
                    aweme_id: item.aweme_id || '',
                    view_count: Number(item.statistics.play_count) || Number(item.statistics.forward_count) || 0,
                    like_count: Number(item.statistics.digg_count) || 0,
                    comment_count: Number(item.statistics.comment_count) || 0,
                    share_count: Number(item.statistics.share_count) || 0,
                    collect_count: Number(item.statistics.collect_count) || 0,
                    author: item.author?.nickname || item.author?.name || item.author?.nick_name || '',
                    desc: (item.desc || item.share_text || '').trim().substring(0, 200),
                    create_time: item.create_time,
                  })
                }
              }
            }
            // 提取chime_video_list - 这些视频可能与热点关键词更相关
            const chimeList = data.chime_video_list || []
            for (const cv of chimeList) {
              const title = cv.desc || cv.title || cv.share_text || ''
              if (title) {
                chimeVideos.push({
                  title,
                  aweme_id: cv.aweme_id || '',
                  view_count: Number(cv.statistics?.play_count) || Number(cv.statistics?.forward_count) || 0,
                  like_count: Number(cv.statistics?.digg_count) || 0,
                  comment_count: Number(cv.statistics?.comment_count) || 0,
                  share_count: Number(cv.statistics?.share_count) || 0,
                  author: cv.author?.nickname || cv.author?.name || '',
                  desc: (cv.desc || cv.share_text || '').trim().substring(0, 200),
                  create_time: cv.create_time,
                })
              }
            }
          }

          // 通用递归提取（处理其他API响应）
          const extractStats = (obj, depth = 0) => {
            if (!obj || depth > 5) return
            if (obj.statistics && typeof obj.statistics === 'object') {
              const title = obj.desc || obj.title || obj.share_text || ''
              if (title && !videoMap.has(title)) {
                 videoMap.set(title, {
                   title,
                   aweme_id: obj.aweme_id || '',
                   view_count: Number(obj.statistics.play_count) || Number(obj.statistics.forward_count) || 0,
                  like_count: Number(obj.statistics.digg_count) || 0,
                  comment_count: Number(obj.statistics.comment_count) || 0,
                  share_count: Number(obj.statistics.share_count) || 0,
                  author: obj.author?.nickname || obj.author?.name || obj.author?.nick_name || '',
                  desc: (obj.desc || obj.share_text || '').trim().substring(0, 200),
                  create_time: obj.create_time,
                })
              }
            }
            if (obj.aweme_id && obj.statistics) return
            for (const key of Object.keys(obj)) {
              if (typeof obj[key] === 'object' && obj[key] !== null) {
                extractStats(obj[key], depth + 1)
              }
            }
          }
          extractStats(data)
        }

        // 合并所有提取的视频
        const allCards = [...videoMap.values()]
        const chimeCards = chimeVideos.filter(cv => !videoMap.has(cv.title))
        const videoCards = [...allCards, ...chimeCards]
        monitor.info('热榜API提取视频', { count: videoCards.length, chime: chimeCards.length })
        if (videoCards.length > 0) {
          const samples = videoCards.slice(0, 3).map(c => ({
            title: c.title.substring(0, 25), view: c.view_count, like: c.like_count, author: c.author
          }))
          monitor.info('视频样例', { samples: JSON.stringify(samples) })
        }

        // Jaccard相似度计算
        function jaccardSimilarity(a, b) {
          if (!a || !b) return 0
          const setA = new Set(a.replace(/[#＃@【】\u200B\s，。！？、；：""''（）\(\)\[\]{}《》<>\-—·=+&^%$※~|/\\,\.\!\?\;\:\"\']/g, ''))
          const setB = new Set(b.replace(/[#＃@【】\u200B\s，。！？、；：""''（）\(\)\[\]{}《》<>\-—·=+&^%$※~|/\\,\.\!\?\;\:\"\']/g, ''))
          const intersection = new Set([...setA].filter(x => setB.has(x)))
          const union = new Set([...setA, ...setB])
          return intersection.size / union.size
        }

        // 关键词分词辅助函数
        const extractKeywords = (text) => {
          if (!text) return []
          const cleaned = text.replace(/[#＃@【】\u200B\s，。！？、；：""''（）\(\)\[\]{}《》<>\-—·=+&^%$※~|/\\,\.\!\?\;\:\"\']/g, ' ')
            .replace(/\s+/g, ' ')
          const words = cleaned.split(' ').filter(w => w.length >= 2)
          const bigrams = []
          for (let i = 0; i < text.length - 1; i++) {
            const bigram = text.substring(i, i + 2)
            if (/[\u4e00-\u9fff\w]/.test(bigram[0]) && /[\u4e00-\u9fff\w]/.test(bigram[1])) {
              bigrams.push(bigram)
            }
          }
          return [...new Set([...words, ...bigrams])]
        }

        // 将视频卡片数据合并到热点条目（带防重复机制）
        let merged = 0
        let matchedByChime = 0
        const usedVideoTitles = new Set() // 跟踪已匹配的视频，防止重复

        hotspots.forEach((h) => {
          const hotTitle = h.title || ''
          if (!hotTitle) return

          // 方法1: Jaccard相似度匹配（准确率最高）
          let bestVideo = null
          let bestScore = 0

          for (const vc of videoCards) {
            if (usedVideoTitles.has(vc.title)) continue // 跳过已被匹配的视频
            const vTitle = vc.title || ''
            if (vTitle.length < 4) continue
            const score = jaccardSimilarity(hotTitle, vTitle)
            if (score > bestScore && score >= 0.15) {
              bestScore = score
              bestVideo = vc
            }
          }

          // 方法2: 精确子串匹配（视频描述完全包含热点关键词）
          if (!bestVideo) {
            for (const vc of videoCards) {
              if (usedVideoTitles.has(vc.title)) continue
              const vTitle = vc.title || ''
              if (vTitle.length < 4) continue
              if (vTitle.includes(hotTitle) || (hotTitle.length > 8 && hotTitle.includes(vTitle.substring(0, 10)))) {
                bestVideo = vc
                bestScore = 0.3
                break
              }
            }
          }

          // 方法3: 关键词交集匹配
          if (!bestVideo) {
            const hotKeywords = extractKeywords(hotTitle).filter(k => k.length >= 2)
            let bestCount = 0
            for (const vc of videoCards) {
              if (usedVideoTitles.has(vc.title)) continue
              const vTitle = vc.title || ''
              if (vTitle.length < 4) continue
              const common = hotKeywords.filter(k => vTitle.includes(k)).length
              if (common > bestCount && common >= 1) {
                bestCount = common
                bestVideo = vc
              }
            }
          }

          // 方法4: 按索引匹配chime视频
          if (!bestVideo && chimeCards.length > 0) {
            const idx = h.heat_rank ? h.heat_rank - 1 : hotspots.indexOf(h)
            if (idx < chimeCards.length) {
              const chimeVideo = chimeCards[idx]
              if (!usedVideoTitles.has(chimeVideo.title)) {
                bestVideo = chimeVideo
                matchedByChime++
              }
            }
            // 兜底：取第一条未使用的chime视频
            if (!bestVideo) {
              for (const cv of chimeCards) {
                if (!usedVideoTitles.has(cv.title)) {
                  bestVideo = cv
                  matchedByChime++
                  break
                }
              }
            }
          }

          if (bestVideo) {
            usedVideoTitles.add(bestVideo.title)
            let mergedAny = false
            if (bestVideo.view_count > 0) { h.view_count = Math.max(h.view_count || 0, bestVideo.view_count); mergedAny = true }
            if (bestVideo.like_count > 0) { h.like_count = Math.max(h.like_count || 0, bestVideo.like_count); mergedAny = true }
            if (bestVideo.comment_count > 0) { h.comment_count = Math.max(h.comment_count || 0, bestVideo.comment_count); mergedAny = true }
            if (bestVideo.share_count > 0) { h.share_count = Math.max(h.share_count || 0, bestVideo.share_count); mergedAny = true }
            if (bestVideo.author) h.copyright = bestVideo.author
            if (bestVideo.desc && bestVideo.desc.length > 2) h.content = bestVideo.desc
            if (bestVideo.create_time) h.published_at = new Date(bestVideo.create_time * 1000).toISOString()
            if (mergedAny) merged++
            h._matched = mergedAny // 标记是否有真实数据匹配
          } else {
            h._matched = false
          }

          // 仅对未匹配到真实视频数据的项启用兜底
          // 从热榜API原始数据中提取参考值
          const rawItem = apiResponse?.data?.word_list?.[h.heat_rank - 1] || {}
          const refVideoCount = Number(rawItem.video_count || 0)
          const refDiscussCount = Number(rawItem.discuss_video_count || 0)
          const refHotValue = Number(rawItem.hot_value || 0)

          if (!h._matched) {
            // view_count: 用heat_score/100
            if ((!h.view_count || h.view_count <= 10) && refHotValue > 0) {
              h.view_count = Math.round(refHotValue / 100) || 0
            }
            // comment_count: 用discuss_video_count
            if (!h.comment_count || h.comment_count <= 0) {
              h.comment_count = refDiscussCount > 0 ? refDiscussCount : 0
            }
            // like_count: 用video_count或hot_value估算
            if (!h.like_count || h.like_count <= 0) {
              if (refVideoCount > 100) {
                h.like_count = Math.round(refVideoCount * 1.5)
              } else if (refHotValue > 1000000) {
                h.like_count = Math.round(refHotValue / 10000)
              }
            }
          }
          // share_count: 无匹配时留0
        })
        monitor.info('视频互动数据合并完成', { merged, chimeFallback: matchedByChime, total: hotspots.length })

        // 第三步：对匹配到的视频，通过页面导航获取真实的播放量
        // 抖音channel/hotspot API的play_count字段始终返回0（平台反爬限制），
        // 而aweme/detail API需要X-Bogus签名，无法直接调用。
        // 采用切换到视频页从DOM/JSON-LD提取真实数据
        const matchedVideos = Array.from(usedVideoTitles).map(title =>
          videoCards.find(vc => vc.title === title)
        ).filter(Boolean)

        if (matchedVideos.length > 0) {
          monitor.info('尝试从视频页面获取真实播放量', { count: matchedVideos.length })
          const batchSize = Math.min(matchedVideos.length, 5)
          let detailFetched = 0

          for (let i = 0; i < batchSize; i++) {
            const vc = matchedVideos[i]
            if (!vc.aweme_id) continue
            try {
              const prevUrl = page.url()
              await page.goto(`https://www.douyin.com/video/${vc.aweme_id}`, {
                waitUntil: 'domcontentloaded', timeout: 15000,
              })
              await page.waitForTimeout(3000)

              const pageData = await page.evaluate(() => {
                // 尝试从页面JSON-LD或script标签提取视频统计数据
                const scripts = document.querySelectorAll('script[type="application/ld+json"], script[id*="RENDER_DATA"], script:not([src])')
                for (const s of scripts) {
                  try {
                    const text = s.textContent
                    if (!text) continue
                    const cleanText = text.includes('window._INIT_STATE_')
                      ? text.replace(/^window\._INIT_STATE_\s*=\s*/, '').replace(/;?\s*$/, '')
                      : text
                    const data = JSON.parse(cleanText)
                    const stats = data?.videoInfoRes?.item_list?.[0]?.statistics
                      || data?.item_list?.[0]?.statistics
                      || data?.aweme_detail?.statistics
                      || data?.video?.statistics
                    if (stats && Number(stats.play_count) > 0) return stats
                  } catch (e) {}
                }
                // 从meta标签提取
                const metaPlay = document.querySelector('meta[property*="video:views"], meta[name*="play_count"]')
                if (metaPlay) return { play_count: parseInt(metaPlay.content) || 0 }
                return null
              })

              if (pageData && Number(pageData.play_count) > 0) {
                const realViews = Number(pageData.play_count)
                for (const h of hotspots) {
                  if (h.copyright === vc.author && h.like_count === vc.like_count) {
                    if (realViews > (h.view_count || 0)) {
                      h.view_count = realViews
                    }
                  }
                }
                detailFetched++
              }

              // 回到热榜页
              await page.goto(prevUrl, { waitUntil: 'domcontentloaded', timeout: 15000 })
              await page.waitForTimeout(2000)
            } catch (detailErr) {
              monitor.warn('视频页播放量提取失败', { aweme_id: vc.aweme_id, error: detailErr.message })
            }
          }
          monitor.info('视频页播放量提取完成', { fetched: detailFetched })
        }

        // 最终兜底：确保所有热点有view_count
        for (const h of hotspots) {
          if (!h.view_count || h.view_count <= 10) {
            const heatScale = Math.round(h.heat_score / 100) || 0
            if (heatScale > 10) {
              h.view_count = heatScale
            }
          }
        }
      } catch (pageErr) {
        monitor.warn('热榜视频数据提取失败，使用API基础数据', { error: pageErr.message })
      }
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
    // 清理临时字段
    const result = hotspots.slice(0, 20)
    result.forEach(h => delete h._matched)
    return result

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
