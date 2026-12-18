import { defineConfig } from 'vite'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// GitHub Pages 项目页部署在子路径（https://<user>.github.io/<repo>/）；
// 本地开发或根路径部署时保持 '/'
const base = process.env.BASE_PATH || '/'

/**
 * 把主样式内联进 index.html，避免独立模式冷启动时等待外部 CSS 才首次绘制。
 * 页面本身只有约 100 KB CSS，内联后与 HTML 一次返回，启动幕布可以立刻着色。
 */
function inlineAppCss(): Plugin {
  return {
    name: 'showarchive-inline-app-css',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (!ctx.bundle) return html
        let next = html

        for (const [fileName, output] of Object.entries(ctx.bundle)) {
          if (output.type !== 'asset' || !fileName.endsWith('.css')) continue
          const css =
            typeof output.source === 'string'
              ? output.source
              : new TextDecoder().decode(output.source)
          const escaped = fileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
          const linkPattern = new RegExp(`<link[^>]+href="[^"]*${escaped}"[^>]*>`)
          if (!linkPattern.test(next)) continue

          next = next.replace(
            linkPattern,
            `<style data-inlined="app-css">${css.replace(/<\/style/gi, '<\\/style')}</style>`
          )
          // cssCodeSplit 已关闭，异步 chunk 不会单独依赖该样式文件，可安全移除重复产物。
          delete ctx.bundle[fileName]
        }

        return next
      }
    }
  }
}

export default defineConfig({
  base,
  // 构建时间戳：设置页底部显示，便于确认设备上运行的是哪一版
  define: {
    __BUILD_ID__: JSON.stringify(new Date().toISOString().slice(0, 16).replace('T', ' '))
  },
  build: {
    // 全站 CSS 只有一个入口；保留单文件产物供异步 chunk 依赖映射使用，
    // 同时 HTML 内联一份以保证冷启动不等待样式请求。
    cssCodeSplit: false
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'ShowArchive',
        short_name: 'ShowArchive',
        description: '个人观演记忆档案馆',
        lang: 'zh-CN',
        theme_color: '#141422',
        background_color: '#170a0c',
        display: 'standalone',
        start_url: '.',
        scope: '.',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,jpg,woff2}'],
        // iOS 主屏幕启动图由系统在网页启动前读取，不需要进入应用运行时预缓存；
        // 排除后可显著减少 Service Worker 安装和更新时需要校验的文件数量。
        globIgnores: ['splash/**'],
        // 相对路径：Workbox 会相对 Service Worker 所在目录解析，子路径/根路径都正确
        navigateFallback: 'index.html'
      },
      devOptions: { enabled: false }
    }),
    inlineAppCss()
  ]
})
