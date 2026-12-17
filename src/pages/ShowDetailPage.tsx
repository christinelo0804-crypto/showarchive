import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { db } from '../db/db'
import { softDeleteShow } from '../db/repositories'
import { Button, PageHeader, SectionTitle, StarRating } from '../components/ui'
import { ImagePreview } from '../components/ImagePreview'
import { Lightbox } from '../components/Lightbox'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { useToast } from '../components/Toast'
import { useCachedLiveQuery, useCachedShow } from '../lib/liveCache'
import {
  formatFullDate,
  formatMoney,
  formatMoneyWithForeign,
  formatRatio,
  paidRatio
} from '../lib/format'
import type { ImageAsset } from '../types'

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="detail-row">
      <span className="detail-label">{label}</span>
      <span className="detail-value">{value}</span>
    </div>
  )
}

export default function ShowDetailPage() {
  const toast = useToast()
  const { id } = useParams()
  const navigate = useNavigate()
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const [lightbox, setLightbox] = useState<{
    images: ImageAsset[]
    labels: string[]
    index: number
  } | null>(null)
  const show = useCachedShow(id)
  const cities = useCachedLiveQuery('cities', () => db.cities.toArray())
  const venues = useCachedLiveQuery('venues', () => db.venues.toArray())
  const categories = useCachedLiveQuery('categories', () => db.categories.toArray())
  const languages = useCachedLiveQuery('languages', () => db.languages.toArray())
  const channels = useCachedLiveQuery('ticket-channels', () => db.ticketChannels.toArray())

  useEffect(() => {
    if (!menuOpen) return
    const onDocClick = (e: globalThis.MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false)
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [menuOpen])

  // 注意：所有 Hooks 必须在条件返回之前调用，避免 React Hooks 顺序错误。
  const cityNameMap = useMemo(() => new Map((cities ?? []).map((c) => [c.id, c.name])), [cities])
  const venueNameMap = useMemo(() => new Map((venues ?? []).map((v) => [v.id, v.name])), [venues])
  const categoryNameMap = useMemo(
    () => new Map((categories ?? []).map((c) => [c.id, c.name])),
    [categories]
  )
  const languageNameMap = useMemo(
    () => new Map((languages ?? []).map((l) => [l.id, l.name])),
    [languages]
  )
  const channelNameMap = useMemo(
    () => new Map((channels ?? []).map((c) => [c.id, c.name])),
    [channels]
  )

  // 价格摘要条（方案三）：票面与实付都能算出结果时才展示
  const priceSummary = useMemo(() => {
    const face = show?.faceValue
    const paid = show?.paidPrice
    if (face == null || paid == null || face <= 0) return null
    const diff = paid - face
    const ratio = paidRatio(paid, face)
    return {
      diffText: diff === 0 ? '原价' : `${diff > 0 ? '溢价' : '折扣'} ${formatMoney(Math.abs(diff))}`,
      ratioText: formatRatio(ratio),
      tone: diff > 0 ? 'over' : diff < 0 ? 'under' : ''
    }
  }, [show?.faceValue, show?.paidPrice])

  if (show === undefined) {
    return (
      <div className="page page-detail" aria-busy="true">
        <p className="muted">读取中…</p>
      </div>
    )
  }

  if (show === null) {
    return (
      <div className="page">
        <p className="muted">记录不存在或已删除。</p>
      </div>
    )
  }

  const cityName = show.cityId ? cityNameMap.get(show.cityId) ?? '' : ''
  const venueName = show.venueId ? venueNameMap.get(show.venueId) ?? '' : ''
  const category2Name = show.categoryLevel2Id ? categoryNameMap.get(show.categoryLevel2Id) : undefined
  const category1Name = show.categoryLevel1Id ? categoryNameMap.get(show.categoryLevel1Id) : undefined
  const displayCategoryName = category2Name ?? category1Name
  const languageName = show.languageId ? languageNameMap.get(show.languageId) : undefined
  const channelName = show.ticketChannelId ? channelNameMap.get(show.ticketChannelId) : undefined
  const noteImages = show.noteImages ?? []
  const noteLabels = noteImages.map((_, i) => `图${i + 1}`)
  const posterAsset = show.poster
  const ticketAsset = show.ticketImage
  const seatViewAsset = show.seatViewImage

  function openLightbox(images: ImageAsset[], labels: string[], index: number) {
    setLightbox({ images, labels, index })
  }

  async function handleDelete() {
    if (!id) return
    await softDeleteShow(id)
    setDeleteOpen(false)
    toast.push('success', '记录已移入回收站')
    navigate('/shows', { replace: true })
  }

  return (
    <div className="page page-detail">
      <PageHeader
        eyebrow={show.isDraft ? 'Draft' : 'Archive Entry'}
        title={show.title}
        subtitle={`${formatFullDate(show.date)} ${show.time} · ${cityName} · ${venueName}`}
        back
        action={
          <div className="detail-actions" ref={menuRef}>
            <Button
              type="button"
              variant="ghost"
              className="btn-sm"
              onClick={() => navigate(`/shows/${show.id}/edit`, { replace: true })}
            >
              编辑
            </Button>
            <button
              type="button"
              className="icon-btn detail-more-btn"
              onClick={() => setMenuOpen((o) => !o)}
              aria-label="更多操作"
              aria-expanded={menuOpen}
            >
              ⋯
            </button>
            {menuOpen && (
              <div className="menu detail-more-menu">
                <button
                  type="button"
                  className="menu-item danger"
                  onClick={() => {
                    setMenuOpen(false)
                    setDeleteOpen(true)
                  }}
                >
                  删除
                </button>
              </div>
            )}
          </div>
        }
      />

      <div className="detail-meta">
        <span className={`status-chip status-${show.status}`}>
          {show.status === 'upcoming' ? '待观看' : show.status === 'expired' ? '已过期' : '已观看'}
        </span>
        {displayCategoryName && <span className="category-chip">{displayCategoryName}</span>}
        {languageName && <span className="category-chip">{languageName}</span>}
      </div>

      {posterAsset && (
        <div className="detail-poster">
          <button
            type="button"
            className="detail-image-btn"
            onClick={() => openLightbox([posterAsset], ['海报'], 0)}
          >
            <ImagePreview
              asset={posterAsset}
              alt={show.title}
              className="detail-poster-img"
              decoding="sync"
            />
          </button>
        </div>
      )}

      {show.content && (
        <section className="form-section">
          <SectionTitle kicker="Content">演出内容</SectionTitle>
          <p className="detail-prose">{show.content}</p>
        </section>
      )}

      <section className="form-section">
        <SectionTitle kicker="Details">详细信息</SectionTitle>
        <div className="detail-rows">
          {channelName && <Row label="购票渠道" value={channelName} />}
          {show.seat && <Row label="座位号" value={show.seat} />}
          <Row
            label="票面价格"
            value={formatMoneyWithForeign(
              show.faceValue,
              show.faceForeignAmount,
              show.faceForeignCurrency
            )}
          />
          <Row
            label="实付价格"
            value={formatMoneyWithForeign(
              show.paidPrice,
              show.paidForeignAmount,
              show.paidForeignCurrency
            )}
          />
          {show.cast && <Row label="演出阵容" value={show.cast} />}
        </div>
        {priceSummary && (
          <div className={`calc-bar${priceSummary.tone ? ` calc-bar-${priceSummary.tone}` : ''}`}>
            <div className="calc-col">
              <span className="calc-label">差价</span>
              <span className={`calc-value${priceSummary.tone ? ` calc-${priceSummary.tone}` : ''}`}>
                {priceSummary.diffText}
              </span>
            </div>
            <div className="calc-col">
              <span className="calc-label">实付率</span>
              <span className={`calc-value${priceSummary.tone ? ` calc-${priceSummary.tone}` : ''}`}>
                {priceSummary.ratioText}
              </span>
            </div>
          </div>
        )}
      </section>

      {(show.rating != null || show.review) && (
        <section className="form-section">
          {show.rating != null && (
            <>
              <SectionTitle kicker="Rating">我的评分</SectionTitle>
              <div className="rating-block">
                <StarRating value={show.rating} />
              </div>
            </>
          )}
          {show.review && (
            <>
              <SectionTitle kicker="Review">我的评价</SectionTitle>
              <p className="detail-prose">{show.review}</p>
            </>
          )}
        </section>
      )}

      {ticketAsset && (
        <section className="form-section">
          <SectionTitle kicker="Ticket">票根图</SectionTitle>
          <button
            type="button"
            className="detail-image-btn"
            onClick={() => openLightbox([ticketAsset], ['票根图'], 0)}
          >
            <div className="detail-image-single">
              <ImagePreview asset={ticketAsset} alt="票根图" />
            </div>
          </button>
        </section>
      )}

      {seatViewAsset && (
        <section className="form-section">
          <SectionTitle kicker="Seat View">座位视角图</SectionTitle>
          <button
            type="button"
            className="detail-image-btn"
            onClick={() => openLightbox([seatViewAsset], ['座位视角图'], 0)}
          >
            <div className="detail-image-single">
              <ImagePreview asset={seatViewAsset} alt="座位视角图" />
            </div>
          </button>
        </section>
      )}

      {(show.notes || noteImages.length > 0) && (
        <section className="form-section">
          <SectionTitle kicker="Notes">备注</SectionTitle>
          {show.notes && <p className="detail-prose">{show.notes}</p>}
          {noteImages.length > 0 && (
            <div className="gallery-grid gallery-grid-notes">
              {noteImages.map((asset, i) => (
                <figure key={i} className="gallery-item">
                  <button
                    type="button"
                    className="detail-image-btn"
                    onClick={() => openLightbox(noteImages, noteLabels, i)}
                  >
                    <ImagePreview asset={asset} alt={`图${i + 1}`} />
                  </button>
                  <figcaption>图{i + 1}</figcaption>
                </figure>
              ))}
            </div>
          )}
        </section>
      )}

      {lightbox && (
        <Lightbox
          images={lightbox.images}
          labels={lightbox.labels}
          index={lightbox.index}
          onChange={(i) => setLightbox((lb) => (lb ? { ...lb, index: i } : lb))}
          onClose={() => setLightbox(null)}
        />
      )}

      <ConfirmDialog
        open={deleteOpen}
        title="删除记录"
        message="删除后记录会进入回收站，可随时恢复。"
        confirmText="删除"
        danger
        onConfirm={() => void handleDelete()}
        onClose={() => setDeleteOpen(false)}
      />
    </div>
  )
}
