import { Link } from 'react-router-dom'
import { TrendingUp, ExternalLink, MessageSquare } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import { zhCN } from 'date-fns/locale'

function HotspotCard({ hotspot }) {
  const platformColors = {
    weibo: 'text-red-400',
    zhihu: 'text-blue-400',
    douyin: 'text-pink-400',
    baidu: 'text-blue-500',
    bilibili: 'text-pink-500',
    bing: 'text-green-400',
  }
  
  const platformNames = {
    weibo: '微博',
    zhihu: '知乎',
    douyin: '抖音',
    baidu: '百度',
    bilibili: 'B站',
    bing: '必应',
  }
  
  return (
    <Link to={`/hotspots/${hotspot.id}`}>
      <div className="cyber-card p-6 h-full flex flex-col group">
        <div className="flex items-start justify-between mb-4">
          <span className={`text-xs font-medium ${platformColors[hotspot.source] || 'text-gray-400'}`}>
            {platformNames[hotspot.source] || hotspot.source}
          </span>
          <div className="flex items-center space-x-1 text-neon-green">
            <TrendingUp className="w-3 h-3" />
            <span className="text-xs">{hotspot.heat_score || 0}</span>
          </div>
        </div>
        
        <h3 className="text-lg font-semibold text-white mb-3 line-clamp-2 group-hover:text-neon-blue transition-colors">
          {hotspot.title}
        </h3>
        
        {hotspot.summary && (
          <p className="text-gray-400 text-sm line-clamp-3 mb-4 flex-grow">
            {hotspot.summary}
          </p>
        )}
        
        <div className="flex items-center justify-between text-xs text-gray-500 mt-auto pt-4 border-t border-cyber-border">
          <div className="flex items-center space-x-3">
            <span className="flex items-center space-x-1">
              <MessageSquare className="w-3 h-3" />
              <span>AI 已分析</span>
            </span>
          </div>
          <span>
            {hotspot.created_at && formatDistanceToNow(new Date(hotspot.created_at), { addSuffix: true, locale: zhCN })}
          </span>
        </div>
      </div>
    </Link>
  )
}

export default HotspotCard
