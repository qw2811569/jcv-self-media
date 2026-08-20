#!/usr/bin/env node
// ep-deliverables.check-all.mjs — 週五集出卡總 gate（串所有子 gate）
//
// Codex R22 稽核抓到的洞：`check-ep-deliverables.mjs` 只驗「交付物存不存在」就 PASS，
// 沒串 verify-published-calls／契約 exact equality／禁詞 lint／卡面數字同步。
// 結果是「有一堆檢查但沒人強制跑」——當時 hash gate 其實是 BLOCK，主 gate 卻放行。
//
// 用法：node tools/ep-deliverables.check-all.mjs ep40 [--slot fri]
// 任一子 gate FAIL → 整體 FAIL，明列是哪一關。
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const epArg = process.argv[2]
const slot = process.argv.includes('--slot') ? process.argv[process.argv.indexOf('--slot') + 1] : 'fri'
if (!epArg) {
  console.error('用法：node tools/ep-deliverables.check-all.mjs ep40 [--slot fri]')
  process.exit(2)
}
const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
// slot 不適用的關先收在這，最後併進 results 一起印——不適用要看得見，不能靜默消失
const results0 = []
const run = (script, args) => {
  try {
    const out = execFileSync('node', [path.join(podcastDir, 'tools', script), ...args], {
      cwd: podcastDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    return { ok: true, out: out.trim().split('\n')[0] }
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
const checks = [
  ['定義鎖定', 'check-definition-lock.mjs', [epArg], 'fri', FRI_ONLY],
  ['交付物結構', 'check-ep-deliverables.mjs', [epArg, '--slot', slot], ALL_SLOTS],
  ['每週台股大小事（一封面＋四事件／資料判讀綁定）', 'check-weekly-taiwan-watch.mjs', [epArg, '--slot', slot], ALL_SLOTS],
  ['計分母體（含反向集合驗）', 'check-scoring-population.mjs', [`${epArg}/scoring-population.json`], 'fri', FRI_ONLY],
  ['issuance snapshot 指紋', 'verify-published-calls.mjs', [epArg], 'fri', FRI_ONLY],
  ['契約覆蓋 exact equality', 'check-forecast-contracts.mjs', [epArg], 'fri', FRI_ONLY],
  ['名冊 × 卡面最後一頁雙向覆蓋', 'check-roster-coverage.mjs', [], ALL_SLOTS],
  ['MA20 除權息還原 runtime 對帳', 'check-ma20-coverage.mjs', [epArg], 'fri', '週五集才跑全市場籌碼掃描'],
  ['④ 入席揭露卡面接地', 'check-biaotai-card-disclosure.mjs', [epArg], 'fri', '週五集才有誰先表態 ④ 卡面'],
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
if (fs.existsSync(rbConfigPath)) {
  const cfg = JSON.parse(fs.readFileSync(rbConfigPath, 'utf8'))
  const rbArgs = ['--scan', cfg.scan, '--footer', cfg.footer]
  if (cfg.candidate_source) rbArgs.push('--candidate-source', cfg.candidate_source)
  if (cfg.twt48u) rbArgs.push('--twt48u', cfg.twt48u)
  if (cfg.capital_events) rbArgs.push('--capital-events', cfg.capital_events)
  checks.push(['報酬口徑（除權息還原＋footer 實餵驗證）', 'check-ep-return-basis.mjs', rbArgs])
} else if (slot === 'wed') {
  checks.push(['報酬口徑（除權息還原＋footer 實餵驗證）', '__missing_config__', []])
}

const results = [...results0]
for (const [label, script, args] of checks) {
  if (script === '__missing_config__') {
    results.push([label, false, `週三集必須有 ${epArg}/return-basis.config.json（宣告 scan 檔與 footer 來源）— 沒有 config 等於這關沒跑`])
    continue
  }
  if (!fs.existsSync(path.join(podcastDir, 'tools', script))) {
    results.push([label, false, `工具不存在：${script}`])
    continue
  }
  const r = run(script, args)
  results.push([label, r.ok, r.out])
}

// 普通股判定 parity（R32）：規則檔＋parity＋canary 三層。
// 這關與集數無關，是全流程共用的 predicate 健康檢查——規則過期時所有母體都會錯。
{
  const r = run('check-predicate-parity.mjs', [])
  results.push(['普通股判定 parity（規則檔／兩邊等價／canary）', r.ok, r.out])
}

// 大盤 pack（P0-1）：所有大盤數字的唯一來源。有 pack 就驗；沒 pack 明說待接。
// **不准靜默跳過**——現況大盤數字是人工抄進 research.md 的 markdown 表，那正是 P0-1 的根因。
const packPath = path.join(podcastDir, epArg, 'market-pack.json')
if (fs.existsSync(packPath)) {
  const r = run('check-market-pack.mjs', [epArg])
  results.push(['大盤 pack（廣度對帳／法人 identity／交叉驗）', r.ok, r.out])
} else {
  results.push([
    '大盤 pack（尚未接上）',
    false,
    `${epArg} 還沒有 market-pack.json。大盤數字目前仍是人工抄進 research.md——` +
      'gate 已就緒（tools/check-market-pack.mjs），等 collect-market-pack.mjs 產出後即生效。',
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
// **不設「尚未接上＝綠」的逃生口**——Codex R34 §Wiring：aggregate 漏呼叫本身就該 BLOCK。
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

// 族群榜（P0-2）：週三集的主產物。有 sector-board.json 就驗；沒有明說待接。
const sectorPath = path.join(podcastDir, epArg, 'sector-board.json')
if (fs.existsSync(sectorPath)) {
  const packArg = fs.existsSync(packPath) ? ['--market-pack', packPath] : []
  const r = run('check-sector-board.mjs', [epArg, ...packArg])
  results.push(['族群榜（候選源／母體 code-set／領軍證據／斷言 parity）', r.ok, r.out])
} else if (slot === 'wed') {
  results.push([
    '族群榜（尚未接上）', false,
    `${epArg} 還沒有 sector-board.json。族群榜數字目前是掃描腳本（在 .tmp/）→ 人工抄進 research.md ` +
      '→ 再人工抄進 gen-sector-card.mjs 的字面陣列。gate 已就緒（tools/check-sector-board.mjs）。',
  ])
}

// 卡面視覺 QA（P0-4 §B／C1／C2）：通用斷言在 tools/lib/card-qa-base.mjs，
// **不依賴 episode-local shot.mjs 存在**——每集自寫的結果是 EP40 有 15 類斷言、
// 另一支只有 22 行純截圖，而且 EP40 修出來的東西下一集從零寫就全沒了。
{
  const hasHtml = fs.existsSync(path.join(podcastDir, epArg)) && (() => {
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).some((e) =>
      e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.html'))
    return walk(path.join(podcastDir, epArg))
  })()
  const epNo0 = Number(String(epArg).replace(/\D/g, '')) || 0
  if (hasHtml && epNo0 >= 40) {
    const r = run('check-card-qa.mjs', [epArg])
    results.push(['卡面視覺 QA（尺寸／溢出／裁字／安全區／星期／字型）', r.ok, r.out])
    // AI 味掃描（humanizer-zh-tw 的機械層）。
    // 為什麼在這裡：humanizer 整合完之後從來沒跑在任何一批卡上，
    // 結果連續三次是用戶自己當偵測器。這關把已知形狀擋在交付前。
    // 它抓不到新造的詞與沒見過的句型——那層仍要人看，closure 有寫。
    const htmls = (() => {
      const out = []
      const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
        const full = path.join(d, e.name)
        if (e.isDirectory()) walk(full)
        else if (e.name.endsWith('.html')) out.push(path.relative(podcastDir, full))
      })
      walk(path.join(podcastDir, epArg))
      return out
    })()
    if (htmls.length) {
      const rh = run('check-humanizer.mjs', [...htmls, '--sync'])
      results.push(['AI 味掃描（翻案腔／洞察路標／黑話／抒情詞）', rh.ok, rh.out])
    }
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
  if (hasPng && epNo >= SINCE_CARD_BINDING) {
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
  } else {
    results.push(['開獎判定機械對帳（不適用）', true,
      '尚未產出 scoring-population.json／reveal-scan-contract.json'])
  }
}

// 短影音挑段（EP42 起）：60-90s 預算、鉤子、兩層證據、標題、錯誤數字不得入片。
// 為什麼要 gate：規範早就寫「原窗 − 刪除 ≥ 60 秒」，EP41 照樣標出 45 秒的成品——
// 有規格沒量測等於沒規格（同 SCRIPT-LEN 的教訓）。
{
  const shortsPath = path.join(podcastDir, epArg, 'shorts.json')
  const timingPath = path.join(podcastDir, epArg, 'transcript-timing.json')
  const epNoS = Number(String(epArg).replace(/\D/g, '')) || 0
  const SINCE_SHORTS = 42
  if (fs.existsSync(shortsPath) && fs.existsSync(timingPath)) {
    const r = run('check-shorts.mjs', [epArg])
    results.push(['短影音挑段（60-90s 預算／鉤子／兩層證據／錯誤數字）', r.ok, r.out])
  } else if (epNoS < SINCE_SHORTS) {
    results.push(['短影音挑段（不適用）', true,
      `EP${epNoS} 早於工具化集數 EP${SINCE_SHORTS}。當時是手標 Notion 逐字稿，沒有 transcript-timing.json 可對。`])
  } else if (!fs.existsSync(timingPath)) {
    results.push(['短影音挑段（不適用）', true,
      '尚未錄音／尚未轉逐字稿（無 transcript-timing.json）。錄完跑 tools/build-transcript.mjs。'])
  } else {
    // 有逐字稿卻沒挑段＝漏做，不是不適用。錄完必須挑 3-4 支（short-video-tagging.md）。
    results.push(['短影音挑段', false,
      `已有 ${epArg}/transcript-timing.json 但缺 shorts.json。錄完要挑 3-4 支，見 short-video-tagging.md。`])
  }
}

// 最終逐字稿 lint（NO-DIRECTIVE (a) · EP47 生效）：四處事故句（ep38:99、
// ep42:49/:401/:740）全在逐字稿不在 draft——只掃錄前交付面，這條 gate 永遠綠。
// 逐字稿是忠實紀錄：lint-deliverable 對它不套風格規則，只掃 NO-DIRECTIVE
//（utterance 重建，含跨 cue 斷句）。canonical ep<N>-逐字稿.md 由 build-transcript.mjs
// 產生、每集一份；SRT 與同音檔 .txt 是同一 utterance 集的 duplicate 面，
// 同時送會把同一句報兩次，所以有 canonical 時只送 canonical。
{
  const epDirN = path.join(podcastDir, epArg)
  const epNoN = Number(String(epArg).replace(/\D/g, '')) || 0
  if (fs.existsSync(epDirN)) {
    const canonical = `${epArg}/ep${epNoN}-逐字稿.md`
    const transcriptSurfaces = fs.readdirSync(epDirN).filter(
      (f) => (/逐字稿/.test(f) && /\.(?:md|txt)$/.test(f)) || /\.srt$/i.test(f),
    )
    if (fs.existsSync(path.join(podcastDir, canonical))) {
      const r = run('lint-deliverable.mjs', [canonical])
      results.push(['最終逐字稿 lint（NO-DIRECTIVE · utterance 重建）', r.ok, r.out])
    } else if (transcriptSurfaces.length) {
      const r = run('lint-deliverable.mjs', transcriptSurfaces.map((f) => `${epArg}/${f}`))
      results.push(['最終逐字稿 lint（NO-DIRECTIVE · 非 canonical 面）', r.ok, r.out])
    } else {
      results.push(['最終逐字稿 lint（不適用）', true,
        '本集尚無逐字稿／SRT（未錄音或尚未跑 build-transcript）。產出後此關自動掃 NO-DIRECTIVE（EP47 生效）。'])
    }
  }
}

// 待更正處置（Brief 3A · sinceEp=47）：上一集與更早未結案的 recording-corrections.md
// ⚠ 條目要逐條裁處，不然更正清單建了等於沒建——EP42-45 的 ⚠ 躺了 17 天零處置、零 gate 會叫。
// 兩層裁決（詳見 podcast/gates/ERRATA-GATE-closure.md）：EP47 前的積欠只報不擋
//（舊帳不能永遠綁架新集），EP47 起未裁處 = 擋下一集出貨。無條件 spawn——
// 積欠要在每一次 check-all 都看得見，不能因為本集 <47 就整關消失。
{
  const r = run('check-errata-dispositions.mjs', [epArg])
  results.push(['待更正處置（⚠ 逐條裁處／積欠列帳）', r.ok, r.out])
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
  if (hasCards && epNo2 >= 40) {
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
if (!fs.existsSync(rbConfigPath) && slot !== 'wed') {
  results.push(['報酬口徑（不適用）', true, `週五集無對帳單/族群榜 scan 輸出；此關適用週三集。要跑就補 ${epArg}/return-basis.config.json`])
}

// 發佈狀態（不是 FAIL 條件，但要明報）
const snapPath = path.join(podcastDir, epArg, 'published-calls.json')
let publishNote = ''
if (fs.existsSync(snapPath)) {
  const snap = JSON.parse(fs.readFileSync(snapPath, 'utf8'))
  publishNote = snap.published_at
    ? `已蓋章 ${snap.published_at}（版本 ${snap.published_versions?.length ?? 1}）`
    : '⚠ 尚未蓋章：卡若已發佈，跑 tools/mark-published.mjs 啟動 append-only 保護'
}

console.log(`\n=== ${epArg.toUpperCase()} 出卡總 gate（slot=${slot}）===\n`)
for (const [label, ok, out] of results) {
  console.log(`${ok ? '✅' : '❌'} ${label}`)
  console.log(`     ${out}`)
}
if (publishNote) console.log(`\n📌 發佈狀態：${publishNote}`)

const failed = results.filter((r) => !r[1])
if (failed.length) {
  console.error(`\nFAIL: ${failed.length}/${results.length} 關未過 — ${failed.map((f) => f[0]).join('、')}`)
  process.exit(1)
}
console.log(`\nPASS: ${results.length}/${results.length} 關全過`)
