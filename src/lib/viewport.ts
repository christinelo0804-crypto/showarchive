/**
 * iOS 独立模式（主屏幕 PWA）对 viewport 的 user-scalable 限制支持不稳定，
 * 因此同时监听 WebKit 的 gesture 事件和多指 touchmove，阻止页面整体缩放。
 * 地图组件使用自己的 Pointer Events 缩放，必须保留该区域的双指操作。
 */
const ALLOW_CUSTOM_PINCH_SELECTOR = '.city-map'

function allowsCustomPinch(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(ALLOW_CUSTOM_PINCH_SELECTOR) != null
}

export function installViewportGuards(): void {
  if (typeof document === 'undefined') return

  const preventGesture = (event: Event) => {
    if (!allowsCustomPinch(event.target)) event.preventDefault()
  }

  const preventMultiTouchMove = (event: TouchEvent) => {
    if (event.touches.length > 1 && !allowsCustomPinch(event.target)) {
      event.preventDefault()
    }
  }

  // 这些是 iOS Safari / WKWebView 的非标准事件，阻止它们才能可靠关闭页面级 pinch zoom。
  document.addEventListener('gesturestart', preventGesture, { passive: false })
  document.addEventListener('gesturechange', preventGesture, { passive: false })
  document.addEventListener('gestureend', preventGesture, { passive: false })
  document.addEventListener('touchmove', preventMultiTouchMove, { passive: false })
}
