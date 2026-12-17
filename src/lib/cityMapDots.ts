/** 圆点基准直径（px），分档在此基础上放大 */
export const DOT_BASE_SIZE = 14

/**
 * 按场次分四档：点越大越亮；4 场以上额外带外发光。
 * 地图上的圆点与下方图例都从这里取数值，保证两边永远一致。
 */
export const DOT_TIERS = [
  { label: '1 场', scale: 0.85, opacity: 0.62, glow: false },
  { label: '2–3 场', scale: 1.1, opacity: 0.85, glow: false },
  { label: '4–6 场', scale: 1.3, opacity: 1, glow: true },
  { label: '7 场以上', scale: 1.55, opacity: 1, glow: true }
] as const

/** 某个场次对应的圆点样式 */
export function dotTierOf(count: number) {
  if (count >= 7) return DOT_TIERS[3]
  if (count >= 4) return DOT_TIERS[2]
  if (count >= 2) return DOT_TIERS[1]
  return DOT_TIERS[0]
}
