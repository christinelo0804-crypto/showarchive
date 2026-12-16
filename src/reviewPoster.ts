import type { AnnualReview, ReviewPosterItem } from './annualReview'
import { coverColors, coverSize } from './posterCover'
import { formatMoney } from './format'

const W = 1080
/** 9:19.5 全面屏比例（与当前 iPhone 主屏幕比例一致） */
const H = 2340
const PAD = 72
const CONTENT_W = W - PAD * 2

const SERIF = '"Playfair Display", Georgia, "Songti SC", "STSong", serif'
const BODY =
  'Inter, -apple-system, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif'
const MONO = 'ui-monospace, Menlo, monospace'

interface PosterCell {
  item: ReviewPosterItem
  x: number
  y: number
  w: number
  h: number
  bitmap: ImageBitmap | null
}

interface PosterFont {
  weight: number
  size: number
  family: string
}

interface PosterTextPart {
  text: string
  font: PosterFont
  color: string
  marginLeft?: number
}

interface PosterFact {
  label: string
  parts?: PosterTextPart[]
  lines?: PosterTextPart[][]
}

/** 海报原始比例（夹在 0.55–1.85，避免极端长图把一列撑爆） */
function posterAspect(item: ReviewPosterItem): number {
  const w = item.show.poster?.width
  const h = item.show.poster?.height
  const ratio = w && h ? w / h : 2 / 3
  return Math.min(1.85, Math.max(0.55, ratio))
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rr = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rr, y)
  ctx.lineTo(x + w - rr, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr)
  ctx.lineTo(x + w, y + h - rr)
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h)
  ctx.lineTo(x + rr, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr)
  ctx.lineTo(x, y + rr)
  ctx.quadraticCurveTo(x, y, x + rr, y)
  ctx.closePath()
}

function setFont(ctx: CanvasRenderingContext2D, weight: number, size: number, family: string) {
  ctx.font = `${weight} ${size}px ${family}`
}

function measureTextPart(ctx: CanvasRenderingContext2D, text: string, font: PosterFont): number {
  setFont(ctx, font.weight, font.size, font.family)
  return ctx.measureText(text).width
}

function measureParts(ctx: CanvasRenderingContext2D, parts: PosterTextPart[]): number {
  return parts.reduce(
    (sum, part) => sum + (part.marginLeft ?? 0) + measureTextPart(ctx, part.text, part.font),
    0
  )
}

function drawPartsRight(
  ctx: CanvasRenderingContext2D,
  parts: PosterTextPart[],
  rightX: number,
  baselineY: number
) {
  const widths = parts.map(
    (part) => (part.marginLeft ?? 0) + measureTextPart(ctx, part.text, part.font)
  )
  let x = rightX - widths.reduce((sum, width) => sum + width, 0)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  parts.forEach((part, i) => {
    x += part.marginLeft ?? 0
    setFont(ctx, part.font.weight, part.font.size, part.font.family)
    ctx.fillStyle = part.color
    ctx.fillText(part.text, x, baselineY)
    x += widths[i] - (part.marginLeft ?? 0)
  })
}

/** 将混排文字按宽度折行，必要时逐字断开；用于超长剧名或场馆名兜底。 */
function wrapParts(
  ctx: CanvasRenderingContext2D,
  parts: PosterTextPart[],
  maxWidth: number
): PosterTextPart[][] {
  const lines: PosterTextPart[][] = [[]]
  let lineWidth = 0

  for (const part of parts) {
    const margin = part.marginLeft ?? 0
    const width = measureTextPart(ctx, part.text, part.font)
    if (lineWidth + margin + width <= maxWidth) {
      lines[lines.length - 1].push(part)
      lineWidth += margin + width
      continue
    }

    let chars = [...part.text]
    let firstChunk = true
    while (chars.length > 0) {
      const chunkMargin = lineWidth === 0 && firstChunk ? margin : 0
      const available = maxWidth - lineWidth - chunkMargin
      let take = 0
      let candidate = ''
      for (const ch of chars) {
        const next = candidate + ch
        if (candidate && measureTextPart(ctx, next, part.font) > available) break
        candidate = next
        take += 1
      }
      if (take === 0) {
        if (lineWidth > 0) {
          lines.push([])
          lineWidth = 0
          firstChunk = false
          continue
        }
        candidate = chars[0]
        take = 1
      }
      const chunk: PosterTextPart = {
        ...part,
        text: candidate,
        marginLeft: chunkMargin > 0 ? chunkMargin : undefined
      }
      lines[lines.length - 1].push(chunk)
      lineWidth += chunkMargin + measureTextPart(ctx, candidate, part.font)
      chars = chars.slice(take)
      firstChunk = false
      if (chars.length > 0) {
        lines.push([])
        lineWidth = 0
      }
    }
  }

  return lines.filter((line) => line.length > 0)
}

function drawText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  font: { weight: number; size: number; family: string },
  color: string,
  align: CanvasTextAlign = 'left',
  maxWidth?: number
) {
  setFont(ctx, font.weight, font.size, font.family)
  ctx.fillStyle = color
  ctx.textAlign = align
  ctx.textBaseline = 'top'
  if (maxWidth != null) ctx.fillText(text, x, y, maxWidth)
  else ctx.fillText(text, x, y)
}

/** 按宽度折行（逐字判断，优先在标点/空格处断开） */
function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const ch of [...text]) {
    const candidate = line + ch
    if (line && ctx.measureText(candidate).width > maxWidth) {
      lines.push(line)
      line = ch
    } else {
      line = candidate
    }
  }
  if (line) lines.push(line)
  return lines
}

function drawCoverFallback(ctx: CanvasRenderingContext2D, cell: PosterCell) {
  const { item, x, y, w, h } = cell
  const [c1, c2] = coverColors(item.show.title, item.categoryName)
  const grad = ctx.createLinearGradient(x, y, x + w, y + h)
  grad.addColorStop(0, c1)
  grad.addColorStop(1, c2)
  ctx.fillStyle = grad
  ctx.fillRect(x, y, w, h)

  const size = coverSize(item.show.title)
  const base = w <= 150 ? 0.135 : 0.16
  const fontSize =
    size === 'short' ? w * (base + 0.03) : size === 'mid' ? w * base : w * (base - 0.025)
  setFont(ctx, 600, Math.max(14, fontSize), SERIF)
  ctx.fillStyle = 'rgba(247, 237, 228, 0.92)'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const padding = Math.max(10, w * 0.08)
  const lines = wrapText(ctx, item.show.title, w - padding * 2)
  const lineHeight = Math.max(18, fontSize * 1.35)
  const totalH = lines.length * lineHeight
  const startY = y + h / 2 - totalH / 2 + lineHeight / 2
  lines.forEach((line, i) => {
    ctx.fillText(line, x + w / 2, startY + i * lineHeight)
  })
}

function drawPosterBitmap(
  ctx: CanvasRenderingContext2D,
  bitmap: ImageBitmap,
  x: number,
  y: number,
  w: number,
  h: number
) {
  const bw = bitmap.width
  const bh = bitmap.height
  if (!bw || !bh) return
  const scale = Math.max(w / bw, h / bh)
  const sw = w / scale
  const sh = h / scale
  const sx = (bw - sw) / 2
  const sy = (bh - sh) / 2
  ctx.drawImage(bitmap, sx, sy, sw, sh, x, y, w, h)
}

/**
 * 生成年度回顾全面屏分享图片（1080 × 2340 PNG）。
 * - 海报按剧名去重，保持原始比例，瀑布流排布（列内固定间距、列顶错开）
 * - 不足 15 张用 5 列；15 张及以上改 7 列；仍超出可用高度时整体缩小并水平居中
 */
export async function createReviewPosterBlob(review: AnnualReview): Promise<Blob> {
  if (typeof document === 'undefined') throw new Error('当前环境不支持导出')
  // 等字体就绪，避免中文/数字回退成别的字体
  try {
    await document.fonts?.ready
  } catch {
    // 忽略字体等待失败
  }

  const bitmaps = await Promise.all(
    review.posterWall.map(async (item) => {
      const blob = item.show.poster?.thumbnail ?? item.show.poster?.display
      if (!blob) return null
      try {
        return await createImageBitmap(blob)
      } catch {
        return null
      }
    })
  )

  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建画布')

  const VALUE_FONT: PosterFont = { weight: 700, size: 32, family: SERIF }
  const SMALL_VALUE_FONT: PosterFont = { weight: 400, size: 26, family: BODY }
  const LABEL_FONT: PosterFont = { weight: 400, size: 28, family: BODY }
  const VALUE_COLOR = 'rgba(236, 230, 220, 0.9)'
  const MUTED_COLOR = 'rgba(236, 230, 220, 0.46)'
  const ACCENT_COLOR = '#e2b071'

  function maxValueWidth(label: string): number {
    return Math.max(280, CONTENT_W - measureTextPart(ctx!, label, LABEL_FONT) - 48)
  }

  // 分割线下的亮点（缺失的自动省略）；数量 / 评分 / 金额用强调色
  const facts: PosterFact[] = []
  if (review.topVenue) {
    facts.push({
      label: '最常去的场馆',
      parts: [
        { text: `${review.topVenue.name} · `, font: VALUE_FONT, color: VALUE_COLOR },
        { text: `${review.topVenue.count} 场`, font: VALUE_FONT, color: ACCENT_COLOR }
      ]
    })
  }
  if (review.topCategory) {
    facts.push({
      label: '看得最多',
      parts: [
        { text: `${review.topCategory.name} · `, font: VALUE_FONT, color: VALUE_COLOR },
        { text: `${review.topCategory.count} 场`, font: VALUE_FONT, color: ACCENT_COLOR }
      ]
    })
  }
  if (review.rating && review.rating.top[0]) {
    const rating = review.rating
    const top = rating.top[0]
    const uniqueTitles: string[] = []
    const seenTitles = new Set<string>()
    for (const item of rating.topScoreShows) {
      const title = item.show.title.trim() || '未命名'
      if (seenTitles.has(title)) continue
      seenTitles.add(title)
      uniqueTitles.push(`《${title}》`)
    }

    const ratingMaxWidth = maxValueWidth('最高评分')
    const scorePart: PosterTextPart = {
      text: `· ${top.score.toFixed(1)} 分`,
      font: VALUE_FONT,
      color: ACCENT_COLOR,
      marginLeft: 6
    }
    const candidate = (count: number): PosterTextPart[] => {
      const parts: PosterTextPart[] = uniqueTitles.slice(0, count).map((title) => ({
        text: title,
        font: VALUE_FONT,
        color: VALUE_COLOR
      }))
      if (rating.topScoreCount > count) {
        parts.push({
          text: `等 ${rating.topScoreCount} 场`,
          font: SMALL_VALUE_FONT,
          color: MUTED_COLOR,
          marginLeft: 8
        })
      }
      parts.push(scorePart)
      return parts
    }

    let bestCount = 0
    for (let count = 1; count <= uniqueTitles.length; count++) {
      if (measureParts(ctx, candidate(count)) <= ratingMaxWidth) bestCount = count
    }
    const ratingLines =
      bestCount > 0
        ? [candidate(bestCount)]
        : wrapParts(ctx, candidate(1), ratingMaxWidth)
    facts.push({ label: '最高评分', lines: ratingLines })
    facts.push({
      label: '平均评分',
      parts: [{ text: `${rating.avg.toFixed(1)} 分`, font: VALUE_FONT, color: ACCENT_COLOR }]
    })
  }
  if (review.spend) {
    facts.push({
      label: '年度花费',
      parts: [
        {
          text: formatMoney(review.spend.totalPaid),
          font: VALUE_FONT,
          color: ACCENT_COLOR
        }
      ]
    })
    facts.push({
      label: '场均花费',
      parts: [
        {
          text: formatMoney(Number(review.spend.avgPaid.toFixed(2))),
          font: VALUE_FONT,
          color: ACCENT_COLOR
        }
      ]
    })
  }

  // 固定 9:16 全屏画布：标题区保留舒展但略收紧的垂直间距，收尾句与署名固定在底部
  const labelY = 52
  const yearY = 101
  const copyY = 286
  const lineY = 374
  const dividerY = 442
  const factsTop = 476
  const factLineStep = 36
  const factLayouts = facts.map((fact) => {
    const lines =
      fact.lines ?? wrapParts(ctx, fact.parts ?? [], maxValueWidth(fact.label))
    return {
      ...fact,
      lines,
      height: 52 + Math.max(0, lines.length - 1) * factLineStep
    }
  })
  const factsHeight = factLayouts.reduce((sum, fact) => sum + fact.height, 0)
  const wallStart = factsTop + factsHeight + 24

  const quoteLine = 58
  const footTop = H - 68
  const footerLineY = footTop - 18
  const quoteTop = footerLineY - 30 - quoteLine * 2
  const maxWallHeight = Math.max(160, quoteTop - 40 - wallStart)

  const count = review.posterWall.length
  const cols = count >= 15 ? 7 : 5
  const gap = 10
  const naturalColW = (CONTENT_W - gap * (cols - 1)) / cols
  // 各列顶部错开，让海报墙保持错落感；超过 15 张时减小错开幅度以节省高度
  const baseOffsets = cols === 5 ? [24, 0, 48, 16, 36] : [24, 56, 0, 40, 72, 16, 48]

  function wallHeightAt(colWidth: number): number {
    const factor = colWidth / naturalColW
    const columnYs = baseOffsets.map((top) => top * factor)
    for (const item of review.posterWall) {
      const h = colWidth / posterAspect(item)
      let target = 0
      for (let c = 1; c < columnYs.length; c++) {
        if (columnYs[c] < columnYs[target]) target = c
      }
      columnYs[target] += h + gap
    }
    return Math.max(0, ...columnYs.map((columnBottom) => columnBottom - gap))
  }

  let colW = naturalColW
  while (colW > 32 && wallHeightAt(colW) > maxWallHeight) colW *= 0.96
  const wallHeight = wallHeightAt(colW)
  const wallTop = wallStart + Math.max(0, (maxWallHeight - wallHeight) / 2)
  const offsetScale = colW / naturalColW
  const offsets = baseOffsets.map((top) => top * offsetScale)
  const wallWidth = colW * cols + gap * (cols - 1)
  const wallLeft = (W - wallWidth) / 2

  // 瀑布流：按最短列依次放入
  const colState = offsets.map((top) => ({ y: top, cells: [] as PosterCell[] }))
  review.posterWall.forEach((item, i) => {
    const h = colW / posterAspect(item)
    let target = 0
    for (let c = 1; c < colState.length; c++) if (colState[c].y < colState[target].y) target = c
    const cell: PosterCell = {
      item,
      x: wallLeft + target * (colW + gap),
      y: wallTop + colState[target].y,
      w: colW,
      h,
      bitmap: bitmaps[i]
    }
    colState[target].cells.push(cell)
    colState[target].y += h + gap
  })

  // 背景
  const bg = ctx.createLinearGradient(0, 0, W * 0.6, H)
  bg.addColorStop(0, '#1b1c30')
  bg.addColorStop(1, '#0e0e19')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, W, H)

  const glowTop = ctx.createRadialGradient(W / 2, 0, 0, W / 2, 0, 760)
  glowTop.addColorStop(0, 'rgba(217, 160, 91, 0.2)')
  glowTop.addColorStop(1, 'rgba(217, 160, 91, 0)')
  ctx.fillStyle = glowTop
  ctx.fillRect(0, 0, W, 760)

  const glowBottom = ctx.createRadialGradient(W, H, 0, W, H, 820)
  glowBottom.addColorStop(0, 'rgba(217, 154, 143, 0.1)')
  glowBottom.addColorStop(1, 'rgba(217, 154, 143, 0)')
  ctx.fillStyle = glowBottom
  ctx.fillRect(0, H - 820, W, 820)

  // 顶部小标
  const spacedCtx = ctx as CanvasRenderingContext2D & { letterSpacing?: string }
  if ('letterSpacing' in spacedCtx) spacedCtx.letterSpacing = '3px'
  drawText(
    ctx,
    'SHOWARCHIVE · YEAR IN REVIEW',
    PAD,
    labelY,
    { weight: 400, size: 19, family: MONO },
    'rgba(217, 160, 91, 0.8)'
  )
  if ('letterSpacing' in spacedCtx) spacedCtx.letterSpacing = '0px'

  // 年份 + 文案
  drawText(
    ctx,
    String(review.year),
    PAD,
    yearY,
    { weight: 700, size: 140, family: SERIF },
    '#f4efe6'
  )
  drawText(
    ctx,
    `幕布为你拉开了 ${review.total} 次。`,
    PAD,
    copyY,
    { weight: 700, size: 52, family: SERIF },
    '#f4efe6',
    'left',
    CONTENT_W
  )
  drawText(
    ctx,
    `${review.cityCount} 座城市 · ${review.venueCount} 个场馆`,
    PAD,
    lineY,
    { weight: 400, size: 28, family: BODY },
    'rgba(236, 230, 220, 0.6)',
    'left',
    CONTENT_W
  )

  ctx.strokeStyle = 'rgba(236, 230, 220, 0.1)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(PAD, dividerY + 0.5)
  ctx.lineTo(W - PAD, dividerY + 0.5)
  ctx.stroke()

  // 分割线下的亮点
  let rowY = factsTop
  for (const fact of factLayouts) {
    drawText(ctx, fact.label, PAD, rowY + 3, LABEL_FONT, 'rgba(236, 230, 220, 0.5)')
    fact.lines.forEach((line, lineIndex) => {
      drawPartsRight(ctx, line, W - PAD, rowY + 29 + lineIndex * factLineStep)
    })
    rowY += fact.height
  }

  // 海报墙
  for (const col of colState) {
    for (const cell of col.cells) {
      ctx.save()
      roundedRect(ctx, cell.x, cell.y, cell.w, cell.h, 6)
      ctx.clip()
      if (cell.bitmap) {
        drawPosterBitmap(ctx, cell.bitmap, cell.x, cell.y, cell.w, cell.h)
      } else {
        drawCoverFallback(ctx, cell)
      }
      ctx.restore()
      // 很轻的外阴影（画在裁切之后，避免阴影被裁掉）
      ctx.save()
      roundedRect(ctx, cell.x, cell.y, cell.w, cell.h, 6)
      ctx.strokeStyle = 'rgba(236, 230, 220, 0.06)'
      ctx.lineWidth = 1
      ctx.stroke()
      ctx.restore()
    }
  }

  // 收尾句
  drawText(
    ctx,
    `${review.year} 的幕布落下。`,
    PAD,
    quoteTop,
    { weight: 700, size: 44, family: SERIF },
    'rgba(236, 230, 220, 0.88)'
  )
  drawText(
    ctx,
    '下一场，继续入场。',
    PAD,
    quoteTop + quoteLine,
    { weight: 700, size: 44, family: SERIF },
    'rgba(236, 230, 220, 0.88)'
  )

  // 页脚
  ctx.strokeStyle = 'rgba(236, 230, 220, 0.08)'
  ctx.beginPath()
  ctx.moveTo(PAD, footerLineY + 0.5)
  ctx.lineTo(W - PAD, footerLineY + 0.5)
  ctx.stroke()
  drawText(
    ctx,
    'ShowArchive',
    PAD,
    footTop,
    { weight: 500, size: 20, family: BODY },
    'rgba(236, 230, 220, 0.38)'
  )

  // 释放位图
  for (const b of bitmaps) b?.close?.()

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error('生成分享长图失败'))
    }, 'image/png')
  })
}
