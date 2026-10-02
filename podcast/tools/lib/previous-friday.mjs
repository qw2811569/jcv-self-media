// 「上一個週五集」唯一的 resolver（Codex R11 H1）。
//
// 以前七處各寫一份：check-friday-events 排除取消集、同一天用集號定先後；其他六處只按日期排序，
// 同一天兩集時吃 registry 的列順序。結果是換列順序就換開獎母體，驗收身分（只綁排序後的候選）卻不變。
// 規則只有一份：slot_type=fri、沒有取消、集號與播出日都早於本集。最晚的那天只能有一集；
// 兩集同一天是 registry 本身錯了，回報 ambiguous 讓呼叫端擋下，不替資料挑一集。
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/u

export function priorFridayCandidates(registryEpisodes, { airDate, episode }) {
  if (!ISO_DATE.test(airDate ?? '') || !Number.isInteger(episode)) {
    throw Error(`PRIOR_FRIDAY_CURRENT_INVALID air_date=${String(airDate)} episode=${String(episode)}`)
  }
  return Object.entries(registryEpisodes ?? {})
    .filter(([, entry]) => entry?.slot_type === 'fri' && entry.status !== 'cancelled'
      && Number.isInteger(entry.episode) && entry.episode < episode
      && ISO_DATE.test(entry.air_date ?? '') && entry.air_date < airDate)
    .map(([episodeArg, entry]) => ({ episodeArg, episode: entry.episode, airDate: entry.air_date, entry }))
    .sort((a, b) => a.airDate.localeCompare(b.airDate) || a.episode - b.episode)
}

// { prior, ambiguous, candidates }：prior 是唯一勝出者或 null；ambiguous 是同在最晚那天的集（≥2 才有）。
export function resolvePriorFriday(registryEpisodes, current) {
  const candidates = priorFridayCandidates(registryEpisodes, current)
  const last = candidates.at(-1)
  const tied = last ? candidates.filter((candidate) => candidate.airDate === last.airDate) : []
  if (tied.length > 1) return { prior: null, ambiguous: tied.map((candidate) => candidate.episodeArg), candidates }
  return { prior: last ?? null, ambiguous: null, candidates }
}

export const ambiguousPriorFridayMessage = (ambiguous) =>
  `上一個週五有 ${ambiguous.length} 集同一天播出（${ambiguous.join('、')}）：registry 錯了，不替它挑一集`
