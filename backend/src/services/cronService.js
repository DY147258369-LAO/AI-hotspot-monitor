import cron from 'node-cron'
import { runAllCrawlers } from '../crawlers/index.js'
import { getSetting } from '../routes/settings.js'

let crawlJob = null

/**
 * 初始化定时任务
 */
export function initCronJobs() {
  // 默认每12小时执行一次
  const schedule = '0 */12 * * *'

  crawlJob = cron.schedule(schedule, async () => {
    console.log('开始定时抓取任务:', new Date())
    try {
      await runAllCrawlers()
      console.log('定时抓取任务完成:', new Date())
    } catch (error) {
      console.error('定时抓取任务失败:', error)
    }
  })

  console.log('定时任务已初始化:', schedule)
}

/**
 * 更新定时任务
 * @param {number} hours - 间隔小时数
 */
export async function updateCronSchedule(hours) {
  if (crawlJob) {
    crawlJob.stop()
  }

  const schedule = `0 */${hours} * * *`

  crawlJob = cron.schedule(schedule, async () => {
    console.log('开始定时抓取任务:', new Date())
    try {
      await runAllCrawlers()
      console.log('定时抓取任务完成:', new Date())
    } catch (error) {
      console.error('定时抓取任务失败:', error)
    }
  })

  console.log('定时任务已更新:', schedule)
}
