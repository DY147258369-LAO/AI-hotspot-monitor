import { getDb } from '../models/db.js'

// 告警配置
const ALERT_CONFIG = {
  // 内容为空告警
  emptyContent: {
    enabled: true,
    threshold: 0, // 抓取数量为0时告警
    severity: 'warning',
  },
  // 错误率告警
  errorRate: {
    enabled: true,
    threshold: 0.5, // 错误率超过50%时告警
    severity: 'critical',
  },
  // 响应时间告警
  responseTime: {
    enabled: true,
    threshold: 30000, // 响应时间超过30秒时告警
    severity: 'warning',
  },
  // 连续失败告警
  consecutiveFailures: {
    enabled: true,
    threshold: 3, // 连续失败3次时告警
    severity: 'critical',
  },
}

// 告警记录
const alertHistory = new Map()

/**
 * 发送告警
 * @param {string} type - 告警类型
 * @param {string} platform - 平台名称
 * @param {Object} details - 告警详情
 */
export async function sendAlert(type, platform, details) {
  const alertKey = `${platform}_${type}`
  const now = Date.now()

  // 检查是否需要去重（5分钟内不重复发送相同告警）
  const lastAlert = alertHistory.get(alertKey)
  if (lastAlert && now - lastAlert < 5 * 60 * 1000) {
    console.log(`[告警去重] ${platform} - ${type}`)
    return
  }

  alertHistory.set(alertKey, now)

  const alert = {
    timestamp: new Date().toISOString(),
    type,
    platform,
    severity: ALERT_CONFIG[type]?.severity || 'info',
    details,
  }

  // 记录到数据库
  try {
    const db = getDb()
    await db.execute({
      sql: `INSERT INTO alerts (type, platform, severity, message, details)
            VALUES (?, ?, ?, ?, ?)`,
      args: [
        type,
        platform,
        alert.severity,
        details.message || '',
        JSON.stringify(details),
      ],
    })
  } catch (e) {
    console.error('告警记录失败:', e)
  }

  // 控制台输出
  console.error(`[${alert.severity.toUpperCase()}] [${platform}] ${type}:`, details)

  // 可以在这里扩展其他告警渠道：
  // - 发送邮件
  // - 发送钉钉/企业微信通知
  // - 发送短信
  // - 调用Webhook

  return alert
}

/**
 * 检查抓取结果并发送告警
 * @param {string} platform - 平台名称
 * @param {Object} result - 抓取结果
 */
export async function checkAndAlert(platform, result) {
  const { count, error, duration, statusCode } = result

  // 内容为空告警
  if (ALERT_CONFIG.emptyContent.enabled && count === 0) {
    await sendAlert('emptyContent', platform, {
      message: `${platform} 抓取内容为空`,
      count,
      duration,
      statusCode,
    })
  }

  // 错误告警
  if (error) {
    await sendAlert('crawlError', platform, {
      message: `${platform} 抓取失败`,
      error: error.message || error,
      duration,
      statusCode,
    })
  }

  // 响应时间告警
  if (ALERT_CONFIG.responseTime.enabled && duration > ALERT_CONFIG.responseTime.threshold) {
    await sendAlert('slowResponse', platform, {
      message: `${platform} 响应时间过长`,
      duration,
      threshold: ALERT_CONFIG.responseTime.threshold,
    })
  }
}

/**
 * 获取最近告警
 * @param {number} limit - 数量限制
 */
export async function getRecentAlerts(limit = 50) {
  try {
    const db = getDb()
    const result = await db.execute({
      sql: `SELECT * FROM alerts ORDER BY created_at DESC LIMIT ?`,
      args: [limit],
    })
    return result.rows
  } catch (e) {
    console.error('获取告警失败:', e)
    return []
  }
}

/**
 * 获取告警统计
 */
export async function getAlertStats() {
  try {
    const db = getDb()

    // 24小时内告警统计
    const stats = await db.execute({
      sql: `
        SELECT 
          type,
          platform,
          severity,
          COUNT(*) as count
        FROM alerts
        WHERE created_at > datetime('now', '-24 hours')
        GROUP BY type, platform, severity
        ORDER BY count DESC
      `,
    })

    // 各平台最近状态
    const platformStatus = await db.execute({
      sql: `
        SELECT 
          platform,
          MAX(created_at) as last_alert_time,
          (SELECT severity FROM alerts a2 
           WHERE a2.platform = a1.platform 
           ORDER BY created_at DESC LIMIT 1) as last_severity
        FROM alerts a1
        WHERE created_at > datetime('now', '-24 hours')
        GROUP BY platform
      `,
    })

    return {
      stats: stats.rows,
      platformStatus: platformStatus.rows,
    }
  } catch (e) {
    console.error('获取告警统计失败:', e)
    return { stats: [], platformStatus: [] }
  }
}

export default { sendAlert, checkAndAlert, getRecentAlerts, getAlertStats }
