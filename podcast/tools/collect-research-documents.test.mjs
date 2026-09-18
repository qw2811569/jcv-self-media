import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import { collectResearchDocuments, extractPdf, fetchPdf, PDF_EXTRACTOR } from './collect-research-documents.mjs'

test('HTML/HTTP failure 不可冒充 PDF', async () => {
  await assert.rejects(fetchPdf('https://example.org/report.pdf', async () => new Response('error', { status: 503 })), /PDF_HTTP_503/)
  await assert.rejects(fetchPdf('https://example.org/report.pdf', async () => new Response('<html>login</html>')), /PDF_MAGIC_INVALID/)
})

test('過大檔案、非HTTPS來源停止', async () => {
  await assert.rejects(fetchPdf('https://example.org/report.pdf', async () => new Response(Buffer.alloc(33 * 1024 * 1024))), /PDF_TOO_LARGE/)
  await assert.rejects(fetchPdf('http://example.org/report.pdf'), /PUBLIC_HTTPS/)
})

test('MOPS 下載只用已驗官方表單，不把輸入檔名當任意路徑', async () => {
  let request
  await fetchPdf('https://mopsov.twse.com.tw/server-java/FileDownLoad', async (_url, options) => {
    request = options
    return new Response('%PDF-fixture')
  }, '302620260904M001.pdf')
  assert.equal(request.method, 'POST')
  assert.equal(new URLSearchParams(request.body).get('filePath'), '/home/html/nas/STR/')
  await assert.rejects(fetchPdf('https://example.org/file', undefined, '../../file'), /INVALID_MOPS_DOCUMENT/)
})

test('PDF 擷取失敗不可回傳空內容當成功', () => {
  assert.throws(() => extractPdf(Buffer.from('%PDF-'), () => ({ status: 1, stderr: 'PDF_LOCKED' })), /PDF_LOCKED/)
  assert.throws(() => extractPdf(Buffer.from('%PDF-'), () => ({ status: 0, stdout: '{"page_count":2,"pages":[]}' })), /INCOMPLETE/)
})

test('同PDF原件去重，逐頁native/OCR與原件一起可讀', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-documents-test-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const options = {
    podcastRoot: root, episodeArg: 'ep52', asOfDate: '2026-09-04',
    sources: [{ stock_id: '3026', title: 'fixture only', url: 'https://example.org/report.pdf' }],
    fetchImpl: async () => new Response('%PDF-fixture'),
    extract: () => ({ page_count: 1, pages: [{ page: 1, native_text: '標題', ocr_lines: [{ text: '1,234', confidence: 0.7 }] }] }),
  }
  const first = await collectResearchDocuments(options)
  const second = await collectResearchDocuments({ ...options, fetchImpl: () => { throw new Error('cache 不應重抓') } })
  assert.equal(second.cacheHit, true)
  assert.equal(fs.readdirSync(path.join(root, 'data/raw')).length, 2)
  assert.equal(first.manifest.documents[0].pdf_path, second.manifest.documents[0].pdf_path)
  assert.equal(first.manifest.documents[0].publication_time_verified, false)
  for (const receipt of first.manifest.source_receipts) assert.equal(fs.statSync(path.join(root, receipt.path)).size, receipt.bytes)
  const derived = JSON.parse(fs.readFileSync(path.join(root, first.manifest.documents[0].extracted_path)))
  assert.equal(derived.pages[0].ocr_lines[0].confidence, 0.7)
  assert.match(first.manifest.documents[0].warning, /OCR.*未核驗/u)
})

test('單份下載失敗保留成功資料，重跑只補失敗文件', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-documents-partial-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const options = {
    podcastRoot: root, episodeArg: 'ep52', asOfDate: '2026-09-04',
    sources: ['3026', '6223'].map((stock_id) => ({ stock_id, title: 'fixture', url: `https://example.org/${stock_id}.pdf` })),
    extract: () => ({ page_count: 1, pages: [{ page: 1, native_text: 'fixture', ocr_lines: [] }] }),
  }
  const first = await collectResearchDocuments({ ...options, fetchImpl: async (url) => {
    if (url.includes('6223')) throw Error('temporary unavailable')
    return new Response('%PDF-good')
  } })
  assert.equal(first.manifest.complete, false)
  assert.equal(first.manifest.documents.length, 1)
  assert.equal(first.manifest.gaps[0].stock_id, '6223')
  const called = []
  const second = await collectResearchDocuments({ ...options, fetchImpl: async (url) => {
    called.push(url)
    return new Response('%PDF-recovered')
  } })
  assert.deepEqual(called, ['https://example.org/6223.pdf'])
  assert.equal(second.manifest.documents.length, 2)
  assert.equal(second.manifest.complete, true)
})

test('PPT/PPTX 明列原件補讀缺口；只下載與擷取 PDF，不造 receipt', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-document-formats-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const filenames = ['302620260904M001.pdf', '301420260901M001.ppt', '528420260903M001.pptx']
  const sources = filenames.map((mops_filename) => ({ stock_id: mops_filename.slice(0, 4), title: 'fixture',
    url: 'https://mopsov.twse.com.tw/server-java/FileDownLoad', mops_filename }))
  const fetched = []
  let extracted = 0
  const { manifest } = await collectResearchDocuments({
    podcastRoot: root, episodeArg: 'ep52', asOfDate: '2026-09-04', sources,
    fetchImpl: async (_url, options) => { fetched.push(new URLSearchParams(options.body).get('fileName')); return new Response('%PDF-fixture') },
    extract: () => { extracted++; return { page_count: 1, pages: [{ page: 1, native_text: 'fixture', ocr_lines: [] }] } },
  })
  assert.deepEqual(fetched, [filenames[0]])
  assert.equal(extracted, 1)
  assert.equal(manifest.complete, false)
  assert.equal(manifest.documents.length, 1)
  assert.equal(manifest.source_receipts.length, 2)
  assert.equal(fs.readdirSync(path.join(root, 'data/raw')).length, 2)
  assert.deepEqual(manifest.gaps.map(({ stock_id, source_url, mops_filename }) => ({ stock_id, source_url, mops_filename })),
    sources.slice(1).map(({ stock_id, url: source_url, mops_filename }) => ({ stock_id, source_url, mops_filename })))
  assert.ok(manifest.gaps.every((gap) => /^UNSUPPORTED_DOCUMENT_FORMAT /u.test(gap.reason)))
  assert.match(manifest.documents[0].warning, /圖片內容未必擷取.*圖表回 PDF 確認/u)
})

function runExtractorDecision(nativeText) {
  let thumbnails = 0
  let ocrCalls = 0
  const candidate = { string: 'fixture OCR', confidence: 0.7 }
  const observation = { topCandidates: () => ({ objectAtIndex: () => candidate }),
    boundingBox: { origin: { x: 0, y: 0 }, size: { width: 1, height: 1 } } }
  const req = { results: { count: 1, objectAtIndex: () => observation } }
  const page = { string: nativeText, thumbnailOfSizeForBox: () => { thumbnails++; return { TIFFRepresentation: 'fixture image' } } }
  const objc = (value) => value
  Object.assign(objc, {
    NSFileHandle: { fileHandleWithStandardInput: { readDataToEndOfFile: 'fixture PDF' } },
    PDFDocument: { alloc: { initWithData: () => ({ pageCount: 1, isLocked: false, pageAtIndex: () => page }) } },
    NSMakeSize: () => ({}), kPDFDisplayBoxMediaBox: 0,
    VNRecognizeTextRequest: { alloc: { init: req } }, VNRequestTextRecognitionLevelAccurate: 1,
    VNImageRequestHandler: { alloc: { initWithDataOptions: () => ({ performRequestsError: () => { ocrCalls++; return true } }) } },
  })
  const result = JSON.parse(vm.runInNewContext(PDF_EXTRACTOR, { $: objc, ObjC: { import: () => {}, unwrap: (value) => value } }))
  return { result, thumbnails, ocrCalls }
}

test('PDF extractor 原程式：80 個非空白 native 字元即跳過 thumbnail/Vision，仍標未核驗', () => {
  const { result, thumbnails, ocrCalls } = runExtractorDecision('字'.repeat(80))
  assert.equal(thumbnails, 0)
  assert.equal(ocrCalls, 0)
  assert.deepEqual(result.pages[0].ocr_lines, [])
  assert.equal(result.pages[0].ocr_status, 'NOT_RUN_NATIVE_TEXT_AVAILABLE')
  assert.equal(result.pages[0].extraction_status, 'UNVERIFIED_DERIVATIVE')
  assert.equal(result.pages[0].numerical_verification, 'READ_ORIGINAL_PDF')
})

test('PDF extractor 原程式：少字或圖片頁仍 OCR，空白不充當 native 內容', () => {
  for (const nativeText of ['', '字'.repeat(79) + ' \n\t'.repeat(100)]) {
    const { result, thumbnails, ocrCalls } = runExtractorDecision(nativeText)
    assert.equal(thumbnails, 1)
    assert.equal(ocrCalls, 1)
    assert.equal(result.pages[0].ocr_status, 'PERFORMED')
    assert.equal(result.pages[0].ocr_lines[0].text, 'fixture OCR')
    assert.equal(result.pages[0].extraction_status, 'UNVERIFIED_DERIVATIVE')
    assert.equal(result.pages[0].numerical_verification, 'READ_ORIGINAL_PDF')
  }
})

test('正式預設只下載原 PDF 交本機 Claude Code 主筆，零擷取／OCR／derivative，只有 PDF receipt', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-original-pdf-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const options = {
    podcastRoot: root, episodeArg: 'ep54', asOfDate: '2026-09-11',
    sources: [{ stock_id: '3026', title: 'fixture', url: 'https://example.org/3026.pdf' }],
    // 非可解析的 PDF fixture：若誤走真正 extractor 將失敗，原檔下載模式仍應完成。
    fetchImpl: async () => new Response('%PDF-fixture-original-only'),
  }
  const first = await collectResearchDocuments(options)
  assert.equal(first.manifest.complete, true)
  assert.deepEqual(first.manifest.gaps, [])
  assert.equal(first.manifest.documents.length, 1)
  assert.equal(first.manifest.source_receipts.length, 1)
  assert.equal(first.manifest.documents[0].extracted_path, null)
  assert.equal(first.manifest.documents[0].page_count, null)
  assert.equal(first.manifest.documents[0].extraction_status, 'NOT_RUN_COWORK_READS_ORIGINAL')
  assert.match(first.manifest.documents[0].warning, /原始 PDF 交本機 Claude Code 主筆解讀.*未擷取文字或執行 OCR/u)
  assert.ok(fs.readdirSync(path.join(root, 'data/raw')).every((filename) => filename.endsWith('.pdf')))
  const second = await collectResearchDocuments({ ...options, fetchImpl: () => { throw Error('cache 不得重抓') } })
  assert.equal(second.cacheHit, true)
  assert.deepEqual(second.manifest, first.manifest)
})

test('原 PDF 模式可沿用先前擷取版本的原件，移除衍生入口、不重新下載或解析', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-original-migration-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const options = {
    podcastRoot: root, episodeArg: 'ep54', asOfDate: '2026-09-11',
    sources: [{ stock_id: '3026', title: 'fixture', url: 'https://example.org/3026.pdf' }],
    fetchImpl: async () => new Response('%PDF-fixture'),
  }
  const old = await collectResearchDocuments({ ...options,
    extract: () => ({ page_count: 1, pages: [{ page: 1, native_text: 'fixture', ocr_lines: [] }] }),
  })
  const oldDerived = fs.readFileSync(path.join(root, old.manifest.documents[0].extracted_path))
  const current = await collectResearchDocuments({ ...options, fetchImpl: () => { throw Error('已有原件不得重抓') } })
  assert.equal(current.manifest.complete, true)
  assert.equal(current.manifest.documents[0].pdf_path, old.manifest.documents[0].pdf_path)
  assert.equal(current.manifest.documents[0].extracted_path, null)
  assert.equal(current.manifest.documents[0].page_count, null)
  assert.equal(current.manifest.documents[0].extraction_status, 'NOT_RUN_COWORK_READS_ORIGINAL')
  assert.equal(current.manifest.source_receipts.length, 1)
  assert.notEqual(current.manifest.request_fingerprint, old.manifest.request_fingerprint)
  assert.ok(fs.readFileSync(path.join(root, old.manifest.documents[0].extracted_path)).equals(oldDerived))
})

test('原 PDF 模式 partial cache 只驗 PDF，補失敗來源時不要求 extracted_path', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-original-partial-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const options = {
    podcastRoot: root, episodeArg: 'ep54', asOfDate: '2026-09-11',
    sources: ['3026', '6223'].map((stock_id) => ({ stock_id, title: 'fixture', url: `https://example.org/${stock_id}.pdf` })),
  }
  const first = await collectResearchDocuments({ ...options, fetchImpl: async (url) => {
    if (url.includes('6223')) throw Error('temporary unavailable')
    return new Response('%PDF-first')
  } })
  assert.equal(first.manifest.complete, false)
  const called = []
  const second = await collectResearchDocuments({ ...options, fetchImpl: async (url) => {
    called.push(url)
    return new Response('%PDF-second')
  } })
  assert.deepEqual(called, ['https://example.org/6223.pdf'])
  assert.equal(second.manifest.complete, true)
  assert.equal(second.manifest.source_receipts.length, 2)
  assert.ok(second.manifest.documents.every((doc) => doc.extracted_path === null && doc.page_count === null))
})
