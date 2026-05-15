/**
 * 数据实时性验证工具
 * 确保抓取到的热点数据时间戳与当前时间偏差不超过指定阈值
 */

const DEFAULT_TIME_THRESHOLD = 5 // 默认5分钟阈值

/**
 * 验证数据实时性
 * @param {Array} data - 热点数据数组
 * @param {string} platform - 平台名称
 * @param {number} thresholdMinutes - 时间偏差阈值（分钟）
 * @returns {Object} 验证结果
 */
export function validateFreshness(data, platform, thresholdMinutes = DEFAULT_TIME_THRESHOLD) {
  const now = new Date()
  const threshold = thresholdMinutes * 60 * 1000 // 转换为毫秒
  
  const result = {
    platform,
    thresholdMinutes,
    totalItems: data.length,
    validItems: 0,
    staleItems: 0,
    avgDeviation: 0,
    maxDeviation: 0,
    isFresh: false,
    details: [],
  }

  if (data.length === 0) {
    result.isFresh = false
    result.details.push({
      status: 'warning',
      message: '数据为空，无法验证实时性',
    })
    return result
  }

  let totalDeviation = 0
  let maxDev = 0

  for (const item of data) {
    const itemTime = item.crawled_at ? new Date(item.crawled_at) : now
    const deviation = Math.abs(now - itemTime)
    const deviationMinutes = Math.round(deviation / 1000 / 60 * 10) / 10

    totalDeviation += deviation
    maxDev = Math.max(maxDev, deviation)

    const isValid = deviation <= threshold

    if (isValid) {
      result.validItems++
    } else {
      result.staleItems++
    }

    result.details.push({
      title: item.title?.substring(0, 30) || 'unknown',
      deviationMinutes,
      isValid,
      timestamp: item.crawled_at || 'N/A',
    })
  }

  result.avgDeviation = Math.round((totalDeviation / data.length) / 1000 / 60 * 10) / 10
  result.maxDeviation = Math.round(maxDev / 1000 / 60 * 10) / 10
  result.isFresh = result.staleItems === 0 && result.validItems > 0

  return result
}

/**
 * 验证单次抓取的整体实时性
 * @param {Object} crawlResult - 抓取结果
 * @param {number} thresholdMinutes - 时间偏差阈值
 * @returns {Object} 验证报告
 */
export function validateCrawlFreshness(crawlResult, thresholdMinutes = DEFAULT_TIME_THRESHOLD) {
  const now = new Date()
  const crawlTime = crawlResult.timestamp ? new Date(crawlResult.timestamp) : now
  const deviation = Math.abs(now - crawlTime)
  const deviationMinutes = Math.round(deviation / 1000 / 60 * 10) / 10

  return {
    platform: crawlResult.platform,
    crawlTimestamp: crawlResult.timestamp,
    currentTime: now.toISOString(),
    deviationMinutes,
    isFresh: deviation <= thresholdMinutes * 60 * 1000,
    thresholdMinutes,
    dataCount: crawlResult.count,
    success: crawlResult.success,
  }
}

/**
 * 生成实时性测试报告
 * @param {Array} results - 各平台抓取结果
 * @param {number} thresholdMinutes - 时间偏差阈值
 * @returns {Object} 完整测试报告
 */
export function generateFreshnessReport(results, thresholdMinutes = DEFAULT_TIME_THRESHOLD) {
  const now = new Date()
  const report = {
    testTime: now.toISOString(),
    thresholdMinutes,
    overallStatus: 'pass',
    platforms: [],
    summary: {
      totalPlatforms: results.length,
      passedPlatforms: 0,
      failedPlatforms: 0,
      totalDataItems: 0,
      avgDeviation: 0,
    },
  }

  let totalDeviation = 0
  let totalItems = 0

  for (const result of results) {
    const platformReport = validateCrawlFreshness(result, thresholdMinutes)
    
    if (platformReport.isFresh && platformReport.success) {
      report.summary.passedPlatforms++
    } else {
      report.summary.failedPlatforms++
      report.overallStatus = 'fail'
    }

    totalDeviation += platformReport.deviationMinutes
    totalItems += platformReport.dataCount || 0

    report.platforms.push(platformReport)
  }

  report.summary.totalDataItems = totalItems
  report.summary.avgDeviation = results.length > 0 
    ? Math.round((totalDeviation / results.length) * 10) / 10 
    : 0

  return report
}

/**
 * 检查数据是否需要重新抓取
 * @param {string} lastCrawlTime - 上次抓取时间
 * @param {number} maxAgeMinutes - 最大允许年龄（分钟）
 * @returns {boolean} 是否需要重新抓取
 */
export function needsRecrawl(lastCrawlTime, maxAgeMinutes = DEFAULT_TIME_THRESHOLD) {
  if (!lastCrawlTime) return true

  const lastCrawl = new Date(lastCrawlTime)
  const now = new Date()
  const age = (now - lastCrawl) / (1000 * 60) // 转换为分钟

  return age > maxAgeMinutes
}

export default {
  validateFreshness,
  validateCrawlFreshness,
  generateFreshnessReport,
  needsRecrawl,
}
