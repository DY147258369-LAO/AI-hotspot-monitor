import { Link, useLocation } from 'react-router-dom'
import { Activity, List, Settings, Zap } from 'lucide-react'

function Layout({ children }) {
  const location = useLocation()
  
  const navItems = [
    { path: '/', label: '概览', icon: Activity },
    { path: '/hotspots', label: '热点列表', icon: List },
    { path: '/settings', label: '设置', icon: Settings },
  ]
  
  return (
    <div className="min-h-screen bg-cyber-black">
      {/* Header */}
      <header className="fixed top-0 left-0 right-0 z-50 bg-cyber-black/80 backdrop-blur-md border-b border-cyber-border">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16">
            <Link to="/" className="flex items-center space-x-3">
              <div className="relative">
                <Zap className="w-8 h-8 text-neon-blue" />
                <div className="absolute inset-0 blur-lg bg-neon-blue/50" />
              </div>
              <span className="text-xl font-bold text-gradient">AI 热点监控</span>
            </Link>
            
            <nav className="flex items-center space-x-1">
              {navItems.map((item) => {
                const Icon = item.icon
                const isActive = location.pathname === item.path
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    className={`flex items-center space-x-2 px-4 py-2 rounded-lg transition-all duration-300 ${
                      isActive
                        ? 'bg-neon-blue/10 text-neon-blue border border-neon-blue/30'
                        : 'text-gray-400 hover:text-gray-200 hover:bg-cyber-card'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span className="hidden sm:inline">{item.label}</span>
                  </Link>
                )
              })}
            </nav>
          </div>
        </div>
      </header>
      
      {/* Main Content */}
      <main className="pt-16 min-h-screen">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
          {children}
        </div>
      </main>
      
      {/* Footer */}
      <footer className="border-t border-cyber-border bg-cyber-dark/50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <div className="flex items-center justify-between text-sm text-gray-500">
            <span>AI 热点监控工具</span>
            <span>Powered by OpenRouter</span>
          </div>
        </div>
      </footer>
    </div>
  )
}

export default Layout
