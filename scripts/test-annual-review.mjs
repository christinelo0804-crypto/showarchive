// 年度回顾数据计算与提醒窗口自测：node scripts/test-annual-review.mjs
import { createServer } from 'vite'

const server = await createServer({
  root: process.cwd(),
  server: { middlewareMode: true, hmr: false },
  appType: 'custom',
  logLevel: 'error'
})

try {
  const mod = await server.ssrLoadModule('/src/lib/annualReview.ts')
  const {
    buildAnnualReview,
    reviewWindowYear,
    isReviewWindowOpen,
    chineseCount,
    pickEvenlySpacedIndices
  } = mod

  const fail = []
  const eq = (label, got, expected) => {
    const a = JSON.stringify(got)
    const b = JSON.stringify(expected)
    if (a !== b) fail.push(`${label}: ${a}（期望 ${b}）`)
  }

  // ---------- 提醒窗口 ----------
  eq('2026-12-15 → 回顾年份', reviewWindowYear(new Date(2026, 11, 15)), 2026)
  eq('2027-01-10 → 回顾年份', reviewWindowYear(new Date(2027, 0, 10)), 2026)
  eq('2027-03-01 → 关闭', reviewWindowYear(new Date(2027, 2, 1)), null)
  eq('2026-12-01 在窗口内', isReviewWindowOpen(2026, new Date(2026, 11, 1)), true)
  eq('2027-02-01 不在窗口内', isReviewWindowOpen(2026, new Date(2027, 1, 1)), false)
  eq('中文数字 4', chineseCount(4), '四')
  eq('封面海报等距：6 部全取', pickEvenlySpacedIndices(6), [0, 1, 2, 3, 4, 5])
  eq('封面海报等距：7 部', pickEvenlySpacedIndices(7), [0, 1, 2, 4, 5, 6])
  eq('封面海报等距：8 部', pickEvenlySpacedIndices(8), [0, 1, 3, 4, 6, 7])
  eq('封面海报等距：10 部', pickEvenlySpacedIndices(10), [0, 2, 4, 5, 7, 9])
  eq('封面海报等距：26 部', pickEvenlySpacedIndices(26), [0, 5, 10, 15, 20, 25])
  eq('封面海报不足 6 部全部展示', pickEvenlySpacedIndices(4), [0, 1, 2, 3])
  eq('影像等距：12 场取 9 张', pickEvenlySpacedIndices(12, 9), [0, 1, 3, 4, 6, 7, 8, 10, 11])

  // ---------- 示例数据 ----------
  let seq = 0
  const mk = (p) => ({
    id: `s${++seq}`,
    title: '未命名',
    date: '2026-01-01',
    time: '19:30',
    cityId: 'sh',
    venueId: 'sh1',
    categoryLevel1Id: 'drama',
    categoryLevel2Id: null,
    status: 'watched',
    isDraft: false,
    createdAt: '',
    updatedAt: '',
    ...p
  })

  const allShows = [
    // 2024：茶馆 + 上海（让 2026 的茶馆不算首次、上海不算新城市）
    mk({ date: '2024-04-01', title: '茶馆' }),
    // 2025：两场
    mk({ date: '2025-05-01', title: 'A' }),
    mk({ date: '2025-06-01', title: 'B' }),
    // 2026：五场
    mk({
      date: '2026-03-08',
      title: '罗密欧与朱丽叶',
      cityId: 'sh',
      venueId: 'sh1',
      rating: 4.5,
      paidPrice: 520,
      faceValue: 580,
      languageId: 'zh'
    }),
    mk({
      date: '2026-05-01',
      time: '14:00',
      title: '茶馆',
      cityId: 'bj',
      venueId: 'bj1',
      rating: 5,
      paidPrice: 480,
      faceValue: 500,
      languageId: 'zh',
      notes: '不错'
    }),
    mk({
      date: '2026-05-01',
      time: '19:30',
      title: '茶馆',
      cityId: 'bj',
      venueId: 'bj1',
      rating: 5,
      paidPrice: 480,
      faceValue: 480,
      languageId: 'zh',
      ticketImage: { contentType: 'image/jpeg', display: new Blob(['x']) }
    }),
    mk({
      date: '2026-11-11',
      title: '大狀王',
      cityId: 'sh',
      venueId: 'sh2',
      paidPrice: 880,
      faceValue: 900,
      languageId: 'zh'
    }),
    mk({
      date: '2026-11-20',
      title: '剧院魅影',
      cityId: 'cd',
      venueId: 'cd1',
      status: 'upcoming',
      languageId: 'en',
      seatViewImage: { contentType: 'image/jpeg', display: new Blob(['y']) },
      noteImages: [{ contentType: 'image/jpeg', display: new Blob(['z']) }]
    })
  ]

  const lookups = {
    categoryNames: new Map([['drama', '戏剧']]),
    cityNames: new Map([
      ['sh', '上海'],
      ['bj', '北京'],
      ['cd', '成都']
    ]),
    venueNames: new Map([
      ['sh1', '上海大剧院'],
      ['sh2', '上海文化广场'],
      ['bj1', '国家大剧院'],
      ['cd1', '成都城市音乐厅']
    ]),
    languageNames: new Map([
      ['zh', '中文'],
      ['en', '英语']
    ])
  }

  const r = buildAnnualReview(allShows, 2026, lookups)
  if (!r) {
    fail.push('2026 应生成回顾，但返回了 null')
  } else {
    eq('总场次', r.total, 5)
    eq('状态拆分', [r.watched, r.upcoming, r.expired], [4, 1, 0])
    eq('上一年场次', r.prevYearTotal, 2)
    eq('有更早历史', r.hasEarlierHistory, true)
    eq('城市数', r.cityCount, 3)
    eq('场馆数', r.venueCount, 4)
    eq('最常去的城市', [r.cities[0].name, r.cities[0].count], ['北京', 2])
    eq('今年首次观演的城市', r.newCities, ['北京', '成都'])
    eq('月度分布', r.months, [0, 0, 1, 0, 2, 0, 0, 0, 0, 0, 2, 0])
    eq('最忙月份', r.busiest, { month: 5, count: 2 })
    eq('类别', r.topCategory, { name: '戏剧', count: 5, pct: 100 })
    eq('最常去的场馆', [r.topVenue.name, r.topVenue.count], ['国家大剧院', 2])
    eq('场馆前 5 数量', r.venues.length, 4)
    eq('剧目总数', r.allTitlesCount, 4)
    eq('首次看场次', r.firstTimeShowCount, 3)
    eq('首次看剧目', r.firstTimeShows.map((s) => s.title), ['剧院魅影', '大狀王', '罗密欧与朱丽叶'])
    eq('重刷剧目', r.rewatchTitles.map((x) => [x.title, x.count]), [['茶馆', 2]])
    eq('重刷多看场次', r.rewatchExtraCount, 1)
    eq('评分', r.rating && [r.rating.count, r.rating.fullCount], [3, 2])
    eq('最高分并列场次数', r.rating && r.rating.topScoreCount, 2)
    eq('并列最高分按演出时间从早到晚', r.rating && r.rating.topScoreShows.map((x) => x.show.time), ['14:00', '19:30'])
    eq('评分均值', r.rating && Number(r.rating.avg.toFixed(2)), 4.83)
    eq('评分 Top1', r.rating && r.rating.top[0].score, 5)
    eq('花费场次', r.spend && r.spend.count, 4)
    eq('花费合计', r.spend && r.spend.totalPaid, 2360)
    eq('最贵一场', r.spend && r.spend.top[0].paid, 880)
    eq('实付率', r.spend && Math.round(r.spend.ratio), 96)
    eq('语言数', r.languageCount, 2)
    eq('语言分布', r.languages && r.languages.map((l) => [l.name, l.count]), [['中文', 4], ['英语', 1]])
    eq('观演记录=该年演出记录数', r.keepsakes && r.keepsakes.recordCount, 5)
    eq('票根/现场照', r.keepsakes && [r.keepsakes.ticketCount, r.keepsakes.photoCount], [1, 2])
    eq('影像数量（不限制一场一张）', r.keepsakes && r.keepsakes.images.length, 3)
    eq(
      '同一场演出可提供多张影像',
      r.keepsakes && new Set(r.keepsakes.images.map((image) => image.showId)).size,
      2
    )
    eq('第一场', r.firstShow.title, '罗密欧与朱丽叶')
    eq('最后一场', r.lastShow && r.lastShow.title, '剧院魅影')
    eq('海报墙（按剧名去重）', r.posterWall.map((p) => p.title).sort(), ['大狀王', '剧院魅影', '罗密欧与朱丽叶', '茶馆'].sort())
  }

  eq('没有记录的年份返回 null', buildAnnualReview(allShows, 2023, lookups), null)

  // 只有一场时：没有「最后一场」、没有重刷
  const one = buildAnnualReview([mk({ date: '2026-02-02', title: '唯一一场' })], 2026, lookups)
  eq('单场 lastShow', one && one.lastShow, null)
  eq('单场 rewatch', one && one.rewatchTitles.length, 0)
  eq('单场 hasEarlierHistory', one && one.hasEarlierHistory, false)

  console.log(`年度回顾用例跑完：${fail.length === 0 ? '全部通过' : `${fail.length} 项未通过`}`)
  if (fail.length > 0) {
    console.error('❌ 未通过：\n' + fail.join('\n'))
    process.exitCode = 1
  } else {
    console.log('✅ 年度回顾数据计算与提醒窗口全部通过')
  }
} finally {
  await server.close()
}
