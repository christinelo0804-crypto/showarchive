import { useSyncExternalStore } from 'react'
import type { ComponentType } from 'react'

export interface PreloadedPage {
  /** 模块已加载时同步渲染；启动幕布结束前保证全部页面都已加载。 */
  Route: ComponentType
  preload: () => Promise<void>
}

export function createPreloadedPage(
  loader: () => Promise<{ default: ComponentType }>
): PreloadedPage {
  let Component: ComponentType | null = null
  let promise: Promise<void> | null = null
  const listeners = new Set<() => void>()

  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }
  const getSnapshot = () => Component

  const preload = () => {
    if (!promise) {
      promise = loader()
        .then((module) => {
          Component = module.default
          for (const listener of listeners) listener()
        })
        .catch((error) => {
          promise = null
          throw error
        })
    }
    return promise
  }

  function Route() {
    useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
    return Component ? <Component /> : null
  }

  return { Route, preload }
}
