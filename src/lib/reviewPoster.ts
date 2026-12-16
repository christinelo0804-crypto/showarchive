import type { AnnualReview, ReviewPosterItem } from './annualReview'
import { coverColors, coverSize } from './posterCover'

const W = 1080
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
 * 生成年度回顾分享长图（1080 宽 PNG）。
 * - 海报按剧名去重，保持原始比例，瀑布流排布（列内固定间距、列顶错开）
 * - ≤15 张用 5 列；>15 张改 6 列；行数更多时高度向下延长（基础 1920）
 */
export async function createReviewPosterBlob(review: AnnualReview): Promise<Blob> {
  if (typeof document === 'undefined') throw new Error('当前环境不支持导出')
  // 等字体就绪，避免中文/数字回退成别的字体
  try {
    await document.fonts?.ready
  } catch {
    // 忽略字体等待失败
  }

  const count = review.posterWall.length
  const cols = count <= 15 ? 5 : 6
  const gap = 12
  const colW = (CONTENT_W - gap * (cols - 1)) / cols
  // 各列起点故意错开得更大（1080 宽画布上的 px）：顶部、底部都形成明显的高低错落
  const offsets = cols === 5 ? [96, 0, 168, 48, 132] : [84, 156, 0, 120, 180, 36]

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

  // 5 条亮点（缺失的自动省略）
  const facts: Array<[string, string]> = []
  if (review.topVenue) facts.push(['最常去的场馆', `${review.topVenue.name} · ${review.topVenue.count} 场`])
  if (review.topCategory)
    facts.push(['看得最多', `${review.topCategory.name} · ${review.topCategory.count} 场`])
  if (review.rating && review.rating.top[0]) {
    facts.push([
      '最高评分',
      `《${review.rating.top[0].show.title}》 · ${review.rating.top[0].score.toFixed(1)} 分`
    ])
    facts.push(['平均评分', `${review.rating.avg.toFixed(1)} 分`])
  }

  // 先算纵向位置（海报区高度依赖列内堆叠）
  let y = 74
  const labelY = y
  y += 44
  const yearY = y
  y += 156
  const copyY = y
  y += 80
  const lineY = y
  y += 46
  const dividerY = y
  y += 30
  const factsTop = y
  y += facts.length * 54 + 26
  const wallTop = y

  // 瀑布流：按最短列依次放入
  const colState = offsets.map((top) => ({ y: top, cells: [] as PosterCell[] }))
  review.posterWall.forEach((item, i) => {
    const h = colW / posterAspect(item)
    let target = 0
    for (let c = 1; c < colState.length; c++) if (colState[c].y < colState[target].y) target = c
    const cell: PosterCell = {
      item,
      x: PAD + target * (colW + gap),
      y: wallTop + colState[target].y,
      w: colW,
      h,
      bitmap: bitmaps[i]
    }
    colState[target].cells.push(cell)
    colState[target].y += h + gap
  })
  const wallBottom =
    wallTop + Math.max(0, ...colState.map((c) => c.y - gap))

  const quoteLine = 66
  // 海报少时仍保持 1920 基础高度，把收尾句与署名贴到底部；海报多时向下延长
  const quoteTopNeeded = wallBottom + 56
  const footTopNeeded = quoteTopNeeded + quoteLine * 2 + 30
  const H = Math.max(1920, Math.ceil(footTopNeeded + 124))
  const quoteTop = H - 286
  const footTop = quoteTop + quoteLine * 2 + 30

  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建画布')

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
    `${review.cityCount} 座城市 · ${review.venueCount} 个场馆 · 年度观演档案`,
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

  // 4 条亮点
  facts.forEach(([label, value], i) => {
    const rowY = factsTop + i * 54
    drawText(
      ctx,
      label,
      PAD,
      rowY + 4,
      { weight: 400, size: 26, family: BODY },
      'rgba(236, 230, 220, 0.5)'
    )
    drawText(
      ctx,
      value,
      W - PAD,
      rowY,
      { weight: 700, size: 30, family: SERIF },
      'rgba(236, 230, 220, 0.88)',
      'right',
      620
    )
  })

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
  ctx.moveTo(PAD, footTop - 14 + 0.5)
  ctx.lineTo(W - PAD, footTop - 14 + 0.5)
  ctx.stroke()
  drawText(
    ctx,
    'ShowArchive',
    PAD,
    footTop + 8,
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
