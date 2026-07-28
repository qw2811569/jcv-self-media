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
}

export function nextSteps(state) {
  const steps = []
  for (const [key, chain] of Object.entries(PRODUCE_CHAIN)) {
    const blocked = chain.needs.some((dep) => (state[dep] ?? 'absent') !== 'canonical')
    if (blocked) continue
    const status = state[key] ?? 'absent'
    if (status === 'absent') steps.push(chain.collect)
    else if (status === 'draft') steps.push(chain.check)
  }
  return steps
}
