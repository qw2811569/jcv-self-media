#!/usr/bin/env node
// ep-deliverables.check-all.mjs — 週五集出卡總 gate（串所有子 gate）
//
// Codex R22 稽核抓到的洞：`check-ep-deliverables.mjs` 只驗「交付物存不存在」就 PASS，
// 沒串 verify-published-calls／契約 exact equality／禁詞 lint／卡面數字同步。
// 結果是「有一堆檢查但沒人強制跑」——當時 hash gate 其實是 BLOCK，主 gate 卻放行。
//
// 用法：node tools/ep-deliverables.check-all.mjs ep40 [--slot fri] [--audience-phase brief|handoff]
// 任一子 gate FAIL → 整體 FAIL，明列是哪一關。
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import crypto from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadEpisodeContract } from './lib/episode-contract.mjs'
import { verifyProductionReceipt } from './check-production-receipt.mjs'

const args = process.argv.slice(2)
const epArg = args.shift()
// 註：CLI 的 --slot 只是**斷言**，權威 slot 一律從 episode-registry 取（見下方 assertedSlot／episodeContract）。
// 這裡只驗旗標合法性，不另存一份 slot——存兩份就會有兩個真相。
let audiencePhaseOverride = null
let validArgs = Boolean(epArg && /^ep\d+$/iu.test(epArg))
const seenArgs = new Set()
for (let index = 0; index < args.length; index += 1) {
  const flag = args[index]
  if (seenArgs.has(flag)) {
    validArgs = false
    continue
  }
  seenArgs.add(flag)
  if (flag === '--slot' && ['wed', 'fri'].includes(args[index + 1])) {
    index += 1
  } else if (flag === '--audience-phase' && ['brief', 'handoff'].includes(args[index + 1])) {
    audiencePhaseOverride = args[++index]
  } else if (flag === '--release-preflight') {
    // 合併 VOICE-05 的新 arg parser 時漏掉這個既有旗標，release-preflight 整條變成「非法參數」。
    // 值在下方以 process.argv.includes 讀，這裡只要承認它合法。
  } else {
    validArgs = false
  }
}
if (!validArgs) {
  console.error('用法：node tools/ep-deliverables.check-all.mjs ep40 [--slot wed|fri] [--audience-phase brief|handoff]')
  process.exit(2)
}
const releasePreflight = process.argv.includes('--release-preflight')
const podcastDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const assertionFlag = process.argv.includes('--assert-slot')
  ? '--assert-slot'
  : process.argv.includes('--slot')
    ? '--slot'
    : null
const assertedSlot = assertionFlag ? process.argv[process.argv.indexOf(assertionFlag) + 1] : null
let episodeContract
try {
  episodeContract = loadEpisodeContract({ podcastDir, episodeArg: epArg })
  if (assertedSlot && assertedSlot !== episodeContract.slotType) {
    throw new Error(
      `${assertionFlag} ${assertedSlot} 與 episode-registry.json 的 ${epArg} type=${episodeContract.slotType} 不一致`,
    )
  }
} catch (error) {
  console.error(`CONFIG ERROR: ${error.message}`)
  process.exit(2)
}
const slot = episodeContract.slotType
// slot 不適用的關先收在這，最後併進 results 一起印——不適用要看得見，不能靜默消失
const results0 = []
const run = (script, args) => {
  try {
    const out = execFileSync(process.execPath, [path.join(podcastDir, 'tools', script), ...args], {
      cwd: podcastDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const lines = out.trim().split('\n').filter(Boolean)
    const machineWarnings = lines.slice(1).filter((line) => /^WARN_[A-Z0-9_]+(?:\s|$)/u.test(line))
    return { ok: true, out: [lines[0] ?? '', ...machineWarnings].join(' | ') }
  } catch (e) {
    const msg = `${e.stdout ?? ''}${e.stderr ?? ''}`.trim().split('\n').slice(0, 3).join('\n      ')
    return { ok: false, out: msg || String(e.message).slice(0, 200) }
  }
}

// 為什麼 audit-price-indicators.mjs 不在這張表：它是用 regex 在 scan_biaotai.py 的**原始碼**裡
// grep 有沒有出現 ma20_dividends 這種變數名，對任何含該字串的原始碼都回 PASS，
// 不管邏輯對不對（Qwen R26 D-3：「Gate 的定義是給錯輸入會 FAIL」）。
// 取代它的是 check-ma20-coverage.mjs——驗的是**輸出**：拿掃描產出的回看窗對照官方除權息日曆。
// 哪幾關適用哪個 slot。週五集出預測卡＋開獎，週三集出對帳單＋族群榜，產物完全不同——
// 對週三集要求 definition-lock／scoring-population／issuance snapshot 是誤報，
// 但**靜默跳過更糟**（操作者會以為全驗過了），所以不適用的關要明列理由。
const FRI_ONLY = '週五集產物（預測卡／開獎母體）；週三集無此輸入'
const ALL_SLOTS = null
// Aggregate 維持既有安全預設 final handoff；錄音前只能由操作者明示
// --audience-phase brief。不從可刪除的 binding 推導 stage，避免 current 目錄
// 少一檔就靜默降級。
const audiencePhase = audiencePhaseOverride ?? 'handoff'
const checks = [
  ['Audience／Tone（' + (audiencePhase === 'brief' ? 'explicit pre-record brief' : 'final handoff') + '）', 'check-audience-tone.mjs', [epArg, '--phase', audiencePhase], ALL_SLOTS],
  ['定義鎖定', 'check-definition-lock.mjs', [epArg], 'fri', FRI_ONLY],
  // ⚠ 子工具只認 `--slot`。這裡原本寫死 '--assert-slot'（那是 check-all 自己的旗標名），
  // 子工具讀不到集型就印用法 exit 2 —— 這一關從來沒有真的驗過任何東西，
  // 每次跑都是「印用法然後判紅」。check-all 長期不是全綠，這是原因之一。
  ['交付物結構', 'check-ep-deliverables.mjs', [epArg, '--slot', slot], ALL_SLOTS],
  ['計分母體（含反向集合驗）', 'check-scoring-population.mjs', [`${epArg}/scoring-population.json`], 'fri', FRI_ONLY],
  ['issuance snapshot 指紋', 'verify-published-calls.mjs', [epArg], 'fri', FRI_ONLY],
  ['契約覆蓋 exact equality', 'check-forecast-contracts.mjs', [epArg], 'fri', FRI_ONLY],
  ['名冊 × 卡面最後一頁雙向覆蓋', 'check-roster-coverage.mjs', [], ALL_SLOTS],
  ...(episodeContract.episode >= 44
    ? [
        ['誰先表態 v5 四象限 capability', 'check-biaotai-scan-capability.mjs', [epArg], 'fri', 'EP44 起週五榜必須保留四格全市場候選與席次'],
        ['④ 入席揭露卡面接地', 'check-biaotai-card-disclosure.mjs', [epArg], 'fri', 'EP44 起誰先表態 ④ 卡面必須揭露歷史紀錄'],
      ]
    : []),
  ['MA20 除權息還原 runtime 對帳', 'check-ma20-coverage.mjs', [epArg], 'fri', '週五集才跑全市場籌碼掃描'],
  ...((episodeContract.episode >= 52
    || fs.existsSync(path.join(podcastDir, epArg, 'research-mainline-shadow-issuance.json')))
    ? [[
        '研究主線埋伏股（研究三證／最多兩檔／四週 review）',
        'check-research-mainline-strategy.mjs',
        [epArg],
        'fri',
        '週五研究主線 shadow；EP50 只在 pilot issuance 存在時驗',
      ]]
    : []),
  ['口播稿 lint', 'lint-deliverable.mjs', [`${epArg}/draft.md`], ALL_SLOTS],
  ['上架文案 lint', 'lint-deliverable.mjs', [`${epArg}/title-and-description.md`], ALL_SLOTS],
].filter(([label, , , onlySlot, reason]) => {
  if (!onlySlot || onlySlot === slot) return true
  results0.push([`${label}（不適用）`, true, reason])
  return false
})

// 報酬口徑 gate（P0-8）：這支吃的是週三對帳單／族群榜的 scan 輸出，
// 每集的 scan 檔名與 footer 宣告的來源都不同，所以走 per-episode config。
// **缺 config 不准靜默跳過**——Qwen R26 B-1：「沒有任何文件說明哪些 checker 在 aggregate 內、
// 哪些是孤兒；操作者跑完 7/7 會以為所有 gate 都過了」。不適用要明說不適用與理由。
const rbConfigPath = path.join(podcastDir, epArg, 'return-basis.config.json')
// 開獎掃描 `ep<N>/reveal-scan-contract.json` 裡是八檔的 published_return_pct 與
// excess_pp_vs_taiex_total_return——決定對外命中率的那組數字。
// 2026-08-21 之前這裡靠 slot 判斷，把週五集記成「不適用＝通過」，理由字串還寫
// 「週五集無對帳單/族群榜 scan 輸出」——那是**錯的事實**。
//
// 適用與否由**契約**決定，不由檔案在不在決定：
// 第一版改成「有 reveal-scan 就必跑」，Codex Round 2 實跑打穿——把 reveal-scan 藏起來，
// 原本的紅燈變成 `✅ 不適用`，FAIL 從 11/23 掉到 10/23：**刪證據可以把 gate 變綠**。
// 現在的判準是 `definition-lock.scoring_population.source_episode`：
// 那是開工第一件事就鎖的東西，它在＝這一集要做正式開獎＝掃描檔是必要交付物。
// （2026-08-21 更正：這裡原本寫「definition-lock 自己缺件由『定義鎖定』那一關擋，刪它一樣紅」——
//  **那句是我沒跑過就寫的 source assertion，Qwen R3 實跑證明它是假的**：只刪
//  `scoring_population.source_episode`，check-definition-lock 仍 PASS、本關變「不適用」，
//  FAIL 13/23 掉到 12/23。現在 check-definition-lock 已把該欄列為必填，刪它會紅在那一關。）
const revealScanRel = `${epArg}/reveal-scan-contract.json`
const revealScanAbs = path.join(podcastDir, revealScanRel)
const isFormalReveal = (() => {
  const lockPath = path.join(podcastDir, epArg, 'definition-lock.json')
  if (!fs.existsSync(lockPath)) return false
  try {
    return Boolean(JSON.parse(fs.readFileSync(lockPath, 'utf8'))?.scoring_population?.source_episode)
  } catch { return false }
})()
const revealCovered = fs.existsSync(rbConfigPath) && (() => {
  const cfg = JSON.parse(fs.readFileSync(rbConfigPath, 'utf8'))
  const entries = Array.isArray(cfg.checks) ? cfg.checks : [cfg]
  return entries.some((entry) => entry.scan === revealScanRel)
})()
if (fs.existsSync(rbConfigPath)) {
  const cfg = JSON.parse(fs.readFileSync(rbConfigPath, 'utf8'))
  const entries = Array.isArray(cfg.checks) ? cfg.checks : [cfg]
  if (entries.length === 0) {
    checks.push(['報酬口徑（config 不合法）', '__missing_config__', []])
  }
  for (const entry of entries) {
    const role = entry.role ? `：${entry.role}` : ''
    if (!entry.scan || !entry.footer) {
      checks.push([`報酬口徑${role}（config 不合法）`, '__missing_config__', []])
      continue
    }
    const rbArgs = ['--scan', entry.scan, '--footer', entry.footer]
    // 模式由 config 的 role 明寫，不讓被檢查的檔自己決定要不要被檢查（見 check-ep-return-basis 檔內註解）
    if (entry.role === 'reveal_scan' || entry.scan === revealScanRel) rbArgs.push('--mode', 'reveal')
    if (entry.candidate_source) rbArgs.push('--candidate-source', entry.candidate_source)
    if (entry.twt48u) rbArgs.push('--twt48u', entry.twt48u)
    if (entry.capital_events) rbArgs.push('--capital-events', entry.capital_events)
    checks.push([`報酬口徑（除權息還原＋footer 實餵驗證${role}）`, 'check-ep-return-basis.mjs', rbArgs])
  }
} else if (slot === 'wed') {
  checks.push(['報酬口徑（除權息還原＋footer 實餵驗證）', '__missing_config__', []])
}
if (isFormalReveal && !fs.existsSync(revealScanAbs)) {
  checks.push([`報酬口徑（開獎掃描 ${revealScanRel} 不存在）`, '__missing_reveal_scan__', []])
} else if (isFormalReveal && !revealCovered) {
  checks.push([`報酬口徑（開獎掃描 ${revealScanRel}）`, '__missing_reveal_config__', []])
}



const results = [...results0]
for (const [label, script, args] of checks) {
  if (script === '__missing_config__') {
    results.push([label, false, `週三集必須有 ${epArg}/return-basis.config.json（每個 check 都要宣告 scan 與 footer）— 沒有或缺欄等於這關沒跑`])
    continue
  }
  if (script === '__missing_reveal_scan__') {
    results.push([label, false,
      `${epArg}/definition-lock.json 宣告本集要做正式開獎（scoring_population.source_episode 有值），` +
      `但 ${revealScanRel} 不存在 — 必要交付物缺件，不是「不適用」。`])
    continue
  }
  if (script === '__missing_reveal_config__') {
    results.push([label, false,
      `${epArg}/reveal-scan-contract.json 存在（決定對外命中率的 published_return_pct 與 excess 都在裡面），` +
      `但 ${epArg}/return-basis.config.json 沒有任何一筆 checks[].scan 指向它 — 等於這關沒跑。` +
      `補一筆 {"role":"reveal_scan","scan":"${epArg}/reveal-scan-contract.json","footer":"<開獎卡 footer 實際寫的來源>"}。`])
    continue
  }
  if (!fs.existsSync(path.join(podcastDir, 'tools', script))) {
    results.push([label, false, `工具不存在：${script}`])
    continue
  }
  const r = run(script, args)
  results.push([label, r.ok, r.out])
}

// Friday aggregate 必須把 weekly gate 納入同一個 exit code；review 只做技術檢查，
// release-preflight 則要求資料覆蓋與人工簽核都完成。
if (slot === 'fri') {
  const weeklyStage = releasePreflight ? 'release' : 'review'
  const r = run('check-weekly-taiwan-watch.mjs', [
    epArg,
    '--slot', slot,
    '--stage', weeklyStage,
  ])
  results.push(['每週事件圖卡雙系列（資料覆蓋／人工簽核）', r.ok, r.out])
}

// EP44 起 producer 執行本身也要有 witness。這不是 artifact checker 的替代品：
// receipt 綁 runner、contract 與產物 sha；下方各 gate 繼續驗 artifact 語意。
const receiptSince = 44
const receiptEpisode = Number(String(epArg).replace(/\D/g, '')) || 0
if (receiptEpisode >= receiptSince) {
  try {
    verifyProductionReceipt({ podcastDir, episodeArg: epArg })
    results.push([
      '唯一 producer 執行收據（runner／contract／artifact 指紋）',
      true,
      `PASS production receipt ${epArg} slot=${slot}`,
      'production_receipt',
    ])
  } catch (error) {
    results.push([
      '唯一 producer 執行收據（runner／contract／artifact 指紋）',
      false,
      `FAIL production receipt: ${error.message}`,
      'production_receipt',
    ])
  }
}

// 普通股判定 parity（R32）：規則檔＋parity＋canary 三層。
// 這關與集數無關，是全流程共用的 predicate 健康檢查——規則過期時所有母體都會錯。
{
  const r = run('check-predicate-parity.mjs', [])
  results.push(['普通股判定 parity（規則檔／兩邊等價／canary）', r.ok, r.out])
}

function missingArtifactObservation({ artifactName, producer, verifier }) {
  const producerPresent = fs.existsSync(path.join(podcastDir, 'tools', producer))
  const verifierPresent = fs.existsSync(path.join(podcastDir, 'tools', verifier))
  const state = `artifact=missing producer=${producerPresent ? 'present' : 'missing'} verifier=${verifierPresent ? 'present' : 'missing'}`
  const detail = [
    `MISSING ${epArg}/${artifactName}`,
    `producer=${producerPresent ? 'present' : 'missing'} tools/${producer}`,
    `verifier=${verifierPresent ? 'present' : 'missing'} tools/${verifier}`,
  ].join('；')
  return { state, detail }
}

// 大盤 pack（P0-1）：所有大盤數字的唯一來源。有 pack 就驗；缺檔就觀測
// artifact、producer、verifier 三項能力，不把版本歷史寫成 runtime 訊息。
// **不准靜默跳過**——現況大盤數字是人工抄進 research.md 的 markdown 表，那正是 P0-1 的根因。
const packPath = path.join(podcastDir, epArg, 'market-pack.json')
if (fs.existsSync(packPath)) {
  const r = run('check-market-pack.mjs', [epArg])
  results.push(['大盤 pack（廣度對帳／法人 identity／交叉驗）', r.ok, r.out])
} else {
  const observation = missingArtifactObservation({
    artifactName: 'market-pack.json',
    producer: 'collect-market-pack.mjs',
    verifier: 'check-market-pack.mjs',
  })
  results.push([
    `大盤 pack（${observation.state}）`,
    false,
    observation.detail,
  ])
}

// 持倉段簽核（R25 Codex P0-9／P0-10）：機器驗不了「你買了沒」，
// 但驗得了「這份簽核綁的是不是現在這一版持倉段」。
// 生效集數 EP42——既有集數的持倉本來就散在散文裡沒有標記段，回溯判紅只會讓人忽略。
{
  const epN = Number(String(epArg).replace(/\D/g, '')) || 0
  if (epN >= 42) {
    const r = run('check-holdings-signoff.mjs', [epArg])
    results.push(['持倉段簽核（綁段內容指紋／逐筆分類）', r.ok, r.out])
  } else if (fs.existsSync(path.join(podcastDir, epArg, 'draft.md'))) {
    results.push(['持倉段簽核（不適用）', true,
      `EP${epN} 早於機制生效集數 EP42。實跑會紅——持倉散在散文裡沒有 holdings:start/end 標記，` +
      '那正是「研究候選、現股、權證、已出場混在一起」的成因，但那是機制前的舊稿。'])
  }
}

// 十檔股池新鮮度（R30 定案 P1＋gate）：週三對帳單的唯一權威來源。
// **不設缺能力逃生口**——Codex R34 §Wiring：aggregate 漏呼叫本身就該 BLOCK。
if (slot === 'wed') {
  const r = run('check-tracking-universe.mjs', [])
  results.push(['十檔股池新鮮度（30 天門檻／content_hash／event horizon）', r.ok, r.out])
}

// 原始證據備份（2026-07-30 立·用戶指定「每次做 podcast 固定上傳」）：
// data/raw 是每一集數字的物證，gate 逐份重算 sha，拿掉就 FAIL。但它只活在本機、
// 沒進 git（podcast/.gitignore 明文擋掉，見 Step 0 護欄），所以硬碟壞了＝過去每一集一起沒。
// 這一關**純本機、零網路**——只驗「備份收據涵蓋了現在所有 raw」。
// 真正的上傳是獨立一步（node tools/backup-raw.mjs），不藏在 verifier 裡：
// gate 內藏網路 I/O，斷網那天不是變 flaky 就是變假綠。
{
  const r = run('backup-raw.mjs', ['--check'])
  results.push(['原始證據備份收據（純本機·上傳是獨立一步）', r.ok, r.out])
}

// 族群榜（P0-2）：週三集的主產物。有 sector-board.json 就驗；缺檔同樣只印能力觀測。
const sectorPath = path.join(podcastDir, epArg, 'sector-board.json')
if (fs.existsSync(sectorPath)) {
  const packArg = fs.existsSync(packPath) ? ['--market-pack', packPath] : []
  const r = run('check-sector-board.mjs', [epArg, ...packArg])
  results.push(['族群榜（候選源／母體 code-set／領軍證據／斷言 parity）', r.ok, r.out])
} else if (slot === 'wed') {
  const observation = missingArtifactObservation({
    artifactName: 'sector-board.json',
    producer: 'collect-sector-board.mjs',
    verifier: 'check-sector-board.mjs',
  })
  results.push([
    `族群榜（${observation.state}）`, false,
    observation.detail,
  ])
}

// 卡面視覺 QA（P0-4 §B／C1／C2）：通用斷言在 tools/lib/card-qa-base.mjs，
// **不依賴 episode-local shot.mjs 存在**——每集自寫的結果是 EP40 有 15 類斷言、
// 另一支只有 22 行純截圖，而且 EP40 修出來的東西下一集從零寫就全沒了。
{
  const hasHtml = fs.existsSync(path.join(podcastDir, epArg)) && (() => {
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).some((e) =>
      e.isDirectory() ? walk(path.join(d, e.name)) : /\.html?$/i.test(e.name))
    return walk(path.join(podcastDir, epArg))
  })()
  const epNo0 = Number(String(epArg).replace(/\D/g, '')) || 0
  if (hasHtml && epNo0 >= 40) {
    const r = run('check-card-qa.mjs', [epArg])
    results.push(['卡面視覺 QA（尺寸／溢出／裁字／安全區／星期／字型）', r.ok, r.out])
    const htmls = []
    const collectHtml = (dir) => fs.readdirSync(dir, { withFileTypes: true }).forEach((entry) => {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) collectHtml(full)
      else if (/\.html?$/iu.test(entry.name)) htmls.push(path.relative(podcastDir, full))
    })
    collectHtml(path.join(podcastDir, epArg))
    const humanizer = run('check-humanizer.mjs', [...htmls, '--sync'])
    results.push(['卡面 humanizer（已知翻案腔／路標／黑話／抒情詞）', humanizer.ok, humanizer.out])
  } else if (hasHtml) {
    results.push(['卡面視覺 QA（不適用）', true,
      `EP${epNo0} 早於機制生效集數 EP40（R33 建立）。實跑會抓到真缺陷（破折號、字型未載入、日期沒配星期），但那些是機制前的舊卡，回溯判紅只會讓人忽略 gate。`])
  }
}

// 卡圖 ↔ 資料源綁定（P0-4 §A）：Codex R25 點名的真 P0——未綁資料版本的公開 PNG 仍可 release。
// bind-recording 做不到（只 hash PNG bytes，不知道從哪一版資料 render 的）。
{
  const hasPng = fs.existsSync(path.join(podcastDir, epArg)) && (() => {
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).some((e) =>
      e.isDirectory() ? walk(path.join(d, e.name)) : /\.png$/i.test(e.name))
    return walk(path.join(podcastDir, epArg))
  })()
  // 生效集數：這兩個機制建立於 EP40（R33）。回溯要求舊集會讓 gate 永遠紅，
  // 操作者就學會忽略它——跟 lint 規則加 since_episode 同一個道理。
  const epNo = Number(String(epArg).replace(/\D/g, '')) || 0
  const SINCE_CARD_BINDING = 40
  // 生效後一律呼叫，由 child gate 的獨立 applicability oracle 決定 N/A。
  // 若 aggregate 先用 current PNG 判斷，刪光 PNG 就會連 child gate 都繞過。
  if (epNo >= SINCE_CARD_BINDING) {
    const r = run('check-card-source-alignment.mjs', [epArg])
    results.push(['卡圖 ↔ 資料源綁定（資料版本／renderer／像素）', r.ok, r.out])
  } else if (hasPng) {
    results.push(['卡圖 ↔ 資料源綁定（不適用）', true,
      `EP${epNo} 早於機制生效集數 EP${SINCE_CARD_BINDING}（R33 建立）。回溯判紅只會讓人忽略 gate。`])
  }
}

// 開獎判定機械對帳（EP42 起）：scoring-population 的 verdict 必須等於 compute-verdicts 算出來的。
// 為什麼：EP42 的開獎判定花了 3h20m 三輪三方 review，而 verdict 一直是 LLM 讀散文填進 JSON 的，
// 沒有任何 code 在算它。機械化後這關就是「人填的跟機器算的一不一致」——不一致要嘛人錯、
// 要嘛尺變了沒同步，兩種都該擋（CLAUDE.md 鐵律 15）。
{
  const epNoV = Number(String(epArg).replace(/\D/g, '')) || 0
  const SINCE_VERDICTS = 42
  const hasPop = fs.existsSync(path.join(podcastDir, epArg, 'scoring-population.json'))
  const hasScan = fs.existsSync(path.join(podcastDir, epArg, 'reveal-scan-contract.json'))
  if (slot !== 'fri') {
    results.push(['開獎判定機械對帳（不適用）', true, '週三集不開獎；此關適用週五集'])
  } else if (epNoV < SINCE_VERDICTS) {
    results.push(['開獎判定機械對帳（不適用）', true,
      `EP${epNoV} 早於機制生效集數 EP${SINCE_VERDICTS}。舊集的 verdict 是人工填的，回溯判紅只會讓人忽略 gate。`])
  } else if (hasPop && hasScan) {
    const r = run('compute-verdicts.mjs', [epArg, '--verify'])
    results.push(['開獎判定機械對帳（verdict === computed）', r.ok, r.out])
  } else if (isFormalReveal) {
    // 契約已宣告本集要正式開獎（definition-lock.scoring_population.source_episode 有值），
    // 那麼缺件就是缺件，不是「不適用」。
    // 舊版寫成「尚未產出 → 不適用＝通過」，於是**把檔案刪掉可以讓這一關變綠**
    // （Codex Round 2 實跑：藏掉 reveal-scan-contract.json，本關由 ❌ 變 ✅）。
    const missing = [
      hasPop ? null : `${epArg}/scoring-population.json`,
      hasScan ? null : `${epArg}/reveal-scan-contract.json`,
    ].filter(Boolean)
    results.push(['開獎判定機械對帳（必要交付物缺件）', false,
      `definition-lock 宣告本集要正式開獎，但缺：${missing.join('、')}`])
  } else {
    results.push(['開獎判定機械對帳（不適用）', true,
      `${epArg}/definition-lock.json 沒有宣告正式開獎（scoring_population.source_episode 缺）`])
  }
}

// 短影音挑段（EP42 起）：60-90s 預算、鉤子、兩層證據、標題、錯誤數字不得入片。
// 為什麼要 gate：規範早就寫「原窗 − 刪除 ≥ 60 秒」，EP41 照樣標出 45 秒的成品——
// 有規格沒量測等於沒規格（同 SCRIPT-LEN 的教訓）。
{
  const shortsPath = path.join(podcastDir, epArg, 'shorts.json')
  const skippedPath = path.join(podcastDir, epArg, 'shorts-skipped.json')
  const timingPath = path.join(podcastDir, epArg, 'transcript-timing.json')
  const hasShorts = fs.existsSync(shortsPath)
  const hasSkipped = fs.existsSync(skippedPath)
  const hasTiming = fs.existsSync(timingPath)
  const epNoS = Number(String(epArg).replace(/\D/g, '')) || 0
  const SINCE_SHORTS = 42
  if (hasShorts && hasSkipped) {
    // 互斥必須在 child gate 之前驗：否則 shorts.json 一存在就會進第一個分支，
    // shorts-skipped 分支內的同檔檢查永遠不可達，會把矛盾狀態判綠。
    results.push(['短影音挑段', false,
      `同時存在 shorts.json 與 shorts-skipped.json：「已挑片段」與「本集不出」是互斥決定`])
  } else if (epNoS >= SINCE_SHORTS && !hasTiming && (hasShorts || hasSkipped)) {
    results.push(['短影音挑段', false,
      `有 ${hasShorts ? 'shorts.json' : 'shorts-skipped.json'} 卻缺 transcript-timing.json：無法驗證該決定綁定哪份逐字稿`])
  } else if (hasShorts && hasTiming) {
    const r = run('check-shorts.mjs', [epArg])
    results.push(['短影音挑段（60-90s 預算／鉤子／兩層證據／錯誤數字）', r.ok, r.out])
    const rendered = run('render-shorts.mjs', [epArg, '--check'])
    results.push(['短影音本機標註版（exact render／receipt current）', rendered.ok, rendered.out])
  } else if (epNoS < SINCE_SHORTS) {
    results.push(['短影音挑段（不適用）', true,
      `EP${epNoS} 早於工具化集數 EP${SINCE_SHORTS}。當時是手標 Notion 逐字稿，沒有 transcript-timing.json 可對。`])
  } else if (!hasTiming) {
    results.push(['短影音挑段（不適用）', true,
      '尚未錄音／尚未轉逐字稿（無 transcript-timing.json）。錄完跑 tools/build-transcript.mjs。'])
  } else if (hasSkipped) {
    // 「這集刻意不出短影音」跟「忘了挑」是兩件事，gate 原本只有後者，
    // 於是主持人決定不出的集數也會判紅——紅燈說謊比沒有紅燈更糟。
    // 要跳過必須留下具名決定與理由，不能用空 clips 的 shorts.json 混過去。
    // Codex 2026-08-20 反駁（接受）：只驗 decided_by 與 reason 長度不夠——
    // 複製舊集的檔、或重轉逐字稿之後，這一關仍會假綠。決定是綁在
    // 「某一份逐字稿」上的，逐字稿換了就不是同一個決定。
    let skip = null
    try { skip = JSON.parse(fs.readFileSync(skippedPath, 'utf8')) } catch { /* 壞檔不豁免 */ }
    const timingSha = crypto.createHash('sha256').update(fs.readFileSync(timingPath)).digest('hex')
    const problems = []
    if (skip?.episode !== epArg) problems.push(`episode 必須是 ${epArg}（防止整份複製舊集）`)
    if (!String(skip?.decided_by ?? '').trim()) problems.push('缺 decided_by')
    if (String(skip?.reason ?? '').trim().length < 8) problems.push('reason 需 ≥8 字')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(skip?.decided_at ?? ''))) problems.push('decided_at 需 YYYY-MM-DD')
    if (skip?.transcript_timing_sha256 !== timingSha) {
      problems.push('transcript_timing_sha256 與 current transcript-timing.json 不符——逐字稿換過就不是同一個決定')
    }
    const ok = problems.length === 0
    results.push([ok ? '短影音挑段（本集不出·已具名決定）' : '短影音挑段',
      ok,
      ok ? `${skip.decided_by}（${skip.decided_at}）：${skip.reason}`
         : `shorts-skipped.json 不合格：${problems.join('；')}`])
  } else {
    // 有逐字稿卻沒挑段＝漏做，不是不適用。錄完挑 2-4 支（shorts-policy.json）；不湊數。
    results.push(['短影音挑段', false,
      `已有 ${epArg}/transcript-timing.json 但缺 shorts.json。錄完要挑 2-4 支，見 shorts-policy.json 與 short-video-tagging.md。`
      + '本集若是刻意不出，放 shorts-skipped.json（decided_by＋reason）。'])
  }
}

// 視覺簽核（P0-4 §C3）：機械 gate 驗不了視覺平衡、文案聲音、跨卡敘事、品牌感。
// 但「必須人眼看」不等於「靠人記得看」——簽核綁 PNG sha，重 render 後自動失效。
{
  const hasCards = fs.existsSync(path.join(podcastDir, epArg)) && (() => {
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).some((e) =>
      e.isDirectory() ? walk(path.join(d, e.name)) : /\.(png|jpe?g)$/i.test(e.name))
    return walk(path.join(podcastDir, epArg))
  })()
  const epNo2 = Number(String(epArg).replace(/\D/g, '')) || 0
  // 生效後一律呼叫：HTML／manifest／planned carousel 都可能證明卡圖本應存在，
  // aggregate 不得用「現在還剩幾張 image」替 child gate 判不適用。
  if (epNo2 >= 40) {
    const r = run('check-visual-signoff.mjs', [epArg])
    results.push(['視覺簽核（人眼 receipt 綁 PNG 指紋）', r.ok, r.out])
    // 卡面製程收據（§Z 矩陣「只能靠人」那幾條 · 2026-08-04 接上）
    // 視覺簽核驗「看過成品」，這支驗「做的過程」——audit 了什麼、誰參與、人審項發現什麼。
    // 兩者都綁指紋：前者綁 PNG，後者綁卡 HTML，改了就失效。
    const rp = run('check-card-process.mjs', [epArg])
    results.push(['卡面製程收據（audit／不得 solo／人審項）', rp.ok, rp.out])
  } else if (hasCards) {
    results.push(['視覺簽核（不適用）', true, `EP${epNo2} 早於機制生效集數 EP40（R33 建立）`])
  }
}

// 錄音綁定（P0-9）：有音檔才驗。沒音檔不是錯（還沒錄），但**有音檔卻沒綁定是錯**——
// 那代表聲音與稿／卡之間沒有任何機械關聯，錄了 vN-1 又改 vN 沒人擋得住。
const hasAudio = fs.existsSync(path.join(podcastDir, epArg)) &&
  fs.readdirSync(path.join(podcastDir, epArg)).some((f) => /\.(mp3|m4a|wav)$/i.test(f))
if (hasAudio) {
  const r = run('bind-recording.mjs', [epArg, '--verify'])
  results.push(['錄音 × 稿 × 卡 綁定', r.ok, r.out])
} else {
  results.push(['錄音綁定（不適用）', true, '本集尚無音檔；錄完跑 bind-recording.mjs 綁定，之後任一邊改動 --verify 會指出'])
}

// 明報哪些 gate 不適用本集與理由（孤兒 checker 防線）
// 「不適用」必須由**產物在不在**決定，不能由星期幾決定：這一集若有任何 scan 輸出，
// 它就適用，缺 config 是 FAIL 不是 pass（上面 __missing_reveal_config__ 已擋）。
if (!fs.existsSync(rbConfigPath) && slot !== 'wed' && !isFormalReveal) {
  results.push(['報酬口徑（不適用）', true,
    `${epArg}/definition-lock.json 沒有宣告正式開獎，且非週三集——本集契約上沒有要驗的報酬口徑`])
}

// 發佈狀態（不是 FAIL 條件，但要明報）
const snapPath = path.join(podcastDir, epArg, 'published-calls.json')
let publishNote = ''
if (fs.existsSync(snapPath)) {
  const snap = JSON.parse(fs.readFileSync(snapPath, 'utf8'))
  publishNote = snap.published_at
    ? `已蓋章 ${snap.published_at}（版本 ${snap.published_versions?.length ?? 1}）`
    : '⚠ 尚未蓋章：卡若已發佈，跑 tools/mark-published.mjs 啟動 append-only 保護'

  // 「沒蓋章」≠「沒發布」。2026-08-21：Claude／Codex／Qwen 三方都拿
  // published_at=null 與 published_urls=[] 當作「EP46 沒發布過」的證據，
  // 據此推出「EP48 不是真的開獎」。實查 Apple：EP46 2026-08-14 就上架，早於觀察窗。
  // 空欄位是沒回填，不是事實——跟拿空字串當 0 是同一個錯。
  // 所以這裡主動去讀對外管道清單，把真相貼在旁邊，不讓下一個人再推論一次。
  if (!snap.published_at) {
    const channelsPath = path.join(podcastDir, 'publication-channels.json')
    if (fs.existsSync(channelsPath)) {
      try {
        const channels = JSON.parse(fs.readFileSync(channelsPath, 'utf8'))
        const ep = channels.episodes?.[epArg]
        const urls = Object.values(ep?.cards ?? {}).map((c) => c.instagram_url).filter(Boolean)
        const bits = []
        if (ep?.podcast_released_at) bits.push(`節目已於 ${ep.podcast_released_at} 上架`)
        if (urls.length) bits.push(`卡已貼出：${urls.join('、')}`)
        if (bits.length) {
          publishNote += `\n     ⚠ 但 publication-channels.json 記載：${bits.join('；')}` +
            '\n       → 這是「沒回填」不是「沒發布」。不得拿空欄位當「沒公開過」的證據。'
        }
      } catch { /* 清單壞掉不擋總 gate，發佈狀態本來就不是 FAIL 條件 */ }
    }
  }
}

console.log(`\n=== ${epArg.toUpperCase()} 出卡總 gate（slot=${slot}）===\n`)
for (const [label, ok, out] of results) {
  console.log(`${ok ? '✅' : '❌'} ${label}`)
  console.log(`     ${out}`)
}
if (publishNote) console.log(`\n📌 發佈狀態：${publishNote}`)

const failed = results.filter((r) => !r[1])
if (failed.length) {
  const waiver = episodeContract.registry.release_preflight_exception
  const today = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
  const acceptedExpectedRed = releasePreflight &&
    waiver?.kind === 'manual_production' &&
    waiver?.scope === 'mark_published_only' &&
    waiver?.expected_failure_id === 'production_receipt' &&
    waiver?.expires_on >= today &&
    failed.length === 1 &&
    failed[0][3] === waiver.expected_failure_id

  if (acceptedExpectedRed) {
    console.warn(`\nRELEASE PREFLIGHT: 接受 1 個 expected red（${waiver.expected_failure_id}）`)
    console.warn(`  waiver=${waiver.waiver_id}｜owner=${waiver.owner}｜expires=${waiver.expires_on}`)
    console.warn(`  原因：${waiver.reason}`)
    console.log(`PASS_WITH_EXPECTED_RED: ${results.length - 1}/${results.length} 關綠；producer receipt 仍如實紅且未補造`)
    process.exit(0)
  }
  if (releasePreflight && waiver && waiver.expires_on < today) {
    console.error(`\nRELEASE PREFLIGHT WAIVER EXPIRED: ${waiver.waiver_id} expired ${waiver.expires_on}（today ${today}）`)
  }
  console.error(`\nFAIL: ${failed.length}/${results.length} 關未過 — ${failed.map((f) => f[0]).join('、')}`)
  process.exit(1)
}
console.log(`\nPASS: ${results.length}/${results.length} 關全過`)
