import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate, useParams } from 'react-router-dom'
import { db } from '../db/db'
import { activeShows } from '../db/repositories'
import { useCachedLiveQuery } from '../lib/liveCache'
import {
  buildAnnualReview,
  pickEvenlySpacedIndices,
  type AnnualReview,
  type ReviewKeepsake,
  type ReviewNamedCount,
  type ReviewLookups
} from '../lib/annualReview'
import { createReviewPosterBlob } from '../lib/reviewPoster'
import { formatMoney, formatRatio } from '../lib/format'
import { coverColors } from '../lib/posterCover'
import { DOT_BASE_SIZE, DOT_TIERS, dotTierOf } from '../components/CityMap'
import { ImagePreview } from '../components/ImagePreview'
import { PosterThumb } from '../components/PosterThumb'
import { MAP_DEFAULT_VIEW, cityMapPoint, matchMapCity } from '../lib/mapGeo'
import { WORLD_LAND_PATH } from '../lib/worldMapPath'
import type { Show } from '../types'

// 与统计页深色模式饼图使用同一组琥珀色阶
const CATEGORY_COLORS = [
  '#d9a05b',
  'rgba(217, 160, 91, 0.72)',
  'rgba(217, 160, 91, 0.5)',
  'rgba(217, 160, 91, 0.34)',
  'rgba(217, 160, 91, 0.24)',
  'rgba(217, 160, 91, 0.18)'
]
const REVIEW_MAP_LEGEND_SIZES = [6, 8, 10, 13] as const

/**
 * 年度回顾城市屏里的静态东亚地图。
 * 以 390px 手机的正文宽度（320px 地图内宽）为基准换算圆点半径，
 * 与「我的演出 → 地图」在同一屏幕尺寸下的四档视觉大小保持一致。
 */
const REVIEW_MAP_DOT_BASE_RADIUS =
  DOT_BASE_SIZE / 2 / (320 / MAP_DEFAULT_VIEW.w)

interface ReviewMapPoint {
  name: string
  mapName: string
  count: number
  x: number
  y: number
  delay: number
}

function buildReviewMapPoints(cities: ReviewNamedCount[]): ReviewMapPoint[] {
  const view = MAP_DEFAULT_VIEW
  const points: Array<Omit<ReviewMapPoint, 'delay'>> = []

  for (const entry of cities) {
    const city = matchMapCity(entry.name)
    if (!city) continue
    const point = cityMapPoint(city)
    if (
      point.x < view.x ||
      point.x > view.x + view.w ||
      point.y < view.y ||
      point.y > view.y + view.h
    ) {
      continue
    }
    points.push({
      name: entry.name,
      mapName: city.name,
      count: entry.count,
      x: point.x,
      y: point.y
    })
  }

  // 场次少的先亮；同场次按经度从西到东，让最高场次的城市最后落下。
  points.sort((a, b) => a.count - b.count || a.x - b.x)
  const stagger =
    points.length <= 9 ? 0.18 : 1.35 / Math.max(1, points.length - 1)
  return points.map((point, index) => ({
    ...point,
    delay: 0.45 + index * stagger
  }))
}

function selectCoverGhostPosters(review: AnnualReview): AnnualReview['posterWall'] {
  const normalized = (title: string) => title.trim() || '未命名'
  const firstShowByTitle = new Map<string, string>()
  for (const show of review.shows) {
    const title = normalized(show.title)
    const key = `${show.date} ${show.time ?? ''}`
    const prev = firstShowByTitle.get(title)
    if (prev == null || key < prev) firstShowByTitle.set(title, key)
  }

  const chronological = [...review.posterWall].sort((a, b) => {
    const titleA = normalized(a.title)
    const titleB = normalized(b.title)
    const keyA = firstShowByTitle.get(titleA) ?? ''
    const keyB = firstShowByTitle.get(titleB) ?? ''
    if (keyA !== keyB) return keyA < keyB ? -1 : 1
    return titleA.localeCompare(titleB, 'zh-CN')
  })

  return pickEvenlySpacedIndices(chronological.length).map((index) => chronological[index])
}

interface SlideDef {
  id: string
  tone?: 'warm' | 'rose' | 'blue'
  center?: boolean
  backdrop?: ReactNode
  content: ReactNode
}

function monthDay(date: string): string {
  const [, m, d] = date.split('-')
  return `${Number(m)} 月 ${Number(d)} 日`
}

/** 回顾里用到的海报缩略图：有海报用海报（沿用现有裁切规则），没海报用自动封面 */
function ReviewPoster({
  show,
  kind,
  categoryName,
  style
}: {
  show: Show
  kind: 'xs' | 'sm' | 'lg' | 'fill'
  categoryName: string
  style?: CSSProperties
}) {
  if (show.poster) {
    return (
      <span className={`review-poster review-poster-${kind}`} style={style}>
        <PosterThumb
          poster={show.poster}
          posterCrop={show.posterCrop}
          title={show.title}
          className="review-poster-img"
        />
      </span>
    )
  }
  const [a, b] = coverColors(show.title, categoryName)
  return (
    <span
      className={`review-poster review-poster-${kind}`}
      style={{ background: `linear-gradient(155deg, ${a}, ${b})`, ...style }}
    >
      <span className="review-poster-title">{show.title}</span>
    </span>
  )
}

/** 记录与影像：一条可循环的胶片轨道，静态时居中展示 */
function ReviewFilmRow({
  images,
  reverse = false,
  animated,
  speed
}: {
  images: ReviewKeepsake[]
  reverse?: boolean
  animated: boolean
  speed: number
}) {
  if (images.length === 0) return null
  const copies = animated ? [0, 1, 2] : [0]
  const sequenceWidth = images.length * 112
  const duration = Math.max(24, sequenceWidth / speed)

  return (
    <div className="review-film-row" aria-hidden="true">
      <div className="review-film-window">
        <div
          className={`review-film-track${reverse ? ' reverse' : ''}${
            animated ? ' is-animating' : ' is-static'
          }`}
          style={
            animated
              ? ({
                  '--film-end': `-${sequenceWidth}px`,
                  '--film-duration': `${duration.toFixed(1)}s`
                } as CSSProperties)
              : undefined
          }
        >
          {copies.map((copy) => (
            <div className="review-film-sequence" key={copy}>
              {images.map((image) => (
                <span className="review-film-frame" key={`${image.key}-${copy}`}>
                  <ImagePreview asset={image.asset} className="review-film-img" preferThumb />
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

/** 每个幕布图标 = 一场演出；底部中间微微拉开，缝里一点暖光 */
function CurtainIcon({ status, index }: { status: Show['status']; index: number }) {
  return (
    <svg
      className={`review-curtain ${status}`}
      viewBox="0 0 32 32"
      aria-hidden="true"
      style={{ '--i': index } as CSSProperties}
    >
      <rect className="valance" x="2" y="4" width="28" height="3.6" rx="1.8" />
      <path className="drape" d="M3.5 7.6 H15.6 V13.2 C15.6 19.2 14 24 11.5 28.5 H3.5 Z" />
      <path className="drape" d="M28.5 7.6 H16.4 V13.2 C16.4 19.2 18 24 20.5 28.5 H28.5 Z" />
      <path className="fold" d="M7.3 10 C7.1 15 6.7 21 5.8 26" />
      <path className="fold" d="M24.7 10 C24.9 15 25.3 21 26.2 26" />
      <circle className="glow" cx="16" cy="24.6" r="1.35" />
    </svg>
  )
}

/** 仅用于花费屏的大字金额：进入该屏时从 0 滚到实际金额 */
function CountUpMoney({ value, active }: { value: number; active: boolean }) {
  const [display, setDisplay] = useState(0)
  useEffect(() => {
    if (!active) {
      setDisplay(0)
      return
    }
    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduced) {
      setDisplay(value)
      return
    }
    let raf = 0
    const duration = 1400
    const start = performance.now()
    setDisplay(0)
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration)
      if (t >= 1) {
        setDisplay(value)
        return
      }
      const eased = 1 - Math.pow(1 - t, 3)
      setDisplay(Math.round(value * eased))
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [active, value])
  return <>{formatMoney(Number.isInteger(display) ? display : Number(display.toFixed(2)))}</>
}

export default function AnnualReviewPage() {
  const { year: yearParam } = useParams()
  const year = Number(yearParam)
  const navigate = useNavigate()

  const shows = useCachedLiveQuery('shows:active', () => activeShows())
  const categories = useCachedLiveQuery('categories', () => db.categories.toArray())
  const cities = useCachedLiveQuery('cities', () => db.cities.toArray())
  const venues = useCachedLiveQuery('venues', () => db.venues.toArray())
  const languages = useCachedLiveQuery('languages', () => db.languages.toArray())

  const lookups = useMemo<ReviewLookups>(
    () => ({
      categoryNames: new Map((categories ?? []).map((c) => [c.id, c.name])),
      cityNames: new Map((cities ?? []).map((c) => [c.id, c.name])),
      venueNames: new Map((venues ?? []).map((v) => [v.id, v.name])),
      languageNames: new Map((languages ?? []).map((l) => [l.id, l.name]))
    }),
    [categories, cities, venues, languages]
  )

  const loading = !shows || !categories || !cities || !venues || !languages
  const review = useMemo<AnnualReview | null>(() => {
    if (loading || !shows) return null
    if (!Number.isFinite(year)) return null
    return buildAnnualReview(shows, year, lookups)
  }, [loading, shows, year, lookups])

  const scrollRef = useRef<HTMLDivElement | null>(null)
  const [active, setActive] = useState(0)
  const [posterBlob, setPosterBlob] = useState<Blob | null>(null)
  const [posterError, setPosterError] = useState(false)
  const [sharing, setSharing] = useState(false)

  // 锁定背后的页面滚动；关闭时恢复
  useEffect(() => {
    const main = document.querySelector<HTMLElement>('.app-main')
    const prevMain = main?.style.overflow ?? ''
    const prevBody = document.body.style.overflow
    if (main) main.style.overflow = 'hidden'
    document.body.style.overflow = 'hidden'
    return () => {
      if (main) main.style.overflow = prevMain
      document.body.style.overflow = prevBody
    }
  }, [])

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 })
    setActive(0)
  }, [year])

  // 进页面后在后台生成分享长图，避免点按钮时再等
  useEffect(() => {
    if (!review) return
    let cancelled = false
    setPosterBlob(null)
    setPosterError(false)
    const timer = window.setTimeout(() => {
      createReviewPosterBlob(review)
        .then((blob) => {
          if (!cancelled) setPosterBlob(blob)
        })
        .catch(() => {
          if (!cancelled) setPosterError(true)
        })
    }, 250)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [review])

  const categoryNameOf = (show: Show) => lookups.categoryNames.get(show.categoryLevel1Id) ?? ''
  const cityNameOf = (show: Show) => lookups.cityNames.get(show.cityId) ?? '未知城市'
  const venueNameOf = (show: Show) => lookups.venueNames.get(show.venueId) ?? '未知场地'

  // ---------- 组装各屏 ----------
  const slides: SlideDef[] = []
  if (review) {
    const coverGhostPosters = selectCoverGhostPosters(review)

    slides.push({
      id: 'cover',
      tone: 'warm',
      backdrop: (
        <div className="review-cover-atmosphere" aria-hidden="true">
          <div className="review-cover-beam" />
          <div className="review-cover-posters">
            {coverGhostPosters.map((item, i) => (
              <div
                className={`review-cover-ghost review-cover-ghost-${i + 1}`}
                key={item.title}
              >
                <ReviewPoster
                  show={item.show}
                  kind="fill"
                  categoryName={item.categoryName}
                />
              </div>
            ))}
          </div>
          <div className="review-cover-floor" />
        </div>
      ),
      content: (
        <div className="review-cover">
          <p className="review-kicker">Year in Review</p>
          <div className="review-cover-year">{review.year}</div>
          <h1 className="review-cover-copy">
            你的年度
            <br />
            观演档案
          </h1>
          <div className="review-cover-bottom">
            <div className="review-swipe-guide" aria-hidden="true">
              {[2, 1, 0].map((i) => (
                <svg
                  key={i}
                  viewBox="0 0 16 10"
                  style={{ '--d': `${(0.55 + i * 0.18).toFixed(2)}s` } as CSSProperties}
                >
                  <path d="M2 8 L8 2 L14 8" />
                </svg>
              ))}
            </div>
            <p className="review-cover-foot">ShowArchive · 私人档案</p>
          </div>
        </div>
      )
    })

    const first = review.firstShow
    slides.push({
      id: 'first',
      tone: 'warm',
      content: (
        <>
          <p className="review-kicker">The First</p>
          <h2 className="review-edge-headline">
            {review.year} 观演之旅的开场，
            <br />
            是<span className="hl">《{first.title}》</span>。
          </h2>
          <div className="review-edge-card">
            <ReviewPoster show={first} kind="lg" categoryName={categoryNameOf(first)} />
            <div className="review-edge-meta">
              <span className="tag">第一场</span>
              <div className="date">{monthDay(first.date)}</div>
              <div className="venue">
                {cityNameOf(first)} · {venueNameOf(first)}
              </div>
            </div>
          </div>
        </>
      )
    })

    const delta = review.total - review.prevYearTotal
    const compare = !review.hasEarlierHistory
      ? '这是你的第一份年度档案。'
      : delta > 0
        ? `比 ${review.year - 1} 年多 ${delta} 场。`
        : delta < 0
          ? `比 ${review.year - 1} 年少了 ${-delta} 场。`
          : `和 ${review.year - 1} 年一样多。`
    const curtainCols = review.total <= 18 ? 9 : review.total <= 40 ? 10 : 12
    slides.push({
      id: 'overview',
      content: (
        <>
          <p className="review-kicker">Overview</p>
          <h2 className="review-lead">
            幕布为你
            <br />
            拉开了 <span className="num">{review.total}</span> 次。
          </h2>
          <p className="review-subcopy">{compare}</p>
          <div
            className="review-curtain-grid"
            style={{ gridTemplateColumns: `repeat(${curtainCols}, 1fr)` }}
          >
            {review.shows.map((s, i) => (
              <CurtainIcon key={s.id} status={s.status} index={i} />
            ))}
          </div>
          <div className="review-status-row">
            {review.watched > 0 && (
              <span>
                已观看<b>{review.watched}</b>
              </span>
            )}
            {review.upcoming > 0 && (
              <span>
                待观看<b>{review.upcoming}</b>
              </span>
            )}
            {review.expired > 0 && (
              <span>
                已过期<b>{review.expired}</b>
              </span>
            )}
          </div>
        </>
      )
    })

    // 列出本年度全部城市（不截断）；地图在上、全量清单以两列排在下方，整屏垂直居中
    const allCities = review.cities
    const cityMax = allCities[0]?.count ?? 1
    const newCityNames = review.newCities.slice(0, 3)
    const mapPoints = buildReviewMapPoints(allCities)
    slides.push({
      id: 'cities',
      tone: 'rose',
      center: true,
      content: (
        <>
          <p className="review-kicker">Cities</p>
          <h2 className="review-lead">
            你的掌声，
            <br />
            落在 <span className="num">{review.cityCount}</span> 座城市。
          </h2>
          <div
            className="review-city-map"
            role="img"
            aria-label={`${review.year} 年东亚城市地图，点亮 ${mapPoints.length} 座城市`}
          >
            <svg
              viewBox={`${MAP_DEFAULT_VIEW.x} ${MAP_DEFAULT_VIEW.y} ${MAP_DEFAULT_VIEW.w} ${MAP_DEFAULT_VIEW.h}`}
              preserveAspectRatio="xMidYMid meet"
              aria-hidden="true"
            >
              <path className="review-city-map-land" d={WORLD_LAND_PATH} />
              {mapPoints.map((point) => {
                const tier = dotTierOf(point.count)
                const radius = REVIEW_MAP_DOT_BASE_RADIUS * tier.scale
                return (
                  <g
                    key={`${point.name}-${point.mapName}`}
                    className="review-city-map-mark"
                    data-city={point.name}
                    style={{ '--d': `${point.delay}s` } as CSSProperties}
                  >
                    {tier.glow && (
                      <circle
                        className="review-city-map-glow"
                        cx={point.x}
                        cy={point.y}
                        r={radius * 1.9}
                      />
                    )}
                    {tier.glow && (
                      <circle
                        className="review-city-map-ring"
                        cx={point.x}
                        cy={point.y}
                        r={radius * 1.22}
                      />
                    )}
                    <circle
                      className="review-city-map-dot"
                      cx={point.x}
                      cy={point.y}
                      r={radius}
                      opacity={tier.opacity}
                    />
                  </g>
                )
              })}
            </svg>
          </div>
          <div className="review-city-map-legend" aria-label="圆点场次图例">
            {DOT_TIERS.map((tier, i) => (
              <span key={tier.label}>
                <i
                  style={{
                    width: `${REVIEW_MAP_LEGEND_SIZES[i]}px`,
                    height: `${REVIEW_MAP_LEGEND_SIZES[i]}px`
                  }}
                />
                {tier.label}
              </span>
            ))}
          </div>
          <div className="review-city-list two-col">
            {allCities.map((c, i) => (
              <div
                className="review-city-row"
                key={c.name}
                style={{ '--i': i } as CSSProperties}
              >
                <span>{c.name}</span>
                <span className="bar">
                  <i style={{ width: `${(c.count / cityMax) * 100}%` }} />
                </span>
                <b>{c.count}</b>
              </div>
            ))}
          </div>
          <p className="review-subcopy">
            {review.newCities.length > 0 && (
              <>
                今年第一次在这里看演出：
                <b>
                  {newCityNames.join('、')}
                  {review.newCities.length > 3 ? ` 等 ${review.newCities.length} 座` : ''}
                </b>
                。
                <br />
              </>
            )}
            有些城市，因为一场演出，成了这段观演旅程的新坐标。
          </p>
        </>
      )
    })

    if (review.topVenue) {
      const venueMax = review.topVenue.count || 1
      slides.push({
        id: 'venues',
        content: (
          <>
            <p className="review-kicker">Your Stages</p>
            <h2 className="review-lead">
              最常去的地方，
              <br />
              是<span className="hl">{review.topVenue.name}</span>。
            </h2>
            <p className="review-subcopy gap-bottom">熟悉的路，慢慢走成了仪式。场馆TOP 5：</p>
            <div className="review-rank-list">
              {review.venues.map((v, i) => (
                <div
                  className="review-rank-row"
                  key={v.name}
                  style={{ '--i': i } as CSSProperties}
                >
                  <span className="no">{String(i + 1).padStart(2, '0')}</span>
                  <span className="name">{v.name}</span>
                  <span className="count">{v.count} 场</span>
                  <span className="barline">
                    <i style={{ width: `${(v.count / venueMax) * 100}%` }} />
                  </span>
                </div>
              ))}
            </div>
          </>
        )
      })
    }

    if (review.total >= 2 && review.topCategory) {
      const catTotal = review.categories.reduce((sum, c) => sum + c.count, 0) || 1
      const catColor = new Map(
        review.categories.map((c, i) => [c.name, CATEGORY_COLORS[i % CATEGORY_COLORS.length]])
      )
      // 渐变从 12 点方向顺时针按占比「从大到小」排；
      // 展开遮罩从 12 点方向逆时针露出，于是视觉顺序是「从少到多依次展开」
      const chartCats = [...review.categories].sort(
        (a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN')
      )
      let acc = 0
      const stops = chartCats
        .map((c) => {
          const start = (acc / catTotal) * 100
          acc += c.count
          const end = (acc / catTotal) * 100
          return `${catColor.get(c.name)} ${start.toFixed(2)}% ${end.toFixed(2)}%`
        })
        .join(', ')
      slides.push({
        id: 'categories',
        tone: 'rose',
        content: (
          <>
            <p className="review-kicker">What You Watched</p>
            <h2 className="review-lead">
              最关注的类别，
              <br />
              是<span className="hl">{review.topCategory.name}</span>。
            </h2>
            <div className="review-cat-layout">
              <div className="review-donut-wrap">
                <div className="review-donut" style={{ background: `conic-gradient(${stops})` }}>
                  <b>{review.topCategory.pct}%</b>
                </div>
                <div className="review-cat-legend">
                  {review.categories.map((c, i) => (
                    <div
                      className="review-cat-row"
                      key={c.name}
                      style={{ '--i': i } as CSSProperties}
                    >
                      <span
                        className="dot"
                        style={{ background: catColor.get(c.name) }}
                      />
                      <span>{c.name}</span>
                      <span className="val">{c.count}</span>
                    </div>
                  ))}
                </div>
              </div>
              <p className="review-subcopy">
                这一年，{review.topCategory.name} 是你最常翻到的那一页。
              </p>
            </div>
          </>
        )
      })
    }

    if (review.languages) {
      slides.push({
        id: 'languages',
        tone: 'blue',
        center: true,
        content: (
          <>
            <p className="review-kicker">Languages</p>
            <h2 className="review-lead">
              <span className="num">{review.languageCount}</span>种不同的语言，
              <br />
              相同的热爱。
            </h2>
            <div className={`review-lang-bars${review.languages.length > 8 ? ' compact' : ''}`}>
              {review.languages.map((l, i) => (
                <div
                  className="review-lang-row"
                  key={l.name}
                  style={{ '--i': i } as CSSProperties}
                >
                  <span className="name" title={l.name}>
                    {l.name}
                  </span>
                  <span className="bar">
                    <i style={{ width: `${l.pct}%` }} />
                  </span>
                  <span className="val">
                    {l.count} 场<span>{l.pct}%</span>
                  </span>
                </div>
              ))}
            </div>
          </>
        )
      })
    }

    if (review.total >= 3 && review.busiest) {
      const monthMax = Math.max(...review.months)
      slides.push({
        id: 'months',
        content: (
          <>
            <p className="review-kicker">The Year in Months</p>
            <h2 className="review-lead">
              <span className="num">{review.busiest.month}</span> 月，
              <br />
              你走进场馆 <span className="num">{review.busiest.count}</span> 次。
            </h2>
            <div className="review-months">
              {review.months.map((n, idx) => (
                <div
                  className={`review-month ${idx + 1 === review.busiest!.month ? 'max' : ''}`}
                  key={idx}
                  style={{ '--i': idx } as CSSProperties}
                >
                  {idx + 1 === review.busiest!.month && <b>{n}</b>}
                  <i style={{ height: `${n === 0 ? 2 : (n / monthMax) * 132}px` }} />
                  <span>{idx + 1}</span>
                </div>
              ))}
            </div>
            <p className="review-subcopy">也许那个月，你比平时更需要一个可以坐下来的地方。</p>
          </>
        )
      })
    }

    // ⑧ 剧目与重刷（有重刷 / 没有重刷 共用一屏）
    if (review.rewatchTitles.length > 0) {
      const rewatch = review.rewatchTitles
      const bigMode = rewatch.length <= 2
      const shown = rewatch.slice(0, 6)
      slides.push({
        id: 'plays',
        content: (
          <>
            <p className="review-kicker">Plays</p>
            <h2 className="review-lead">
              有些故事，
              <br />
              你愿意<span className="hl">再听一遍</span>。
            </h2>
            <p className="review-subcopy gap-bottom">
              {bigMode
                ? `今年看了 ${review.total} 场演出，其中 ${review.firstTimeShowCount} 场是第一次看。`
                : `今年重刷了 ${rewatch.length} 部，多看了 ${review.rewatchExtraCount} 场。`}
            </p>
            {bigMode ? (
              <div className="review-rewatch-grid">
                {shown.map((r, i) => (
                  <div
                    className="review-rewatch-card"
                    key={r.title}
                    style={{ '--i': i } as CSSProperties}
                  >
                    <ReviewPoster show={r.show} kind="lg" categoryName={categoryNameOf(r.show)} />
                    <span className="show">《{r.title}》</span>
                    <span className="times">
                      {r.count}
                      <span>次</span>
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <>
                <div className="review-rewatch-mini-grid">
                  {shown.map((r, i) => (
                    <div
                      className="review-rewatch-mini"
                      key={r.title}
                      style={{ '--i': i } as CSSProperties}
                    >
                      <ReviewPoster show={r.show} kind="sm" categoryName={categoryNameOf(r.show)} />
                      <div className="meta">
                        <span className="name">《{r.title}》</span>
                        <span className="times">×{r.count} 次</span>
                      </div>
                    </div>
                  ))}
                </div>
                {rewatch.length > 6 && (
                  <p className="review-more-note">另有 {rewatch.length - 6} 部重刷未列出。</p>
                )}
              </>
            )}
          </>
        )
      })
    } else {
      const firstTimes = review.firstTimeShows
      const ftCount = review.firstTimeShowCount
      const gridShows = (ftCount > 0 ? firstTimes : review.shows).slice(0, 12)
      const withNames = ftCount > 0 && ftCount <= 6
      slides.push({
        id: 'plays',
        content: (
          <>
            <p className="review-kicker">New Plays</p>
            <h2 className="review-lead">
              {ftCount > 0 ? (
                <>
                  今年有 <span className="num">{ftCount}</span> 场，
                  <br />
                  是第一次遇见。
                </>
              ) : (
                <>
                  今年看了 <span className="num">{review.total}</span> 场演出。
                </>
              )}
            </h2>
            <p className="review-subcopy gap-bottom">
              今年看了 {review.total} 场演出，没有重复观看。
            </p>
            <div className={`review-new-grid${withNames ? '' : ' four'}`}>
              {gridShows.map((show, i) =>
                withNames ? (
                  <div
                    className="review-new-card"
                    key={show.id}
                    style={{ '--i': i } as CSSProperties}
                  >
                    <ReviewPoster show={show} kind="fill" categoryName={categoryNameOf(show)} />
                    <span className="name">《{show.title}》</span>
                  </div>
                ) : (
                  <ReviewPoster
                    key={show.id}
                    show={show}
                    kind="fill"
                    categoryName={categoryNameOf(show)}
                    style={{ '--i': i } as CSSProperties}
                  />
                )
              )}
            </div>
            {(ftCount > 12 || (ftCount === 0 && review.total > 12)) && (
              <p className="review-more-note">
                共 {ftCount > 0 ? ftCount : review.total} 场，展示最近 12 场。
              </p>
            )}
          </>
        )
      })
    }

    if (review.rating) {
      const { rating } = review
      const topScore = rating.top[0]?.score
      slides.push({
        id: 'rating',
        content: (
          <>
            <p className="review-kicker">Your Ratings</p>
            <h2 className="review-lead">
              喜欢这件事，
              <br />
              你用<span className="num">{rating.count}</span>次打分记了下来。
            </h2>
            <p className="review-subcopy gap-bottom">
              平均 {rating.avg.toFixed(1)} 分 · {rating.fullCount} 次满分。评分TOP 5：
            </p>
            <div className="review-show-rows">
              {rating.top.map(({ show, score }, i) => (
                <div
                  className={`review-show-row${score === topScore ? ' best' : ''}`}
                  key={show.id}
                  style={{ '--i': i } as CSSProperties}
                >
                  <ReviewPoster show={show} kind="xs" categoryName={categoryNameOf(show)} />
                  <span className="title">《{show.title}》</span>
                  <span className="score">{score.toFixed(1)}</span>
                </div>
              ))}
            </div>
          </>
        )
      })
    }

    if (review.spend) {
      const spend = review.spend
      const avg = formatMoney(Number(spend.avgPaid.toFixed(2)))
      const spendIndex = slides.length
      slides.push({
        id: 'spend',
        tone: 'blue',
        content: (
          <>
            <p className="review-kicker">Tickets</p>
            <h2 className="review-lead">
              为了这些现场，
              <br />
              你付出了
              <br />
              <span className="num">
                <CountUpMoney value={spend.totalPaid} active={active === spendIndex} />
              </span>
              。
            </h2>
            <p className="review-subcopy gap-bottom">
              平均每场 {avg}
              {spend.ratio != null ? ` · 整体实付率 ${formatRatio(spend.ratio)}` : ''}。
              <br />
              实付价TOP 5：
            </p>
            <div className="review-show-rows">
              {spend.top.map(({ show, paid }, i) => (
                <div
                  className={`review-show-row${i === 0 ? ' best' : ''}`}
                  key={show.id}
                  style={{ '--i': i } as CSSProperties}
                >
                  <ReviewPoster show={show} kind="xs" categoryName={categoryNameOf(show)} />
                  <span className="title">《{show.title}》</span>
                  <span className="price">{formatMoney(paid)}</span>
                </div>
              ))}
            </div>
          </>
        )
      })
    }

    if (review.keepsakes) {
      const k = review.keepsakes
      const trio: Array<{ label: string; value: number }> = []
      if (k.recordCount > 0) trio.push({ label: '条观演记录', value: k.recordCount })
      if (k.ticketCount > 0) trio.push({ label: '张票根', value: k.ticketCount })
      if (k.photoCount > 0) trio.push({ label: '张现场照', value: k.photoCount })
      const filmRowA = k.images.filter((_, i) => i % 2 === 0)
      const filmRowB = k.images.filter((_, i) => i % 2 === 1)
      const animateFilm = k.images.length >= 6
      slides.push({
        id: 'keepsakes',
        tone: 'rose',
        center: true,
        content: (
          <>
            <p className="review-kicker">Keepsakes</p>
            <h2 className="review-lead">
              有些时刻，
              <br />
              你舍不得让它
              <br />
              只留在记忆里。
            </h2>
            <div className="review-trio">
              {trio.map((item, i) => (
                <div key={item.label} style={{ '--i': i } as CSSProperties}>
                  <b>{item.value}</b>
                  <span>{item.label}</span>
                </div>
              ))}
            </div>
            {k.images.length > 0 && <p className="review-film-label">影像记录</p>}
            {k.images.length > 0 && (
              <div className="review-film-stack" aria-label="影像记录胶片带">
                <ReviewFilmRow images={filmRowA} animated={animateFilm} speed={23.5} />
                {filmRowB.length > 0 && (
                  <ReviewFilmRow
                    images={filmRowB}
                    reverse
                    animated={animateFilm}
                    speed={21.3}
                  />
                )}
              </div>
            )}
          </>
        )
      })
    }

    if (review.lastShow) {
      const last = review.lastShow
      slides.push({
        id: 'last',
        tone: 'warm',
        content: (
          <>
            <p className="review-kicker">The Last</p>
            <h2 className="review-edge-headline">
              在<span className="hl">《{last.title}》</span>落幕之后，
              <br />
              {review.year} 的观演旅程才算收官。
            </h2>
            <div className="review-edge-card">
              <ReviewPoster show={last} kind="lg" categoryName={categoryNameOf(last)} />
              <div className="review-edge-meta">
                <span className="tag">最后一场</span>
                <div className="date">{monthDay(last.date)}</div>
                <div className="venue">
                  {cityNameOf(last)} · {venueNameOf(last)}
                </div>
              </div>
            </div>
          </>
        )
      })
    }

    slides.push({
      id: 'closing',
      tone: 'warm',
      content: (
        <div className="review-closing">
          <p className="review-kicker">ShowArchive · {review.year}</p>
          <h2>
            {review.year} 的幕布落下。
            <br />
            下一场，继续入场。
          </h2>
          <div className="review-closing-actions">
            <button
              type="button"
              className="review-btn review-btn-primary"
              disabled={sharing || (!posterBlob && !posterError)}
              onClick={handleShare}
            >
              {posterBlob
                ? '生成分享长图'
                : posterError
                  ? '重新生成分享长图'
                  : '正在生成长图…'}
            </button>
            <button
              type="button"
              className="review-btn review-btn-ghost"
              onClick={() => navigate('/stats')}
            >
              回到统计
            </button>
          </div>
        </div>
      )
    })
  }

  // 除封面外，所有回顾屏整体垂直居中；封面保留顶部标题与底部上滑引导
  for (const slide of slides) {
    slide.center = slide.id !== 'cover'
  }

  const slideCount = slides.length

  function goTo(index: number) {
    const el = scrollRef.current
    if (!el) return
    const next = Math.max(0, Math.min(slideCount - 1, index))
    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollTo({ top: next * el.clientHeight, behavior: reduced ? 'auto' : 'smooth' })
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        navigate('/stats')
        return
      }
      if (e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === ' ') {
        e.preventDefault()
        goTo(active + 1)
      } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
        e.preventDefault()
        goTo(active - 1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, slideCount])

  async function regeneratePoster() {
    if (!review) return
    setPosterError(false)
    setSharing(true)
    try {
      const blob = await createReviewPosterBlob(review)
      setPosterBlob(blob)
      await shareBlob(blob)
    } catch {
      setPosterError(true)
    } finally {
      setSharing(false)
    }
  }

  async function shareBlob(blob: Blob) {
    const file = new File([blob], `ShowArchive-${review?.year ?? year}-年度回顾.png`, {
      type: 'image/png'
    })
    const shareNav = navigator as Navigator & {
      canShare?: (data: { files?: File[]; title?: string }) => boolean
      share?: (data: { files?: File[]; title?: string }) => Promise<void>
    }
    if (shareNav.canShare?.({ files: [file] }) && typeof shareNav.share === 'function') {
      try {
        await shareNav.share({ files: [file], title: `ShowArchive ${review?.year ?? year} 年度回顾` })
        return
      } catch (err) {
        if ((err as DOMException)?.name === 'AbortError') return
      }
    }
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = file.name
    document.body.appendChild(a)
    a.click()
    a.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 10000)
  }

  async function handleShare() {
    if (!review) return
    if (!posterBlob) {
      await regeneratePoster()
      return
    }
    setSharing(true)
    try {
      await shareBlob(posterBlob)
    } finally {
      setSharing(false)
    }
  }

  function handleScroll() {
    const el = scrollRef.current
    if (!el) return
    const h = el.clientHeight
    if (!h) return
    const idx = Math.max(0, Math.min(slideCount - 1, Math.round(el.scrollTop / h)))
    if (idx !== active) setActive(idx)
  }

  // ---------- 渲染 ----------
  const overlay = (
    <div className="review-root">
      <div className="review-page" ref={scrollRef} onScroll={handleScroll}>
        {loading ? (
          <section className="review-slide">
            <div className="review-slide-body center">
              <p className="review-muted">读取中…</p>
            </div>
          </section>
        ) : !review ? (
          <section className="review-slide">
            <div className="review-slide-body center">
              <p className="review-muted">这一年还没有演出记录。</p>
              <button
                type="button"
                className="review-btn review-btn-ghost"
                onClick={() => navigate('/stats')}
              >
                回到统计
              </button>
            </div>
          </section>
        ) : (
          slides.map((s, i) => (
            <section
              key={s.id}
              className={`review-slide${s.tone ? ` tone-${s.tone}` : ''}${i === active ? ' is-active' : ''}`}
            >
              {s.backdrop}
              <div className={`review-slide-body${s.center ? ' center' : ''}`}>{s.content}</div>
              {i < slideCount - 1 && (
                <button type="button" className="review-hint" onClick={() => goTo(i + 1)}>
                  向上滑动继续
                </button>
              )}
            </section>
          ))
        )}
      </div>
      {review && (
        <div className="review-topbar">
          <div className="review-progress" aria-hidden="true">
            {slides.map((s, i) => (
              <i key={s.id} className={i < active ? 'done' : i === active ? 'on' : ''} />
            ))}
          </div>
          <button
            type="button"
            className="review-close"
            aria-label="关闭年度回顾"
            onClick={() => navigate('/stats')}
          >
            ×
          </button>
        </div>
      )}
    </div>
  )

  if (typeof document === 'undefined') return null
  return createPortal(overlay, document.body)
}
