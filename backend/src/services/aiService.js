import { getSetting } from '../routes/settings.js'

const OPENROUTER_API_URL = 'https://openrouter.ai/api/v1/chat/completions'

/**
 * 使用 OpenRouter API 分析热点
 * @param {Object} hotspot - 热点数据
 * @returns {Object} - 分析结果
 */
export async function analyzeHotspot(hotspot) {
  const apiKey = (await getSetting('openrouterApiKey')) || process.env.OPENROUTER_API_KEY
  
  if (!apiKey) {
    throw new Error('未配置 OpenRouter API Key')
  }
  
  const prompt = `请对以下热点内容进行分析和总结：

标题：${hotspot.title}
内容：${hotspot.content || '无详细内容'}
来源：${hotspot.source}

请提供以下分析：
1. 内容总结（100-200字）
2. 情感倾向（positive/negative/neutral）
3. 热点分类

请以 JSON 格式返回：
{
  "summary": "总结内容",
  "sentiment": "positive/negative/neutral",
  "category": "分类名称"
}`

  try {
    const response = await fetch(OPENROUTER_API_URL, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'http://localhost:3000',
        'X-Title': 'AI Hotspot Monitor',
      },
      body: JSON.stringify({
        model: 'openai/gpt-4o-mini',
        messages: [
          {
            role: 'system',
            content: '你是一个专业的新闻分析助手，擅长对热点事件进行客观、准确的分析和总结。'
          },
          {
            role: 'user',
            content: prompt
          }
        ],
        temperature: 0.7,
        max_tokens: 1000,
      }),
    })
    
    if (!response.ok) {
      const error = await response.text()
      throw new Error(`API 请求失败: ${error}`)
    }
    
    const data = await response.json()
    const content = data.choices[0].message.content
    
    // 尝试解析 JSON
    try {
      const jsonMatch = content.match(/\{[\s\S]*\}/)
      if (jsonMatch) {
        const result = JSON.parse(jsonMatch[0])
        return {
          summary: result.summary || content,
          sentiment: result.sentiment || 'neutral',
          category: result.category || '其他',
        }
      }
    } catch (e) {
      // JSON 解析失败，返回原始内容
    }
    
    return {
      summary: content,
      sentiment: 'neutral',
      category: '其他',
    }
  } catch (error) {
    console.error('AI 分析失败:', error)
    throw error
  }
}

/**
 * 批量分析热点
 * @param {Array} hotspots - 热点列表
 */
export async function analyzeHotspotsBatch(hotspots) {
  const results = []
  
  for (const hotspot of hotspots) {
    try {
      // 添加延迟避免请求过快
      await delay(1000)
      const analysis = await analyzeHotspot(hotspot)
      results.push({ id: hotspot.id, ...analysis })
    } catch (error) {
      console.error(`分析热点 ${hotspot.id} 失败:`, error)
    }
  }
  
  return results
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

export default { analyzeHotspot, analyzeHotspotsBatch }
