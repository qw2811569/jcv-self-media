// 編排層：把 nextSteps 算出來的 step 一路跑到不能再跑為止。
//
// 執行器是注入的（`opts.exec`），這支本身不 spawn、不碰檔案。
// 真 spawn 的薄殼在 CLI 那層；這裡只釘編排語意，因為那才是會寫錯的部分：
// 跑到什麼時候停、停的理由是什麼、跑了哪些。
//
// 鐵律 15：這段編排原本靠人讀 EPISODE-PLAYBOOK 的散文自己決定下一步。

import { nextSteps } from './slot-steps.mjs'

/**
 * @param {Record<string, string>} initialState
 * @param {{ exec: (step: string, state: object) => object, gateResults?: Record<string, string>, maxSteps?: number }} opts
 * @returns {{ status: string, ran: string[], state: object }}
 *
 * status:
 *   EXHAUSTED  沒有可跑的 step 了（正常結束）
 */
export function runSlot(initialState, opts) {
  if (typeof opts?.exec !== 'function') {
    throw new Error('runSlot 需要注入 opts.exec')
  }
  const gateResults = opts.gateResults ?? {}
  // 防呆上限：DAG 若被改出環，寧可 throw 也不要無限跑
  const maxSteps = opts.maxSteps ?? 50
  let state = { ...initialState }
  const ran = []

  for (;;) {
    const steps = nextSteps(state, gateResults)
    if (!steps.length) return { status: 'EXHAUSTED', ran, state }
    if (ran.length + steps.length > maxSteps) {
      throw new Error(`runSlot 超過 ${maxSteps} 步，相依圖可能有環：已跑 ${ran.join(' → ')}`)
    }
    for (const step of steps) {
      state = opts.exec(step, state)
      ran.push(step)
    }
  }
}
