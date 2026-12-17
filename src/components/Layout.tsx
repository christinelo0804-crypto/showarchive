import { lazy, Suspense, useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { Icon } from './ui'

const HomePage = lazy(() => import('../pages/HomePage'))

const tabs = [
  { to: '/', label: '首页', icon: 'home' as const, end: true },
  { to: '/shows', label: '我的演出', icon: 'list' as const, end: false },
  { to: '/new', label: '新增', icon: 'plus' as const, end: false, primary: true },
  { to: '/stats', label: '统计', icon: 'stats' as const, end: false },
  { to: '/settings', label: '设置', icon: 'settings' as const, end: false }
]

export default function Layout() {
  const { pathname } = useLocation()
  const isHome = pathname === '/'
  const [homeMounted, setHomeMounted] = useState(isHome)

  // 首页首次进入后保持挂载：切回首页时沿用已解码的图片节点，避免整墙海报重新加载闪动。
  useEffect(() => {
    if (isHome) setHomeMounted(true)
  }, [isHome])

  return (
    <div className="app-shell">
      <main className="app-main">
        {homeMounted && (
          <div hidden={!isHome} aria-hidden={!isHome}>
            <Suspense fallback={<p className="muted">加载中…</p>}>
              <HomePage />
            </Suspense>
          </div>
        )}
        {!isHome && (
          <Suspense fallback={<p className="muted">加载中…</p>}>
            <Outlet />
          </Suspense>
        )}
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
