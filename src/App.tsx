import { useCallback, useEffect, useLayoutEffect, useState } from 'react'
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
import { createPreloadedPage } from './lib/preloadedPage'

const routerBasename =
  import.meta.env.BASE_URL === '/' ? '/' : import.meta.env.BASE_URL.replace(/\/+$/, '')

const ShowsPage = createPreloadedPage(() => import('./pages/ShowsPage'))
const DraftsPage = createPreloadedPage(() => import('./pages/DraftsPage'))
const ShowDetailPage = createPreloadedPage(() => import('./pages/ShowDetailPage'))
const EditShowPage = createPreloadedPage(() => import('./pages/EditShowPage'))
const NewShowPage = createPreloadedPage(() => import('./pages/NewShowPage'))
const StatsPage = createPreloadedPage(() => import('./pages/StatsPage'))
const SettingsPage = createPreloadedPage(() => import('./pages/SettingsPage'))
const DataManagePage = createPreloadedPage(() => import('./pages/DataManagePage'))
const CategoryManagePage = createPreloadedPage(() => import('./pages/CategoryManagePage'))
const CityVenueManagePage = createPreloadedPage(() => import('./pages/CityVenueManagePage'))
const LanguageManagePage = createPreloadedPage(() => import('./pages/LanguageManagePage'))
const TicketChannelManagePage = createPreloadedPage(() => import('./pages/TicketChannelManagePage'))
const RecycleBinPage = createPreloadedPage(() => import('./pages/RecycleBinPage'))
const AnnualReviewPage = createPreloadedPage(() => import('./pages/AnnualReviewPage'))

// 底部导航页面优先，其余页面在幕布关闭期间依次完成解析；
// 全部准备好后幕布才打开，因此后续导航不需要 Suspense 或加载占位。
const PAGE_PRELOAD_ORDER = [
  ShowsPage,
  StatsPage,
  NewShowPage,
  SettingsPage,
  ShowDetailPage,
  EditShowPage,
  AnnualReviewPage,
  DraftsPage,
  DataManagePage,
  CategoryManagePage,
  CityVenueManagePage,
  LanguageManagePage,
  TicketChannelManagePage,
  RecycleBinPage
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
  const [seedReady, setSeedReady] = useState(false)
  const [dataReady, setDataReady] = useState(false)
  const [pagesReady, setPagesReady] = useState(false)
  const [homeReady, setHomeReady] = useState(false)
  const handleHomeReady = useCallback(() => setHomeReady(true), [])
  const handleSplashDone = useCallback(() => setSplashDone(true), [])

  useEffect(() => {
    const stored = localStorage.getItem('showarchive-theme')
    applyTheme(stored === 'light' ? 'light' : 'dark')
  }, [])

  // 先补齐默认数据，再让首页和各页面订阅共享缓存；
  // 在数据全部产出前，启动幕布保持关闭。
  useEffect(() => {
    let cancelled = false
    const run = async () => {
      try {
        await seedIfEmpty()
      } catch {
        // 即使默认数据补齐失败也继续启动，避免幕布永久停留
      }
      if (cancelled) return
      setSeedReady(true)

      try {
        await Promise.all([preloadReferenceCache(), preloadLiveCache()])
      } catch {
        // 单次预取失败不影响后续正常读取
      }
      if (!cancelled) setDataReady(true)
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [])

  // 启动幕布关闭期间逐个加载所有路由模块，并主动让出事件循环；
  // 完成后所有页面组件都可同步渲染，不再出现“加载中”或空白页面。
  useEffect(() => {
    let cancelled = false
    const run = async () => {
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0))
      for (const page of PAGE_PRELOAD_ORDER) {
        if (cancelled) return
        try {
          await page.preload()
        } catch {
          // 极少数离线异常下仍允许继续，避免启动被单个页面卡死
        }
        if (cancelled) return
        await new Promise<void>((resolve) => window.setTimeout(resolve, 0))
      }
      if (!cancelled) setPagesReady(true)
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [])

  // iOS 独立模式冷启动时，WebKit 可能先用偏矮的视口布局、底部露出黑边；
  // 趁启动页幕布仍盖着屏幕时，对全高外壳做 display 翻转 + 同步重排，
  // 强制 WebKit 重算视口到真实全屏（启动页不透明，翻转不可见）。
  useEffect(() => {
    if (
      !seedReady ||
      typeof window === 'undefined' ||
      !window.matchMedia('(display-mode: standalone)').matches
    ) {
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
  }, [seedReady])

  const appReady = seedReady && dataReady && pagesReady && homeReady

  return (
    <>
      {!splashDone && <Splash onDone={handleSplashDone} ready={appReady} />}
      {seedReady && (
        <BrowserRouter basename={routerBasename}>
          <RouteTracker />
          <ScrollToTop />
          {/* 启动页结束后检查是否有需要提醒的演出（每天首次冷启动弹一次） */}
          {splashDone && <ReminderGate />}
          {splashDone && <AnnualReviewReminder />}
          <ToastProvider>
            <DefaultCategoryMigrationGate />
            <Routes>
              <Route element={<Layout onHomeReady={handleHomeReady} />}>
                <Route index element={<></>} />
                <Route path="shows" element={<ShowsPage.Route />} />
                <Route path="drafts" element={<DraftsPage.Route />} />
                <Route path="shows/:id" element={<ShowDetailPage.Route />} />
                <Route path="shows/:id/edit" element={<EditShowPage.Route />} />
                <Route path="new" element={<NewShowPage.Route />} />
                <Route path="stats" element={<StatsPage.Route />} />
                <Route path="settings" element={<SettingsPage.Route />} />
                <Route path="settings/data" element={<DataManagePage.Route />} />
                <Route path="settings/categories" element={<CategoryManagePage.Route />} />
                <Route path="settings/cities-venues" element={<CityVenueManagePage.Route />} />
                <Route path="settings/languages" element={<LanguageManagePage.Route />} />
                <Route path="settings/channels" element={<TicketChannelManagePage.Route />} />
                <Route path="settings/recycle-bin" element={<RecycleBinPage.Route />} />
                <Route path="review/:year" element={<AnnualReviewPage.Route />} />
              </Route>
            </Routes>
          </ToastProvider>
        </BrowserRouter>
      )}
    </>
  )
}
