import { Link } from 'react-router-dom'
import { TrendingUp, Heart, MessageCircle, Share2, Eye, User, Clock } from 'lucide-react'
import { formatDistanceToNow, format } from 'date-fns'
import { zhCN } from 'date-fns/locale'

function formatNumber(n) {
  if (!n || n === 0) return null
  if (n >= 100000000) return (n / 100000000).toFixed(1) + '亿'
  if (n >= 10000) return (n / 10000).toFixed(1) + '万'
  return n.toLocaleString()
}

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

  const displayTime = hotspot.published_at || hotspot.crawled_at || hotspot.created_at

  return (
    <Link to={`/hotspots/${hotspot.id}`}>
      <div className="cyber-card p-6 h-full flex flex-col group">
        <div className="flex items-start justify-between mb-3">
          <span className={`text-xs font-medium ${platformColors[hotspot.source] || 'text-gray-400'}`}>
            {platformNames[hotspot.source] || hotspot.source}
          </span>
          <div className="flex items-center space-x-1 text-neon-green">
            <TrendingUp className="w-3 h-3" />
            <span className="text-xs">{formatNumber(hotspot.heat_score) || 0}</span>
          </div>
        </div>

        <h3 className="text-lg font-semibold text-white mb-2 line-clamp-2 group-hover:text-neon-blue transition-colors">
          {hotspot.title}
        </h3>

        {hotspot.summary ? (
          <p className="text-gray-400 text-sm line-clamp-2 mb-3 flex-grow">
            {hotspot.summary}
          </p>
        ) : (
          <p className="text-gray-600 text-sm line-clamp-2 mb-3 flex-grow italic">
            暂无摘要，点击查看详情
          </p>
        )}

        <div className="flex items-center gap-3 text-xs text-gray-500 mt-auto pt-3 border-t border-cyber-border">
          {displayTime && (
            <span className="flex items-center gap-1" title={displayTime ? format(new Date(displayTime), 'yyyy-MM-dd HH:mm') : undefined}>
              <Clock className="w-3 h-3" />
              <span>{formatDistanceToNow(new Date(displayTime), { addSuffix: true, locale: zhCN })}</span>
            </span>
          )}

          {hotspot.copyright && (
            <span className="flex items-center gap-1 truncate max-w-[120px]" title={hotspot.copyright}>
              <User className="w-3 h-3 flex-shrink-0" />
              <span className="truncate">{hotspot.copyright}</span>
            </span>
          )}

          <div className="flex items-center gap-2 ml-auto">
            {hotspot.view_count > 0 && (
              <span className="flex items-center gap-0.5">
                <Eye className="w-3 h-3" />
                <span>{formatNumber(hotspot.view_count)}</span>
              </span>
            )}
            {hotspot.like_count > 0 && (
              <span className="flex items-center gap-0.5">
                <Heart className="w-3 h-3" />
                <span>{formatNumber(hotspot.like_count)}</span>
              </span>
            )}
            {hotspot.comment_count > 0 && (
              <span className="flex items-center gap-0.5">
                <MessageCircle className="w-3 h-3" />
                <span>{formatNumber(hotspot.comment_count)}</span>
              </span>
            )}
            {hotspot.share_count > 0 && (
              <span className="flex items-center gap-0.5">
                <Share2 className="w-3 h-3" />
                <span>{formatNumber(hotspot.share_count)}</span>
              </span>
            )}
          </div>
        </div>
      </div>
    </Link>
  )
}

export default HotspotCard