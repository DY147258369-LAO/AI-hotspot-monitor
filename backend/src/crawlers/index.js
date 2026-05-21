import { getDb } from '../models/db.js'
import { crawlWeibo } from './weibo.js'
import { crawlBaidu } from './baidu.js'
import { crawlBilibili } from './bilibili.js'
import { crawlBing } from './bing.js'
import { crawlDouyin } from './douyin.js'
import { checkAndAlert } from '../utils/alertService.js'
import { cleanLogs, verifyLogCleanup } from '../utils/logCleaner.js'
import { validateFreshness, generateFreshnessReport } from '../utils/freshnessValidator.js'

/**
 * 计算热点准确度分数
 * 基于多维度指标评估热点质量
 */
function calculateAccuracyScore(item) {
  let score = 0
  const now = new Date()
  const itemDate = new Date(item.crawled_at || item.created_at || now)

  // 1. 时间新鲜度（0-40分）
  const hoursDiff = (now - itemDate) / (1000 * 60 * 60)
  if (hoursDiff <= 1) score += 40
  else if (hoursDiff <= 6) score += 35
  else if (hoursDiff <= 12) score += 30
  else if (hoursDiff <= 24) score += 25
  else if (hoursDiff <= 72) score += 20
  else if (hoursDiff <= 168) score += 15
  else if (hoursDiff <= 720) score += 10
  else score += 5

  // 2. 内容完整度（0-25分）
  const titleLength = (item.title || '').length
  const contentLength = (item.content || '').length
  if (titleLength >= 10 && contentLength >= 20) score += 25
  else if (titleLength >= 8 && contentLength >= 10) score += 20
  else if (titleLength >= 5) score += 15
  else score += 10

  // 3. 热度指标（0-20分）
  const heatScore = item.heat_score || 0
  const heatRank = item.heat_rank || 999
  if (heatScore >= 1000000) score += 20
  else if (heatScore >= 500000) score += 18
  else if (heatScore >= 100000) score += 15
  else if (heatScore >= 50000) score += 12
  else if (heatScore >= 10000) score += 10
  else if (heatScore >= 1000) score += 8
  else score += 5

  // 排名奖励
  if (heatRank <= 3) score += 5
  else if (heatRank <= 10) score += 3
  else if (heatRank <= 20) score += 1

  // 4. URL有效性（0-10分）
  if (item.url && item.url.startsWith('http')) score += 10
  else if (item.url) score += 5

  return score
}

/**
 * 过滤低质量热点
 * 基于准确度分数过滤
 */
function filterByAccuracy(data, platform) {
  const MIN_ACCURACY_SCORE = 60 // 最低准确度分数
  console.log(`[filterByAccuracy] ${platform} 开始准确度过滤，数据量=${data.length}, 最低分数=${MIN_ACCURACY_SCORE}`)

  const validData = []
  const lowQualityData = []

  for (const item of data) {
    const score = calculateAccuracyScore(item)
    item.accuracy_score = score

    if (score >= MIN_ACCURACY_SCORE) {
      validData.push(item)
    } else {
      lowQualityData.push({ ...item, accuracyScore: score })
    }
  }

  if (lowQualityData.length > 0) {
    console.warn(`[准确度过滤] ${platform}: 过滤 ${lowQualityData.length} 条低质量数据（分数<${MIN_ACCURACY_SCORE}）`)
  }

  const avgScore = data.length > 0 ? (data.reduce((sum, item) => sum + (item.accuracy_score || 0), 0) / data.length).toFixed(1) : 0
  console.log(`[filterByAccuracy] ${platform} 过滤完成: 保留=${validData.length}, 过滤=${lowQualityData.length}, 平均分数=${avgScore}`)

  return {
    valid: validData,
    lowQuality: lowQualityData,
    avgScore,
  }
}

/**
 * 自动生成热点总结（45-55字）
 * 基于标题和内容生成简洁的总结
 */
function generateSummary(title, content) {
  // 优先使用内容，如果没有内容则使用标题
  const text = content || title || ''

  if (!text || text.length === 0) {
    return '该热点暂无详细内容。'
  }

  // 清理文本：移除多余空格和特殊字符
  const cleanText = text.replace(/\s+/g, ' ').trim()

  // 提取核心内容（取前100字作为素材）
  const sourceText = cleanText.slice(0, 100)

  // 生成总结策略：
  // 1. 如果原文较短，直接使用
  // 2. 如果原文较长，提取关键信息

  let summary = ''

  if (sourceText.length <= 55) {
    // 原文较短，直接使用并补充
    summary = sourceText
    if (summary.length < 45) {
      summary += '，引发网友广泛关注和讨论。'
    }
  } else {
    // 原文较长，智能提取
    // 尝试在45-55字范围内找到合适的断句点
    const targetLength = 50
    const minLength = 45
    const maxLength = 55

    // 优先尝试在目标长度附近找句号、逗号或空格
    let cutIndex = targetLength

    // 向前查找合适的断句点
    for (let i = targetLength; i >= minLength; i--) {
      if (/[。，！？；]/.test(sourceText[i])) {
        cutIndex = i + 1
        break
      }
    }

    // 如果没找到，向后查找
    if (cutIndex === targetLength) {
      for (let i = targetLength; i <= maxLength && i < sourceText.length; i++) {
        if (/[。，！？；]/.test(sourceText[i])) {
          cutIndex = i + 1
          break
        }
      }
    }

    // 截取总结
    summary = sourceText.slice(0, cutIndex).trim()

    // 确保总结完整（如果不是以标点结尾，添加句号）
    if (!/[。！？]/.test(summary[summary.length - 1])) {
      summary += '。'
    }
  }

  // 最终长度校验
  if (summary.length < 45) {
    summary += '该话题持续发酵中。'
  } else if (summary.length > 55) {
    summary = summary.slice(0, 54) + '...'
  }

  return summary
}

const crawlers = {
  weibo: crawlWeibo,
  baidu: crawlBaidu,
  bilibili: crawlBilibili,
  bing: crawlBing,
  douyin: crawlDouyin,
}

/**
 * 验证数据实时性
 * 确保抓取到的数据不是过时的（超过3个月）
 */
function validateDataFreshness(data, platform) {
  const now = new Date()
  const threeMonthsAgo = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000) // 3个月前
  console.log(`[validateDataFreshness] ${platform} 开始校验，当前时间=${now.toISOString()}, 3个月前=${threeMonthsAgo.toISOString()}, 总数据=${data.length}`)

  const validData = []
  const staleData = []

  for (const item of data) {
    // 检查数据是否包含时间信息
    let itemDate = null

    if (item.crawled_at) {
      itemDate = new Date(item.crawled_at)
    } else if (item.created_at) {
      itemDate = new Date(item.created_at)
    }

    // 如果没有时间信息，假设数据是新的（因为刚抓取）
    if (!itemDate || isNaN(itemDate.getTime())) {
      validData.push(item)
      continue
    }

    // 检查数据是否超过3个月
    if (itemDate >= threeMonthsAgo) {
      validData.push(item)
    } else {
      staleData.push({ ...item, daysStale: Math.round((now - itemDate) / (1000 * 60 * 60 * 24)) })
    }
  }

  if (staleData.length > 0) {
    console.warn(`[数据校验] ${platform}: 发现 ${staleData.length} 条过时数据（超过3个月）`)
  }

  console.log(`[validateDataFreshness] ${platform} 校验完成: 有效=${validData.length}, 过时=${staleData.length}, 新鲜度=${data.length > 0 ? (validData.length / data.length * 100).toFixed(1) + '%' : 'N/A'}`)

  return {
    valid: validData,
    stale: staleData,
    freshness: data.length > 0 ? (validData.length / data.length * 100).toFixed(1) + '%' : 'N/A',
  }
}

/**
 * 记录抓取时间戳到数据库
 */
async function recordCrawlTimestamp(db, platform, result) {
  try {
    await db.execute(
      `INSERT INTO crawl_logs (platform, status, count, duration, crawled_at, error_message)
       VALUES (?, ?, ?, ?, datetime('now'), ?)`,
      [
        platform,
        result.success ? 'success' : 'failed',
        result.count,
        result.duration,
        result.error || null,
      ]
    )
  } catch (err) {
    console.error(`[时间戳记录] ${platform} 记录失败:`, err.message)
  }
}

/**
 * 运行所有爬虫 - 增强实时版
 */
export async function runAllCrawlers() {
  console.log('\n========================================')
  console.log('开始执行实时热点抓取任务')
  console.log(`当前时间: ${new Date().toLocaleString()}`)
  console.log('========================================\n')

  const db = getDb()
  const results = []
  const startTime = Date.now()

  // 第一步：清理历史日志
  console.log('[前置步骤] 清理历史日志文件...')
  const cleanupResult = cleanLogs()
  if (cleanupResult.success) {
    console.log(`✓ 日志清理完成: 删除 ${cleanupResult.totalDeleted} 个文件`)
  } else {
    console.warn('⚠ 日志清理部分失败:', cleanupResult.errors)
  }

  // 验证清理结果
  const verification = verifyLogCleanup()
  console.log('✓ 日志清理验证完成\n')

  // 第二步：执行爬虫任务
  for (const [name, crawler] of Object.entries(crawlers)) {
    const platformStartTime = Date.now()
    let crawlResult = {
      platform: name,
      count: 0,
      success: false,
      error: null,
      duration: 0,
      timestamp: new Date().toISOString(),
    }

    try {
      console.log(`\n========== 开始抓取 ${name} ==========`)
      console.log(`[${name}] 抓取时间: ${new Date().toLocaleString()}`)

      const data = await crawler()
      const duration = Date.now() - platformStartTime

      // 数据有效性校验（3个月过滤）
      console.log(`[${name}] 开始数据有效性校验，原始数据量: ${data.length} 条`)
      const validation = validateDataFreshness(data, name)
      console.log(`[${name}] 数据新鲜度: ${validation.freshness} (有效${validation.valid.length}条/总计${data.length}条，过滤${validation.stale.length}条)`)
      if (validation.stale.length > 0) {
        console.log(`[${name}] 过时数据详情:`, validation.stale.slice(0, 3).map(s => ({ title: s.title?.substring(0, 20), daysStale: s.daysStale })))
      }

      // 准确度过滤
      console.log(`[${name}] 开始准确度过滤...`)
      const accuracyFilter = filterByAccuracy(validation.valid, name)
      console.log(`[${name}] 准确度过滤结果: 平均分数 ${accuracyFilter.avgScore}, 保留 ${accuracyFilter.valid.length}/${validation.valid.length} 条，过滤低质量 ${accuracyFilter.lowQuality.length} 条`)
      if (accuracyFilter.lowQuality.length > 0) {
        console.log(`[${name}] 低质量数据详情:`, accuracyFilter.lowQuality.slice(0, 3).map(s => ({ title: s.title?.substring(0, 20), accuracyScore: s.accuracyScore })))
      }

      // 实时性校验（5分钟偏差检测）
      const freshnessCheck = validateFreshness(data, name, 5)
      console.log(`[${name}] 实时性校验: 平均偏差 ${freshnessCheck.avgDeviation}分钟, 最大偏差 ${freshnessCheck.maxDeviation}分钟`)

      // 对有效数据按发布时间降序排序（最新的优先）
      console.log(`[${name}] 开始按发布时间降序排序...`)
      const sortedData = accuracyFilter.valid.sort((a, b) => {
        const dateA = new Date(a.crawled_at || a.created_at || 0)
        const dateB = new Date(b.crawled_at || b.created_at || 0)
        return dateB - dateA // 降序排列
      })
      if (sortedData.length > 0) {
        console.log(`[${name}] 排序后前3条数据时间:`, sortedData.slice(0, 3).map(s => s.crawled_at || s.created_at))
      }

      // 只保存有效数据
      const validData = sortedData

      crawlResult.count = validData.length
      crawlResult.success = validData.length > 0
      crawlResult.duration = duration

      // 保存原始数据（带实时时间戳和自动生成的总结）
      if (validData.length > 0) {
        console.log(`[${name}] 开始保存数据到数据库，共 ${validData.length} 条`)
        let savedCount = 0
        for (const item of validData) {
          // 自动生成45-55字的热点总结
          const summary = generateSummary(item.title, item.content)

          try {
            const result = await db.execute(
              `INSERT INTO hotspots (title, content, url, source, heat_rank, heat_score, summary, crawled_at, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
               ON CONFLICT(title, source) DO UPDATE SET
                 content = excluded.content,
                 heat_rank = excluded.heat_rank,
                 heat_score = excluded.heat_score,
                 summary = excluded.summary,
                 crawled_at = datetime('now'),
                 created_at = datetime('now')`,
              [
                item.title,
                item.content || '',
                item.url,
                name,
                item.heat_rank || 0,
                item.heat_score || 0,
                summary,
              ]
            )
            savedCount++
            if (savedCount <= 3) {
              console.log(`[${name}] 保存第${savedCount}条: title=${item.title?.substring(0, 30)}, heat_rank=${item.heat_rank}, heat_score=${item.heat_score}`)
            }
          } catch (dbError) {
            console.error(`[${name}] 单条数据保存失败:`, dbError.message, 'title=', item.title?.substring(0, 30))
          }
        }
        console.log(`✓ ${name}: 成功保存 ${savedCount}/${validData.length} 条实时数据 (${duration}ms)`)
      } else {
        console.warn(`⚠ ${name}: 未获取到有效数据 (${duration}ms)`)
      }

      results.push(crawlResult)

      // 记录抓取时间戳
      await recordCrawlTimestamp(db, name, crawlResult)

      // 检查是否需要告警
      await checkAndAlert(name, crawlResult)

      // 平台间延迟，避免请求过快
      if (name !== Object.keys(crawlers).pop()) {
        await new Promise((resolve) => setTimeout(resolve, 2000))
      }
    } catch (error) {
      const duration = Date.now() - platformStartTime
      crawlResult.error = error.message
      crawlResult.duration = duration
      results.push(crawlResult)

      console.error(`✗ ${name}: 抓取失败 (${duration}ms)`)
      console.error(`  错误: ${error.message}`)

      // 记录失败时间戳
      await recordCrawlTimestamp(db, name, crawlResult)

      // 错误告警
      await checkAndAlert(name, crawlResult)
    }
  }

  const totalDuration = Date.now() - startTime
  console.log(`\n========================================`)
  console.log('爬虫任务完成')
  console.log(`总耗时: ${totalDuration}ms`)
  console.log(`完成时间: ${new Date().toLocaleString()}`)
  console.log(
    '结果汇总:',
    results.map((r) => `${r.platform}(${r.success ? r.count : '失败'})`).join(', ')
  )

  // 生成实时性测试报告
  const freshnessReport = generateFreshnessReport(results, 5)
  console.log('\n========== 实时性测试报告 ==========')
  console.log(`测试时间: ${freshnessReport.testTime}`)
  console.log(`时间阈值: ${freshnessReport.thresholdMinutes}分钟`)
  console.log(`整体状态: ${freshnessReport.overallStatus === 'pass' ? '通过' : '未通过'}`)
  console.log(`通过平台: ${freshnessReport.summary.passedPlatforms}/${freshnessReport.summary.totalPlatforms}`)
  console.log(`平均偏差: ${freshnessReport.summary.avgDeviation}分钟`)
  console.log(`总数据量: ${freshnessReport.summary.totalDataItems}条`)
  console.log('====================================\n')

  return {
    results,
    totalDuration,
    timestamp: new Date().toISOString(),
    cleanupResult,
    verification,
    freshnessReport,
  }
}

export default { runAllCrawlers }
