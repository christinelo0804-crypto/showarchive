import { Fragment, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { ImagePreview } from './ImagePreview'
import { PosterThumb } from './PosterThumb'
import { formatDate } from '../lib/format'
import { coverColors, coverSize } from '../lib/posterCover'
import type { Category, City, ImageAsset, Show, Venue } from '../types'

interface MonthGroup {
  month: string
  label: string
  shows: Show[]
}

interface YearGroup {
  year: string
  months: MonthGroup[]
}

function AlbumCover({ show, categoryName }: { show: Show; categoryName: string }) {
  const colors = coverColors(show.title, categoryName)
  return (
    <span
      className="show-album-cover"
      style={{ background: `linear-gradient(155deg, ${colors[0]}, ${colors[1]})` }}
    >
      <span className={`show-album-cover-title show-album-cover-title-${coverSize(show.title)}`}>
        {show.title}
      </span>
    </span>
  )
}

function hasImageSource(asset?: ImageAsset): asset is ImageAsset {
  return Boolean(asset && (asset.display || asset.thumbnail))
}

/** 除海报外的全部图片：票根 → 座位视角 → 备注图片 */
function showAlbumImages(show: Show): ImageAsset[] {
  const images: ImageAsset[] = []
  if (hasImageSource(show.ticketImage)) images.push(show.ticketImage)
  if (hasImageSource(show.seatViewImage)) images.push(show.seatViewImage)
  for (const image of show.noteImages ?? []) {
    if (hasImageSource(image)) images.push(image)
  }
  return images
}

export function ShowAlbum({
  shows,
  categories,
  cities,
  venues
}: {
  shows: Show[]
  categories: Category[]
  cities: City[]
  venues: Venue[]
}) {
  const groups = useMemo(() => {
    const sorted = [...shows].sort((a, b) => (a.date < b.date ? 1 : -1))
    const yearMap = new Map<string, Map<string, Show[]>>()
    for (const show of sorted) {
      const year = show.date.slice(0, 4)
      const month = show.date.slice(5, 7)
      const months = yearMap.get(year) ?? new Map<string, Show[]>()
      const list = months.get(month) ?? []
      list.push(show)
      months.set(month, list)
      yearMap.set(year, months)
    }
    const result: YearGroup[] = []
    for (const [year, months] of yearMap) {
      result.push({
        year,
        months: [...months.entries()].map(([month, list]) => ({
          month,
          label: `${Number(month)}月`,
          shows: list
        }))
      })
    }
    return result
  }, [shows])

  const categoryNameMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c.name])),
    [categories]
  )
  const cityNameMap = useMemo(() => new Map(cities.map((c) => [c.id, c.name])), [cities])
  const venueNameMap = useMemo(() => new Map(venues.map((v) => [v.id, v.name])), [venues])
  // 自动封面的配色与首页一致：按「一级类别」取色（列表副标题仍用二级优先）
  const level1Name = (show: Show) =>
    show.categoryLevel1Id ? categoryNameMap.get(show.categoryLevel1Id) ?? '' : ''
  const showCategoryName = (show: Show) =>
    (show.categoryLevel2Id ? categoryNameMap.get(show.categoryLevel2Id) : undefined) ??
    (show.categoryLevel1Id ? categoryNameMap.get(show.categoryLevel1Id) : undefined) ??
    ''
  const cityName = (id: string) => cityNameMap.get(id) ?? ''
  const venueName = (id: string) => venueNameMap.get(id) ?? ''

  return (
    <div className="show-album">
      {groups.map((group) => (
        <Fragment key={group.year}>
          <div className="show-album-year">{group.year}</div>
          {group.months.map((month) => (
            <Fragment key={month.month}>
              <div className="show-album-month">{month.label}</div>
              {month.shows.map((show) => {
                const images = showAlbumImages(show)
                return (
                  <Link
                    key={show.id}
                    to={`/shows/${show.id}`}
                    className="show-album-item"
                    aria-label={`${show.title}，查看演出详情`}
                  >
                    <span className="show-album-poster">
                      {show.poster && (show.poster.display || show.poster.thumbnail) ? (
                        <PosterThumb
                          poster={show.poster}
                          posterCrop={show.posterCrop}
                          title={show.title}
                          className=""
                          decoding="sync"
                        />
                      ) : (
                        <AlbumCover show={show} categoryName={level1Name(show)} />
                      )}
                    </span>

                    <span className="show-album-body">
                      <span className="show-album-head">
                        <span className="show-album-copy">
                          <span className="show-album-title">{show.title}</span>
                          <span className="show-album-meta">
                            {showCategoryName(show)} · {cityName(show.cityId)} ·{' '}
                            {venueName(show.venueId)}
                          </span>
                        </span>
                        <span className="show-album-side">
                          <span className="show-album-date">{formatDate(show.date)}</span>
                          {show.status === 'upcoming' ? (
                            <span className="show-album-tag upcoming">待观看</span>
                          ) : show.status === 'expired' ? (
                            <span className="show-album-tag expired">已过期</span>
                          ) : show.rating != null ? (
                            <span className="show-album-rating">★ {show.rating.toFixed(1)}</span>
                          ) : null}
                        </span>
                      </span>

                      {images.length > 0 && (
                        <span className="show-album-media">
                          {images.map((image, index) => (
                            <span className="show-album-photo" key={`${show.id}-${index}`}>
                              <ImagePreview
                                asset={image}
                                alt={`${show.title} 图片 ${index + 1}`}
                                className="show-album-photo-img"
                                preferThumb
                                decoding="sync"
                              />
                            </span>
                          ))}
                        </span>
                      )}
                    </span>
                  </Link>
                )
              })}
            </Fragment>
          ))}
        </Fragment>
      ))}
    </div>
  )
}
