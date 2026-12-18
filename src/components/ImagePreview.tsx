import { useMemo } from 'react'
import type { CSSProperties } from 'react'
import type { ImageAsset } from '../types'

// 模块级图片链接缓存：同一 Blob 只生成一次 ObjectURL，
// 避免列表/日历/相册频繁挂载时重复创建与解码。
const imageUrlByBlob = new WeakMap<Blob, string>()
const imageUrlByKey = new Map<string, string>()

function getImageUrl(source?: Blob, cacheKey?: string): string | null {
  if (!source) return null
  const cachedByKey = cacheKey ? imageUrlByKey.get(cacheKey) : undefined
  if (cachedByKey) return cachedByKey
  const cached = imageUrlByBlob.get(source)
  if (cached) return cached
  const url = URL.createObjectURL(source)
  imageUrlByBlob.set(source, url)
  if (cacheKey) imageUrlByKey.set(cacheKey, url)
  return url
}

export function ImagePreview({
  asset,
  alt,
  className,
  style,
  preferThumb = false,
  decoding = 'sync'
}: {
  asset: ImageAsset
  alt?: string
  className?: string
  /** 内联样式（如裁切参数） */
  style?: CSSProperties
  /** 小尺寸场景（日历格子、抽屉缩略图）优先用 400px 缩略图，避免解码大图卡顿 */
  preferThumb?: boolean
  /** 首屏关键图片可设为 sync，避免先画空框再补图的闪动 */
  decoding?: 'sync' | 'async' | 'auto'
}) {
  // 同步取得 ObjectURL：首帧直接挂载 <img>，不要再等一次 effect + setState。
  // IndexedDB 重读会生成新的 Blob，因此优先用稳定的 asset.cacheKey 复用 URL。
  const url = useMemo(() => {
    const useThumbnail = preferThumb ? Boolean(asset.thumbnail) : !asset.display
    const source = useThumbnail ? asset.thumbnail : asset.display
    const variant = useThumbnail ? 'thumb' : 'display'
    const cacheKey = asset.cacheKey
      ? `${asset.cacheKey}:${variant}:${source?.size ?? 0}`
      : undefined
    return getImageUrl(source, cacheKey)
  }, [asset, preferThumb])

  return url ? (
    <img
      className={className}
      src={url}
      alt={alt ?? ''}
      style={style}
      decoding={decoding}
      draggable={false}
    />
  ) : null
}
