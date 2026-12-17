export const LANGUAGE_MOSAIC_BASE_WIDTH = 336
export const LANGUAGE_MOSAIC_BASE_HEIGHT = 332

export interface LanguageMosaicInput {
  name: string
  count: number
}

export interface LanguageMosaicTile {
  name: string
  count: number
  pct: number
  index: number
  left: number
  top: number
  width: number
  height: number
  pad: number
  nameSize: number
  metaSize: number
  lines: string[]
  narrow: boolean
  tight: boolean
  lineAlpha: number
  fillAlpha: number
}

interface WeightedLanguage extends LanguageMosaicInput {
  value: number
  pct: number
  index: number
}

interface MosaicBox extends WeightedLanguage {
  x: number
  y: number
  w: number
  h: number
}

export function languageMosaicHeight(width: number): number {
  return width * (LANGUAGE_MOSAIC_BASE_HEIGHT / LANGUAGE_MOSAIC_BASE_WIDTH)
}

export function splitLanguageName(name: string): string[] {
  const openIndex = name.search(/[（(]/)
  if (openIndex <= 0) return [name]
  return [name.slice(0, openIndex), name.slice(openIndex)]
}

function charUnits(text: string): number {
  return [...text].reduce(
    (sum, char) => sum + (/[()·A-Za-z0-9]/.test(char) ? 0.58 : 1),
    0
  )
}

function sumValues(items: WeightedLanguage[]): number {
  return items.reduce((total, item) => total + item.value, 0)
}

function worstAspectRatio(row: WeightedLanguage[], scale: number, side: number): number {
  const areas = row.map((item) => item.value * scale)
  const areaSum = areas.reduce((sum, area) => sum + area, 0)
  const maxArea = Math.max(...areas)
  const minArea = Math.min(...areas)
  return Math.max(
    (side * side * maxArea) / (areaSum * areaSum),
    (areaSum * areaSum) / (side * side * minArea)
  )
}

function squarifyLanguages(items: WeightedLanguage[], width: number, height: number): MosaicBox[] {
  const remaining = [...items]
  let rect = { x: 0, y: 0, w: width, h: height }
  const result: MosaicBox[] = []

  while (remaining.length && rect.w > 0.5 && rect.h > 0.5) {
    const scale = (rect.w * rect.h) / sumValues(remaining)
    const side = Math.min(rect.w, rect.h)
    const row: WeightedLanguage[] = []

    while (remaining.length) {
      const candidate = remaining[0]
      if (!row.length) {
        row.push(remaining.shift()!)
        continue
      }
      const current = worstAspectRatio(row, scale, side)
      const withCandidate = worstAspectRatio([...row, candidate], scale, side)
      if (withCandidate <= current) {
        row.push(remaining.shift()!)
      } else {
        break
      }
    }

    const rowArea = sumValues(row) * scale

    if (rect.w >= rect.h) {
      const rowWidth = rowArea / rect.h
      let y = rect.y
      for (const item of row) {
        const itemHeight = (item.value * scale) / rowWidth
        result.push({ ...item, x: rect.x, y, w: rowWidth, h: itemHeight })
        y += itemHeight
      }
      rect = { x: rect.x + rowWidth, y: rect.y, w: rect.w - rowWidth, h: rect.h }
    } else {
      const rowHeight = rowArea / rect.w
      let x = rect.x
      for (const item of row) {
        const itemWidth = (item.value * scale) / rowHeight
        result.push({ ...item, x, y: rect.y, w: itemWidth, h: rowHeight })
        x += itemWidth
      }
      rect = { x: rect.x, y: rect.y + rowHeight, w: rect.w, h: rect.h - rowHeight }
    }
  }

  return result
}

/**
 * 将语言按场次占比排成固定的矩形词块墙。
 * 布局以 336 × 332 为基准；实际宽度变化时，间距、字号和词块一起缩放。
 */
export function layoutLanguageMosaic(
  languages: LanguageMosaicInput[],
  containerWidth: number
): LanguageMosaicTile[] {
  if (!languages.length || containerWidth <= 0) return []

  const sorted = [...languages].sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN')
  )
  const total = sorted.reduce((sum, item) => sum + item.count, 0) || 1
  const weighted: WeightedLanguage[] = sorted.map((item, index) => ({
    ...item,
    value: item.count,
    pct: Math.round((item.count / total) * 100),
    index
  }))
  const width = Math.min(containerWidth, LANGUAGE_MOSAIC_BASE_WIDTH)
  const scale = width / LANGUAGE_MOSAIC_BASE_WIDTH
  const height = languageMosaicHeight(width)
  const boxes = squarifyLanguages(weighted, width, height)
  const gap = Math.max(3, 4 * scale)
  const maxNameSize = Math.min(30, 30 * scale)
  const minMetaSize = Math.max(8, 9.5 * scale)
  const maxMetaSize = Math.max(9.5, 12.5 * scale)

  const tiles = boxes.map((box) => {
    const w = Math.max(0, box.w - gap)
    const h = Math.max(0, box.h - gap)
    const pad = Math.max(4, Math.min(13, Math.min(w, h) * 0.085))
    const innerW = Math.max(0, w - pad * 2 - 2)
    const innerH = Math.max(0, h - pad * 2 - 2)
    const lines = splitLanguageName(box.name)
    const longestLine = Math.max(...lines.map(charUnits))
    const narrow = w < 60 * scale
    const tight = h < 52 * scale
    const metaSize = Math.max(
      minMetaSize,
      Math.min(maxMetaSize, Math.min(w, h) * 0.16, innerW * 0.12)
    )
    const metaHeight = narrow ? metaSize * 2 + 3 : metaSize
    const gapBelowName = tight ? 2 : lines.length > 1 ? 3 : 5
    const heightCap = Math.max(
      10,
      (innerH - metaHeight - gapBelowName) / (lines.length * 1.04)
    )
    const widthCap = (innerW / Math.max(1, longestLine)) * 0.94
    const nameSize = Math.max(10, Math.min(maxNameSize, widthCap, heightCap))
    const share = box.value / total
    const lineAlpha = share >= 0.2 ? 0.46 : share >= 0.15 ? 0.38 : share >= 0.1 ? 0.3 : 0.22
    const fillAlpha = share >= 0.2 ? 0.075 : share >= 0.15 ? 0.06 : share >= 0.1 ? 0.045 : 0.03

    return {
      name: box.name,
      count: box.count,
      pct: box.pct,
      index: box.index,
      left: box.x + gap / 2,
      top: box.y + gap / 2,
      width: w,
      height: h,
      pad,
      nameSize,
      metaSize,
      lines,
      narrow,
      tight,
      lineAlpha,
      fillAlpha
    }
  })

  // 动效顺序：占比从高到低；占比相同时按行从左到右，再进入下一行。
  const ordered = [...tiles].sort(
    (a, b) => b.count - a.count || a.top - b.top || a.left - b.left
  )
  const orderIndex = new Map(ordered.map((tile, index) => [tile.name, index]))

  return tiles.map((tile) => ({
    ...tile,
    index: orderIndex.get(tile.name) ?? tile.index
  }))
}
