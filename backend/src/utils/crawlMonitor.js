import { chromium } from 'playwright'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

// 监控日志目录
const LOG_DIR = path.join(__dirname, '../../logs')
const SCREENSHOT_DIR = path.join(__dirname, '../../logs/screenshots')
const HTML_DIR = path.join(__dirname, '../../logs/html')

// 确保目录存在
function ensureDirs() {
  if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true })
  if (!fs.existsSync(SCREENSHOT_DIR)) fs.mkdirSync(SCREENSHOT_DIR, { recursive: true })
  if (!fs.existsSync(HTML_DIR)) fs.mkdirSync(HTML_DIR, { recursive: true })
}

// 监控日志类
export class CrawlMonitor {
  constructor(platform) {
    this.platform = platform
    this.logs = []
    this.startTime = Date.now()
    this.metrics = {
      requestCount: 0,
      successCount: 0,
      errorCount: 0,
      responseTimes: [],
      statusCodes: [],
      contentLengths: [],
      selectors: {},
    }
    ensureDirs()
  }

  log(level, message, data = {}) {
    const entry = {
      timestamp: new Date().toISOString(),
      platform: this.platform,
      level,
      message,
      data,
      elapsed: Date.now() - this.startTime,
    }
    this.logs.push(entry)
    console.log(`[${this.platform}] [${level}] ${message}`, data)
    return entry
  }

  info(message, data) {
    return this.log('INFO', message, data)
  }

  warn(message, data) {
    return this.log('WARN', message, data)
  }

  error(message, data) {
    this.metrics.errorCount++
    return this.log('ERROR', message, data)
  }

  recordRequest(url, duration, statusCode = null) {
    this.metrics.requestCount++
    this.metrics.responseTimes.push(duration)
    if (statusCode) this.metrics.statusCodes.push(statusCode)
    this.info('请求完成', { url, duration, statusCode })
  }

  recordSelector(selector, found, count = 0) {
    this.metrics.selectors[selector] = { found, count }
    if (!found) {
      this.warn('选择器未找到', { selector })
    } else {
      this.info('选择器匹配', { selector, count })
    }
  }

  recordContentLength(length) {
    this.metrics.contentLengths.push(length)
  }

  async saveScreenshot(page, suffix = '') {
    try {
      const filename = `${this.platform}_${Date.now()}${suffix}.png`
      const filepath = path.join(SCREENSHOT_DIR, filename)
      await page.screenshot({ path: filepath, fullPage: true })
      this.info('截图已保存', { filepath: filename })
      return filename
    } catch (e) {
      this.error('截图保存失败', { error: e.message })
      return null
    }
  }

  async saveHtml(page, suffix = '') {
    try {
      const filename = `${this.platform}_${Date.now()}${suffix}.html`
      const filepath = path.join(HTML_DIR, filename)
      const html = await page.content()
      fs.writeFileSync(filepath, html)
      this.info('HTML已保存', { filepath: filename, size: html.length })
      this.recordContentLength(html.length)
      return filename
    } catch (e) {
      this.error('HTML保存失败', { error: e.message })
      return null
    }
  }

  getReport() {
    const totalTime = Date.now() - this.startTime
    const avgResponseTime = this.metrics.responseTimes.length > 0
      ? this.metrics.responseTimes.reduce((a, b) => a + b, 0) / this.metrics.responseTimes.length
      : 0

    return {
      platform: this.platform,
      totalTime,
      metrics: this.metrics,
      logs: this.logs,
      summary: {
        requests: this.metrics.requestCount,
        success: this.metrics.successCount,
        errors: this.metrics.errorCount,
        avgResponseTime: Math.round(avgResponseTime),
        successRate: this.metrics.requestCount > 0
          ? ((this.metrics.successCount / this.metrics.requestCount) * 100).toFixed(2) + '%'
          : 'N/A',
      },
    }
  }

  saveReport() {
    const report = this.getReport()
    const filename = `${this.platform}_${Date.now()}_report.json`
    const filepath = path.join(LOG_DIR, filename)
    fs.writeFileSync(filepath, JSON.stringify(report, null, 2))
    return filepath
  }
}

// 增强版浏览器启动配置
export async function createMonitoredBrowser(monitor) {
  monitor.info('启动浏览器')

  const browser = await chromium.launch({
    headless: true,
    args: [
      '--disable-blink-features=AutomationControlled',
      '--disable-web-security',
      '--disable-features=IsolateOrigins,site-per-process',
      '--disable-site-isolation-trials',
      '--disable-dev-shm-usage',
      '--no-sandbox',
    ],
  })

  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.0.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.0.36',
    viewport: { width: 1920, height: 1080 },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
  })

  // 隐藏自动化特征
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined })
    Object.defineProperty(navigator, 'plugins', { get: () => [1, 2, 3, 4, 5] })
    Object.defineProperty(navigator, 'languages', { get: () => ['zh-CN', 'zh', 'en'] })
    window.chrome = { runtime: {} }
    Object.defineProperty(navigator, 'platform', { get: () => 'Win32' })
  })

  monitor.info('浏览器上下文已创建')
  return { browser, context }
}

// 带监控的页面导航
export async function monitoredGoto(page, url, monitor, options = {}) {
  const startTime = Date.now()
  monitor.info('开始导航', { url })

  try {
    const response = await page.goto(url, {
      waitUntil: options.waitUntil || 'networkidle',
      timeout: options.timeout || 30000,
    })

    const duration = Date.now() - startTime
    const statusCode = response ? response.status() : null

    monitor.recordRequest(url, duration, statusCode)

    if (!response) {
      monitor.error('导航无响应', { url })
      throw new Error('页面导航无响应')
    }

    if (statusCode >= 400) {
      monitor.error('HTTP错误', { url, statusCode })
      throw new Error(`HTTP ${statusCode}`)
    }

    monitor.info('导航成功', { url, statusCode, duration })
    return response

  } catch (error) {
    const duration = Date.now() - startTime
    monitor.recordRequest(url, duration, null)
    monitor.error('导航失败', { url, error: error.message })
    throw error
  }
}

// 带监控的选择器等待
export async function monitoredWaitForSelector(page, selector, monitor, options = {}) {
  monitor.info('等待选择器', { selector, timeout: options.timeout || 10000 })

  try {
    const startTime = Date.now()
    await page.waitForSelector(selector, { timeout: options.timeout || 10000 })
    const duration = Date.now() - startTime

    // 检查匹配数量
    const count = await page.locator(selector).count()
    monitor.recordSelector(selector, true, count)
    monitor.info('选择器已找到', { selector, count, duration })

    return true

  } catch (error) {
    monitor.recordSelector(selector, false)
    monitor.error('选择器等待超时', { selector, error: error.message })
    return false
  }
}

// 网络监控拦截器
export async function setupNetworkMonitoring(page, monitor) {
  monitor.info('设置网络监控')

  page.on('request', request => {
    monitor.info('请求发起', {
      url: request.url().substring(0, 100),
      method: request.method(),
      resourceType: request.resourceType(),
    })
  })

  page.on('response', response => {
    const status = response.status()
    const url = response.url()

    if (status >= 400) {
      monitor.warn('响应错误', { url: url.substring(0, 100), status })
    }

    // 检查是否被反爬
    if (status === 403 || status === 429) {
      monitor.error('可能触发反爬机制', { status, url: url.substring(0, 100) })
    }
  })

  page.on('requestfailed', request => {
    monitor.error('请求失败', {
      url: request.url().substring(0, 100),
      failure: request.failure().errorText,
    })
  })
}

export default { CrawlMonitor, createMonitoredBrowser, monitoredGoto, monitoredWaitForSelector, setupNetworkMonitoring }
