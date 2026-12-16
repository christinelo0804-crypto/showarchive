import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { activeShows } from '../db/repositories'
import { reviewWindowYear } from '../lib/annualReview'
import { todayISO } from '../lib/format'

const remindedKey = (year: number) => `showarchive:annual-review-reminded-${year}`
const dismissedKey = (year: number) => `showarchive:annual-review-dismissed-${year}`

function readFlag(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeFlag(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // 存储不可用时只影响本次会话
  }
}

/**
 * 年度回顾提醒：每年 12 月 1 日 – 次年 1 月 31 日，每天首次打开应用弹一次。
 * - 「查看年度回顾」/「稍后再看」：当天不再弹，次日恢复
 * - 「不再弹窗」：这一年度不再弹（下一年的回顾照常提醒）
 */
export default function AnnualReviewReminder() {
  const navigate = useNavigate()
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const [info, setInfo] = useState<{ year: number; total: number; cityCount: number } | null>(null)

  useEffect(() => {
    let cancelled = false
    let timer: number | undefined

    void (async () => {
      // 已经在回顾页里就不弹
      if (location.pathname.startsWith('/review/')) return
      const year = reviewWindowYear()
      if (year == null) return
      if (readFlag(dismissedKey(year)) === '1') return
      if (readFlag(remindedKey(year)) === todayISO()) return

      const shows = await activeShows()
      if (cancelled) return
      const yearShows = shows.filter((s) => s.date.startsWith(`${year}-`))
      if (yearShows.length === 0) return
      const cityCount = new Set(yearShows.map((s) => s.cityId)).size

      // 等其它弹窗（例如演出提醒）关掉再弹，避免叠在一起
      const waitAndShow = () => {
        if (cancelled) return
        if (document.querySelector('.modal-overlay, .review-root')) {
          timer = window.setTimeout(waitAndShow, 400)
          return
        }
        writeFlag(remindedKey(year), todayISO())
        setInfo({ year, total: yearShows.length, cityCount })
        setOpen(true)
      }
      timer = window.setTimeout(waitAndShow, 300)
    })()

    return () => {
      cancelled = true
      if (timer) window.clearTimeout(timer)
    }
  }, [location.pathname])

  if (!open || !info) return null

  function close() {
    setOpen(false)
  }

  function goReview() {
    setOpen(false)
    navigate(`/review/${info!.year}`)
  }

  function dismissForever() {
    writeFlag(dismissedKey(info!.year), '1')
    setOpen(false)
  }

  return (
    <div className="modal-overlay review-remind-overlay" onClick={close}>
      <div
        className="review-remind-card"
        role="dialog"
        aria-modal="true"
        aria-label={`${info.year} 年度回顾`}
        onClick={(e) => e.stopPropagation()}
      >
        <p className="review-kicker">Year in Review</p>
        <h2>{info.year} 年度回顾已生成</h2>
        <p>
          这一年，你走进了 {info.total} 场演出、{info.cityCount} 座城市。要不要花一分钟，把这一年翻一遍？
        </p>
        <div className="review-remind-actions">
          <button type="button" className="btn btn-primary" onClick={goReview}>
            查看年度回顾
          </button>
          <button type="button" className="btn btn-ghost" onClick={close}>
            稍后再看
          </button>
        </div>
        <button type="button" className="review-remind-link" onClick={dismissForever}>
          不再弹窗
        </button>
      </div>
    </div>
  )
}
