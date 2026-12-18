import { liveQuery } from 'dexie'
import { useEffect, useReducer, useRef } from 'react'
import { db } from '../db/db'
import {
  filterActiveShows,
  filterDraftShows,
  filterTrashedShows,
  getDataOverview
} from '../db/repositories'
import type { Show } from '../types'

const SHOW_KEYS = new Set(['shows:active', 'shows:drafts', 'shows:trashed', 'shows:all'])

// 模块级结果缓存：页面重新挂载时首帧即可读取。
const cache = new Map<string, unknown>()
const showById = new Map<string, Show>()
const subscribers = new Map<string, Set<() => void>>()
const activeSubscriptions = new Set<string>()
const resolvedKeys = new Set<string>()
const keyWaiters = new Map<string, Array<() => void>>()

let showSubscriptionStarted = false
let categorySubscriptionStarted = false
let showCacheReady = false

function notifyKey(key: string): void {
  for (const notify of subscribers.get(key) ?? []) notify()
}

function rememberShows(value: unknown): void {
  if (!Array.isArray(value)) return
  const present = new Set<string>()
  for (const item of value) {
    if (
      item &&
      typeof item === 'object' &&
      typeof (item as { id?: unknown }).id === 'string' &&
      typeof (item as { date?: unknown }).date === 'string'
    ) {
      const show = item as Show
      present.add(show.id)
      showById.set(show.id, show)
      notifyKey(`show:${show.id}`)
    }
  }
  for (const id of [...showById.keys()]) {
    if (!present.has(id)) {
      showById.delete(id)
      notifyKey(`show:${id}`)
    }
  }
  showCacheReady = true
}

function setCached(key: string, value: unknown): void {
  cache.set(key, value)
  resolvedKeys.add(key)
  if (key === 'shows:all') rememberShows(value)
  notifyKey(key)
  const waiters = keyWaiters.get(key)
  if (waiters) {
    keyWaiters.delete(key)
    for (const resolve of waiters) resolve()
  }
}

function waitForKey(key: string): Promise<void> {
  if (resolvedKeys.has(key)) return Promise.resolve()
  return new Promise((resolve) => {
    const waiters = keyWaiters.get(key) ?? []
    waiters.push(resolve)
    keyWaiters.set(key, waiters)
  })
}

export function rememberShow(show: Show): void {
  showById.set(show.id, show)
  notifyKey(`show:${show.id}`)
}

/**
 * 演出表的四个视图共用同一条实时查询：
 * 数据库变化时只扫描一次，再派生 active / drafts / trashed / all。
 */
function ensureShowSubscription(): void {
  if (showSubscriptionStarted) return
  showSubscriptionStarted = true
  liveQuery(() => db.shows.toArray()).subscribe({
    next(all) {
      setCached('shows:all', all)
      setCached('shows:active', filterActiveShows(all))
      setCached('shows:drafts', filterDraftShows(all))
      setCached('shows:trashed', filterTrashedShows(all))
    },
    error() {
      showSubscriptionStarted = false
    }
  })
}

/** 分类及其管理页列表共用同一条实时查询。 */
function ensureCategorySubscription(): void {
  if (categorySubscriptionStarted) return
  categorySubscriptionStarted = true
  liveQuery(() => db.categories.toArray()).subscribe({
    next(categories) {
      setCached('categories', categories)
      setCached('categories:list', categories)
    },
    error() {
      categorySubscriptionStarted = false
    }
  })
}

function ensureLiveSubscription(key: string, querier: () => Promise<unknown>): void {
  if (SHOW_KEYS.has(key)) {
    ensureShowSubscription()
    return
  }
  if (key === 'categories' || key === 'categories:list') {
    ensureCategorySubscription()
    return
  }
  if (activeSubscriptions.has(key)) return

  activeSubscriptions.add(key)
  liveQuery(querier).subscribe({
    next(result) {
      setCached(key, result)
    },
    error() {
      activeSubscriptions.delete(key)
    }
  })
}

/**
 * 读取共享实时查询。
 * 首次进入页面时启动一次订阅，之后切页只读取缓存并监听结果变化，不重复查询数据库。
 */
export function useCachedLiveQuery<T>(key: string, querier: () => Promise<T>): T | undefined {
  const [, forceRender] = useReducer((count: number) => count + 1, 0)
  const querierRef = useRef(querier)
  querierRef.current = querier

  useEffect(() => {
    let listeners = subscribers.get(key)
    if (!listeners) {
      listeners = new Set()
      subscribers.set(key, listeners)
    }
    listeners.add(forceRender)
    ensureLiveSubscription(key, () => querierRef.current())
    return () => {
      listeners?.delete(forceRender)
      if (listeners && listeners.size === 0) subscribers.delete(key)
    }
  }, [key])

  return cache.get(key) as T | undefined
}

/**
 * 详情页专用：列表页已经读到的演出记录会进入索引，
 * 因此从首页、列表、月历、相册或地图进入详情时可首帧直接渲染。
 * undefined = 尚未读取；null = 记录确实不存在。
 */
export function useCachedShow(id?: string): Show | null | undefined {
  const [, forceRender] = useReducer((count: number) => count + 1, 0)

  useEffect(() => {
    if (!id) return
    const key = `show:${id}`
    let listeners = subscribers.get(key)
    if (!listeners) {
      listeners = new Set()
      subscribers.set(key, listeners)
    }
    listeners.add(forceRender)
    ensureShowSubscription()
    return () => {
      listeners?.delete(forceRender)
      if (listeners && listeners.size === 0) subscribers.delete(key)
    }
  }, [id])

  if (!id) return null
  const cached = showById.get(id)
  if (cached) return cached
  return showCacheReady ? null : undefined
}

/** 轻量关联表在启动页期间建立共享订阅，后续页面直接复用。 */
export function preloadReferenceCache(): Promise<void> {
  ensureCategorySubscription()
  ensureLiveSubscription('cities', () => db.cities.toArray())
  ensureLiveSubscription('venues', () => db.venues.toArray())
  ensureLiveSubscription('languages', () => db.languages.toArray())
  ensureLiveSubscription('ticket-channels', () => db.ticketChannels.toArray())
  return Promise.all(
    ['categories', 'categories:list', 'cities', 'venues', 'languages', 'ticket-channels'].map(
      waitForKey
    )
  ).then(() => undefined)
}

/** 启动后只建立一个演出表实时订阅，并预取数据管理页的概览。 */
export function preloadLiveCache(): Promise<void> {
  ensureShowSubscription()
  ensureLiveSubscription('data:overview', () => getDataOverview())
  return Promise.all(
    ['shows:all', 'shows:active', 'shows:drafts', 'shows:trashed', 'data:overview'].map(
      waitForKey
    )
  ).then(() => undefined)
}
