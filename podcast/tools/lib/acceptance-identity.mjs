// 驗收身分的唯一定義：check-fixed-units 寫進 verdict、備援 runner 開工釘住，兩邊都從這裡取。
// 除了本集集型與 registry 欄位（contractIdentity），也綁驗收另外從 registry 讀到、會改變驗收母體的列：
// 週五要核對「上一個週五」的開獎，所以綁全部前集候選列，不只綁勝出那一集（Codex R10 H1）。
// 週三的驗收母體只有本集族群榜，沒有從 registry 另外「選」出的前集，所以不加依賴列。整份 registry 仍須通過
// loadEpisodeContract 的全檔驗證（任何一列壞了就 fail closed）；那是合法性依賴，不改變母體（Codex R11 H1）。
import fs from 'node:fs'

import { contractIdentity } from './episode-contract.mjs'
import { priorFridayCandidates } from './previous-friday.mjs'

export function acceptanceIdentity(contract) {
  const registry = JSON.parse(fs.readFileSync(contract.sources.episodeRegistry.path, 'utf8'))
  const dependencies = contract.slotType === 'fri'
    ? { prior_friday_candidates: priorFridayCandidates(registry.episodes, { airDate: contract.registry.air_date, episode: contract.episode })
        .map((candidate) => [candidate.episodeArg, candidate.airDate]) }
    : {}
  return contractIdentity(contract, dependencies)
}
