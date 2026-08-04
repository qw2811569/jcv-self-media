#!/usr/bin/env node
// ⚠ 2026-08-05：本檔從 portfolio-dashboard 搬過來。原本掃 `docs/research/<topic>/`，
// 那是產品 repo 的舊結構；corpus 已依 owner 裁定遷來本 repo 的
// `stock-reports/<report_id>/corpus/`，pathspec 一併改指新結構。
// 搬家沒改 pathspec 的話，下面那條「找不到就拒絕給綠燈」的防呆會擋住——實測擋到了。
// @ts-check
//
// Gate：`stock-reports/<topic>/reviews.md` 的進版控衛生。
//
// 為什麼需要（2026-07-30 三方 review）：
// PLAYBOOK 紀律 #1 規定三方對抗全文進版控（理由：`.tmp/` 被批量清理過，
// 9 個被 decision doc 引用的證據檔沒了 7 個），但那條規則當時只是 prose。
// 實證它會漏：innolux 的 reviews.md 進版控時帶了兩處
// `/Users/<user>/app/test/.tmp/.../venv/bin/python`——寫規則的人（我）
// 自己做的掃描清單裡根本沒有「本機絕對路徑」這個 pattern。
//
// 規則沒有 gate 就會被違反，包括被寫規則的人違反。
//
// **只印 file:line 與 pattern 名稱，永不印 match 到的值**——這支的用途是指出
// 「這裡有東西要處理」，把疑似憑證的字串複製到 CI log 上等於再洩一次。
//
// 這支擋不住的（需要人判斷，寫在 PLAYBOOK 而不是這裡）：
//   - 第三方授權內容的再散布（賣方研究、付費資料庫轉述）
//   - 未確認的內部推測、受眾與內容策略
//   - agent 原始 stdout 的保存範圍

import { execFile } from 'node:child_process'
import { readFileSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

// 單檔上限。現況最大 157KB（ase-3711），留約 3 倍餘裕；
// 目的不是壓縮現有檔，是擋「把整份 log dump 進來」那種量級跳躍。
export const MAX_BYTES = 512 * 1024

/**
 * @typedef {{ pattern: string, line: number, hint: string }} ReviewFinding
 */

const PATTERNS = [
  // 本機路徑／拓樸：進了版控就是把某台機器的目錄結構寫進共用歷史，
  // 而且別人照著跑一定失敗。
  { name: 'local-abs-path', re: /\/(?:Users|home)\/[A-Za-z0-9._-]+\//, hint: '本機絕對路徑', pathLike: true },
  // `~/` 後面接什麼都擋（Qwen review R7）。第一版只列 Desktop/Documents/Downloads/
  // Library —— 那是**擋掉最不敏感的四個、漏掉最敏感的四個**（`~/.ssh/`、`~/.aws/`、
  // `~/.config/`、`~/.gnupg/`）。allowlist 思維用在這裡是反的。
  { name: 'home-shortcut', re: /~\/[A-Za-z0-9._-]+\//, hint: '家目錄路徑', pathLike: true },
  // macOS 的 /var/folders/…（mktemp 產物）與 Linux 的 /tmp、/opt、/etc 同樣是本機拓樸。
  // `.tmp/` 這種 repo 相對路徑不會命中——它前面沒有 `/`。
  { name: 'unix-abs-path', re: /\/(?:tmp|var|etc|opt)\/[A-Za-z0-9._-]/, hint: 'Unix 系統路徑', pathLike: true },
  { name: 'windows-abs-path', re: /[A-Za-z]:\\(?:Users|Windows)\\/, hint: 'Windows 本機路徑', pathLike: true },
  // 憑證：命中就是 P0，先移除再 commit，並依 SOP 換 transport／提 rotate。
  { name: 'anthropic-key', re: /sk-ant-[A-Za-z0-9_-]{16,}/, hint: '疑似 Anthropic key' },
  // `gh[pousr]_` 涵蓋 classic token，但 fine-grained PAT 是 `github_pat_`
  // ——`gh` 後面接的是 `i` 不在字元集裡，所以舊 pattern 漏掉（Qwen review R8）。
  { name: 'github-token', re: /gh[pousr]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{20,}/, hint: '疑似 GitHub token' },
  { name: 'vercel-blob', re: /vercel_blob_[A-Za-z0-9_]{16,}/, hint: '疑似 Vercel blob token' },
  { name: 'google-key', re: /AIza[A-Za-z0-9_-]{30,}/, hint: '疑似 Google API key' },
  { name: 'aws-key', re: /AKIA[A-Z0-9]{16}/, hint: '疑似 AWS access key' },
  { name: 'private-key', re: /-----BEGIN[A-Z ]*PRIVATE KEY/, hint: '私鑰區塊' },
  { name: 'bearer', re: /Bearer\s+[A-Za-z0-9._-]{20,}/, hint: '疑似 bearer token' },
  // 本專案自己的 secret 環境變數：值是任意字串，沒有可辨識前綴，
  // 所以只能靠變數名（Codex review R19）。`=` 後面要有非空白值才算。
  {
    name: 'env-secret-assignment',
    re: /\b(?:FINMIND_TOKEN|CRON_SECRET|AGENT_BRIDGE_REMOTE_TOKEN|BLOB_READ_WRITE_TOKEN|GEMINI_API_KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY)\s*[=:]\s*\S/,
    hint: '疑似 secret 環境變數帶值',
  },
]

/**
 * 掃一份 review log 的內容。
 * @param {string} text
 * @param {{ maxBytes?: number }} [options]
 * @returns {ReviewFinding[]}
 */
export function scanReviewLog(text, options = {}) {
  const maxBytes = options.maxBytes ?? MAX_BYTES
  /** @type {ReviewFinding[]} */
  const findings = []

  const bytes = Buffer.byteLength(text, 'utf8')
  if (bytes > maxBytes) {
    findings.push({
      pattern: 'size-budget',
      line: 0,
      hint: `${Math.round(bytes / 1024)}KB 超過上限 ${Math.round(maxBytes / 1024)}KB`,
    })
  }

  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i += 1) {
    // 路徑類 pattern 先把 URL 拿掉再比：`https://example.com/etc/page` 的 `/etc/`
    // 不是本機路徑（Qwen review R7 指出的誤報）。
    // 憑證類**不能**這樣處理——URL 裡帶 token 正是最典型的洩漏形態。
    // `\S+` 會一路吃到下一個空白為止，於是 URL 後面**沒有空白**時
    // 會連相鄰的本機路徑一起吞掉（Codex review R18）：
    //   `來源 https://example.com)/Users/alice/.ssh/id_rsa`
    // 整段被當成 URL 消掉，`/Users/...` 就掃不到了。
    //
    // 終止字元除了括號／引號，還要含**句讀**（Codex review R19 補的一輪）：
    // `https://example.com,/Users/…`、`。/Users/…` 都是真實會出現的形狀。
    // 這些字元在 RFC 3986 裡其實可以出現在 URL 裡，但在 review log 這個
    // 語境裡它們幾乎一定是句讀——而漏掉一次憑證洩漏的代價遠高於多報一次。
    const withoutUrls = lines[i].replace(/https?:\/\/[^\s<>"'`)\]},;，。、；：]+/g, ' ')
    for (const { name, re, hint, pathLike } of PATTERNS) {
      if (re.test(pathLike ? withoutUrls : lines[i])) {
        // 只記行號與 pattern 名。不記 match 值，也不記整行——
        // 整行同樣可能把憑證帶出去。
        findings.push({ pattern: name, line: i + 1, hint })
      }
    }
  }
  return findings
}

/**
 * 版控中的 research review log。
 * @returns {Promise<string[]>}
 */
export async function trackedReviewLogs() {
  const { stdout } = await execFileAsync('git', [
    'ls-files',
    '-z',
    'stock-reports/*/corpus/reviews.md',
    'stock-reports/**/corpus/reviews.md',
  ])
  return [...new Set(stdout.split('\0').filter(Boolean))].sort()
}

async function main() {
  // `stock-reports/` 本身不在＝不是這個 repo，或 pathspec 打錯。
  // 這種時候給綠燈跟「掃過而且乾淨」無法區分。
  const { stdout: researchDir } = await execFileAsync('git', ['ls-files', '-z', 'stock-reports/'])
  if (!researchDir.trim()) {
    console.error('check-research-reviews: git 找不到 stock-reports/ —— 拒絕給綠燈')
    process.exitCode = 1
    return
  }

  const files = await trackedReviewLogs()
  if (files.length === 0) {
    // 這是合法狀態（還沒有研究附審修軌跡），但要講出來，
    // 不能讓它跟「掃了 N 份都乾淨」印一樣的東西。
    console.log('check-research-reviews: 版控中尚無 reviews.md（0 份受檢）')
    return
  }

  let bad = 0
  for (const file of files) {
    const findings = scanReviewLog(readFileSync(file, 'utf8'))
    if (findings.length === 0) continue
    bad += 1
    console.error(`check-research-reviews: ${file}`)
    for (const { pattern, line, hint } of findings) {
      console.error(`  ✗ ${line > 0 ? `:${line}` : '(整檔)'}  ${pattern} — ${hint}`)
    }
    console.error('')
  }

  if (bad > 0) {
    console.error(
      `${bad}/${files.length} 份 reviews.md 有問題。先移除再 commit；` +
        '若命中的是憑證類 pattern，另依 secret SOP 換 transport 並提 rotate。',
    )
    process.exitCode = 1
    return
  }

  console.log(`check-research-reviews: ${files.length} 份 reviews.md 全部乾淨`)
}

/**
 * 這支是被直接執行、還是被 import 當模組？
 *
 * 不能寫 `import.meta.url === `file://${process.argv[1]}``（Qwen review R7 · P2），
 * 也不能只改成 `pathToFileURL(process.argv[1]).href`——兩層陷阱要一起處理：
 *   1. percent-encoding：import.meta.url 會編碼空白／CJK，字串拼接不會
 *   2. symlink：import.meta.url 已經是 realpath（macOS 的 /tmp 實為 /private/tmp），
 *      process.argv[1] 保持使用者打的樣子
 * 任一層對不上，main() 就不跑而 exit code 是 0 —— gate 自己產生假綠。
 * 實測 `/tmp/rg probe 空白/x.mjs`：
 *   import.meta.url = file:///private/tmp/rg%20probe%20%E7%A9%BA%E7%99%BD/x.mjs
 *   argv[1]         = /tmp/rg probe 空白/x.mjs
 * 兩層都踩到。比 realpath 才對。
 * @returns {boolean}
 */
function isDirectRun() {
  if (!process.argv[1]) return false
  const self = fileURLToPath(import.meta.url)
  try {
    return realpathSync(self) === realpathSync(process.argv[1])
  } catch {
    // realpath 解不開（TOCTOU、權限、canonicalization error）時**不要回 false**
    // （Codex review R8）：回 false 的後果是 main() 不跑而 exit 0——靜默假綠，
    // 正是這支 gate 存在的理由。風險不對稱：
    //   誤判成 import → gate 不跑，沒有任何訊號
    //   誤判成 direct → gate 多跑一次，看得見、擋得住、修得掉
    // 所以退回比較未解析的絕對路徑；再不行就跑。
    try {
      return path.resolve(self) === path.resolve(process.argv[1])
    } catch {
      return true
    }
  }
}

if (isDirectRun()) {
  await main()
}
