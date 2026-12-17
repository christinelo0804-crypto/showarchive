import type { ImageAsset, Show } from '../types'

/** 年度回顾需要的名称字典（分类含一/二级） */
export interface ReviewLookups {
  categoryNames: Map<string, string>
  cityNames: Map<string, string>
  venueNames: Map<string, string>
  languageNames: Map<string, string>
}

export interface ReviewNamedCount {
  name: string
  count: number
}

export interface ReviewCategoryStat extends ReviewNamedCount {
  pct: number
}

export interface ReviewLanguageStat extends ReviewNamedCount {
  pct: number
}

export interface ReviewRewatchTitle {
  title: string
  count: number
  show: Show
}

export interface ReviewRating {
  count: number
  avg: number
  fullCount: number
  /** 与最高分并列的演出场次数（用于分享图，不把最高分错误归到某一场） */
  topScoreCount: number
  /** 并列最高分的全部演出，按演出时间从早到晚排列 */
  topScoreShows: Array<{ show: Show; score: number }>
  top: Array<{ show: Show; score: number }>
  /** 评分最低的 5 场（同分时最近演出在前） */
  bottom: Array<{ show: Show; score: number }>
}

export interface ReviewSpend {
  totalPaid: number
  count: number
  avgPaid: number
  /** 实付率（实付 / 票面 × 100）；没有票面价时为 null */
  ratio: number | null
  top: Array<{ show: Show; paid: number }>
}

export interface ReviewKeepsake {
  key: string
  showId: string
  asset: ImageAsset
}

export interface ReviewKeepsakes {
  recordCount: number
  ticketCount: number
  photoCount: number
  images: ReviewKeepsake[]
}

export interface ReviewPosterItem {
  title: string
  show: Show
  categoryName: string
}

export interface AnnualReview {
  year: number
  /** 该年全部非草稿演出，按演出时间倒序 */
  shows: Show[]
  total: number
  watched: number
  upcoming: number
  expired: number
  prevYearTotal: number
  hasEarlierHistory: boolean
  cityCount: number
  venueCount: number
  cities: ReviewNamedCount[]
  newCities: string[]
  months: number[]
  busiest: { month: number; count: number } | null
  /** 一级类别（超过 5 个时把第 5 名之后合并为「其他」） */
  categories: ReviewCategoryStat[]
  topCategory: ReviewCategoryStat | null
  venues: ReviewNamedCount[]
  topVenue: ReviewNamedCount | null
  newVenues: string[]
  allTitlesCount: number
  firstTimeShowCount: number
  rewatchTitles: ReviewRewatchTitle[]
  rewatchExtraCount: number
  /** 今年第一次看的剧目（每剧一条，按时间倒序） */
  firstTimeShows: Show[]
  rating: ReviewRating | null
  spend: ReviewSpend | null
  languages: ReviewLanguageStat[] | null
  languageCount: number
  keepsakes: ReviewKeepsakes | null
  firstShow: Show
  lastShow: Show | null
  /** 分享长图的海报墙：按剧名去重，每剧一条 */
  posterWall: ReviewPosterItem[]
}

/**
 * 年度回顾的提醒 / 入口窗口：某年的 12 月 1 日 – 次年 1 月 31 日。
 * 返回当前处于窗口内的「回顾年份」；不在窗口期返回 null。
 */
export function reviewWindowYear(now: Date = new Date()): number | null {
  const month = now.getMonth() + 1
  if (month === 12) return now.getFullYear()
  if (month === 1) return now.getFullYear() - 1
  return null
}

export function isReviewWindowOpen(year: number, now: Date = new Date()): boolean {
  const start = new Date(year, 11, 1, 0, 0, 0, 0)
  const end = new Date(year + 1, 0, 31, 23, 59, 59, 999)
  return now >= start && now <= end
}

/** 1–10 的中文数字（用于「四种语言」）；其它情况用阿拉伯数字 */
export function chineseCount(n: number): string {
  if (n >= 1 && n <= 10) return ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'][n]
  return String(n)
}

/** 从按时间轴排序的 N 个项目中等距取出最多 max 个位置，首尾必定选中 */
export function pickEvenlySpacedIndices(total: number, max = 6): number[] {
  if (total <= 0 || max <= 0) return []
  if (max === 1) return [0]
  if (total <= max) return Array.from({ length: total }, (_, i) => i)
  return Array.from({ length: max }, (_, i) =>
    Math.round((i * (total - 1)) / (max - 1))
  )
}

function showTimeKey(s: Show): string {
  return `${s.date} ${s.time ?? ''}`
}

/** 按演出时间倒序（日期 + 场次时间；同时刻用 id 兜底保证稳定） */
export function byShowTimeDesc(a: Show, b: Show): number {
  const ka = showTimeKey(a)
  const kb = showTimeKey(b)
  if (ka !== kb) return ka < kb ? 1 : -1
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

function yearOf(s: Show): number {
  return Number(s.date.slice(0, 4))
}

function topCounts(map: Map<string, number>): ReviewNamedCount[] {
  return [...map.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'))
}

/**
 * 计算某一年的年度回顾数据。没有该年的非草稿演出时返回 null。
 * `allShows` 传入全部在档演出（用于计算「首次观看」「与上一年对比」，不要预先按年过滤）。
 */
export function buildAnnualReview(
  allShows: Show[],
  year: number,
  lookups: ReviewLookups
): AnnualReview | null {
  const shows = allShows.filter((s) => !s.deletedAt && !s.isDraft)
  const yearShows = shows.filter((s) => yearOf(s) === year).sort(byShowTimeDesc)
  if (yearShows.length === 0) return null

  const total = yearShows.length
  const watched = yearShows.filter((s) => s.status === 'watched').length
  const upcoming = yearShows.filter((s) => s.status === 'upcoming').length
  const expired = yearShows.filter((s) => s.status === 'expired').length

  const prevYearTotal = shows.filter((s) => yearOf(s) === year - 1).length
  const hasEarlierHistory = shows.some((s) => {
    const y = yearOf(s)
    return Number.isFinite(y) && y < year
  })

  // 城市 / 场馆
  const cityName = (id: string) => lookups.cityNames.get(id) ?? '未知城市'
  const venueName = (id: string) => lookups.venueNames.get(id) ?? '未知场地'

  const cityIdCounts = new Map<string, { name: string; count: number }>()
  const venueCounts = new Map<string, { name: string; count: number }>()
  for (const s of yearShows) {
    const c = cityIdCounts.get(s.cityId) ?? { name: cityName(s.cityId), count: 0 }
    c.count += 1
    cityIdCounts.set(s.cityId, c)

    const v = venueCounts.get(s.venueId) ?? { name: venueName(s.venueId), count: 0 }
    v.count += 1
    venueCounts.set(s.venueId, v)
  }
  const cityStats = [...cityIdCounts.values()].sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN')
  )
  const venueStats = [...venueCounts.values()].sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN')
  )

  // 第一次在这座城市看演出：该城市在全部记录里最早的一场落在今年
  const firstYearByCity = new Map<string, number>()
  for (const s of shows) {
    const y = yearOf(s)
    if (!Number.isFinite(y)) continue
    const prev = firstYearByCity.get(s.cityId)
    if (prev == null || y < prev) firstYearByCity.set(s.cityId, y)
  }
  const newCities = [...cityIdCounts.entries()]
    .filter(([id]) => firstYearByCity.get(id) === year)
    .map(([, v]) => v.name)
    .sort((a, b) => a.localeCompare(b, 'zh-CN'))
  const firstYearByVenue = new Map<string, number>()
  for (const s of shows) {
    const y = yearOf(s)
    if (!Number.isFinite(y)) continue
    const prev = firstYearByVenue.get(s.venueId)
    if (prev == null || y < prev) firstYearByVenue.set(s.venueId, y)
  }
  const newVenues = [...venueCounts.entries()]
    .filter(([id]) => firstYearByVenue.get(id) === year)
    .map(([, v]) => v.name)
    .sort((a, b) => a.localeCompare(b, 'zh-CN'))

  // 月度分布
  const months = Array.from({ length: 12 }, () => 0)
  for (const s of yearShows) {
    const m = Number(s.date.slice(5, 7))
    if (m >= 1 && m <= 12) months[m - 1] += 1
  }
  let busiestIdx = -1
  for (let i = 0; i < 12; i++) if (months[i] > 0 && (busiestIdx < 0 || months[i] > months[busiestIdx])) busiestIdx = i
  const busiest = busiestIdx >= 0 ? { month: busiestIdx + 1, count: months[busiestIdx] } : null

  // 一级类别（前 4 + 其他）
  const categoryCounts = new Map<string, number>()
  for (const s of yearShows) {
    // 优先用二级类别（音乐剧 / 话剧…），没有二级时回退到一级
    const name =
      lookups.categoryNames.get(s.categoryLevel2Id ?? s.categoryLevel1Id) ??
      lookups.categoryNames.get(s.categoryLevel1Id) ??
      '未分类'
    categoryCounts.set(name, (categoryCounts.get(name) ?? 0) + 1)
  }
  const categoryAll = topCounts(categoryCounts).map((c) => ({
    ...c,
    pct: Math.round((c.count / total) * 100)
  }))
  let categories = categoryAll
  if (categoryAll.length > 5) {
    const head = categoryAll.slice(0, 4)
    const rest = categoryAll.slice(4).reduce((sum, c) => sum + c.count, 0)
    categories = [...head, { name: '其他', count: rest, pct: Math.round((rest / total) * 100) }]
  }
  const topCategory = categoryAll[0] ?? null

  const venues = venueStats.slice(0, 8)
  const topVenue = venueStats[0] ?? null

  // 剧目：重刷 / 首次看
  const titleFirstYear = new Map<string, number>()
  for (const s of shows) {
    const t = s.title.trim() || '未命名'
    const y = yearOf(s)
    if (!Number.isFinite(y)) continue
    const prev = titleFirstYear.get(t)
    if (prev == null || y < prev) titleFirstYear.set(t, y)
  }
  const titleGroups = new Map<string, Show[]>()
  for (const s of yearShows) {
    const t = s.title.trim() || '未命名'
    const list = titleGroups.get(t) ?? []
    list.push(s)
    titleGroups.set(t, list)
  }
  const allTitlesCount = titleGroups.size
  const rewatchTitles: ReviewRewatchTitle[] = [...titleGroups.entries()]
    .filter(([, list]) => list.length >= 2)
    .map(([, list]) => {
      // 优先用带海报的那一场作代表
      const rep = list.find((s) => s.poster) ?? list[0]
      return { title: list[0].title, count: list.length, show: rep }
    })
    .sort((a, b) => b.count - a.count || a.title.localeCompare(b.title, 'zh-CN'))
  const rewatchExtraCount = rewatchTitles.reduce((sum, r) => sum + (r.count - 1), 0)

  const firstTimeShows: Show[] = []
  const seenFirstTime = new Set<string>()
  for (const s of yearShows) {
    const t = s.title.trim() || '未命名'
    if (titleFirstYear.get(t) !== year) continue
    if (seenFirstTime.has(t)) continue
    seenFirstTime.add(t)
    firstTimeShows.push(s)
  }
  // 「第一次看」按剧目首次被观看计：同一部剧今年看 3 次，只有 1 场算第一次看
  const firstTimeShowCount = firstTimeShows.length

  // 评分
  let rating: ReviewRating | null = null
  const rated = yearShows.filter((s) => typeof s.rating === 'number' && !Number.isNaN(s.rating))
  if (rated.length > 0) {
    const sum = rated.reduce((acc, s) => acc + (s.rating as number), 0)
    const topScore = Math.max(...rated.map((s) => s.rating as number))
    const topScoreShows = rated
      .filter((s) => (s.rating as number) === topScore)
      .sort((a, b) => byShowTimeDesc(b, a))
    rating = {
      count: rated.length,
      avg: sum / rated.length,
      fullCount: rated.filter((s) => (s.rating as number) >= 5).length,
      topScoreCount: topScoreShows.length,
      topScoreShows: topScoreShows.map((s) => ({ show: s, score: s.rating as number })),
      top: [...rated]
        .sort((a, b) => (b.rating as number) - (a.rating as number) || byShowTimeDesc(a, b))
        .slice(0, 5)
        .map((s) => ({ show: s, score: s.rating as number })),
      bottom: [...rated]
        .sort((a, b) => (a.rating as number) - (b.rating as number) || byShowTimeDesc(a, b))
        .slice(0, 5)
        .map((s) => ({ show: s, score: s.rating as number }))
    }
  }

  // 花费（只按人民币实付/票面，外币不参与）
  let spend: ReviewSpend | null = null
  const priced = yearShows.filter((s) => typeof s.paidPrice === 'number' && !Number.isNaN(s.paidPrice))
  if (priced.length > 0) {
    const totalPaid = priced.reduce((acc, s) => acc + (s.paidPrice as number), 0)
    const faceTotal = priced.reduce((acc, s) => acc + (s.faceValue ?? 0), 0)
    spend = {
      totalPaid,
      count: priced.length,
      avgPaid: totalPaid / priced.length,
      ratio: faceTotal > 0 ? (totalPaid / faceTotal) * 100 : null,
      top: [...priced]
        .sort((a, b) => (b.paidPrice as number) - (a.paidPrice as number) || byShowTimeDesc(a, b))
        .slice(0, 5)
        .map((s) => ({ show: s, paid: s.paidPrice as number }))
    }
  }

  // 语言（购票渠道按最终确认的方案不做统计）
  let languages: ReviewLanguageStat[] | null = null
  let languageCount = 0
  const langCounts = new Map<string, number>()
  for (const s of yearShows) {
    if (!s.languageId) continue
    const name = lookups.languageNames.get(s.languageId)
    if (!name) continue
    langCounts.set(name, (langCounts.get(name) ?? 0) + 1)
  }
  languageCount = langCounts.size
  if (langCounts.size > 0) {
    const denom = [...langCounts.values()].reduce((a, b) => a + b, 0)
    // 列出本年度全部演出语言（不截断）
    languages = topCounts(langCounts).map((l) => ({
      ...l,
      pct: Math.round((l.count / denom) * 100)
    }))
  }

  // 记录与影像：观演记录 = 该年的演出记录条数；影像不含海报，全部按时间进入胶片带
  let ticketCount = 0
  let photoCount = 0
  for (const s of yearShows) {
    if (s.ticketImage) ticketCount += 1
    if (s.seatViewImage) photoCount += 1
    photoCount += s.noteImages?.length ?? 0
  }

  const images: ReviewKeepsake[] = []
  for (const show of [...yearShows].sort((a, b) => byShowTimeDesc(b, a))) {
    if (show.seatViewImage) {
      images.push({ key: `${show.id}-seat`, showId: show.id, asset: show.seatViewImage })
    }
    for (let i = 0; i < (show.noteImages?.length ?? 0); i++) {
      images.push({
        key: `${show.id}-note-${i}`,
        showId: show.id,
        asset: show.noteImages![i]
      })
    }
    if (show.ticketImage) {
      images.push({ key: `${show.id}-ticket`, showId: show.id, asset: show.ticketImage })
    }
  }
  const keepsakes: ReviewKeepsakes = {
    recordCount: total,
    ticketCount,
    photoCount,
    images
  }

  // 海报墙：按剧名去重（同剧多场只放一张，优先用带海报的那场）
  const posterWall: ReviewPosterItem[] = [...titleGroups.entries()].map(([, list]) => {
    const rep = list.find((s) => s.poster) ?? list[0]
    return {
      title: rep.title,
      show: rep,
      categoryName: lookups.categoryNames.get(rep.categoryLevel1Id) ?? ''
    }
  })

  const firstShow = yearShows[yearShows.length - 1]
  const lastShow = total >= 2 ? yearShows[0] : null

  return {
    year,
    shows: yearShows,
    total,
    watched,
    upcoming,
    expired,
    prevYearTotal,
    hasEarlierHistory,
    cityCount: cityStats.length,
    venueCount: venueStats.length,
    cities: cityStats,
    newCities,
    months,
    busiest,
    categories,
    topCategory,
    venues,
    topVenue,
    newVenues,
    allTitlesCount,
    firstTimeShowCount,
    rewatchTitles,
    rewatchExtraCount,
    firstTimeShows,
    rating,
    spend,
    languages,
    languageCount,
    keepsakes,
    firstShow,
    lastShow,
    posterWall
  }
}
