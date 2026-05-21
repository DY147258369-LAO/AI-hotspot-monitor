import { useEffect, useState } from 'react'
import { Save, Key, Clock, Search, AlertCircle, Globe, ToggleLeft, ToggleRight } from 'lucide-react'
import { settingsApi } from '../services/api'

const PLATFORM_CONFIG = {
  douyin: { label: '抖音', color: 'text-neon-pink' },
  bilibili: { label: 'B站', color: 'text-neon-blue' },
  baidu: { label: '百度', color: 'text-neon-green' },
  bing: { label: '必应', color: 'text-neon-purple' },
  sogou: { label: '搜狗', color: 'text-yellow-400' },
}

function Settings() {
  const [settings, setSettings] = useState({
    openrouterApiKey: '',
    crawlInterval: '12',
    monitorKeywords: '热点,新闻,科技,娱乐',
    platformSearchEnabled: {
      douyin: true,
      bilibili: true,
      baidu: true,
      bing: true,
      sogou: true,
    },
  })
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState(null)

  useEffect(() => {
    fetchSettings()
  }, [])

  const fetchSettings = async () => {
    try {
      setLoading(true)
      const res = await settingsApi.get()
      if (res.data) {
        let platformConfig = settings.platformSearchEnabled
        if (res.data.platform_search_enabled) {
          try {
            const parsed = JSON.parse(res.data.platform_search_enabled)
            platformConfig = { ...platformConfig, ...parsed }
          } catch {
            platformConfig = settings.platformSearchEnabled
          }
        }
        setSettings({
          openrouterApiKey: res.data.openrouterApiKey || '',
          crawlInterval: res.data.crawlInterval || '12',
          monitorKeywords: res.data.monitorKeywords || '热点,新闻,科技,娱乐',
          platformSearchEnabled: platformConfig,
        })
      }
    } catch (error) {
      console.error('获取设置失败:', error)
    } finally {
      setLoading(false)
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    try {
      setSaving(true)
      await settingsApi.update(settings)
      setMessage({ type: 'success', text: '设置保存成功' })
      setTimeout(() => setMessage(null), 3000)
    } catch (error) {
      setMessage({ type: 'error', text: '保存失败: ' + error.message })
    } finally {
      setSaving(false)
    }
  }

  const handleChange = (e) => {
    const { name, value } = e.target
    setSettings((prev) => ({ ...prev, [name]: value }))
  }

  const togglePlatform = (platform) => {
    setSettings((prev) => ({
      ...prev,
      platformSearchEnabled: {
        ...prev.platformSearchEnabled,
        [platform]: !prev.platformSearchEnabled[platform],
      },
    }))
  }

  if (loading) {
    return (
      <div className="max-w-2xl mx-auto">
        <div className="cyber-card p-8 animate-pulse">
          <div className="h-6 bg-cyber-border rounded w-1/4 mb-6" />
          <div className="space-y-4">
            <div className="h-12 bg-cyber-border rounded" />
            <div className="h-12 bg-cyber-border rounded" />
            <div className="h-12 bg-cyber-border rounded" />
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-2xl mx-auto">
      <h1 className="text-3xl font-bold text-gradient mb-8">系统设置</h1>

      {message && (
        <div
          className={`mb-6 p-4 rounded-lg flex items-center space-x-2 ${
            message.type === 'success'
              ? 'bg-neon-green/10 text-neon-green border border-neon-green/30'
              : 'bg-neon-pink/10 text-neon-pink border border-neon-pink/30'
          }`}
        >
          <AlertCircle className="w-5 h-5" />
          <span>{message.text}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="cyber-card p-8 space-y-6">
        {/* 平台搜索开关 */}
        <div>
          <label className="flex items-center space-x-2 text-sm font-medium text-gray-300 mb-3">
            <Globe className="w-4 h-4 text-neon-blue" />
            <span>搜索平台开关</span>
          </label>
          <div className="grid grid-cols-1 gap-2">
            {Object.entries(PLATFORM_CONFIG).map(([key, config]) => (
              <button
                type="button"
                key={key}
                onClick={() => togglePlatform(key)}
                className={`flex items-center justify-between px-4 py-3 rounded-lg border transition-all ${
                  settings.platformSearchEnabled[key]
                    ? 'bg-cyber-dark border-neon-green/30 text-white'
                    : 'bg-cyber-dark/50 border-cyber-border text-gray-500'
                }`}
              >
                <span className="flex items-center space-x-2">
                  <span className={`text-lg ${config.color}`}>
                    {key === 'douyin' ? '🎵' : key === 'bilibili' ? '📺' : key === 'baidu' ? '🔍' : key === 'bing' ? '🌐' : '🔎'}
                  </span>
                  <span>{config.label}</span>
                </span>
                <span className={settings.platformSearchEnabled[key] ? 'text-neon-green' : 'text-gray-600'}>
                  {settings.platformSearchEnabled[key] ? <ToggleRight className="w-6 h-6" /> : <ToggleLeft className="w-6 h-6" />}
                </span>
              </button>
            ))}
          </div>
          <p className="text-gray-500 text-xs mt-2">关闭的平台将不会出现在搜索结果的来源中</p>
        </div>

        {/* OpenRouter API Key */}
        <div>
          <label className="flex items-center space-x-2 text-sm font-medium text-gray-300 mb-2">
            <Key className="w-4 h-4 text-neon-blue" />
            <span>OpenRouter API Key</span>
          </label>
          <input
            type="password"
            name="openrouterApiKey"
            value={settings.openrouterApiKey}
            onChange={handleChange}
            placeholder="sk-or-..."
            className="w-full px-4 py-3 bg-cyber-dark border border-cyber-border rounded-lg focus:outline-none focus:border-neon-blue transition-colors"
          />
          <p className="text-gray-500 text-xs mt-2">
            在 <a href="https://openrouter.ai/keys" target="_blank" rel="noopener noreferrer" className="text-neon-blue hover:underline">openrouter.ai/keys</a> 获取 API Key
          </p>
        </div>

        {/* Crawl Interval */}
        <div>
          <label className="flex items-center space-x-2 text-sm font-medium text-gray-300 mb-2">
            <Clock className="w-4 h-4 text-neon-purple" />
            <span>抓取间隔（小时）</span>
          </label>
          <select
            name="crawlInterval"
            value={settings.crawlInterval}
            onChange={handleChange}
            className="w-full px-4 py-3 bg-cyber-dark border border-cyber-border rounded-lg focus:outline-none focus:border-neon-blue transition-colors"
          >
            <option value="6">6 小时</option>
            <option value="12">12 小时</option>
            <option value="24">24 小时</option>
          </select>
        </div>

        {/* Monitor Keywords */}
        <div>
          <label className="flex items-center space-x-2 text-sm font-medium text-gray-300 mb-2">
            <Search className="w-4 h-4 text-neon-pink" />
            <span>监控关键词（逗号分隔）</span>
          </label>
          <textarea
            name="monitorKeywords"
            value={settings.monitorKeywords}
            onChange={handleChange}
            rows={3}
            placeholder="热点,新闻,科技,娱乐..."
            className="w-full px-4 py-3 bg-cyber-dark border border-cyber-border rounded-lg focus:outline-none focus:border-neon-blue transition-colors resize-none"
          />
          <p className="text-gray-500 text-xs mt-2">用于过滤和筛选热点内容</p>
        </div>

        {/* Submit Button */}
        <div className="pt-4">
          <button
            type="submit"
            disabled={saving}
            className="w-full flex items-center justify-center space-x-2 btn-primary py-3 disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? '保存中...' : '保存设置'}</span>
          </button>
        </div>
      </form>

      {/* Info Card */}
      <div className="mt-6 cyber-card p-6">
        <h3 className="text-lg font-semibold text-white mb-4">关于 OpenRouter</h3>
        <div className="space-y-3 text-sm text-gray-400">
          <p>OpenRouter 是一个统一的 AI 模型 API 平台，支持 GPT、Claude、Gemini 等多种模型。</p>
          <p>新用户注册后可获得免费额度，足够本项目日常使用。</p>
          <p>推荐模型：</p>
          <ul className="list-disc list-inside space-y-1 ml-2">
            <li><span className="text-neon-blue">openai/gpt-4o-mini</span> - 快速总结，成本低</li>
            <li><span className="text-neon-purple">anthropic/claude-3.5-sonnet</span> - 深度分析，质量高</li>
          </ul>
        </div>
      </div>
    </div>
  )
}

export default Settings
