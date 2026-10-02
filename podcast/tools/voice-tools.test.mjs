import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

const TOOLS = import.meta.dirname
const PODCAST = path.dirname(TOOLS)
const SVD = path.join(TOOLS, 'script-vs-delivery.py')
const VEV = path.join(TOOLS, 'voice-edit-verify.py')
const ATTR = path.join(TOOLS, 'voice-lexicon-attribution.py')

function run(tool, args, opts = {}) {
  const r = spawnSync('python3', [tool, ...args], { encoding: 'utf8', cwd: opts.cwd ?? os.tmpdir() })
  assert.equal(r.error, undefined, String(r.error))
  assert.doesNotMatch(r.stderr, /Traceback \(most recent call last\)/, `露出 traceback:\n${r.stderr}`)
  return { status: r.status, out: r.stdout, err: r.stderr, all: r.stdout + r.stderr }
}

function tmp(t, prefix) {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), prefix))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  return root
}

function put(root, rel, text) {
  const p = path.join(root, rel)
  fs.mkdirSync(path.dirname(p), { recursive: true })
  fs.writeFileSync(p, text)
  return p
}

// 逐字稿用的招呼語 + 不含任何盤面詞／生活詞的本文，讓開場判定可控
const NEUTRAL = '大家好我是奎叔今天想聊一個觀念就是把公司的生意想成一條水管。'
  + '水管粗細決定能過多少水這件事情比誰喊得大聲重要得多。'
  + '你看不到水管就只能看廣告而廣告從來不會告訴你水管有多細。'

// ---------------- script-vs-delivery.py ----------------

test('--latest-before 挑最近一集「稿與逐字稿都有」的，不是機械 ep-1', t => {
  const root = tmp(t, 'svd-latest-')
  put(root, 'ep60/draft.md', NEUTRAL)
  put(root, 'ep60/ep60-逐字稿.md', NEUTRAL)
  put(root, 'ep61/draft.md', NEUTRAL) // 有稿沒逐字稿 —— 錄音日當天的典型狀態
  fs.mkdirSync(path.join(root, 'ep62'), { recursive: true })

  const r = run(SVD, ['--latest-before', '63', '--podcast-dir', root])
  assert.equal(r.status, 0, r.all)
  assert.match(r.out, /^=== EP60 稿 vs 實錄 ===/m)
  assert.match(r.out, /跳過 ep62：缺 稿/)
  assert.match(r.out, /跳過 ep61：缺 逐字稿/)
  assert.doesNotMatch(r.out, /=== EP6[12] /)
})

test('--latest-before 收 epNN 寫法，且是嚴格小於', t => {
  const root = tmp(t, 'svd-strict-')
  for (const e of [70, 71]) {
    put(root, `ep${e}/draft.md`, NEUTRAL)
    put(root, `ep${e}/ep${e}-逐字稿.md`, NEUTRAL)
  }
  assert.match(run(SVD, ['--latest-before', 'ep71', '--podcast-dir', root]).out, /=== EP70 /)
  assert.match(run(SVD, ['--latest-before', '72', '--podcast-dir', root]).out, /=== EP71 /)
})

test('稿源 draft.md 優先、staged 為 fallback', t => {
  const root = tmp(t, 'svd-src-')
  put(root, 'ep80/cowork/staged/broadcast-script.md', NEUTRAL)
  put(root, 'ep80/ep80-逐字稿.md', NEUTRAL)
  const staged = run(SVD, ['--latest-before', '81', '--podcast-dir', root])
  assert.equal(staged.status, 0, staged.all)
  assert.match(staged.out, /稿源 ep80\/cowork\/staged\/broadcast-script\.md/)

  put(root, 'ep80/draft.md', NEUTRAL)
  assert.match(run(SVD, ['--latest-before', '81', '--podcast-dir', root]).out, /稿源 ep80\/draft\.md/)
})

test('完全同文不得報成全段遺漏（舊版 quartile<=1.0 會把整份稿當候選）', t => {
  const root = tmp(t, 'svd-same-')
  put(root, 'ep90/draft.md', NEUTRAL)
  put(root, 'ep90/ep90-逐字稿.md', NEUTRAL)
  const j = JSON.parse(run(SVD, ['90', '--podcast-dir', root, '--json']).out)
  assert.ok(j.script_han_chars > 50, '固定樣本要夠長才有鑑別力')
  assert.deepEqual(j.skipped_candidates, [])
  assert.deepEqual(j.added_candidates, [])

  // 反向校準：只要真的有一段對不上，它就必須被抓出來
  put(root, 'ep90/ep90-逐字稿.md', NEUTRAL + '這一段是他自己臨場加的完全沒有寫在稿子上面。')
  const j2 = JSON.parse(run(SVD, ['90', '--podcast-dir', root, '--json']).out)
  assert.equal(j2.skipped_candidates.length, 0)
  assert.equal(j2.added_candidates.length, 1)
  assert.match(j2.added_candidates[0].text, /臨場加的/)
})

test('開場 0/0 判無法判定，不得擅自當直接進盤', t => {
  const root = tmp(t, 'svd-open-')
  put(root, 'ep91/draft.md', NEUTRAL)
  put(root, 'ep91/ep91-逐字稿.md', NEUTRAL)
  const j = JSON.parse(run(SVD, ['91', '--podcast-dir', root, '--json']).out)
  assert.equal(j.opening.market_hits, 0)
  assert.equal(j.opening.life_hits, 0)
  assert.equal(j.opening.verdict, '無法判定')
  assert.match(run(SVD, ['91', '--podcast-dir', root]).out, /盤面詞 0 \/ 生活詞 0 → 無法判定/)

  // 有盤面詞就要判得出來，證明不是永遠回無法判定
  put(root, 'ep91/ep91-逐字稿.md', '大家好今天先看指數加權收盤外資投信成交都在同一個方向。' + NEUTRAL)
  assert.equal(JSON.parse(run(SVD, ['91', '--podcast-dir', root, '--json']).out).opening.verdict, '直接進盤')
})

test('逐字稿檔頭從**最早**的招呼語切，不照詞表順序（各位好在前、大家好在後）', t => {
  const root = tmp(t, 'svd-body-')
  // 舊版照 ('大家好','各位好','哈囉') 的詞序找，會停在最後面那句「大家好」，
  // 把開頭整段實錄（含全部盤面詞）靜默截掉。
  const tx = '各位好，今天先看指數加權收盤外資投信成交都在同一個方向。' + NEUTRAL
  assert.ok(tx.indexOf('各位好') < tx.indexOf('大家好'), 'fixture 前提：各位好要在大家好之前')
  put(root, 'ep96/draft.md', NEUTRAL)
  put(root, 'ep96/ep96-逐字稿.md', tx)
  const j = JSON.parse(run(SVD, ['96', '--podcast-dir', root, '--json']).out)
  assert.equal(j.opening.market_hits, 6, '前面那段被截掉的話盤面詞會歸零')
  assert.equal(j.opening.verdict, '直接進盤')
  assert.ok(j.transcript_han_chars > 80, `實錄被截短了: ${j.transcript_han_chars}`)

  // 反向：真的只有「大家好」時仍要從它切，檔頭 metadata 不得混進本文
  put(root, 'ep96/ep96-逐字稿.md', '# 檔頭\n錄音檔 ep96 指數加權收盤外資投信成交\n\n' + NEUTRAL)
  const j2 = JSON.parse(run(SVD, ['96', '--podcast-dir', root, '--json']).out)
  assert.equal(j2.opening.market_hits, 0, '檔頭的盤面詞不該被算進開場')
})

test('候選段落與數字都明講是候選，不宣稱是拒唸／唸錯', t => {
  const root = tmp(t, 'svd-word-')
  put(root, 'ep92/draft.md', NEUTRAL + '兩市合計一千三百九十七家上漲占全部普通股大約七成一。')
  put(root, 'ep92/ep92-逐字稿.md', NEUTRAL)
  const r = run(SVD, ['92', '--podcast-dir', root])
  assert.match(r.out, /他跳過的候選，非拒唸判定/)
  assert.match(r.out, /候選，非唸錯判定/)
  assert.doesNotMatch(r.out, /他拒唸/)
})

test('預設 podcast 根取工具檔位置，不看 cwd', t => {
  const root = tmp(t, 'svd-cwd-')
  fs.mkdirSync(path.join(root, 'tools'), { recursive: true })
  fs.copyFileSync(SVD, path.join(root, 'tools/script-vs-delivery.py'))
  put(root, 'ep93/draft.md', NEUTRAL)
  put(root, 'ep93/ep93-逐字稿.md', NEUTRAL)
  const elsewhere = tmp(t, 'svd-elsewhere-')
  const r = run(path.join(root, 'tools/script-vs-delivery.py'), ['--latest-before', '94'], { cwd: elsewhere })
  assert.equal(r.status, 0, r.all)
  assert.match(r.out, /=== EP93 /)
  assert.match(r.out, new RegExp(`比對集號 EP93`))
})

test('缺件給清楚訊息與非 0 exit，並寫明不阻擋寫稿', t => {
  const root = tmp(t, 'svd-missing-')
  fs.mkdirSync(path.join(root, 'ep95'), { recursive: true })
  const a = run(SVD, ['95', '--podcast-dir', root])
  assert.equal(a.status, 1)
  assert.match(a.err, /缺檔 ep95/)
  assert.match(a.err, /不阻擋寫稿/)

  const b = run(SVD, ['--latest-before', '95', '--podcast-dir', root])
  assert.equal(b.status, 1)
  assert.match(b.err, /找不到「稿與逐字稿都有」的集數/)
  assert.match(b.err, /不阻擋寫稿/)

  const c = run(SVD, ['--podcast-dir', root])
  assert.equal(c.status, 2)
  assert.match(c.err, /用法錯誤/)
  assert.equal(run(SVD, ['--latest-before', 'abc', '--podcast-dir', root]).status, 2)
})

test('真 repo：既有 `script-vs-delivery.py 49` 數字用法照舊可跑', t => {
  // 跳過要看得見。用 return 會印成綠色，語料不見時就再也沒人發現這支沒跑。
  if (!fs.existsSync(path.join(PODCAST, 'ep49/ep49-逐字稿.md'))) return t.skip('不在真 podcast 樹下')
  const r = run(SVD, ['49'], { cwd: PODCAST })
  assert.equal(r.status, 0, r.all)
  assert.match(r.out, /=== EP49 稿 vs 實錄 ===/)
  assert.match(r.out, /稿源 ep49\/draft\.md/)
})

// ---------------- voice-edit-verify.py ----------------

function pair(root, a, b) {
  return [put(root, 'a.md', a), put(root, 'b.md', b)]
}

test('四項硬比較：同文 PASS，且只宣稱這四項', t => {
  const root = tmp(t, 'vev-pass-')
  const body = '# 標題\n\n今天漲了一成，成交量二十億元。\n\n<!-- event-review:ep50 -->\n'
  const r = run(VEV, pair(root, body, body))
  assert.equal(r.status, 0, r.all)
  assert.equal((r.out.match(/^  PASS /gm) || []).length, 4)
  assert.match(r.out, /不代表公司名／語意／事實沒被動到/)
})

for (const [name, from, to, expect] of [
  ['阿拉伯數字', '第二季賺 2.17 億。', '第二季賺 2.18 億。', /FAIL  阿拉伯數字集合/],
  ['中文數字串', '大約三千萬元的量。', '大約五千萬元的量。', /FAIL  中文數字集合/],
  ['單字中文數字+量詞', '今天漲了一成。', '今天漲了二成。', /FAIL  中文數字集合/],
  ['標題', '# 甲\n\n內文。', '# 乙\n\n內文。', /FAIL  標題結構/],
  ['marker', '內文。\n<!-- event-review:ep50 -->', '內文。\n<!-- event-review:ep51 -->', /FAIL  event-review marker/],
]) test(`動到${name}必 FAIL 且 exit 1`, t => {
  const root = tmp(t, 'vev-fail-')
  const r = run(VEV, pair(root, from, to))
  assert.equal(r.status, 1, r.all)
  assert.match(r.out, expect)
  assert.match(r.out, /FAIL，上面標 FAIL 的那項被動到了/)
})

test('普通中文字不當數字：只改口吻不誤擋', t => {
  const root = tmp(t, 'vev-fp-')
  const cases = [
    ['其實這一段我覺得可以再短一點。', '說真的這段我覺得可以再短一點。'],
    ['大家一起來看十分有趣的地方。', '大家來看很有趣的地方。'],
    ['他其實講得萬分清楚。', '他講得非常清楚。'],
  ]
  for (const [a, b] of cases) {
    const r = run(VEV, pair(root, a, b))
    assert.equal(r.status, 0, `誤擋: ${a} → ${b}\n${r.all}`)
  }
})

test('--metrics-json 走 stdout，不寫任何檔（舊版可用它覆寫原稿）', t => {
  const root = tmp(t, 'vev-metrics-')
  const A = '我覺得其實基本上這件事說真的很有趣。**粗體**\n'
  const B = '這件事很有趣。\n'
  const [pa, pb] = pair(root, A, B)
  const before = [fs.readFileSync(pa), fs.readFileSync(pb)]
  const filesBefore = fs.readdirSync(root).sort()

  const r = run(VEV, [pa, pb, '--metrics-json'])
  assert.equal(r.status, 0, r.all)
  assert.deepEqual([fs.readFileSync(pa), fs.readFileSync(pb)], before, '工具不得改原稿')
  assert.deepEqual(fs.readdirSync(root).sort(), filesBefore, '--metrics-json 不得在任何地方生出檔案')

  // stdout 必須是「整份 JSON」——人看的報表不得混進來，否則下游 parse 會炸
  const m = JSON.parse(r.out)
  assert.doesNotMatch(r.out, /PASS|FAIL|口吻指標變化/)
  assert.equal(m.schema, 'voice-edit-metrics/2')
  assert.deepEqual(m.voice_words,
    ['我覺得', '其實', '基本上', '說真的', '老實說', '有趣', '開心', '嚇到', '漂亮', '齁', '真的'])
  const [orig, rev] = m.files
  assert.equal(orig.role, 'original')
  assert.equal(orig.path, fs.realpathSync(pa))
  // 我覺得 其實 基本上 說真的 有趣 真的(在「說真的」裡) = 6
  assert.equal(orig.voice, 6)
  assert.equal(orig.bold, 1)
  assert.equal(rev.voice, 1)
  for (const f of [orig, rev]) {
    assert.equal(f.voice_per_10k, f.voice / (Math.max(f.chars, 1) / 10000))
  }
  assert.equal(m.hard_checks_pass, true)
  assert.deepEqual(m.checks.map(c => [c.name, c.passed]),
    [['阿拉伯數字集合', true], ['中文數字集合', true], ['標題結構', true], ['event-review marker', true]])

  // 人看模式的密度與 JSON 同一個數，不能兩套算法
  const human = run(VEV, [pa, pb])
  assert.match(human.out, new RegExp(orig.voice_per_10k.toFixed(1).replace('.', '\\.')))
})

test('--metrics-json 的 exit code 與逐項結果跟人看模式一致（FAIL 不得被 JSON 吞掉）', t => {
  const root = tmp(t, 'vev-mjfail-')
  const [pa, pb] = pair(root, '今天漲了一成。', '今天漲了二成。')
  const j = run(VEV, [pa, pb, '--metrics-json'])
  assert.equal(j.status, 1, j.all)
  const m = JSON.parse(j.out)
  assert.equal(m.hard_checks_pass, false)
  const failed = m.checks.filter(c => !c.passed)
  assert.deepEqual(failed.map(c => c.name), ['中文數字集合'])
  assert.deepEqual(failed[0].missing, [{ value: '一成', count: 1 }])
  assert.deepEqual(failed[0].extra, [{ value: '二成', count: 1 }])
  assert.equal(run(VEV, [pa, pb]).status, 1)
})

test('舊寫法 `--metrics-json <out.json>` 明確退回，不默默把路徑當第三個稿', t => {
  const root = tmp(t, 'vev-mjold-')
  const [pa, pb] = pair(root, 'x', 'x')
  const out = path.join(root, 'm.json')
  const r = run(VEV, [pa, pb, '--metrics-json', out])
  assert.equal(r.status, 2, r.all)
  assert.match(r.err, /不接輸出檔路徑/)
  assert.equal(fs.existsSync(out), false, '退回時更不該生出那個檔')
})

test('IO 與用法錯誤可解讀、exit 2、無 traceback', t => {
  const root = tmp(t, 'vev-io-')
  const [pa] = pair(root, 'x', 'x')
  const miss = run(VEV, [pa, path.join(root, '不存在.md')])
  assert.equal(miss.status, 2)
  assert.match(miss.err, /讀不到檔/)
  assert.equal(run(VEV, [pa]).status, 2)
  assert.match(run(VEV, [pa]).err, /要給兩個檔/)
  assert.match(run(VEV, [pa, pa, '--nope']).err, /不認得的參數/)
})

// ---------------- voice-lexicon-attribution.py ----------------

function corpus(root, eps) {
  for (const [e, script, spoken] of eps) {
    put(root, `ep${e}/draft.md`, script)
    put(root, `ep${e}/ep${e}-逐字稿.md`, spoken)
  }
}

test('歸屬分類：自發／拒唸／無法歸屬各自要有證據', t => {
  const root = tmp(t, 'attr-')
  corpus(root, [
    // 稿有 分點、我手上；錄有 分點、齁
    [40, '這裡看分點，我手上有一些觀察。', '這裡看分點，齁，就是這樣。'],
    [41, '這裡看分點，我手上還是一樣。', '這裡看分點，齁，還是一樣。'],
  ])
  const j = JSON.parse(run(ATTR, ['--podcast-dir', root, '--json']).out)
  assert.equal(j.corpus.paired, 2)
  assert.deepEqual(j.corpus.episodes, [40, 41])

  const by = Object.fromEntries([...j.groups['語氣骨架'], ...j.groups['籌碼盤勢'], ...j.fixed_phrases]
    .map(r => [r.word, r]))

  // 錄音講了、稿從沒寫過 → 純自發，並列出實際集號
  assert.equal(by['齁'].verdict, '★純自發')
  assert.deepEqual(by['齁'].spontaneous, [40, 41])

  // 稿寫了、錄音一次都沒有 → 拒唸
  assert.equal(by['我手上'].verdict, '☠ 他拒唸')
  assert.equal(by['我手上'].spoken_total, 0)
  assert.deepEqual(by['我手上'].rejected, [40, 41])

  // 稿也寫、錄音也講 → 無法歸屬，**不得因為 rejected 非空就標成拒唸**
  assert.equal(by['分點'].verdict, '無法歸屬')
  assert.ok(by['分點'].spoken_total > 0)
})

test('錄音講過的詞永遠不會被標成拒唸（舊版 j>0 && s==0 就判拒唸）', t => {
  const root = tmp(t, 'attr-rej-')
  corpus(root, [
    [50, '這裡先埋伏一下。', '這裡先埋伏一下。'],      // 稿錄皆有
    [51, '這裡先埋伏一下。', '今天不多說。'],          // 稿有錄無
  ])
  const by = Object.fromEntries(JSON.parse(run(ATTR, ['--podcast-dir', root, '--json']).out)
    .groups['籌碼盤勢'].map(r => [r.word, r]))
  assert.deepEqual(by['埋伏'].rejected, [51])
  assert.ok(by['埋伏'].spoken_total > 0)
  assert.notEqual(by['埋伏'].verdict, '☠ 他拒唸')
  assert.equal(by['埋伏'].verdict, '無法歸屬')
})

test('稿寫過又自發講過的詞不得標成「純自發」', t => {
  const root = tmp(t, 'attr-mixed-')
  corpus(root, [
    [60, '老實說這件事沒那麼複雜。', '今天就講這些。'],   // 稿有錄無
    [61, '今天就講這些。', '老實說這件事沒那麼複雜。'],   // 自發
  ])
  const by = Object.fromEntries(JSON.parse(run(ATTR, ['--podcast-dir', root, '--json']).out)
    .groups['語氣骨架'].map(r => [r.word, r]))
  assert.deepEqual(by['老實說'].rejected, [60])
  assert.deepEqual(by['老實說'].spontaneous, [61])
  assert.notEqual(by['老實說'].verdict, '★純自發')
  assert.equal(by['老實說'].ruled_usable, true)
})

test('0 組成對集不假裝有證據：不印判定表、exit 2', t => {
  const root = tmp(t, 'attr-empty-')
  put(root, 'ep70/draft.md', '有稿沒逐字稿。')
  const r = run(ATTR, ['--podcast-dir', root])
  assert.equal(r.status, 2)
  assert.match(r.err, /語料 0 組成對集/)
  assert.match(r.err, /沒有任何歸屬證據/)
  assert.doesNotMatch(r.out, /純自發|拒唸|無法歸屬/)

  const empty = tmp(t, 'attr-none-')
  const r2 = run(ATTR, ['--podcast-dir', empty])
  assert.equal(r2.status, 2)
  assert.match(r2.err, /沒有任何 ep\* 目錄/)
  assert.equal(run(ATTR, ['--podcast-dir', path.join(empty, '不存在')]).status, 2)
})

test('真 repo：語料隨新增實錄增長，逐集都有 draft 與逐字稿，不鎖死歷史集數', t => {
  if (!fs.existsSync(path.join(PODCAST, 'ep52/ep52-逐字稿.md'))) return t.skip('不在真 podcast 樹下')
  const j = JSON.parse(run(ATTR, ['--json'], { cwd: os.tmpdir() }).out)
  const expected = fs.readdirSync(PODCAST).filter(name => /^ep\d+$/.test(name))
    .filter(name => fs.existsSync(path.join(PODCAST, name, 'draft.md')) && fs.existsSync(path.join(PODCAST, name, `${name}-逐字稿.md`)))
    .map(name => Number(name.slice(2))).sort((a, b) => a - b)
  assert.deepEqual(j.corpus.episodes, expected)
  assert.deepEqual([...new Set(Object.values(j.corpus.sources))], ['draft.md'])

  const by = Object.fromEntries([...j.groups['語氣骨架'], ...j.fixed_phrases].map(r => [r.word, r]))
  // 本人已裁示可用，分類不得把它們推回禁用側
  for (const w of ['老實說', '坦白講']) {
    assert.equal(by[w].ruled_usable, true)
    assert.notEqual(by[w].verdict, '☠ 他拒唸')
    assert.ok(by[w].spoken_total > 0)
  }
  // 新錄音可能出現舊候選詞；驗分類與原文一致，不鎖死永遠不講。
  for (const w of ['各位好', '非投資建議', '不報明牌', '我手上']) {
    assert.equal(by[w].verdict === '☠ 他拒唸', by[w].spoken_total === 0 && by[w].rejected.length > 0)
  }
  // 他真的會唸的收尾不得被標成拒唸
  assert.notEqual(by['買進就漲停'].verdict, '☠ 他拒唸')
})

// ---------------- UTF-8 strict（三支共用）----------------

// 兩份 bytes 不同、但在 errors='ignore' 下解碼成同一串字。舊版三支都用 ignore，
// 於是「不一樣的壞檔」會被當成「一樣」——voice-edit-verify 直接印 PASS。
const BAD_A = Buffer.concat([Buffer.from('今天漲了一成。', 'utf8'), Buffer.from([0xff])])
const BAD_B = Buffer.concat([Buffer.from('今天漲了一成。', 'utf8'), Buffer.from([0xfe])])

test('errors=ignore 下這兩份壞檔會被看成同一份（fixture 本身的前提要成立）', () => {
  assert.notDeepEqual(BAD_A, BAD_B, 'bytes 必須真的不同才有鑑別力')
  const ignore = b => new TextDecoder('utf-8', { fatal: false }).decode(b).replace(/\uFFFD/gu, '')
  assert.equal(ignore(BAD_A), ignore(BAD_B))
})

test('voice-edit-verify：非法 UTF-8 不得印 PASS，要 exit 2 且訊息可讀', t => {
  const root = tmp(t, 'utf8-vev-')
  const pa = path.join(root, 'a.md')
  const pb = path.join(root, 'b.md')
  fs.writeFileSync(pa, BAD_A)
  fs.writeFileSync(pb, BAD_B)
  const r = run(VEV, [pa, pb])
  assert.equal(r.status, 2, r.all)
  assert.match(r.err, /不是合法 UTF-8/)
  assert.match(r.err, /byte \d+ 起/)
  assert.doesNotMatch(r.all, /PASS/)
  assert.equal(run(VEV, [pa, pb, '--metrics-json']).status, 2, 'JSON 模式同樣不得放行')
})

test('script-vs-delivery：非法 UTF-8 是資料問題 exit 2，與缺件 exit 1 分得開', t => {
  const root = tmp(t, 'utf8-svd-')
  put(root, 'ep97/draft.md', NEUTRAL)
  fs.writeFileSync(path.join(root, 'ep97/ep97-逐字稿.md'), BAD_A)
  const r = run(SVD, ['97', '--podcast-dir', root])
  assert.equal(r.status, 2, r.all)
  assert.match(r.err, /不是合法 UTF-8/)
  assert.match(r.err, /ep97-逐字稿\.md/)

  // 缺件仍是 exit 1、仍寫明不阻擋寫稿 —— 兩種失敗不得混成同一個碼
  const missing = run(SVD, ['--latest-before', '97', '--podcast-dir', root])
  assert.equal(missing.status, 1)
  assert.match(missing.err, /不阻擋寫稿/)
})

test('voice-lexicon-attribution：語料非法 UTF-8 不得靜默略過', t => {
  const root = tmp(t, 'utf8-attr-')
  put(root, 'ep98/draft.md', '這裡看分點。')
  fs.writeFileSync(path.join(root, 'ep98/ep98-逐字稿.md'), BAD_A)
  const r = run(ATTR, ['--podcast-dir', root])
  assert.equal(r.status, 2, r.all)
  assert.match(r.err, /不是合法 UTF-8/)
  assert.doesNotMatch(r.out, /純自發|拒唸|無法歸屬/)
})

test('三支工具沒有任何寫檔路徑 —— 「唯讀」是可反證的，不是 docstring 的自述', () => {
  // --metrics-json 舊版是 `with open(out,'w')`，把原稿路徑當 out 就能覆寫它。
  // 改 stdout-only 之後，這個不變式退化成「原始碼裡不存在寫入模式的 open」。
  for (const tool of [SVD, VEV, ATTR]) {
    const src = fs.readFileSync(tool, 'utf8')
    const writes = src.match(/open\([^)]*['"][rbt]*[wxa][^'"]*['"]/gu) ?? []
    assert.deepEqual(writes, [], `${path.basename(tool)} 出現寫檔 open: ${writes.join(', ')}`)
    assert.doesNotMatch(src, /os\.(?:remove|unlink|rename|replace|makedirs|mkdir)\b/u,
      `${path.basename(tool)} 出現檔案系統寫入動作`)
    assert.doesNotMatch(src, /shutil\.|pathlib.*write_text/u, `${path.basename(tool)} 出現寫入型 API`)
  }

  // 校準：這個偵測抓得到真的寫檔寫法，不是永遠回空陣列
  const probe = "with open(out, 'w', encoding='utf-8') as f:"
  assert.equal((probe.match(/open\([^)]*['"][rbt]*[wxa][^'"]*['"]/gu) ?? []).length, 1)
})
