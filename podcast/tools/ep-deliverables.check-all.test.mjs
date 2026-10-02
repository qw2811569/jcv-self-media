#!/usr/bin/env node
// check-all 的 required-artifact wiring 測試。
//
// 為什麼 fixture 是 hermetic 的：原版把整包真 tools/、真 ep39/、真 ep41 artifact
// 與父 repo 的 node_modules／.tmp 都 link 進來，所以 ep39 散文自己的違規與外層
// tracking-universe 的新鮮度都會計進總數，`FAIL: 1/N` 從 commit 當下就不可能過。
// 現在只複製 check-all.mjs 進 temp 樹的 podcast/tools/——check-all.mjs 的 podcastDir
// 是從腳本自身位置推的，所以它 spawn 的每一支 child gate 都解析到 temp 樹。
//
// **stub 清單刻意寫死在 EXPECTED_WED_INVOCATIONS，不從待測 source 掃出來。**
// 曾經寫過掃 source 的版本，Codex 反證它是 self-fulfilling oracle：把 check-all 裡的
// 工具名拼錯成 `lint-deliverabl.mjs`，掃描版會照著錯字造替身，測試照樣綠。
// 從待測物自動生成名稱與數量，邏輯上不可能抓到待測物自己腐爛。
// 代價是新增 gate 時這張表要一起改——那正是要的 review signal，不是維護負擔。
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import test, { after } from 'node:test'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const checkAllSource = path.join(toolsDir, 'ep-deliverables.check-all.mjs')
const scratch = mkdtempSync(path.join(tmpdir(), 'ep-check-all-cli-'))
after(() => rmSync(scratch, { recursive: true, force: true }))

// slot=wed、ep39、三個 artifact 都在時，check-all 該 spawn 的完整序列（含順序與 argv）。
// 這張表是照 ep-deliverables.check-all.mjs 逐段讀出來的，不是跑一次抄回來的。
// `<POD>` 會在比對前替換成 temp podcastDir。
const EXPECTED_WED_INVOCATIONS = [
  ['check-audience-tone.mjs', 'ep39', '--phase', 'handoff'],
  ['check-ep-deliverables.mjs', 'ep39', '--slot', 'wed'],
  ['check-roster-coverage.mjs'],
  ['lint-deliverable.mjs', 'ep39/draft.md'],
  ['lint-deliverable.mjs', 'ep39/title-and-description.md'],
  ['check-ep-return-basis.mjs', '--scan', 'stub.json', '--footer', 'stub'],
  ['check-predicate-parity.mjs'],
  ['check-market-pack.mjs', 'ep39'],
  ['check-tracking-universe.mjs'],
  ['backup-raw.mjs', '--check'],
  ['check-sector-board.mjs', 'ep39', '--market-pack', '<POD>/ep39/market-pack.json'],
]

// slot=wed 的總關數。刻意寫死、不從 production source 推導——推導出來的數字
// 跟被測物同源，「刪掉一關」會變成 1/16 照樣過。組成：
//   5  週五限定關轉「不適用」（定義鎖定／計分母體／issuance／契約覆蓋／MA20）
//   6  checks 迴圈（受眾 Tone／交付物結構／名冊／口播稿 lint／上架文案 lint／報酬口徑）
//   1  普通股判定 parity
//   1  大盤 pack（有 pack 就驗；缺檔由 capability probe 說明 producer/verifier 現況）
//   1  持倉段簽核（ep39 < EP42 → 不適用）
//   1  十檔股池新鮮度
//   1  原始證據備份收據
//   1  族群榜（同大盤 pack）
//   1  錄音綁定（無音檔 → 不適用）
// 卡面視覺 QA／卡圖↔資料源／視覺簽核三關需要 ep 目錄裡有 html/png，fixture 沒放，整關不出現。
// 週三集的關卡總數。這是**格式字串的一部分**，不是本檔要守的不變式——
// 真正防漂移的 witness 在 gate-inventory.test.mjs：它對 check-all 會 spawn 的
// child gate 清單做 exact equality，少一支多一支都紅。
// 2026-08-04：17 → 19。這個數字停在 17 好一段時間而沒人發現，因為這個 repo
// 當時**沒有 CI**——測試紅在 main 上躺著。CI 建起來的第一件事就是抓到它。
const WED_GATE_COUNT = 20

const CALL_LOG_ENV = 'CHECK_ALL_TEST_CALL_LOG'

function stubSource(name, { fail = false, warning = false } = {}) {
  // stub 記下 argv 與 cwd。argv 驗 aggregate 怎麼呼叫它；cwd 驗 aggregate 有沒有把
  // child 放在 podcastDir 下跑——拿掉 production 的 `cwd: podcastDir` 而測試不紅，
  // 就是漏掉的牙齒。
  return `import fs from 'node:fs'\n` +
    `fs.appendFileSync(process.env.${CALL_LOG_ENV}, JSON.stringify(` +
    `{ script: '${name}', args: process.argv.slice(2), cwd: process.cwd() }) + '\\n')\n` +
    (fail
      ? `console.error('STUB FAIL ${name}')\nprocess.exit(1)\n`
      : `console.log('STUB PASS ${name}')\n` +
        (warning ? `console.log('WARN_CARD_PROCESS_LEGACY_STATUS legacy 未宣告 status count=7')\n` : ''))
}

function createCase(name, {
  includeMarketPack,
  includeSectorBoard,
  includeReturnBasisConfig = true,
  returnBasisConfig = { scan: 'stub.json', footer: 'stub' },
  epArg = 'ep39',
  omitStubs = [],
  failingStubs = [],
  warningStubs = [],
  omitCapabilities = [],
  includeRevealScan = false,
  includeRevealScanArtifact = true,
  includeConflictingShortsDecision = false,
  omitTimingForConflictingShortsDecision = false,
  includeShortsWithoutTiming = false,
  includeValidShortsDecision = false,
}) {
  const podcastDir = path.join(scratch, name, 'podcast')
  const isolatedTools = path.join(podcastDir, 'tools')
  const episodeDir = path.join(podcastDir, epArg)
  mkdirSync(isolatedTools, { recursive: true })
  mkdirSync(episodeDir, { recursive: true })

  if (includeRevealScan) {
    // 「這一集要正式開獎」的權威是 definition-lock.scoring_population.source_episode，
    // 不是 reveal-scan 檔在不在——否則把掃描檔刪掉就能讓 gate 變綠。
    writeFileSync(
      path.join(episodeDir, 'definition-lock.json'),
      `${JSON.stringify({ scoring_population: { source_episode: 'EP37', codes: [] } }, null, 2)}\n`,
    )
    if (includeRevealScanArtifact) {
      writeFileSync(path.join(episodeDir, 'reveal-scan-contract.json'), `${JSON.stringify({ rows: [] }, null, 2)}\n`)
    }
  }
  writeFileSync(
    path.join(isolatedTools, 'ep-deliverables.check-all.mjs'),
    readFileSync(checkAllSource, 'utf8'),
  )
  writeFileSync(
    path.join(isolatedTools, 'check-production-receipt.mjs'),
    readFileSync(path.join(toolsDir, 'check-production-receipt.mjs'), 'utf8'),
  )
  mkdirSync(path.join(isolatedTools, 'lib'), { recursive: true })
  writeFileSync(
    path.join(isolatedTools, 'lib', 'episode-contract.mjs'),
    readFileSync(path.join(toolsDir, 'lib', 'episode-contract.mjs'), 'utf8'),
  )
  writeFileSync(
    path.join(isolatedTools, 'lib', 'production-receipt.mjs'),
    readFileSync(path.join(toolsDir, 'lib', 'production-receipt.mjs'), 'utf8'),
  )
  writeFileSync(
    path.join(isolatedTools, 'episode-types.json'),
    readFileSync(path.join(toolsDir, 'episode-types.json'), 'utf8'),
  )
  writeFileSync(
    path.join(podcastDir, 'episode-registry.json'),
    // 合成 registry，**不複製真檔**。複製真檔會讓 fixture 綁在 live 狀態上：
    // 2026-08-20 ep46 的 slot_type 從 wed 改回 fri（它本來就是週五集），
    // 這支測試立刻紅——紅的理由跟它要驗的東西完全無關。
    // runWedCase 固定用 --slot wed，所以測試用 registry 就宣告它是 wed。
    JSON.stringify(
      {
        schema_version: 1,
        active_episode: epArg,
        episodes: {
          [epArg]: {
            episode: Number(epArg.replace(/\D/gu, '')),
            air_date: '2026-01-07', // 2026-01-07 是週三，要跟 weekday 對得上（gate 會自己重算）
            weekday: 'wed',
            slot_type: 'wed',
            previous_published_episode: `ep${Number(epArg.replace(/\D/gu, '')) - 1}`,
            status: 'in_production',
            exception: null,
          },
        },
      },
      null,
      2,
    ),
  )
    const stubScripts = new Set(EXPECTED_WED_INVOCATIONS.map(([script]) => script))
  if (Number(epArg.replace(/\D/gu, '')) >= 42) stubScripts.add('check-holdings-signoff.mjs')
  if (includeValidShortsDecision) {
    stubScripts.add('check-shorts.mjs')
    stubScripts.add('render-shorts.mjs')
  }
  // producer 收據要求 weeklyScorecard 的 .html 存在；.html 一存在，check-all 就認定這集有卡，
  // 連帶把卡面三關拉進來。那三關不是這支測試要驗的東西，一併 stub。
  if (Number(epArg.replace(/\D/gu, '')) >= 44) {
    for (const script of ['check-card-qa.mjs', 'check-humanizer.mjs', 'check-visual-signoff.mjs', 'check-card-process.mjs', 'check-card-source-alignment.mjs']) {
      stubScripts.add(script)
    }
  }
  for (const script of stubScripts) {
    if (omitStubs.includes(script)) continue
    writeFileSync(path.join(isolatedTools, script), stubSource(script, {
      fail: failingStubs.includes(script),
      warning: warningStubs.includes(script),
    }))
  }
  for (const capability of ['collect-market-pack.mjs', 'collect-sector-board.mjs']) {
    if (!omitCapabilities.includes(capability)) {
      writeFileSync(path.join(isolatedTools, capability), '// capability fixture\n')
    }
  }

  // 只放讓各「不適用」分支成立所需的最小檔案。
  // return-basis.config.json 不能省——沒有它 slot=wed 會走 __missing_config__ 恆 false，
  // 多一關紅就測不到「只有目標關紅」。
  writeFileSync(path.join(episodeDir, 'draft.md'), '非投資建議\n')
  writeFileSync(path.join(episodeDir, 'title-and-description.md'), '非投資建議\n')
  if (includeReturnBasisConfig) {
    writeFileSync(
      path.join(episodeDir, 'return-basis.config.json'),
      JSON.stringify(returnBasisConfig),
    )
  }
  if (includeMarketPack) writeFileSync(path.join(episodeDir, 'market-pack.json'), '{}')
  if (includeSectorBoard) writeFileSync(path.join(episodeDir, 'sector-board.json'), '{}')
  if (includeConflictingShortsDecision) {
    if (!omitTimingForConflictingShortsDecision) {
      writeFileSync(path.join(episodeDir, 'transcript-timing.json'), JSON.stringify({ cues: [] }))
    }
    writeFileSync(path.join(episodeDir, 'shorts.json'), JSON.stringify({ episode: epArg, clips: [] }))
    writeFileSync(path.join(episodeDir, 'shorts-skipped.json'), JSON.stringify({
      episode: epArg,
      decided_by: '測試者',
      decided_at: '2026-01-07',
      reason: '合成測試的具名跳過理由',
      transcript_timing_sha256: omitTimingForConflictingShortsDecision
        ? '0'.repeat(64)
        : createHash('sha256')
          .update(readFileSync(path.join(episodeDir, 'transcript-timing.json')))
          .digest('hex'),
    }))
  }
  if (includeShortsWithoutTiming) {
    writeFileSync(path.join(episodeDir, 'shorts.json'), JSON.stringify({ episode: epArg, clips: [] }))
  }
  if (includeValidShortsDecision) {
    writeFileSync(path.join(episodeDir, 'transcript-timing.json'), JSON.stringify({ cues: [] }))
    writeFileSync(path.join(episodeDir, 'shorts.json'), JSON.stringify({ episode: epArg, clips: [] }))
  }

  // EP44 起 check-all 會驗 producer 收據（check-all.mjs 的 receiptSince=44）。
  // fixture 用 ep46／ep47 這種真集號時就會走進那一關，所以要備一份合成收據；
  // 它綁 runner sha 與 contract sha，兩者都從 isolated tools 與合成 registry 現算。
  if (Number(epArg.replace(/\D/gu, '')) >= 44) {
    // 收據綁 runner sha，verifier 會去 isolated tools 下重算——所以 runner 本體要在那裡。
    writeFileSync(
      path.join(isolatedTools, 'run-slot.mjs'),
      readFileSync(path.join(toolsDir, 'run-slot.mjs'), 'utf8'),
    )
    // receipt 宣告 canonical，verifier 會逐 pattern 找實檔並重算 sha——所以要真的放檔。
    const producerArtifacts = JSON.parse(
      readFileSync(path.join(isolatedTools, 'episode-types.json'), 'utf8'),
    ).types.wed.producer_artifacts
    const epNum = String(Number(epArg.replace(/\D/gu, '')))
    for (const artifact of producerArtifacts) {
      for (const pattern of artifact.canonical_files) {
        const name = pattern.replaceAll('{episode}', epNum).replaceAll('*', 'fixture')
        // 收據要求每個 canonical pattern 都有實檔（含 .jpg）。圖檔一存在，
        // check-all 就認定這集有卡——上面已把卡面三關 stub 掉，這裡只要 bytes 存在即可。
        const target = path.join(episodeDir, name)
        if (!existsSync(target)) {
          mkdirSync(path.dirname(target), { recursive: true })
          writeFileSync(target, name.endsWith('.json') ? '{}' : 'fixture\n')  // 圖檔內容不被讀，只驗存在與 sha
        }
      }
    }
    const shaOf = (f) => createHash('sha256').update(readFileSync(f)).digest('hex')
    writeFileSync(
      path.join(episodeDir, 'production-run-receipt.json'),
      JSON.stringify(
        {
          schema_version: 'production-run-receipt/v2',
          episode: epArg,
          slot_type: 'wed',
          started_at: '2026-01-07T00:00:00.000Z',
          completed_at: '2026-01-07T00:00:01.000Z',
          node: { exec_path: process.execPath, version: process.version },
          runner: { path: 'tools/run-slot.mjs', sha256: shaOf(path.join(isolatedTools, 'run-slot.mjs')) },
          contract: {
            episode_types_sha256: shaOf(path.join(isolatedTools, 'episode-types.json')),
            episode_registry_sha256: shaOf(path.join(podcastDir, 'episode-registry.json')),
          },
          disposition: 'REVIEW_REQUIRED',
          requested_lane: 'all',
          recording_data_status: 'READY',
          release_data_status: 'READY',
          ran: [],
          failures: [],
          // artifacts 的 id 與順序必須與 episode-types 的 wed producer_artifacts exact equality。
          artifacts: JSON.parse(readFileSync(path.join(isolatedTools, 'episode-types.json'), 'utf8'))
            .types.wed.producer_artifacts.map((a) => ({
              id: a.id,
              lane: a.lane,
              state: 'canonical',
              patterns: a.canonical_files,
              files: a.canonical_files
                .map((pattern) => pattern.replaceAll('{episode}', epNum).replaceAll('*', 'fixture'))
                .filter((name) => existsSync(path.join(episodeDir, name)))
                .map((name) => ({ path: `${epArg}/${name}`, sha256: shaOf(path.join(episodeDir, name)) })),
            })),
        },
        null,
        2,
      ),
    )
  }


  const callLog = path.join(scratch, name, 'calls.jsonl')
  writeFileSync(callLog, '')
  return { podcastDir, isolatedTools, callLog, epArg }
}

function runWedCase(name, options, extraArgs = []) {
  const { podcastDir, isolatedTools, callLog, epArg } = createCase(name, options)
  const result = spawnSync(
    process.execPath,
    [path.join(isolatedTools, 'ep-deliverables.check-all.mjs'), epArg, '--slot', 'wed', ...extraArgs],
    {
      // 刻意從 podcastDir **外面**啟動。從裡面啟動的話，child 就算沒被 chdir 也會
      // 剛好在對的地方，production 的 `cwd: podcastDir` 被拿掉時測試不會紅。
      cwd: scratch,
      encoding: 'utf8',
      timeout: 30_000,
      env: { ...process.env, [CALL_LOG_ENV]: callLog },
    },
  )
  // macOS 的 /var/folders 有 /private realpath；check-all 的 podcastDir 是從
  // import.meta.url 解出來的（已 realpath），測試這邊拿到的是原路徑，兩種都要正規化。
  // 長的先替換：先換掉短的 /var/... 會把 /private/var/... 切成 `/private<POD>`，長的就對不上了。
  const roots = [...new Set([podcastDir, realpathSync(podcastDir)])].sort((a, b) => b.length - a.length)
  const norm = (v) => roots.reduce((s, root) => s.split(root).join('<POD>'), v)
  const logged = readFileSync(callLog, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
  return {
    ...result,
    all: `${result.stdout}${result.stderr}`,
    calls: logged.map((e) => [e.script, ...e.args.map(norm)]),
    cwds: [...new Set(logged.map((e) => norm(e.cwd)))],
  }
}

const expect = (...scripts) => EXPECTED_WED_INVOCATIONS.filter((inv) => scripts.includes(inv[0]))

test('三個 artifact 都在時全過，且逐項呼叫的工具與 argv 都對', () => {
  const result = runWedCase('all-present', { includeMarketPack: true, includeSectorBoard: true })

  assert.equal(result.status, 0, result.all)
  assert.match(result.all, new RegExp(`^PASS: ${WED_GATE_COUNT}/${WED_GATE_COUNT} 關全過$`, 'm'))
  // 完整 invocation snapshot：工具名拼錯、argv 指錯檔、少呼叫一支、多呼叫一支，都會在這裡爆。
  assert.deepEqual(result.calls, EXPECTED_WED_INVOCATIONS)
  // 每一支 child 都必須在 podcastDir 下跑。相對路徑 argv（ep39/draft.md）全靠這個。
  assert.deepEqual(result.cwds, ['<POD>'])
})

test('EP46 與 EP47 都預設 Audience/Tone final handoff；錄音前必須明示 brief', () => {
  for (const epArg of ['ep46', 'ep47']) {
    const final = runWedCase(`${epArg}-default-handoff`, {
      includeMarketPack: true,
      includeSectorBoard: true,
      epArg,
    })
    assert.equal(final.status, 0, final.all)
    assert.deepEqual(
      final.calls.find(([script]) => script === 'check-audience-tone.mjs'),
      ['check-audience-tone.mjs', epArg, '--phase', 'handoff'],
    )
  }

  const preRecord = runWedCase('ep47-explicit-brief', {
    includeMarketPack: true,
    includeSectorBoard: true,
    epArg: 'ep47',
  }, ['--audience-phase', 'brief'])
  assert.equal(preRecord.status, 0, preRecord.all)
  assert.deepEqual(
    preRecord.calls.find(([script]) => script === 'check-audience-tone.mjs'),
    ['check-audience-tone.mjs', 'ep47', '--phase', 'brief'],
  )
})

test('aggregate 拒絕未知、缺值或非法 audience phase 參數', () => {
  const cases = [
    ['unknown', ['--unknown']],
    ['missing', ['--audience-phase']],
    ['invalid', ['--audience-phase', 'auto']],
  ]
  for (const [name, extraArgs] of cases) {
    const result = runWedCase('invalid-args-' + name, {
      includeMarketPack: true,
      includeSectorBoard: true,
      epArg: 'ep47',
    }, extraArgs)
    assert.equal(result.status, 2, result.all)
    assert.match(result.all, /用法：.*--audience-phase brief\|handoff/)
    assert.deepEqual(result.calls, [])
  }
})

test('child gate 存在但執行失敗時要判紅，並把它的輸出帶出來', () => {
  // 其餘案的替身全部 exit 0，所以 production run() 的 catch（ok:false）沒被走到——
  // 把那裡改成 ok:true（child 失敗也放行）其餘案全綠。
  const result = runWedCase('child-fails', {
    includeMarketPack: true,
    includeSectorBoard: true,
    failingStubs: ['check-roster-coverage.mjs'],
  })

  assert.equal(result.status, 1, result.all)
  assert.match(result.all, /STUB FAIL check-roster-coverage/)
  assert.match(
    result.all,
    new RegExp(`^FAIL: 1/${WED_GATE_COUNT} 關未過 — 名冊 × 卡面最後一頁雙向覆蓋$`, 'm'),
  )
  // 一支 gate 紅不該讓後面的 gate 不跑
  assert.deepEqual(result.calls, EXPECTED_WED_INVOCATIONS)
})

test('成功 child 的 machine warning 仍要穿過 aggregate，不能只留 stdout 第一行', () => {
  const result = runWedCase('child-warning-visible', {
    includeMarketPack: true,
    includeSectorBoard: true,
    epArg: 'ep48',
    warningStubs: ['check-card-process.mjs'],
  })

  assert.equal(result.status, 0, result.all)
  assert.match(result.all, /WARN_CARD_PROCESS_LEGACY_STATUS legacy 未宣告 status count=7/)
})

test('缺 return-basis.config.json 時報酬口徑要判紅，不是靜默跳過', () => {
  // 週三集沒有這份 config 等於「報酬口徑那關沒跑」。production 走 __missing_config__
  // 恆 false 擋掉；把那個分支停用，其餘案因為永遠有 config 所以全綠。
  const result = runWedCase('no-return-basis-config', {
    includeMarketPack: true,
    includeSectorBoard: true,
    includeReturnBasisConfig: false,
  })

  assert.equal(result.status, 1, result.all)
  assert.match(result.all, /週三集必須有 ep39\/return-basis\.config\.json/)
  assert.match(
    result.all,
    new RegExp(`^FAIL: 1/${WED_GATE_COUNT} 關未過 — 報酬口徑（除權息還原＋footer 實餵驗證）$`, 'm'),
  )
  // 沒 config 就不該去呼叫那支 checker
  assert.ok(!result.calls.some(([s]) => s === 'check-ep-return-basis.mjs'), JSON.stringify(result.calls))
})

test('多視窗 return-basis config 逐 role 各跑一次，不把兩個 scan 揉成一關', () => {
  const result = runWedCase('multi-return-basis-config', {
    includeMarketPack: true,
    includeSectorBoard: true,
    returnBasisConfig: {
      checks: [
        { role: 'weekly_scorecard', scan: 'weekly.json', footer: 'weekly-footer' },
        { role: 'sector_board', scan: 'sector.json', footer: 'sector-footer', candidate_source: 'official_full_market' },
      ],
    },
  })

  assert.equal(result.status, 0, result.all)
  assert.match(result.all, /^PASS: 21\/21 關全過$/m)
  assert.deepEqual(
    result.calls.filter(([script]) => script === 'check-ep-return-basis.mjs'),
    [
      ['check-ep-return-basis.mjs', '--scan', 'weekly.json', '--footer', 'weekly-footer'],
      ['check-ep-return-basis.mjs', '--scan', 'sector.json', '--footer', 'sector-footer', '--candidate-source', 'official_full_market'],
    ],
  )
})

test('negative：artifact 缺失時由 capability probe 點名 producer/verifier 現況並 BLOCK', () => {
  const result = runWedCase('market-pack-missing', {
    includeMarketPack: false,
    includeSectorBoard: true,
  })

  assert.equal(result.status, 1, result.all)
  assert.match(result.all, /❌ 大盤 pack（artifact=missing producer=present verifier=present）/)
  assert.match(result.all, /MISSING ep39\/market-pack\.json/)
  assert.match(result.all, /✅ 族群榜（候選源／母體 code-set／領軍證據／斷言 parity）/)
  // 錨整行 + 寫死關數：同時鎖「失敗清單只有目標關」「兄弟關不在裡面」「沒有人偷刪關」
  assert.match(
    result.all,
    new RegExp(`^FAIL: 1/${WED_GATE_COUNT} 關未過 — 大盤 pack（artifact=missing producer=present verifier=present）$`, 'm'),
  )
  // 缺 pack 時 check-market-pack 不該被呼叫；check-sector-board 也不該再帶 --market-pack
  assert.deepEqual(result.calls, [
    ...expect(
      'check-audience-tone.mjs',
      'check-ep-deliverables.mjs',
      'check-roster-coverage.mjs',
      'lint-deliverable.mjs',
      'check-ep-return-basis.mjs',
      'check-predicate-parity.mjs',
      'check-tracking-universe.mjs',
      'backup-raw.mjs',
    ),
    ['check-sector-board.mjs', 'ep39'],
  ])
})

test('negative：sector artifact 缺失也只陳述 probe observation', () => {
  const result = runWedCase('sector-board-missing', {
    includeMarketPack: true,
    includeSectorBoard: false,
  })

  assert.equal(result.status, 1, result.all)
  assert.match(result.all, /❌ 族群榜（artifact=missing producer=present verifier=present）/)
  assert.match(result.all, /✅ 大盤 pack（廣度對帳／法人 identity／交叉驗）/)
  assert.match(
    result.all,
    new RegExp(`^FAIL: 1/${WED_GATE_COUNT} 關未過 — 族群榜（artifact=missing producer=present verifier=present）$`, 'm'),
  )
  assert.deepEqual(
    result.calls,
    expect(
      'check-audience-tone.mjs',
      'check-ep-deliverables.mjs',
      'check-roster-coverage.mjs',
      'lint-deliverable.mjs',
      'check-ep-return-basis.mjs',
      'check-predicate-parity.mjs',
      'check-market-pack.mjs',
      'check-tracking-universe.mjs',
      'backup-raw.mjs',
    ),
  )
})

test('child gate 工具本身不存在時要判紅並點名，不能當作沒這關', () => {
  // 這一案存在的理由：其餘四案每支工具都有替身，check-all 的「工具不存在」分支
  // 從來沒被走到——把那行的 false 改成 true（缺工具卻放行）四案全都照樣綠。
  // repo 現在真的有 11 支 child tool 沒進版控，這條分支是唯一擋得住的東西。
  const result = runWedCase('tool-missing', {
    includeMarketPack: true,
    includeSectorBoard: true,
    omitStubs: ['check-roster-coverage.mjs'],
  })

  assert.equal(result.status, 1, result.all)
  assert.match(result.all, /工具不存在：check-roster-coverage\.mjs/)
  assert.match(
    result.all,
    new RegExp(`^FAIL: 1/${WED_GATE_COUNT} 關未過 — 名冊 × 卡面最後一頁雙向覆蓋$`, 'm'),
  )
})

test('兩個 required artifact 都缺時，兩關都要點名，不是只報第一個', () => {
  const result = runWedCase('both-missing', {
    includeMarketPack: false,
    includeSectorBoard: false,
  })

  assert.equal(result.status, 1, result.all)
  assert.match(
    result.all,
    new RegExp(`^FAIL: 2/${WED_GATE_COUNT} 關未過 — 大盤 pack（artifact=missing producer=present verifier=present）、族群榜（artifact=missing producer=present verifier=present）$`, 'm'),
  )
})

test('negative：producer 真缺時 probe 必須與單純 artifact 缺失區分', () => {
  const result = runWedCase('market-producer-missing', {
    includeMarketPack: false,
    includeSectorBoard: true,
    omitCapabilities: ['collect-market-pack.mjs'],
  })

  assert.equal(result.status, 1, result.all)
  assert.match(result.all, /大盤 pack（artifact=missing producer=missing verifier=present）/)
  assert.match(result.all, /producer=missing tools\/collect-market-pack\.mjs/)
})

test('runtime capability label 禁止再寫自由文字的安裝狀態猜測', () => {
  const source = readFileSync(checkAllSource, 'utf8')
  assert.doesNotMatch(source, /尚未接上|未建|待接/)
})

// 子工具的旗標名跟 check-all 自己的不一樣：check-all 收 --assert-slot（也收 --slot），
// 但 check-ep-deliverables 只認 --slot。寫死成 --assert-slot 時子工具讀不到集型，
// 印用法 exit 2 —— 那一關永遠紅，而且紅的理由跟交付物結構完全無關。
// 這種「gate 有掛上但參數錯，永遠不會通過」比沒掛更糟：它訓練操作者忽略紅燈。
test('交付物結構那一關要真的驗到東西，不能只是印用法', () => {
  const src = readFileSync(new URL('./ep-deliverables.check-all.mjs', import.meta.url), 'utf8')
  const row = src.split('\n').find((l) => l.includes("'交付物結構'"))
  assert.ok(row, '找不到交付物結構那一列')
  assert.match(row, /'--slot'/, '子工具只認 --slot；傳 --assert-slot 會讓它印用法而不是驗')
  assert.doesNotMatch(row, /'--assert-slot'/, 'check-all 自己的旗標名不能直接轉給子工具')
})

// shorts-skipped 的五條門檻：Codex 2026-08-20 反駁「只驗 decided_by 與 reason 長度不夠」。
// 決定是綁在某一份逐字稿上的——複製舊集的檔、或重轉逐字稿之後，鬆的 schema 仍會假綠。
// 這一關的價值在「刻意不出」是個有主人、有日期、有對象的決定，不是一個空殼檔。
test('shorts-skipped 要綁集號、日期與那一份逐字稿，且與 shorts.json 互斥', () => {
  const src = readFileSync(new URL('./ep-deliverables.check-all.mjs', import.meta.url), 'utf8')
  const start = src.indexOf("shorts-skipped.json")
  assert.ok(start > 0, 'check-all 沒有 shorts-skipped 分支')
  // 只取 skip 分支本體：從第一次提到 shorts-skipped 到該 if/else 鏈結束前的 results.push。
  const end = src.indexOf('短影音挑段', src.indexOf("shorts-skipped.json 不合格")) + 200
  const block = src.slice(start, end)
  for (const [needle, why] of [
    ['skip?.episode !== epArg', '沒驗 episode＝整份複製舊集也會過'],
    ['decided_by', '沒驗決定人＝沒有主人'],
    ['decided_at', '沒驗日期＝不知道什麼時候決定的'],
    ['transcript_timing_sha256', '沒綁逐字稿＝重轉之後舊決定還在生效'],
    ['fs.existsSync(shortsPath)', '沒驗互斥＝可以同時宣稱挑了又沒挑'],
  ]) {
    assert.ok(block.includes(needle), `shorts-skipped 檢查缺「${needle}」：${why}`)
  }
})

test('runtime：shorts.json 與 shorts-skipped.json 同在時不得先跑 child gate 繞過互斥', () => {
  const result = runWedCase('shorts-mutual-exclusion', {
    includeMarketPack: true,
    includeSectorBoard: true,
    epArg: 'ep47',
    includeConflictingShortsDecision: true,
  })

  assert.equal(result.status, 1, result.all)
  assert.match(result.all, /同時存在 shorts\.json 與 shorts-skipped\.json/)
  assert.ok(!result.calls.some(([script]) => script === 'check-shorts.mjs'), result.all)
})

test('runtime：互斥狀態就算連 timing 也沒有，仍要先判紅而非 N/A', () => {
  const result = runWedCase('shorts-mutual-exclusion-without-timing', {
    includeMarketPack: true,
    includeSectorBoard: true,
    epArg: 'ep47',
    includeConflictingShortsDecision: true,
    omitTimingForConflictingShortsDecision: true,
  })
  assert.equal(result.status, 1, result.all)
  assert.match(result.all, /同時存在 shorts\.json 與 shorts-skipped\.json/)
  assert.doesNotMatch(result.all, /尚未錄音／尚未轉逐字稿/)
})

test('runtime：有 shorts.json 卻沒有 timing 是壞狀態，不得說尚未開始', () => {
  const result = runWedCase('shorts-without-timing', {
    includeMarketPack: true,
    includeSectorBoard: true,
    epArg: 'ep47',
    includeShortsWithoutTiming: true,
  })
  assert.equal(result.status, 1, result.all)
  assert.match(result.all, /有 shorts\.json 卻缺 transcript-timing\.json/)
  assert.doesNotMatch(result.all, /尚未錄音／尚未轉逐字稿/)
})

test('runtime：shorts 定案後同時驗 mechanics 與本機 render receipt', () => {
  const result = runWedCase('shorts-check-and-render', {
    includeMarketPack: true,
    includeSectorBoard: true,
    epArg: 'ep47',
    includeValidShortsDecision: true,
  })
  assert.equal(result.status, 0, result.all)
  assert.ok(result.calls.some((call) => call[0] === 'check-shorts.mjs' && call[1] === 'ep47'), result.all)
  assert.ok(result.calls.some((call) => call[0] === 'render-shorts.mjs' && call[1] === 'ep47' && call[2] === '--check'), result.all)
})


// ── 2026-08-21：報酬口徑「適不適用」要由產物決定，不是由星期幾決定 ──────────
// 舊版靠 slot 判斷，把週五開獎集記成「不適用＝通過」，理由字串還寫
// 「週五集無對帳單/族群榜 scan 輸出」——那是錯的事實：`ep<N>/reveal-scan-contract.json`
// 就是 scan 輸出，而且是全鏈唯一決定對外命中率的那一份。
// 於是那組數字走的是唯一一條沒有 checker 的路（ep42/ep44/ep46 都沒有 return-basis.config.json）。
test('有 reveal-scan 但 return-basis.config 沒指向它 → 多一關判紅，不得靜默略過', () => {
  const withScan = runWedCase('reveal-scan-uncovered', {
    includeMarketPack: true,
    includeSectorBoard: true,
    includeRevealScan: true,
  })
  assert.equal(withScan.status, 1, withScan.all)
  assert.match(withScan.all, /報酬口徑（開獎掃描 ep39\/reveal-scan-contract\.json）/)
  assert.match(withScan.all, /等於這關沒跑/)
  assert.doesNotMatch(withScan.all, /報酬口徑（不適用）/)

  // 同一組 fixture 契約沒宣告正式開獎時不得多這一關（避免無條件加紅）
  const without = runWedCase('reveal-scan-absent', {
    includeMarketPack: true,
    includeSectorBoard: true,
  })
  assert.doesNotMatch(without.all, /報酬口徑（開獎掃描/)
})

test('契約宣告正式開獎、卻把掃描檔刪掉 → 仍然紅（刪證據不得變綠）', () => {
  const deleted = runWedCase('reveal-scan-deleted', {
    includeMarketPack: true,
    includeSectorBoard: true,
    includeRevealScan: true,
    includeRevealScanArtifact: false,
  })
  assert.equal(deleted.status, 1, deleted.all)
  assert.match(deleted.all, /報酬口徑（開獎掃描 ep39\/reveal-scan-contract\.json 不存在）/)
  assert.match(deleted.all, /必要交付物缺件，不是「不適用」/)
  assert.doesNotMatch(deleted.all, /報酬口徑（不適用）/)
})

test('return-basis.config 有指向 reveal-scan 時不再多判一關', () => {
  const covered = runWedCase('reveal-scan-covered', {
    includeMarketPack: true,
    includeSectorBoard: true,
    includeRevealScan: true,
    returnBasisConfig: { scan: 'ep39/reveal-scan-contract.json', footer: 'stub' },
  })
  assert.doesNotMatch(covered.all, /報酬口徑（開獎掃描/)
  assert.ok(covered.calls.some(([s2, , scan]) => s2 === 'check-ep-return-basis.mjs' && scan === 'ep39/reveal-scan-contract.json'),
    JSON.stringify(covered.calls))
})
