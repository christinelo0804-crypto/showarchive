import { Link } from 'react-router-dom'
import { useEffect, useMemo, useRef, useState } from 'react'
import { db } from '../db/db'
import { activeShows } from '../db/repositories'
import { EmptyState, PageHeader } from '../components/ui'
import { PosterCard } from '../components/PosterCard'
import { useCachedLiveQuery } from '../lib/liveCache'
import type { Show } from '../types'

/**
 * 网格模式排序：按演出时间倒序（日期 + 场次时间，近的在前、远的在后）。
 * 同一天内晚场排在早场前；没填时间的排在同日有时间的后面。
 * 时间完全相同时用 id 兜底，保证顺序稳定（不依赖底层查询的返回顺序）。
 */
function compareByShowTimeDesc(a: Show, b: Show): number {
  const keyA = `${a.date} ${a.time ?? ''}`
  const keyB = `${b.date} ${b.time ?? ''}`
  if (keyA !== keyB) return keyA < keyB ? 1 : -1
  if (a.id === b.id) return 0
  return a.id < b.id ? 1 : -1
}

export default function HomePage({ onReady }: { onReady?: () => void }) {
  const shows = useCachedLiveQuery('shows:active', () => activeShows())
  const categories = useCachedLiveQuery('categories', () => db.categories.toArray())
  const onReadyRef = useRef(onReady)
  onReadyRef.current = onReady
  const [wallStyle, setWallStyle] = useState<'grid' | 'masonry'>(() => {
    try {
      return localStorage.getItem('showarchive-wall') === 'masonry' ? 'masonry' : 'grid'
    } catch {
      return 'grid'
    }
  })
  const [yearFilter, setYearFilter] = useState<string>('all')
  const [yearMenuOpen, setYearMenuOpen] = useState(false)
  const yearMenuRef = useRef<HTMLSpanElement | null>(null)

  // 启动幕布等待首页数据与首屏海报全部解码后再打开，保证第一眼就是完整页面。
  useEffect(() => {
    if (shows === undefined || categories === undefined) return
    let cancelled = false
    const finish = async () => {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
      try {
        await document.fonts?.ready
      } catch {
        // 字体 API 不可用时不影响首页显示
      }
      const images = [
        ...document.querySelectorAll<HTMLImageElement>(
          '.poster-wall img, .poster-wall-masonry img'
        )
      ]
        .filter((image) => image.loading !== 'lazy')
        .slice(0, 12)
      await Promise.all(
        images.map(async (image) => {
          if (!image.complete) {
            await new Promise<void>((resolve) => {
              const done = () => resolve()
              image.addEventListener('load', done, { once: true })
              image.addEventListener('error', done, { once: true })
              window.setTimeout(done, 1200)
            })
          }
          try {
            await image.decode?.()
          } catch {
            // 单张图片损坏时仍允许首页继续显示
          }
        })
      )
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
      if (!cancelled) onReadyRef.current?.()
    }
    void finish()
    return () => {
      cancelled = true
    }
  }, [shows, categories])

  /** 年份候选：只列有演出的年份，从新到旧 */
  const yearOptions = useMemo(
    () =>
      shows
        ? [...new Set(shows.map((s) => s.date.slice(0, 4)))].filter(Boolean).sort().reverse()
        : [],
    [shows]
  )
  // 数据变化后，原先选中的年份可能已经没有演出：回落到「全部年份」
  const activeYear = yearFilter !== 'all' && yearOptions.includes(yearFilter) ? yearFilter : 'all'
  const filteredShows = useMemo(
    () =>
      shows
        ? activeYear === 'all'
          ? shows
          : shows.filter((s) => s.date.slice(0, 4) === activeYear)
        : shows,
    [shows, activeYear]
  )

  // 只有网格模式按「演出日期 + 场次时间」倒序；瀑布流仍用 activeShows() 的原始顺序
  const gridShows = useMemo(
    () => (filteredShows ? [...filteredShows].sort(compareByShowTimeDesc) : filteredShows),
    [filteredShows]
  )
  const masonryColumns = useMemo(() => {
    const columns: Show[][] = [[], []]
    const heights = [0, 0]
    for (const show of filteredShows ?? []) {
      const aspect =
        show.poster?.width && show.poster?.height
          ? show.poster.width / show.poster.height
          : 2 / 3
      const col = heights[0] <= heights[1] ? 0 : 1
      columns[col].push(show)
      heights[col] += 1 / aspect
    }
    return columns
  }, [filteredShows])

  // 年份下拉：点击外部或按 Esc 关闭
  useEffect(() => {
    if (!yearMenuOpen) return
    const onDocClick = (e: globalThis.MouseEvent) => {
      if (yearMenuRef.current && !yearMenuRef.current.contains(e.target as Node)) {
        setYearMenuOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setYearMenuOpen(false)
    }
    document.addEventListener('mousedown', onDocClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDocClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [yearMenuOpen])

  const categoryNameMap = useMemo(
    () => new Map((categories ?? []).map((c) => [c.id, c.name])),
    [categories]
  )
  const categoryNameOf = (id?: string) => (id ? categoryNameMap.get(id) ?? '' : '')

  function switchWall(next: 'grid' | 'masonry') {
    setWallStyle(next)
    try {
      localStorage.setItem('showarchive-wall', next)
    } catch {
      // 存储不可用时仅本次生效
    }
  }

  return (
    <div className="page">
      <PageHeader
        eyebrow="ShowArchive"
        title="我的观演档案"
        topAction={
          yearOptions.length > 0 ? (
            <span className="home-year-wrap" ref={yearMenuRef}>
              <button
                type="button"
                className={`home-year ${activeYear === 'all' ? 'idle' : ''}`}
                onClick={() => setYearMenuOpen((o) => !o)}
                aria-haspopup="listbox"
                aria-expanded={yearMenuOpen}
                aria-label="按年份筛选海报墙"
              >
                {activeYear === 'all' ? '全部年份' : `${activeYear} 年`}
                <span className="calendar-year-chev">▾</span>
              </button>
              {yearMenuOpen && (
                <span className="calendar-year-menu" role="listbox" aria-label="年份">
                  <button
                    type="button"
                    role="option"
                    aria-selected={activeYear === 'all'}
                    className={`calendar-year-opt ${activeYear === 'all' ? 'on' : ''}`}
                    onClick={() => {
                      setYearFilter('all')
                      setYearMenuOpen(false)
                    }}
                  >
                    全部年份
                  </button>
                  {yearOptions.map((y) => (
                    <button
                      key={y}
                      type="button"
                      role="option"
                      aria-selected={activeYear === y}
                      className={`calendar-year-opt ${activeYear === y ? 'on' : ''}`}
                      onClick={() => {
                        setYearFilter(y)
                        setYearMenuOpen(false)
                      }}
                    >
                      {y} 年
                    </button>
                  ))}
                </span>
              )}
            </span>
          ) : undefined
        }
        action={
          <div className="wall-toggle">
            <button
              type="button"
              className={`wall-toggle-btn ${wallStyle === 'grid' ? 'wall-toggle-active' : ''}`}
              onClick={() => switchWall('grid')}
            >
              网格
            </button>
            <button
              type="button"
              className={`wall-toggle-btn ${wallStyle === 'masonry' ? 'wall-toggle-active' : ''}`}
              onClick={() => switchWall('masonry')}
            >
              瀑布流
            </button>
          </div>
        }
      />
      {!shows ? (
        <p className="muted">读取中…</p>
      ) : shows.length === 0 ? (
        <EmptyState title="还没有任何记录" hint="从第一场演出开始，建立你的观演档案馆。">
          <Link className="btn btn-primary" to="/new">
            记录第一场
          </Link>
        </EmptyState>
      ) : (
        wallStyle === 'grid' ? (
          <div className="poster-wall">
            {gridShows?.map((show, index) => (
              <PosterCard
                key={show.id}
                show={show}
                variant="grid"
                categoryName={categoryNameOf(show.categoryLevel1Id)}
                eager={index < 10}
              />
            ))}
          </div>
        ) : (
          <div className="poster-wall-masonry">
            {masonryColumns.map((column, i) => (
              <div key={i} className="masonry-col">
                {column.map((show, index) => (
                  <PosterCard
                    key={show.id}
                    show={show}
                    variant="masonry"
                    categoryName={categoryNameOf(show.categoryLevel1Id)}
                    eager={index < 4}
                  />
                ))}
              </div>
            ))}
          </div>
        )
      )}
    </div>
  )
}
