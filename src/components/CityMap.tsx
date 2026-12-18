import { useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { CITY_MAP_LAND_50M_PATH } from '../lib/cityMapLandPaths'
import { DOT_BASE_SIZE, dotTierOf } from '../lib/cityMapDots'
import {
  MAP_CARD_ASPECT,
  MAP_DEFAULT_VIEW,
  MAP_WORLD_VIEW,
  cityMapPoint,
  cityMapLandLayer,
  panMapView,
  zoomMapView
} from '../lib/mapGeo'
import type { MapCity, MapView } from '../lib/mapGeo'

export interface CityMapPoint {
  city: MapCity
  count: number
}

/** 拖动超过这个像素数就算「拖动」而不是「点击」 */
const TAP_SLOP = 10
/** 双击间隔 */
const DOUBLE_TAP_MS = 500
/** 两次点击允许的最大位移（兼顾手指轻微抖动） */
const DOUBLE_TAP_DISTANCE = 44
/** 双击切换视图的补间时长（偏长，让后半段的「慢」看得见；曲线不变时加长＝慢段变长） */
const ZOOM_ANIMATION_MS = 640

export function CityMap({
  points,
  onSelect
}: {
  points: CityMapPoint[]
  onSelect: (city: MapCity) => void
}) {
  const [view, setView] = useState<MapView>(MAP_DEFAULT_VIEW)
  const [worldView, setWorldView] = useState(false)
  const canvasRef = useRef<HTMLDivElement | null>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<{
    view: MapView
    distance: number
    moved: boolean
    startX: number
    startY: number
  } | null>(null)
  const lastTap = useRef<{ time: number; x: number; y: number; pointerType: string } | null>(null)
  const lastPointerType = useRef('mouse')
  const lastWorldToggleAt = useRef(-Infinity)
  const suppressClick = useRef(false)
  const animationRef = useRef<number | null>(null)
  // 用 state 承接静态底图，避免打包器把同一段大字符串内联到每个三元分支里。
  const [baseLandPath] = useState(CITY_MAP_LAND_50M_PATH)
  const [eastAsiaDetailPath, setEastAsiaDetailPath] = useState<string | null>(null)
  const [europeDetailPath, setEuropeDetailPath] = useState<string | null>(null)
  const landLayer = cityMapLandLayer(view)

  useEffect(() => {
    return () => {
      if (animationRef.current != null) cancelAnimationFrame(animationRef.current)
    }
  }, [])

  // 10m 轮廓只在真正放大到对应区域时加载，避免打开地图就解析数 MB 路径。
  useEffect(() => {
    let cancelled = false
    if (landLayer === 'east-asia' && !eastAsiaDetailPath) {
      void import('../lib/cityMapLandEastAsiaPath')
        .then(({ CITY_MAP_LAND_EAST_ASIA_PATH }) => {
          if (!cancelled) setEastAsiaDetailPath(CITY_MAP_LAND_EAST_ASIA_PATH)
        })
        .catch(() => {
          // 加载失败时继续使用 50m 底图，不阻断地图交互
        })
    } else if (landLayer === 'europe' && !europeDetailPath) {
      void import('../lib/cityMapLandEuropePath')
        .then(({ CITY_MAP_LAND_EUROPE_PATH }) => {
          if (!cancelled) setEuropeDetailPath(CITY_MAP_LAND_EUROPE_PATH)
        })
        .catch(() => {
          // 加载失败时继续使用 50m 底图，不阻断地图交互
        })
    }
    return () => {
      cancelled = true
    }
  }, [landLayer, eastAsiaDetailPath, europeDetailPath])

  function stopAnimation() {
    if (animationRef.current != null) {
      cancelAnimationFrame(animationRef.current)
      animationRef.current = null
    }
  }

  /**
   * 视图补间：双击在中国内地与世界之间切换时用，手势（缩放/拖动）不做补间。
   * 关键点一：按「缩放级别」也就是宽高的**对数**插值。
   * 直接对宽度做缓动的话，6.5 倍的缩放会在头几帧就走完大半，肉眼看起来像瞬间切换；
   * 取对数后每一帧的缩放倍率才是均匀的。
   * 关键点二：缓动用 easeOutQuad 而不是 easeOutCubic——
   * 三次以上的 easeOut 在结尾速率会衰减到接近 0（最后一段时间几乎不动），
   * 二次曲线收尾仍保持约 1/10 的起始速率，所以「先快后慢」的慢段是真的看得见。
   */
  function animateViewTo(target: MapView) {
    stopAnimation()
    const reduceMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduceMotion) {
      setView(target)
      return
    }
    const from = view
    const wFrom = Math.log(from.w)
    const wTo = Math.log(target.w)
    const hFrom = Math.log(from.h)
    const hTo = Math.log(target.h)
    const cxFrom = from.x + from.w / 2
    const cyFrom = from.y + from.h / 2
    const cxTo = target.x + target.w / 2
    const cyTo = target.y + target.h / 2
    const start = performance.now()
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / ZOOM_ANIMATION_MS)
      // easeOutQuad：先快后慢，且收尾仍在移动
      const k = 1 - (1 - t) * (1 - t)
      const w = Math.exp(wFrom + (wTo - wFrom) * k)
      const h = Math.exp(hFrom + (hTo - hFrom) * k)
      const cx = cxFrom + (cxTo - cxFrom) * k
      const cy = cyFrom + (cyTo - cyFrom) * k
      setView({
        x: cx - w / 2,
        y: cy - h / 2,
        w,
        h
      })
      animationRef.current = t < 1 ? requestAnimationFrame(step) : null
    }
    animationRef.current = requestAnimationFrame(step)
  }

  /**
   * 视图在卡片里的实际缩放与偏移：卡片长宽比固定，视图用 meet 居中，
   * 因此比卡片更「扁」的视图（例如世界视图）会上下留边。
   */
  function layoutOf(current: MapView) {
    const scale = Math.min(1 / current.w, MAP_CARD_ASPECT / current.h)
    const contentW = current.w * scale
    const contentH = current.h * scale
    return { scale, contentW, contentH, offsetX: (1 - contentW) / 2, offsetY: (MAP_CARD_ASPECT - contentH) / 2 }
  }

  /** 画布像素 → 地图坐标（考虑留边） */
  function toMapPoint(e: ReactPointerEvent<Element>, rect: DOMRect, current: MapView) {
    const { scale, offsetX, offsetY } = layoutOf(current)
    return {
      x: current.x + ((e.clientX - rect.left) / rect.width - offsetX) / scale,
      y: current.y + (((e.clientY - rect.top) / rect.height) * MAP_CARD_ASPECT - offsetY) / scale
    }
  }

  function toggleWorldView() {
    const next = !worldView
    setWorldView(next)
    animateViewTo(next ? MAP_WORLD_VIEW : MAP_DEFAULT_VIEW)
  }

  /** pointerdown 与浏览器原生 dblclick 可能先后各触发一次，这里保证一次双击只切换一次。 */
  function toggleWorldViewFromDouble() {
    const now = performance.now()
    if (now - lastWorldToggleAt.current < 300) return
    lastWorldToggleAt.current = now
    toggleWorldView()
  }

  function handlePointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    // 手势优先：一旦按下就停掉正在播的补间
    stopAnimation()
    e.currentTarget.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    suppressClick.current = false
    const pointerType = e.pointerType || 'mouse'
    lastPointerType.current = pointerType

    if (pointers.current.size === 1) {
      const tap = lastTap.current
      const now = performance.now()
      if (
        tap &&
        tap.pointerType === pointerType &&
        now - tap.time <= DOUBLE_TAP_MS &&
        Math.hypot(e.clientX - tap.x, e.clientY - tap.y) <= DOUBLE_TAP_DISTANCE
      ) {
        lastTap.current = null
        suppressClick.current = true
        gesture.current = null
        toggleWorldViewFromDouble()
        return
      }
      lastTap.current = { time: now, x: e.clientX, y: e.clientY, pointerType }
        gesture.current = {
          view,
          distance: 0,
          moved: false,
          startX: e.clientX,
          startY: e.clientY
        }
      return
    }

    if (pointers.current.size === 2) {
      // 双指操作开始后，不再把之前的一次轻点拼成双击。
      lastTap.current = null
      const [a, b] = [...pointers.current.values()]
      // 以「当前手势已经累计到的视图」为新起点：第一根手指可能已经拖动过
      gesture.current = {
        view: gesture.current?.view ?? view,
        distance: Math.hypot(a.x - b.x, a.y - b.y),
        moved: false,
        startX: (a.x + b.x) / 2,
        startY: (a.y + b.y) / 2
      }
    }
  }

  function handlePointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const rect = canvasRef.current?.getBoundingClientRect()
    const current = gesture.current
    const previous = pointers.current.get(e.pointerId)
    if (!rect || !current || !previous) return

    if (Math.abs(e.clientX - previous.x) > TAP_SLOP || Math.abs(e.clientY - previous.y) > TAP_SLOP) {
      current.moved = true
    }
    // 手指轻点允许少量抖动；只有实际移动超过双击容差才清除待匹配状态。
    if (Math.hypot(e.clientX - current.startX, e.clientY - current.startY) > DOUBLE_TAP_DISTANCE) {
      lastTap.current = null
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })

    if (pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()]
      const distance = Math.hypot(a.x - b.x, a.y - b.y)
      if (current.distance > 0 && distance > 0) {
        const next = zoomMapView(
          current.view,
          current.distance / distance,
          toMapPoint(e, rect, current.view)
        )
        // 手势内必须累计：下次移动要以这一次的结果为基础，否则每帧都从手势起点重算，缩放会打滑
        current.view = next
        current.distance = distance
        setView(next)
      }
      return
    }
    // 单指拖动平移：位移同样是「本次移动的增量」，必须累加到手势内的当前视图上。
    // 之前这里用的是手势开始时的视图，于是每帧都变成「起点 + 几个像素」，
    // 地图只在原位抖一下、看起来完全拖不动。
    const perPixel = 1 / (layoutOf(current.view).scale * rect.width)
    const next = panMapView(
      current.view,
      -(e.clientX - previous.x) * perPixel,
      -(e.clientY - previous.y) * perPixel
    )
    current.view = next
    setView(next)
  }

  function handlePointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    pointers.current.delete(e.pointerId)
    if (pointers.current.size === 0) {
      // 双击已在 pointerdown 中触发时 gesture 为 null，保留 suppressClick，避免误开城市抽屉。
      if (gesture.current) {
        suppressClick.current = gesture.current.moved
        gesture.current = null
      }
      return
    }
    const [a, b] = [...pointers.current.values()]
    // 抬起一根手指后继续用剩下的手指操作，起点取已累计的视图
    gesture.current = {
      view: gesture.current?.view ?? view,
      distance: Math.hypot(a.x - b.x, a.y - b.y),
      moved: true,
      startX: (a.x + b.x) / 2,
      startY: (a.y + b.y) / 2
    }
  }

  const landPath =
    landLayer === 'east-asia'
      ? (eastAsiaDetailPath ?? baseLandPath)
      : landLayer === 'europe'
        ? (europeDetailPath ?? baseLandPath)
        : baseLandPath

  return (
    <div
      className="city-map"
      ref={canvasRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={(e) => {
        lastTap.current = null
        handlePointerUp(e)
      }}
      onDoubleClick={(e) => {
        if (lastPointerType.current !== 'mouse') return
        e.preventDefault()
        lastTap.current = null
        toggleWorldViewFromDouble()
      }}
      onClick={(e) => {
        // 某些 iOS 版本会为双点额外派发 detail=2 的 click；作为最后兜底。
        if (lastPointerType.current === 'mouse' || e.detail < 2) return
        lastTap.current = null
        toggleWorldViewFromDouble()
      }}
      aria-label="城市地图：双指缩放、拖动平移、双击在中国内地与世界之间切换"
    >
      {/* 卡片长宽比固定，不随聚焦范围变化 */}
      <div className="city-map-canvas" style={{ paddingTop: `${MAP_CARD_ASPECT * 100}%` }}>
        <svg
          viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
          preserveAspectRatio="xMidYMid meet"
          aria-hidden="true"
        >
          <path className="city-map-land" data-layer={landLayer} d={landPath} />
        </svg>
        {points.map(({ city, count }) => {
          const p = cityMapPoint(city)
          const layout = layoutOf(view)
          const left = (layout.offsetX + (p.x - view.x) * layout.scale) * 100
          const top =
            ((layout.offsetY + (p.y - view.y) * layout.scale) / MAP_CARD_ASPECT) * 100
          // 只画真正落在卡片里的点：贴着边缘被裁掉一半的点会像渲染错误，缩放后自然出现
          if (left < -2 || left > 102 || top < -3 || top > 103) return null
          const tier = dotTierOf(count)
          return (
            <button
              key={city.name}
              type="button"
              className={`city-dot city-dot-visual${tier.glow ? ' city-dot-strong' : ''}`}
              style={{
                left: `${left}%`,
                top: `${top}%`,
                width: `${DOT_BASE_SIZE * tier.scale}px`,
                height: `${DOT_BASE_SIZE * tier.scale}px`,
                opacity: tier.opacity
              }}
              aria-label={`${city.name}，${count} 场演出`}
              onClick={(e) => {
                e.stopPropagation()
                if (suppressClick.current) return
                onSelect(city)
              }}
            />
          )
        })}
      </div>
      <span className="city-map-hint">{worldView ? '双击复位' : '双指缩放 · 拖动平移 · 双击看世界'}</span>
    </div>
  )
}
