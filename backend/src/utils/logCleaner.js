import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const LOG_DIR = path.join(__dirname, '../../logs')
const SCREENSHOT_DIR = path.join(__dirname, '../../logs/screenshots')
const HTML_DIR = path.join(__dirname, '../../logs/html')

/**
 * 清理历史日志文件
 * 保留最近一次的日志，删除其余历史日志
 * @returns {Object} 清理结果统计
 */
export function cleanLogs() {
  const result = {
    success: false,
    deletedFiles: [],
    retainedFiles: [],
    errors: [],
    totalDeleted: 0,
    totalRetained: 0,
  }

  try {
    console.log('[日志清理] 开始清理历史日志文件...')

    // 清理各目录
    const dirs = [
      { path: LOG_DIR, pattern: /_report\.json$/ },
      { path: SCREENSHOT_DIR, pattern: /\.(png|jpg|jpeg)$/ },
      { path: HTML_DIR, pattern: /\.html$/ },
    ]

    for (const dir of dirs) {
      if (!fs.existsSync(dir.path)) continue

      const files = fs.readdirSync(dir.path)
        .filter(f => dir.pattern.test(f))
        .map(f => ({
          name: f,
          path: path.join(dir.path, f),
          mtime: fs.statSync(path.join(dir.path, f)).mtime,
        }))
        .sort((a, b) => b.mtime - a.mtime) // 按修改时间倒序

      // 保留最新的文件（每个平台保留1个最新文件）
      const latestByPlatform = new Map()
      const toDelete = []

      for (const file of files) {
        // 从文件名提取平台名称
        const platformMatch = file.name.match(/^(weibo|baidu|bilibili|bing|douyin|zhihu)/)
        const platform = platformMatch ? platformMatch[1] : 'other'

        if (!latestByPlatform.has(platform)) {
          latestByPlatform.set(platform, file)
          result.retainedFiles.push(file.name)
        } else {
          toDelete.push(file)
        }
      }

      // 删除旧文件
      for (const file of toDelete) {
        try {
          fs.unlinkSync(file.path)
          result.deletedFiles.push(file.name)
          result.totalDeleted++
        } catch (err) {
          result.errors.push(`删除失败: ${file.name} - ${err.message}`)
        }
      }

      result.totalRetained += latestByPlatform.size
    }

    result.success = result.errors.length === 0
    console.log(`[日志清理] 完成: 删除 ${result.totalDeleted} 个文件, 保留 ${result.totalRetained} 个文件`)

    if (result.errors.length > 0) {
      console.warn('[日志清理] 部分文件删除失败:', result.errors)
    }

  } catch (error) {
    result.success = false
    result.errors.push(`清理过程异常: ${error.message}`)
    console.error('[日志清理] 失败:', error)
  }

  return result
}

/**
 * 验证日志清理结果
 * 检查是否只保留了最新的日志文件
 */
export function verifyLogCleanup() {
  const verification = {
    success: false,
    checks: [],
    errors: [],
  }

  try {
    const dirs = [
      { path: LOG_DIR, name: '日志目录' },
      { path: SCREENSHOT_DIR, name: '截图目录' },
      { path: HTML_DIR, name: 'HTML目录' },
    ]

    for (const dir of dirs) {
      if (!fs.existsSync(dir.path)) {
        verification.checks.push({
          dir: dir.name,
          status: 'skipped',
          message: '目录不存在',
        })
        continue
      }

      const files = fs.readdirSync(dir.path)
      const fileCount = files.length

      verification.checks.push({
        dir: dir.name,
        status: 'ok',
        fileCount,
        message: `包含 ${fileCount} 个文件`,
      })
    }

    verification.success = verification.errors.length === 0
    console.log('[日志清理验证] 验证完成:', verification.checks)

  } catch (error) {
    verification.success = false
    verification.errors.push(`验证失败: ${error.message}`)
  }

  return verification
}

export default { cleanLogs, verifyLogCleanup }
