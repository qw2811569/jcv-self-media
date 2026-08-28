// 相依解析（純函式，不碰檔案、不 spawn 子行程）
//
// 為什麼把「順序」跟「執行」分開：順序是 EPISODE-PLAYBOOK §5.3 已經寫死的 DAG，
// 測得動；執行是 spawn 子行程，測起來貴又脆。先釘住狀態機，執行層之後包薄殼。
//
// 鐵律 15：這張 DAG 原本只存在於散文裡，每跑一集要 agent 重新讀一次、自己決定下一步。

/**
 * 每個 artifact 的狀態：
 *   'absent'   還沒 collect
 *   'draft'    collect 完但沒過 checker（<kind>.draft.json）
 *   'canonical' 已 promote，下游可以吃
 */
const PRODUCE_CHAIN = {
  // 快速市場 pack 保留為 release／背景資料。錄音 Gate 不依賴它；週三 recording
  // lane 可以完全沒有 producer，週五則只保留正式開獎所需的 reveal chain。
  recordingMarketPack: {
    collect: 'collect-recording-market-pack',
    check: 'check-recording-market-pack',
    promote: 'promote-draft recording-market-pack',
    needs: [],
  },
  marketPack: {
    collect: 'collect-market-pack',
    check: 'check-market-pack',
    promote: 'promote-draft market-pack',
    needs: [],
  },
  // check-sector-board 要吃 market-pack.json 做斷言 parity，所以 market-pack
  // 沒 promote 成 canonical 之前，整條 sector-board 線不得開跑。
  sectorBoard: {
    collect: 'collect-sector-board',
    check: 'check-sector-board',
    promote: 'promote-draft sector-board',
    needs: ['marketPack'],
  },
  // 對帳單線與 market-pack→sector-board 線完全並行（§5.3）：不同資料源、不同窗。
  // 一條紅了不得餓死另一條。
  weeklyScorecard: {
    collect: 'collect-weekly-scorecard',
    check: 'verify-weekly-scorecard',
    promote: null,
    needs: [],
  },

  // ── 週五線（2026-08-01 補；此前整個週五工序不在 DAG 裡）──────────────
  // §6.3 自己寫「開獎線與新榜線完全獨立，是週五唯一真正的並行機會」，
  // 但 DAG 裡一條都沒有，所以每集要人重讀散文圖自己決定下一步——
  // EP42 因此在 R1 交回後空轉 1h37m 才有人發 R2 brief。
  //
  // 開獎線：正式報酬 contract ─► 逐日 OHLC ─► 機械判定。
  // reveal-scan 是 reveal-daily 的基準日／市場 authority；不得再由人手搓 JSON。
  revealScan: {
    collect: 'collect-reveal-scan',
    // producer 寫前會 validate；獨立 checker 仍須重驗既有／resume artifact，
    // 不能把「檔案存在」冒充 canonical。
    check: 'check-reveal-scan',
    promote: null,
    needs: [],
  },
  revealDaily: {
    collect: 'collect-reveal-daily',
    check: 'check-reveal-daily',
    promote: null,
    needs: ['revealScan'],
  },
  verdicts: {
    collect: 'compute-verdicts',
    check: 'check-scoring-population',
    promote: null,
    needs: ['revealDaily'],
  },
  // 新榜線：與開獎線無相依。**不在錄音關鍵路徑上**——2026-08-01 裁定
  // 新榜不在節目講細節、只做成圖卡導流 IG，所以它慢不擋錄音。
  biaotaiScan: {
    collect: 'scan-biaotai',
    check: 'check-ma20-coverage',
    promote: null,
    needs: [],
  },
}

/**
 * @param {Record<string, string>} state       每個 artifact 的 absent / draft / canonical
 * @param {Record<string, string>} gateResults 已知的 gate 結果，例如 { 'check-market-pack': 'fail' }
 *
 * fail-closed：某支 gate 紅了，它所屬的那條線本輪不再提供任何 step——
 * 既不叫下游開跑，也不叫同一支 gate 立刻重跑（紅的原因要人看過才知道能不能重跑）。
 * 但只卡那條線，其他獨立支線照常。
 */
export function nextSteps(state, gateResults = {}) {
  if (!Array.isArray(state.requiredArtifactIds)) {
    throw new Error('nextSteps 需要 canonical requiredArtifactIds')
  }
  if (state.requiredArtifactIds.length === 0) return []
  const required = new Set(state.requiredArtifactIds)
  for (const id of required) {
    if (!Object.hasOwn(PRODUCE_CHAIN, id)) throw new Error(`未知 producer artifact：${id}`)
  }
  const steps = []
  for (const [key, chain] of Object.entries(PRODUCE_CHAIN)) {
    if (!required.has(key)) continue
    if (chain.check && gateResults[chain.check] === 'fail') continue
    const blocked = chain.needs.some((dep) => (state[dep] ?? 'absent') !== 'canonical')
    if (blocked) continue
    const status = state[key] ?? 'absent'
    if (status === 'absent') steps.push(chain.collect)
    else if (status === 'draft') steps.push(chain.check)
  }
  return steps
}
