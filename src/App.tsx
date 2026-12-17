import { lazy, useEffect, useLayoutEffect } from 'react'
import { useState } from 'react'
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom'
import Layout from './components/Layout'
import { ToastProvider } from './components/Toast'
import DefaultCategoryMigrationGate from './components/DefaultCategoryMigrationGate'
import { Splash } from './components/Splash'
import ReminderGate from './components/ReminderGate'
import AnnualReviewReminder from './components/AnnualReviewReminder'
import { seedIfEmpty } from './db/seed'
import { applyTheme } from './lib/theme'
import { recordPathname } from './lib/scrollRestore'
import { preloadLiveCache, preloadReferenceCache } from './lib/liveCache'

const routerBasename =
  import.meta.env.BASE_URL === '/' ? '/' : import.meta.env.BASE_URL.replace(/\/+$/, '')

const ShowsPage = lazy(() => import('./pages/ShowsPage'))
const DraftsPage = lazy(() => import('./pages/DraftsPage'))
const ShowDetailPage = lazy(() => import('./pages/ShowDetailPage'))
const EditShowPage = lazy(() => import('./pages/EditShowPage'))
const NewShowPage = lazy(() => import('./pages/NewShowPage'))
const StatsPage = lazy(() => import('./pages/StatsPage'))
const SettingsPage = lazy(() => import('./pages/SettingsPage'))
const DataManagePage = lazy(() => import('./pages/DataManagePage'))
const CategoryManagePage = lazy(() => import('./pages/CategoryManagePage'))
const CityVenueManagePage = lazy(() => import('./pages/CityVenueManagePage'))
const LanguageManagePage = lazy(() => import('./pages/LanguageManagePage'))
const TicketChannelManagePage = lazy(() => import('./pages/TicketChannelManagePage'))
const RecycleBinPage = lazy(() => import('./pages/RecycleBinPage'))
const AnnualReviewPage = lazy(() => import('./pages/AnnualReviewPage'))

// 底部导航会直接用到的页面最先预取；其余页面和重型地图随后依次加载。
const PRIMARY_PREFETCH: Array<() => Promise<unknown>> = [
  () => import('./pages/ShowsPage'),
  () => import('./pages/NewShowPage'),
  () => import('./pages/StatsPage'),
  () => import('./pages/SettingsPage')
]

const SECONDARY_PREFETCH: Array<() => Promise<unknown>> = [
  () => import('./components/CityMap'),
  () => import('./pages/ShowDetailPage'),
  () => import('./pages/EditShowPage'),
  () => import('./pages/DraftsPage'),
  () => import('./pages/RecycleBinPage'),
  () => import('./pages/DataManagePage'),
  () => import('./pages/CategoryManagePage'),
  () => import('./pages/CityVenueManagePage'),
  () => import('./pages/LanguageManagePage'),
  () => import('./pages/TicketChannelManagePage')
]

/** 路由切换时回到页面顶部，避免从设置页中部进入管理页仍停留在原滚动位置。 */
function ScrollToTop() {
  const { pathname } = useLocation()
  // 用 layout effect：在浏览器绘制前就处理滚动位置，
  // 避免先按上一页的位置画一帧、再跳到顶部（这是进入次级页面时闪动的来源）
  useLayoutEffect(() => {
    const main = document.querySelector<HTMLElement>('.app-main')
    if (main) main.scrollTop = 0
    else window.scrollTo(0, 0)
  }, [pathname])
  return null
}

/** 在渲染阶段记录路由路径：页面渲染时即可知道「上一页是哪一页」。 */
function RouteTracker() {
  const { pathname } = useLocation()
  recordPathname(pathname)
  return null
}

export default function App() {
  const [splashDone, setSplashDone] = useState(false)

  useEffect(() => {
    let cancelled = false
    // 等默认数据补齐后，在启动页期间预取分类、城市、场馆等轻量表；
    // 详情页首帧即可显示完整名称。
    void seedIfEmpty().then(() => {
      if (!cancelled) preloadReferenceCache()
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const stored = localStorage.getItem('showarchive-theme')
    applyTheme(stored === 'light' ? 'light' : 'dark')
  }, [])

  // 启动页期间按优先级逐个预取：先保证底部导航首次切换不等待，
  // 每次解析后主动让出主线程，避免同时解析多个大包造成卡顿。
  useEffect(() => {
    let cancelled = false
    const timers = new Set<number>()
    const wait = (ms: number) =>
      new Promise<void>((resolve) => {
        const timer = window.setTimeout(() => {
          timers.delete(timer)
          resolve()
        }, ms)
        timers.add(timer)
      })

    const run = async () => {
      await wait(250)
      for (const load of PRIMARY_PREFETCH) {
        if (cancelled) return
        try {
          await load()
        } catch {
          // 单个页面预取失败不影响启动
        }
        if (cancelled) return
        await wait(40)
      }

      if (!cancelled) preloadLiveCache()

      for (const load of SECONDARY_PREFETCH) {
        if (cancelled) return
        try {
          await load()
        } catch {
          // 单个页面预取失败不影响启动
        }
        if (cancelled) return
        await wait(50)
      }
    }

    void run()
    return () => {
      cancelled = true
      for (const timer of timers) window.clearTimeout(timer)
      timers.clear()
    }
  }, [])

  // iOS 独立模式冷启动时，WebKit 可能先用偏矮的视口布局、底部露出黑边；
  // 趁启动页幕布仍盖着屏幕时，对全高外壳做 display 翻转 + 同步重排，
  // 强制 WebKit 重算视口到真实全屏（社区验证过的修法，启动页不透明，翻转不可见）。
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia('(display-mode: standalone)').matches) {
      return
    }
    const heal = () => {
      const shell = document.querySelector<HTMLElement>('.app-shell')
      if (!shell) return
      const prev = shell.style.display
      shell.style.display = 'none'
      void shell.offsetHeight // 同步重排，触发 WebKit 重新计算视口
      shell.style.display = prev
    }
    const t1 = window.setTimeout(heal, 80)
    const t2 = window.setTimeout(heal, 500)
    return () => {
      window.clearTimeout(t1)
      window.clearTimeout(t2)
    }
  }, [])

  return (
    <>
      {!splashDone && <Splash onDone={() => setSplashDone(true)} />}
    <BrowserRouter basename={routerBasename}>
      <RouteTracker />
      <ScrollToTop />
        {/* 启动页结束后检查是否有需要提醒的演出（每天首次冷启动弹一次） */}
        {splashDone && <ReminderGate />}
        {splashDone && <AnnualReviewReminder />}
        <ToastProvider>
          <DefaultCategoryMigrationGate />
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<></>} />
              <Route path="shows" element={<ShowsPage />} />
              <Route path="drafts" element={<DraftsPage />} />
              <Route path="shows/:id" element={<ShowDetailPage />} />
              <Route path="shows/:id/edit" element={<EditShowPage />} />
              <Route path="new" element={<NewShowPage />} />
              <Route path="stats" element={<StatsPage />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="settings/data" element={<DataManagePage />} />
              <Route path="settings/categories" element={<CategoryManagePage />} />
              <Route path="settings/cities-venues" element={<CityVenueManagePage />} />
              <Route path="settings/languages" element={<LanguageManagePage />} />
              <Route path="settings/channels" element={<TicketChannelManagePage />} />
              <Route path="settings/recycle-bin" element={<RecycleBinPage />} />
              <Route path="review/:year" element={<AnnualReviewPage />} />
            </Route>
          </Routes>
        </ToastProvider>
      </BrowserRouter>
    </>
  )
}
