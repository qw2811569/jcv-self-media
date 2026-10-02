import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { collectResearchNews } from './collect-research-news.mjs'

function mkroot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-news-test-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  return root
}

function rssFeed(items) {
  const body = items
    .map(
      (i) =>
        `<item><title>${i.title}</title><link>${i.link}</link><pubDate>${i.pubDate}</pubDate>` +
        (i.description !== undefined ? `<description>${i.description}</description>` : '') +
        (i.source !== undefined ? `<source>${i.source}</source>` : '') +
        `</item>`
    )
    .join('')
  return `<?xml version="1.0"?><rss version="2.0"><channel><title>fixture</title>${body}</channel></rss>`
}

// Routes by request hostname so each test only has to declare the feed(s) it cares about;
// any host not listed returns a valid-but-empty feed (real "no-results", not a failure).
function feedFetch(byHost) {
  return async (url) => {
    const hostname = new URL(url).hostname
    return new Response(Object.prototype.hasOwnProperty.call(byHost, hostname) ? byHost[hostname] : rssFeed([]))
  }
}

test('future plus malformed-date mix still declares empty-window gap', async t => {
  const xml = rssFeed([
    { title: 'future', link: 'https://news.cnyes.com/news/id/101', pubDate: 'Mon, 07 Sep 2026 05:00:00 +0800' },
    { title: 'broken', link: 'https://news.cnyes.com/news/id/102', pubDate: 'not-a-date' },
  ])
  const result = await collectResearchNews({
    podcastRoot: mkroot(t), episodeArg: 'ep53', asOfDate: '2026-09-04',
    fetchedAt: '2026-09-07T06:00:00Z', fetchImpl: feedFetch({ 'feeds.feedburner.com': xml }),
  })
  assert.equal(result.manifest.articles.length, 0)
  assert.ok(result.manifest.gaps.some(g => g.reason === 'NO_ELIGIBLE_ARTICLES_IN_WINDOW'))
})

test('解析 CDATA／描述／連結，忠實保留來源；比對 stockIds 命中', async (t) => {
  const root = mkroot(t)
  const xml = rssFeed([
    {
      title: '<![CDATA[台積電法說重點]]>',
      link: 'https://news.cnyes.com/news/id/123',
      pubDate: 'Fri, 04 Sep 2026 05:00:00 +0800',
      description: '<![CDATA[外資喊多 &amp; 上修目標價]]>',
      source: '中央社',
    },
  ])
  const result = await collectResearchNews({
    podcastRoot: root,
    episodeArg: 'ep53',
    asOfDate: '2026-09-04',
    fetchedAt: '2026-09-04T06:00:00.000Z',
    stockIds: [{ code: '2330', name: '台積電' }],
    fetchImpl: feedFetch({ 'feeds.feedburner.com': xml }),
  })
  const article = result.manifest.articles[0]
  assert.equal(article.title, '台積電法說重點')
  assert.equal(article.description, '外資喊多 & 上修目標價')
  assert.equal(article.link, 'https://news.cnyes.com/news/id/123')
  assert.equal(article.link_kind, 'original_article')
  assert.equal(article.use_policy, 'whitelisted_source_media_claim_unverified')
  assert.equal(article.full_text_available, false)
  assert.deepEqual(article.related_stock_ids, ['2330'])
  assert.equal(article.raw_ref.sha256, result.manifest.source_receipts[0].sha256)
})

test('description 缺席時是 null，不是空字串或編造', async (t) => {
  const root = mkroot(t)
  const xml = rssFeed([{ title: '無摘要新聞', link: 'https://news.cnyes.com/news/id/200', pubDate: 'Fri, 04 Sep 2026 05:00:00 +0800' }])
  const result = await collectResearchNews({
    podcastRoot: root,
    episodeArg: 'ep53',
    asOfDate: '2026-09-04',
    fetchedAt: '2026-09-04T06:00:00.000Z',
    fetchImpl: feedFetch({ 'feeds.feedburner.com': xml }),
  })
  assert.equal(result.manifest.articles[0].description, null)
})

test('不在 allowlist 的來源直接拒絕（不發任何請求）；預設固定來源正常通過', async (t) => {
  const root = mkroot(t)
  await assert.rejects(
    collectResearchNews({
      podcastRoot: root,
      episodeArg: 'ep53',
      asOfDate: '2026-09-04',
      fetchedAt: '2026-09-04T06:00:00.000Z',
      sources: [{ url: 'https://evil.example.com/rss', publisher: 'evil' }],
      fetchImpl: async () => {
        throw new Error('不該發送請求')
      },
    }),
    /SOURCE_NOT_ALLOWLISTED/
  )
  const ok = await collectResearchNews({
    podcastRoot: root,
    episodeArg: 'ep53',
    asOfDate: '2026-09-04',
    fetchedAt: '2026-09-04T06:00:00.000Z',
    fetchImpl: async () => new Response(rssFeed([])),
  })
  assert.equal(ok.manifest.coverage.length, 2)
  assert.equal(ok.manifest.complete, true)
})

test('非 HTTPS 來源直接拒絕', async (t) => {
  const root = mkroot(t)
  await assert.rejects(
    collectResearchNews({
      podcastRoot: root,
      episodeArg: 'ep53',
      asOfDate: '2026-09-04',
      fetchedAt: '2026-09-04T06:00:00.000Z',
      sources: [{ url: 'http://news.cnyes.com/rss/cat/tw_stock', publisher: 'x' }],
      fetchImpl: async () => {
        throw new Error('不該發送請求')
      },
    }),
    /SOURCE_REQUIRES_PUBLIC_HTTPS/
  )
})

test('Google News 連結一律標 aggregator，不論設定的 kind', async (t) => {
  const root = mkroot(t)
  const xml = rssFeed([
    { title: '轉載新聞', link: 'https://news.google.com/rss/articles/xyz', pubDate: 'Fri, 04 Sep 2026 05:00:00 +0800', source: '經濟日報' },
  ])
  const result = await collectResearchNews({
    podcastRoot: root,
    episodeArg: 'ep53',
    asOfDate: '2026-09-04',
    fetchedAt: '2026-09-04T06:00:00.000Z',
    sources: [{ url: 'https://news.google.com/rss/search?q=test', publisher: 'Google News', kind: 'original_article' }],
    fetchImpl: feedFetch({ 'news.google.com': xml }),
  })
  assert.equal(result.manifest.articles[0].link_kind, 'aggregator')
})

test('跨來源相同連結去重，只留一筆', async (t) => {
  const root = mkroot(t)
  const link = 'https://news.cnyes.com/news/id/999'
  const xmlA = rssFeed([{ title: '重複新聞A', link, pubDate: 'Fri, 04 Sep 2026 05:00:00 +0800' }])
  const xmlB = rssFeed([{ title: '重複新聞B', link, pubDate: 'Fri, 04 Sep 2026 06:00:00 +0800' }])
  const result = await collectResearchNews({
    podcastRoot: root,
    episodeArg: 'ep53',
    asOfDate: '2026-09-04',
    fetchedAt: '2026-09-04T10:00:00.000Z',
    fetchImpl: feedFetch({ 'feeds.feedburner.com': xmlA, 'money.udn.com': xmlB }),
  })
  assert.equal(result.manifest.articles.filter((a) => a.link === link).length, 1)
})

test('未來日期與逾14天排除；日期解析失敗進 quarantine 不當現行事實', async (t) => {
  const root = mkroot(t)
  const xml = rssFeed([
    { title: '未來新聞', link: 'https://news.cnyes.com/news/id/1', pubDate: 'Sun, 06 Sep 2026 05:00:00 +0800' },
    { title: '過舊新聞', link: 'https://news.cnyes.com/news/id/2', pubDate: 'Mon, 10 Aug 2026 05:00:00 +0800' },
    { title: '日期壞掉', link: 'https://news.cnyes.com/news/id/3', pubDate: 'not-a-date' },
    { title: '正常新聞', link: 'https://news.cnyes.com/news/id/4', pubDate: 'Fri, 04 Sep 2026 05:00:00 +0800' },
  ])
  const result = await collectResearchNews({
    podcastRoot: root,
    episodeArg: 'ep53',
    asOfDate: '2026-09-04',
    fetchedAt: '2026-09-07T06:00:00.000Z',
    fetchImpl: feedFetch({ 'feeds.feedburner.com': xml }),
  })
  assert.deepEqual(result.manifest.articles.map((a) => a.link), ['https://news.cnyes.com/news/id/4'])
  assert.equal(result.manifest.quarantine.length, 1)
  assert.equal(result.manifest.quarantine[0].quarantine_reason, 'unparseable_pubDate')
  const cnyesCoverage = result.manifest.coverage.find((c) => c.source_url.includes('feedburner'))
  assert.equal(cnyesCoverage.excluded_future_count, 1)
  assert.equal(cnyesCoverage.excluded_stale_count, 1)
})

test('retro_collected 依實際抓取日 vs asOfDate 判定', async (t) => {
  const xml = rssFeed([{ title: 'x', link: 'https://news.cnyes.com/news/id/5', pubDate: 'Fri, 04 Sep 2026 05:00:00 +0800' }])
  const sameDay = await collectResearchNews({
    podcastRoot: mkroot(t),
    episodeArg: 'ep53',
    asOfDate: '2026-09-04',
    fetchedAt: '2026-09-04T10:00:00.000Z',
    fetchImpl: feedFetch({ 'feeds.feedburner.com': xml }),
  })
  assert.equal(sameDay.manifest.retro_collected, false)
  const later = await collectResearchNews({
    podcastRoot: mkroot(t),
    episodeArg: 'ep53',
    asOfDate: '2026-09-04',
    fetchedAt: '2026-09-05T10:00:00.000Z',
    fetchImpl: feedFetch({ 'feeds.feedburner.com': xml }),
  })
  assert.equal(later.manifest.retro_collected, true)
  assert.match(later.manifest.retrieved_at_label, /^2026-09-05\(/)
})

test('歷史窗全被滾動 RSS 淘汰要標供料缺口，真空與部分有效分開', async (t) => {
  const future = { title: '週一新消息', link: 'https://www.cna.com.tw/news/afe/202609070001.aspx', pubDate: 'Mon, 07 Sep 2026 10:00:00 +0800' }
  const past = { title: '週五消息', link: 'https://www.cna.com.tw/news/afe/202609040001.aspx', pubDate: 'Fri, 04 Sep 2026 13:45:00 +0800' }
  const run = items => collectResearchNews({ podcastRoot: mkroot(t), episodeArg: 'ep52', asOfDate: '2026-09-04', fetchedAt: '2026-09-07T08:00:00Z', fetchImpl: feedFetch({ 'feeds.feedburner.com': rssFeed(items) }) })
  const emptyWindow = await run([future])
  assert.equal(emptyWindow.manifest.complete, true, '抓取完成與研究窗有料分開')
  assert.equal(emptyWindow.manifest.usable_article_count, 0)
  assert.ok(emptyWindow.manifest.gaps.some(g => g.reason === 'NO_ELIGIBLE_ARTICLES_IN_WINDOW'))
  assert.equal((await run([])).manifest.gaps.length, 0)
  assert.equal((await run([future, past])).manifest.gaps.length, 0)
})

test('抓取失敗與合法零筆分開記錄；全部失敗不冒充完整', async (t) => {
  const root = mkroot(t)
  const result = await collectResearchNews({
    podcastRoot: root,
    episodeArg: 'ep53',
    asOfDate: '2026-09-04',
    fetchedAt: '2026-09-04T06:00:00.000Z',
    fetchImpl: async (url) => {
      if (url.includes('feedburner')) throw new Error('network down')
      return new Response(rssFeed([]))
    },
  })
  const cnyes = result.manifest.coverage.find((c) => c.source_url.includes('feedburner'))
  const udn = result.manifest.coverage.find((c) => c.source_url.includes('udn'))
  assert.equal(cnyes.status, 'failed')
  assert.equal(udn.status, 'no-results')
  assert.equal(result.manifest.gaps.length, 1)
  assert.equal(result.manifest.complete, false)
})

test('非 RSS 回應（HTML/亂碼）視為失敗，不當空結果', async (t) => {
  const root = mkroot(t)
  const result = await collectResearchNews({
    podcastRoot: root,
    episodeArg: 'ep53',
    asOfDate: '2026-09-04',
    fetchedAt: '2026-09-04T06:00:00.000Z',
    fetchImpl: async (url) => (url.includes('feedburner') ? new Response('<html>consent page</html>') : new Response(rssFeed([]))),
  })
  const cnyes = result.manifest.coverage.find((c) => c.source_url.includes('feedburner'))
  assert.equal(cnyes.status, 'failed')
  assert.match(result.manifest.gaps[0].reason, /NON_RSS_RESPONSE/)
})

test('重試上限2次；超過大小上限視為失敗但不無限重試', async (t) => {
  let cnyesCalls = 0
  const result = await collectResearchNews({
    podcastRoot: mkroot(t),
    episodeArg: 'ep53',
    asOfDate: '2026-09-04',
    fetchedAt: '2026-09-04T06:00:00.000Z',
    fetchImpl: async (url) => {
      if (url.includes('feedburner')) {
        cnyesCalls++
        throw new Error('temporary unavailable')
      }
      return new Response(rssFeed([]))
    },
  })
  assert.equal(cnyesCalls, 2)
  assert.equal(result.manifest.coverage.find((c) => c.source_url.includes('feedburner')).attempts, 2)

  let udnCalls = 0
  const oversize = Buffer.alloc(3 * 1024 * 1024, 97)
  const result2 = await collectResearchNews({
    podcastRoot: mkroot(t),
    episodeArg: 'ep53',
    asOfDate: '2026-09-04',
    fetchedAt: '2026-09-04T06:00:00.000Z',
    fetchImpl: async (url) => {
      if (url.includes('udn')) {
        udnCalls++
        return new Response(oversize)
      }
      return new Response(rssFeed([]))
    },
  })
  assert.equal(udnCalls, 2)
  assert.match(result2.manifest.gaps.find((g) => g.source_url.includes('udn')).reason, /RESPONSE_TOO_LARGE/)
})

test('raw 檔案 sha256／bytes 與 receipt 完全相符', async (t) => {
  const root = mkroot(t)
  const xml = rssFeed([{ title: 'x', link: 'https://news.cnyes.com/news/id/6', pubDate: 'Fri, 04 Sep 2026 05:00:00 +0800' }])
  const result = await collectResearchNews({
    podcastRoot: root,
    episodeArg: 'ep53',
    asOfDate: '2026-09-04',
    fetchedAt: '2026-09-04T06:00:00.000Z',
    fetchImpl: feedFetch({ 'feeds.feedburner.com': xml }),
  })
  const receipt = result.manifest.source_receipts.find((r) => r.source_url.includes('feedburner'))
  assert.match(receipt.path, /^data\/raw\/[a-f0-9]{64}\.txt$/)
  const bytes = fs.readFileSync(path.join(root, receipt.path))
  assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), receipt.sha256)
  assert.equal(bytes.length, receipt.bytes)
  assert.equal(bytes.toString('utf8'), xml)
})

test('60 分鐘內同指紋重跑吃快取（保留原 retrieved_at）；raw 檔遭竄改強制重抓', async (t) => {
  const root = mkroot(t)
  const xml = rssFeed([{ title: 'x', link: 'https://news.cnyes.com/news/id/7', pubDate: 'Fri, 04 Sep 2026 05:00:00 +0800' }])
  const base = { podcastRoot: root, episodeArg: 'ep53', asOfDate: '2026-09-04', fetchImpl: feedFetch({ 'feeds.feedburner.com': xml }) }
  const first = await collectResearchNews({ ...base, fetchedAt: '2026-09-04T06:00:00.000Z' })
  assert.equal(first.cacheHit, false)

  const second = await collectResearchNews({
    ...base,
    fetchedAt: '2026-09-04T06:30:00.000Z',
    fetchImpl: async () => {
      throw new Error('不該重抓')
    },
  })
  assert.equal(second.cacheHit, true)
  assert.equal(second.manifest.retrieved_at, first.manifest.retrieved_at)

  fs.writeFileSync(path.join(root, first.manifest.source_receipts[0].path), 'tampered-bytes')
  const third = await collectResearchNews({ ...base, fetchedAt: '2026-09-04T06:31:00.000Z' })
  assert.equal(third.cacheHit, false)
  assert.notEqual(third.manifest.retrieved_at, first.manifest.retrieved_at)
})

test('超過 60 分鐘 TTL，即使指紋不變也強制重抓', async (t) => {
  const root = mkroot(t)
  const xml = rssFeed([{ title: 'x', link: 'https://news.cnyes.com/news/id/8', pubDate: 'Fri, 04 Sep 2026 05:00:00 +0800' }])
  const base = { podcastRoot: root, episodeArg: 'ep53', asOfDate: '2026-09-04', fetchImpl: feedFetch({ 'feeds.feedburner.com': xml }) }
  const first = await collectResearchNews({ ...base, fetchedAt: '2026-09-04T06:00:00.000Z' })
  const later = await collectResearchNews({ ...base, fetchedAt: '2026-09-04T07:01:00.000Z' })
  assert.equal(later.cacheHit, false)
  assert.notEqual(later.manifest.retrieved_at, first.manifest.retrieved_at)
})

test('raw 輸出路徑撞到既有 symlink 直接拒絕，不覆寫', async (t) => {
  const root = mkroot(t)
  fs.mkdirSync(path.join(root, 'data'))
  fs.symlinkSync(os.tmpdir(), path.join(root, 'data/raw'))
  const xml = rssFeed([{ title: 'x', link: 'https://news.cnyes.com/news/id/9', pubDate: 'Fri, 04 Sep 2026 05:00:00 +0800' }])
  await assert.rejects(
    collectResearchNews({
      podcastRoot: root,
      episodeArg: 'ep53',
      asOfDate: '2026-09-04',
      fetchedAt: '2026-09-04T06:00:00.000Z',
      fetchImpl: feedFetch({ 'feeds.feedburner.com': xml }),
    }),
    /UNSAFE_OUTPUT_PARENT/
  )
})

test('輸入格式錯誤直接拒絕，不猜測補正', async (t) => {
  const root = mkroot(t)
  await assert.rejects(
    collectResearchNews({ podcastRoot: root, episodeArg: '53', asOfDate: '2026-09-04', fetchedAt: '2026-09-04T06:00:00.000Z', fetchImpl: async () => new Response(rssFeed([])) }),
    /INVALID_EPISODE_DATE/
  )
  await assert.rejects(
    collectResearchNews({ podcastRoot: root, episodeArg: 'ep53', asOfDate: '2026/09/04', fetchedAt: '2026-09-04T06:00:00.000Z', fetchImpl: async () => new Response(rssFeed([])) }),
    /INVALID_EPISODE_DATE/
  )
  await assert.rejects(
    collectResearchNews({ podcastRoot: root, episodeArg: 'ep53', asOfDate: '2026-09-04', fetchedAt: 'not-a-timestamp', fetchImpl: async () => new Response(rssFeed([])) }),
    /INVALID_FETCHED_AT/
  )
})

test('asOfDate 格式對但日曆上不存在（2026-02-30）直接拒絕', async (t) => {
  const root = mkroot(t)
  await assert.rejects(
    collectResearchNews({ podcastRoot: root, episodeArg: 'ep53', asOfDate: '2026-02-30', fetchedAt: '2026-09-04T06:00:00.000Z', fetchImpl: async () => new Response(rssFeed([])) }),
    /INVALID_EPISODE_DATE/
  )
})

test('fetchedAt 未傳時用真正 now，不誤判成格式錯誤', async (t) => {
  const root = mkroot(t)
  const before = Date.now()
  const result = await collectResearchNews({
    podcastRoot: root,
    episodeArg: 'ep53',
    asOfDate: '2026-09-04',
    fetchImpl: async () => new Response(rssFeed([])),
  })
  const after = Date.now()
  const retrievedMs = Date.parse(result.manifest.retrieved_at)
  assert.ok(retrievedMs >= before && retrievedMs <= after, 'retrieved_at 應落在呼叫前後區間，不是丟錯或用假時間')
})

test('截斷的 RSS（缺結尾標籤）視為失敗，不當完整同缺筆', async (t) => {
  const root = mkroot(t)
  const truncated =
    '<?xml version="1.0"?><rss version="2.0"><channel><title>fixture</title>' +
    '<item><title>t</title><link>https://news.cnyes.com/news/id/1</link><pubDate>Fri, 04 Sep 2026 05:00:00 +0800</pubDate>'
  const result = await collectResearchNews({
    podcastRoot: root,
    episodeArg: 'ep53',
    asOfDate: '2026-09-04',
    fetchedAt: '2026-09-04T06:00:00.000Z',
    fetchImpl: async (url) => (url.includes('feedburner') ? new Response(truncated) : new Response(rssFeed([]))),
  })
  const cnyes = result.manifest.coverage.find((c) => c.source_url.includes('feedburner'))
  assert.equal(cnyes.status, 'failed')
  assert.match(result.manifest.gaps.find((g) => g.source_url.includes('feedburner')).reason, /NON_RSS_RESPONSE/)
  assert.equal(result.manifest.complete, false)
})

test('全部日期壞掉時仍是 complete:true，但標記 data quality gap，不冒充有新聞', async (t) => {
  const root = mkroot(t)
  const xml = rssFeed([
    { title: '壞日期A', link: 'https://news.cnyes.com/news/id/101', pubDate: 'not-a-date' },
    { title: '壞日期B', link: 'https://news.cnyes.com/news/id/102', pubDate: 'also-bad' },
  ])
  const result = await collectResearchNews({
    podcastRoot: root,
    episodeArg: 'ep53',
    asOfDate: '2026-09-04',
    fetchedAt: '2026-09-04T06:00:00.000Z',
    fetchImpl: feedFetch({ 'feeds.feedburner.com': xml }),
  })
  assert.equal(result.manifest.complete, true)
  assert.equal(result.manifest.articles.length, 0)
  assert.equal(result.manifest.usable_article_count, 0)
  assert.equal(result.manifest.has_data_quality_gap, true)
  const cnyes = result.manifest.coverage.find((c) => c.source_url.includes('feedburner'))
  assert.equal(cnyes.all_quarantined, true)
})

test('合法零筆（來源正常回應但沒有任何項目）不誤標 data quality gap', async (t) => {
  const root = mkroot(t)
  const result = await collectResearchNews({
    podcastRoot: root,
    episodeArg: 'ep53',
    asOfDate: '2026-09-04',
    fetchedAt: '2026-09-04T06:00:00.000Z',
    fetchImpl: async () => new Response(rssFeed([])),
  })
  assert.equal(result.manifest.complete, true)
  assert.equal(result.manifest.usable_article_count, 0)
  assert.equal(result.manifest.has_data_quality_gap, false)
})

test('文章列印 publication_date_label（YYYY-MM-DD(星期)）', async (t) => {
  const root = mkroot(t)
  const xml = rssFeed([{ title: 'x', link: 'https://news.cnyes.com/news/id/15', pubDate: 'Fri, 04 Sep 2026 05:00:00 +0800' }])
  const result = await collectResearchNews({
    podcastRoot: root,
    episodeArg: 'ep53',
    asOfDate: '2026-09-04',
    fetchedAt: '2026-09-04T06:00:00.000Z',
    fetchImpl: feedFetch({ 'feeds.feedburner.com': xml }),
  })
  assert.match(result.manifest.articles[0].publication_date_label, /^2026-09-04\(/)
})

test('javascript: 連結與帶帳密的連結被排除，不標成 original_article', async (t) => {
  const root = mkroot(t)
  const xml = rssFeed([
    { title: '惡意連結', link: 'javascript:alert(1)', pubDate: 'Fri, 04 Sep 2026 05:00:00 +0800' },
    { title: '帳密連結', link: 'https://user:pass@news.cnyes.com/news/id/16', pubDate: 'Fri, 04 Sep 2026 05:00:00 +0800' },
    { title: '正常新聞', link: 'https://news.cnyes.com/news/id/17', pubDate: 'Fri, 04 Sep 2026 05:00:00 +0800' },
  ])
  const result = await collectResearchNews({
    podcastRoot: root,
    episodeArg: 'ep53',
    asOfDate: '2026-09-04',
    fetchedAt: '2026-09-04T06:00:00.000Z',
    fetchImpl: feedFetch({ 'feeds.feedburner.com': xml }),
  })
  assert.deepEqual(result.manifest.articles.map((a) => a.link), ['https://news.cnyes.com/news/id/17'])
  const cnyes = result.manifest.coverage.find((c) => c.source_url.includes('feedburner'))
  assert.equal(cnyes.excluded_unsafe_link_count, 2)
})

test('fingerprint 納入 publisher/kind：只改標籤也要讓快取失效', async (t) => {
  const root = mkroot(t)
  const xml = rssFeed([{ title: 'x', link: 'https://news.cnyes.com/news/id/18', pubDate: 'Fri, 04 Sep 2026 05:00:00 +0800' }])
  const sourcesA = [{ url: 'https://feeds.feedburner.com/rsscna/finance', publisher: '中央社', kind: 'original_article' }]
  const sourcesB = [{ url: 'https://feeds.feedburner.com/rsscna/finance', publisher: '中央社改名', kind: 'original_article' }]
  const first = await collectResearchNews({
    podcastRoot: root,
    episodeArg: 'ep53',
    asOfDate: '2026-09-04',
    fetchedAt: '2026-09-04T06:00:00.000Z',
    sources: sourcesA,
    fetchImpl: feedFetch({ 'feeds.feedburner.com': xml }),
  })
  assert.equal(first.cacheHit, false)
  const second = await collectResearchNews({
    podcastRoot: root,
    episodeArg: 'ep53',
    asOfDate: '2026-09-04',
    fetchedAt: '2026-09-04T06:30:00.000Z',
    sources: sourcesB,
    fetchImpl: feedFetch({ 'feeds.feedburner.com': xml }),
  })
  assert.equal(second.cacheHit, false)
})

test('一源失敗的 partial manifest 在 60 分鐘內不吃快取，來源恢復要能重抓到', async (t) => {
  const root = mkroot(t)
  const xmlUdn = rssFeed([{ title: 'x', link: 'https://money.udn.com/news/id/19', pubDate: 'Fri, 04 Sep 2026 05:00:00 +0800' }])
  const first = await collectResearchNews({
    podcastRoot: root,
    episodeArg: 'ep53',
    asOfDate: '2026-09-04',
    fetchedAt: '2026-09-04T06:00:00.000Z',
    fetchImpl: async (url) => (url.includes('feedburner') ? Promise.reject(new Error('network down')) : new Response(xmlUdn)),
  })
  assert.equal(first.manifest.complete, false)
  assert.equal(first.cacheHit, false)

  const xmlCnyesRecovered = rssFeed([{ title: '恢復了', link: 'https://news.cnyes.com/news/id/20', pubDate: 'Fri, 04 Sep 2026 05:30:00 +0800' }])
  const second = await collectResearchNews({
    podcastRoot: root,
    episodeArg: 'ep53',
    asOfDate: '2026-09-04',
    fetchedAt: '2026-09-04T06:10:00.000Z',
    fetchImpl: feedFetch({ 'feeds.feedburner.com': xmlCnyesRecovered, 'money.udn.com': xmlUdn }),
  })
  assert.equal(second.cacheHit, false, 'partial manifest 不該被當完整快取吃掉')
  assert.equal(second.manifest.complete, true)
  assert.ok(second.manifest.articles.some((a) => a.link.includes('id/20')), '來源恢復後這次呼叫應該真的重抓到新文章')
})

test('既有 manifest 的 retrieved_at 壞掉時不炸 RangeError，直接視為需要重抓', async (t) => {
  const root = mkroot(t)
  const dir = path.join(root, 'ep53/editorial-intake-sources/research')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'research-news.json'), JSON.stringify({ retrieved_at: 'not-a-date', complete: true, request_fingerprint: 'whatever', source_receipts: [] }))
  const xml = rssFeed([{ title: 'x', link: 'https://news.cnyes.com/news/id/21', pubDate: 'Fri, 04 Sep 2026 05:00:00 +0800' }])
  const result = await collectResearchNews({
    podcastRoot: root,
    episodeArg: 'ep53',
    asOfDate: '2026-09-04',
    fetchedAt: '2026-09-04T06:00:00.000Z',
    fetchImpl: feedFetch({ 'feeds.feedburner.com': xml }),
  })
  assert.equal(result.cacheHit, false)
})

test('brief 已綁定 research-news 後，晚到的 collector 不得覆寫 manifest', async (t) => {
  const root = mkroot(t)
  const firstXml = rssFeed([{ title: '第一版', link: 'https://news.cnyes.com/news/id/25', pubDate: 'Fri, 04 Sep 2026 05:00:00 +0800' }])
  const first = await collectResearchNews({
    podcastRoot: root,
    episodeArg: 'ep53',
    asOfDate: '2026-09-04',
    fetchedAt: '2026-09-04T06:00:00.000Z',
    fetchImpl: feedFetch({ 'feeds.feedburner.com': firstXml }),
  })
  const manifestRelative = 'ep53/editorial-intake-sources/research/research-news.json'
  const manifestBytes = fs.readFileSync(path.join(root, manifestRelative))
  const manifestSha = crypto.createHash('sha256').update(manifestBytes).digest('hex')
  fs.mkdirSync(path.join(root, 'ep53/cowork'), { recursive: true })
  fs.writeFileSync(path.join(root, 'ep53/cowork/brief.research.json'), JSON.stringify({
    required_inputs: [{ path: manifestRelative, sha256: manifestSha, bytes: manifestBytes.length }],
  }))
  const lateXml = rssFeed([{ title: '晚到舊版', link: 'https://news.cnyes.com/news/id/26', pubDate: 'Fri, 04 Sep 2026 05:30:00 +0800' }])
  await assert.rejects(
    collectResearchNews({
      podcastRoot: root,
      episodeArg: 'ep53',
      asOfDate: '2026-09-04',
      fetchedAt: '2026-09-04T07:01:00.000Z',
      fetchImpl: feedFetch({ 'feeds.feedburner.com': lateXml }),
    }),
    /RESEARCH_NEWS_CONSUMED brief 已綁定/
  )
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(root, manifestRelative))).digest('hex'), manifestSha)
  assert.deepEqual(first.manifest.articles.map((a) => a.title), ['第一版'])
})

test('podcastRoot 本身是 symlink 時拒絕寫入', async (t) => {
  const real = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-news-real-'))
  t.after(() => fs.rmSync(real, { recursive: true, force: true }))
  const linkPath = path.join(os.tmpdir(), `cowork-news-root-link-${crypto.randomBytes(4).toString('hex')}`)
  fs.symlinkSync(real, linkPath)
  t.after(() => fs.rmSync(linkPath, { force: true }))
  const xml = rssFeed([{ title: 'x', link: 'https://news.cnyes.com/news/id/22', pubDate: 'Fri, 04 Sep 2026 05:00:00 +0800' }])
  await assert.rejects(
    collectResearchNews({
      podcastRoot: linkPath,
      episodeArg: 'ep53',
      asOfDate: '2026-09-04',
      fetchedAt: '2026-09-04T06:00:00.000Z',
      fetchImpl: feedFetch({ 'feeds.feedburner.com': xml }),
    }),
    /UNSAFE_OUTPUT_ROOT/
  )
})

test('manifest 路徑的 parent 被換成 symlink 時拒絕讀取，不當作不存在也不炸掉', async (t) => {
  const root = mkroot(t)
  fs.mkdirSync(path.join(root, 'ep53/editorial-intake-sources'), { recursive: true })
  const decoyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-news-manifest-decoy-'))
  t.after(() => fs.rmSync(decoyDir, { recursive: true, force: true }))
  fs.symlinkSync(decoyDir, path.join(root, 'ep53/editorial-intake-sources/research'))
  const xml = rssFeed([{ title: 'x', link: 'https://news.cnyes.com/news/id/23', pubDate: 'Fri, 04 Sep 2026 05:00:00 +0800' }])
  await assert.rejects(
    collectResearchNews({
      podcastRoot: root,
      episodeArg: 'ep53',
      asOfDate: '2026-09-04',
      fetchedAt: '2026-09-04T06:00:00.000Z',
      fetchImpl: feedFetch({ 'feeds.feedburner.com': xml }),
    }),
    /UNSAFE_NEWS_MANIFEST/
  )
})

test('第一次抓取後把 data/raw 換成 symlink（內容 byte-identical 的誘餌），快取不能只驗 leaf 就被騙過', async (t) => {
  const root = mkroot(t)
  const xml = rssFeed([{ title: 'x', link: 'https://news.cnyes.com/news/id/24', pubDate: 'Fri, 04 Sep 2026 05:00:00 +0800' }])
  const base = { podcastRoot: root, episodeArg: 'ep53', asOfDate: '2026-09-04', fetchImpl: feedFetch({ 'feeds.feedburner.com': xml }) }
  const first = await collectResearchNews({ ...base, fetchedAt: '2026-09-04T06:00:00.000Z' })
  assert.equal(first.cacheHit, false)

  const rawDir = path.join(root, 'data/raw')
  const decoyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-news-decoy-'))
  t.after(() => fs.rmSync(decoyDir, { recursive: true, force: true }))
  const receipt = first.manifest.source_receipts[0]
  // Decoy holds a byte-identical copy — old leaf-only check would have said "intact".
  fs.copyFileSync(path.join(root, receipt.path), path.join(decoyDir, path.basename(receipt.path)))
  fs.rmSync(rawDir, { recursive: true, force: true })
  fs.symlinkSync(decoyDir, rawDir)

  await assert.rejects(collectResearchNews({ ...base, fetchedAt: '2026-09-04T06:30:00.000Z' }), /UNSAFE_OUTPUT_PARENT/)
})
