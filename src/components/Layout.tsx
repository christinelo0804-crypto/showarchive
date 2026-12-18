import { NavLink, Outlet, useLocation } from 'react-router-dom'
import HomePage from '../pages/HomePage'
import { Icon } from './ui'

const tabs = [
  { to: '/', label: '首页', icon: 'home' as const, end: true },
  { to: '/shows', label: '我的演出', icon: 'list' as const, end: false },
  { to: '/new', label: '新增', icon: 'plus' as const, end: false, primary: true },
  { to: '/stats', label: '统计', icon: 'stats' as const, end: false },
  { to: '/settings', label: '设置', icon: 'settings' as const, end: false }
]

export default function Layout({ onHomeReady }: { onHomeReady?: () => void }) {
  const { pathname } = useLocation()
  const isHome = pathname === '/'

  return (
    <div className="app-shell">
      <main className="app-main">
        {/* 首页从冷启动开始就保持挂载；切回首页时不会重新创建或解码海报。 */}
        <div hidden={!isHome} aria-hidden={!isHome}>
          <HomePage onReady={onHomeReady} />
        </div>
        {!isHome && <Outlet />}
      </main>
      <nav className="bottom-nav" aria-label="主导航">
        {tabs.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            end={tab.end}
            className={({ isActive }) =>
              `nav-item ${isActive ? 'nav-active' : ''} ${'primary' in tab && tab.primary ? 'nav-primary' : ''}`
            }
          >
            <Icon name={tab.icon} />
            <span>{tab.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
