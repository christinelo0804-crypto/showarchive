import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import {
  filterActiveShows,
  filterDraftShows,
  filterTrashedShows,
} from '../db/repositories'
import type { Show } from '../types'

/** 轻量关联表：启动时即可预取，保证详情页标题、分类、语言等首帧完整。 */
const REFERENCE_PRELOAD = {
  cities: () => db.cities.toArray(),
  venues: () => db.venues.toArray(),
  languages: () => db.languages.toArray(),
  'ticket-channels': () => db.ticketChannels.toArray()
} as const

// 模块级结果缓存：页面重新挂载（例如从详情页返回）时首帧即可拿到上次的数据，
// 避免先闪一下「读取中…」再渲染内容；实时查询返回新结果后会自动覆盖。
const cache = new Map<string, unknown>()
const showById = new Map<string, Show>()
let showPreloadStarted = false

function rememberShows(value: unknown): void {
  if (!Array.isArray(value)) return
  for (const item of value) {
    if (
      item &&
      typeof item === 'object' &&
      typeof (item as { id?: unknown }).id === 'string' &&
      typeof (item as { date?: unknown }).date === 'string'
    ) {
      const show = item as Show
      showById.set(show.id, show)
    }
  }
}

function rememberResult(key: string, result: unknown): void {
  cache.set(key, result)
  if (key.startsWith('shows:')) rememberShows(result)
}

export function rememberShow(show: Show): void {
  showById.set(show.id, show)
}

export function useCachedLiveQuery<T>(key: string, querier: () => Promise<T>): T | undefined {
  const result = useLiveQuery(querier, [])
  if (result !== undefined) {
    rememberResult(key, result)
    return result
  }
  return cache.get(key) as T | undefined
}

/**
 * 详情页专用：列表页已经读到的演出记录会进入索引，
 * 因此从首页、列表、月历、相册或地图进入详情时可首帧直接渲染。
 * undefined = 尚未读取；null = 记录确实不存在。
 */
export function useCachedShow(id?: string): Show | null | undefined {
  const result = useLiveQuery(async () => {
    if (!id) return { id: null, show: null as Show | null }
    const show = await db.shows.get(id)
    return { id, show: show ?? null }
  }, [id])

  if (result && result.id === id) {
    if (result.show) rememberShow(result.show)
    return result.show
  }
  if (!id) return null
  return showById.get(id)
}

function runPreload(entries: Record<string, () => Promise<unknown>>): void {
  for (const [key, querier] of Object.entries(entries)) {
    void querier()
      .then((result) => {
        if (!cache.has(key)) rememberResult(key, result)
      })
      .catch(() => {
        // 预取失败不影响正常使用
      })
  }
}

/** 轻量关联表预取：在启动页期间执行，不解析图片。 */
export function preloadReferenceCache(): void {
  if (!cache.has('categories') || !cache.has('categories:list')) {
    void db.categories
      .toArray()
      .then((categories) => {
        if (!cache.has('categories')) rememberResult('categories', categories)
        if (!cache.has('categories:list')) rememberResult('categories:list', categories)
      })
      .catch(() => {
        // 预取失败不影响正常使用
      })
  }
  runPreload(REFERENCE_PRELOAD)
}

/**
 * 启动后空闲时预取演出列表。
 * 只读取一次数据库，再分别派生 active / drafts / trashed / all，
 * 避免启动阶段连续扫描数据库并重复解码图片。
 */
export function preloadLiveCache(): void {
  if (showPreloadStarted) return
  if (
    cache.has('shows:active') &&
    cache.has('shows:drafts') &&
    cache.has('shows:trashed') &&
    cache.has('shows:all')
  ) {
    return
  }
  showPreloadStarted = true
  void db.shows
    .toArray()
    .then((all) => {
      if (!cache.has('shows:all')) rememberResult('shows:all', all)
      if (!cache.has('shows:active')) rememberResult('shows:active', filterActiveShows(all))
      if (!cache.has('shows:drafts')) rememberResult('shows:drafts', filterDraftShows(all))
      if (!cache.has('shows:trashed')) rememberResult('shows:trashed', filterTrashedShows(all))
    })
    .catch(() => {
      showPreloadStarted = false
    })
}
