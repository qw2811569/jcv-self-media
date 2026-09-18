#!/usr/bin/env node

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

// 只有呼叫者明示注入 extractPdf 才擷取；正式 producer 只保存原 PDF，交本機 Claude Code 主筆閱讀。
export const PDF_EXTRACTOR = `
ObjC.import('Foundation'); ObjC.import('PDFKit'); ObjC.import('Vision');
var input = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;
var doc = $.PDFDocument.alloc.initWithData(input);
var count = Number(doc.pageCount);
if (!isFinite(count) || count < 1 || count > 100) throw Error('PDF_PAGE_COUNT_INVALID');
if (doc.isLocked) throw Error('PDF_LOCKED');
var pages = [];
for (var i = 0; i < count; i++) {
  var page = doc.pageAtIndex(i);
  var value = ObjC.unwrap(page.string);
  var nativeText = typeof value === 'string' ? value : '';
  var lines = [];
  var ocrStatus = 'NOT_RUN_NATIVE_TEXT_AVAILABLE';
  if (nativeText.replace(/\\s/g, '').length < 80) {
  ocrStatus = 'PERFORMED';
  var img = page.thumbnailOfSizeForBox($.NSMakeSize(1800, 1800), $.kPDFDisplayBoxMediaBox);
  var req = $.VNRecognizeTextRequest.alloc.init;
  req.recognitionLevel = $.VNRequestTextRecognitionLevelAccurate;
  req.recognitionLanguages = $(['zh-Hant', 'en-US']);
  var handler = $.VNImageRequestHandler.alloc.initWithDataOptions(img.TIFFRepresentation, $({}));
  if (!handler.performRequestsError($([req]), null)) throw Error('OCR_FAILED');
  for (var j = 0; j < Number(req.results.count); j++) {
    var observation = req.results.objectAtIndex(j);
    var candidate = observation.topCandidates(1).objectAtIndex(0);
    var box = observation.boundingBox;
    lines.push({ text: ObjC.unwrap(candidate.string), confidence: Number(candidate.confidence),
      box: { x: box.origin.x, y: box.origin.y, width: box.size.width, height: box.size.height } });
  }
  }
  pages.push({ page: i + 1, native_text: nativeText, ocr_lines: lines,
    ocr_status: ocrStatus,
    extraction_status: 'UNVERIFIED_DERIVATIVE', numerical_verification: 'READ_ORIGINAL_PDF' });
}
JSON.stringify({ page_count: count, pages: pages });
`

export function extractPdf(bytes, runner = spawnSync) {
  const result = runner('/usr/bin/osascript', ['-l', 'JavaScript', '-e', PDF_EXTRACTOR], {
    input: bytes, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024, timeout: 120000,
  })
  if (result.error || result.status !== 0) throw new Error(`PDF_EXTRACT_FAILED ${result.error?.message ?? result.stderr}`)
  const extracted = JSON.parse(result.stdout)
  if (!Number.isInteger(extracted.page_count) || extracted.page_count < 1 ||
      extracted.pages?.length !== extracted.page_count) throw new Error('PDF_EXTRACTION_INCOMPLETE')
  return extracted
}

function safeOutput(root, relative, bytes) {
  const parts = relative.split('/')
  if (path.isAbsolute(relative) || parts.some((p) => !p || p === '.' || p === '..') || relative.includes('\\')) {
    throw new Error('INVALID_OUTPUT_PATH')
  }
  let current = path.resolve(root)
  for (const part of parts.slice(0, -1)) {
    current = path.join(current, part)
    if (!fs.existsSync(current)) fs.mkdirSync(current)
    if (!fs.lstatSync(current).isDirectory() || fs.lstatSync(current).isSymbolicLink()) throw new Error('UNSAFE_OUTPUT_PARENT')
  }
  const file = path.join(root, relative)
  if (fs.existsSync(file)) {
    if (!fs.lstatSync(file).isFile() || fs.lstatSync(file).isSymbolicLink()) throw new Error('UNSAFE_OUTPUT_FILE')
    if (fs.readFileSync(file).equals(bytes)) return
  }
  const temp = `${file}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`
  try {
    fs.writeFileSync(temp, bytes, { flag: 'wx', mode: 0o600 })
    fs.renameSync(temp, file)
  } finally {
    if (fs.existsSync(temp)) fs.unlinkSync(temp)
  }
}

export async function fetchPdf(url, fetchImpl = fetch, mopsFilename = null) {
  const target = new URL(url)
  if (target.protocol !== 'https:' || target.username || target.password) throw new Error('PDF_SOURCE_REQUIRES_PUBLIC_HTTPS')
  if (mopsFilename !== null && (!/^\d{12}[ME]\d{3}\.pdf$/u.test(mopsFilename) ||
      target.href !== 'https://mopsov.twse.com.tw/server-java/FileDownLoad')) throw new Error('INVALID_MOPS_DOCUMENT')
  const request = mopsFilename === null ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ step: '9', filePath: '/home/html/nas/STR/', fileName: mopsFilename, functionName: 't100sb02_1' }).toString(),
  }
  const response = await fetchImpl(target.href, { ...request, signal: AbortSignal.timeout(30000) })
  if (!response.ok) throw new Error(`PDF_HTTP_${response.status}`)
  const chunks = []
  let length = 0
  for await (const chunk of response.body) {
    length += chunk.length
    if (length > 32 * 1024 * 1024) throw new Error(`PDF_TOO_LARGE ${mopsFilename ?? url}`)
    chunks.push(Buffer.from(chunk))
  }
  const bytes = Buffer.concat(chunks)
  if (bytes.subarray(0, 5).toString() !== '%PDF-') throw new Error('PDF_MAGIC_INVALID')
  return bytes
}

export async function collectResearchDocuments({ podcastRoot, episodeArg, asOfDate, sources, selectionContext = null, fetchImpl, extract = null }) {
  if (!/^ep[1-9][0-9]*$/u.test(episodeArg) || !/^\d{4}-\d{2}-\d{2}$/u.test(asOfDate)) throw new Error('INVALID_EPISODE_DATE')
  if (!Array.isArray(sources) || !sources.length) throw new Error('NO_DOCUMENT_SOURCES')
  if (extract !== null && typeof extract !== 'function') throw new Error('INVALID_DOCUMENT_EXTRACTOR')
  const shouldExtract = typeof extract === 'function'
  const extractionMode = shouldExtract ? 'EXPLICIT_EXTRACTOR' : 'NOT_RUN_COWORK_READS_ORIGINAL'
  const warning = shouldExtract
    ? '原 PDF 是來源；圖片內容未必擷取，圖表回 PDF 確認，OCR 數字與排序未核驗。下載日不代表當時已公開，禁止拿後補資料改寫原預測。'
    : '原始 PDF 交本機 Claude Code 主筆解讀；程式僅下載並核對來源，未擷取文字或執行 OCR。下載日不代表當時已公開，禁止拿後補資料改寫原預測。'
  const manifestPath = `${episodeArg}/editorial-intake-sources/research/research-documents.json`
  const fingerprint = crypto.createHash('sha256').update(JSON.stringify({ episodeArg, asOfDate, sources, selectionContext, extractionMode })).digest('hex')
  const existing = path.join(podcastRoot, manifestPath)
  let prior = null
  if (fs.existsSync(existing)) {
    if (!fs.lstatSync(existing).isFile() || fs.lstatSync(existing).isSymbolicLink()) throw new Error('UNSAFE_DOCUMENT_MANIFEST')
    prior = JSON.parse(fs.readFileSync(existing))
    const intact = prior.request_fingerprint === fingerprint && !prior.gaps?.length && prior.documents?.length === sources.length && prior.source_receipts?.length > 0 && prior.source_receipts.every((receipt) => {
      if (!/^data\/raw\/[a-f0-9]{64}\.(pdf|json)$/u.test(receipt.path)) return false
      const full = path.join(podcastRoot, receipt.path)
      if (!fs.existsSync(full) || fs.lstatSync(full).isSymbolicLink()) return false
      const bytes = fs.readFileSync(full)
      return bytes.length === receipt.bytes && crypto.createHash('sha256').update(bytes).digest('hex') === receipt.sha256
    })
    if (intact) return { manifest: prior, manifestPath, cacheHit: true }
  }
  const receipts = []
  const documents = []
  const gaps = []
  const retrievedAt = new Date().toISOString()
  const taipeiDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  for (const source of sources) {
    const previous = prior?.documents?.find((doc) => doc.source_url === source.url && doc.mops_filename === (source.mops_filename ?? null))
    const previousPaths = previous && (shouldExtract ? [previous.pdf_path, previous.extracted_path] : [previous.pdf_path])
    const previousRefs = previousPaths?.map((relative) => prior.source_receipts.find((ref) => ref.path === relative))
    if (previousRefs?.every((ref) => ref && /^data\/raw\/[a-f0-9]{64}\.(pdf|json)$/u.test(ref.path) &&
        fs.existsSync(path.join(podcastRoot, ref.path)) && !fs.lstatSync(path.join(podcastRoot, ref.path)).isSymbolicLink() &&
        crypto.createHash('sha256').update(fs.readFileSync(path.join(podcastRoot, ref.path))).digest('hex') === ref.sha256 &&
        fs.statSync(path.join(podcastRoot, ref.path)).size === ref.bytes)) {
      documents.push(shouldExtract ? previous : { ...previous, extracted_path: null, page_count: null,
        extraction_status: extractionMode, warning })
      receipts.push(...previousRefs)
      continue
    }
    try {
    // MOPS 也正式公告 PPT/PPTX。保留原檔名供定點補讀，PDF extractor 尚不支援，不能改名或當成已讀。
    if (/\.(?:ppt|pptx)$/u.test(source.mops_filename ?? '')) {
      throw new Error(`UNSUPPORTED_DOCUMENT_FORMAT ${path.extname(source.mops_filename).slice(1)}；尚未下載或解析原簡報`)
    }
    const bytes = await fetchPdf(source.url, fetchImpl, source.mops_filename ?? null)
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex')
    const relative = `data/raw/${sha256}.pdf`
    safeOutput(podcastRoot, relative, bytes)
    let extraction = null
    let derivedPath = null
    let derivedReceipt = null
    if (shouldExtract) {
      extraction = extract(bytes)
      const derivedBytes = Buffer.from(JSON.stringify({ source_sha256: sha256, ...extraction }, null, 2) + '\n')
      const derivedSha = crypto.createHash('sha256').update(derivedBytes).digest('hex')
      derivedPath = `data/raw/${derivedSha}.json`
      safeOutput(podcastRoot, derivedPath, derivedBytes)
      derivedReceipt = { path: derivedPath, sha256: derivedSha, bytes: derivedBytes.length, derived_from: relative, fetched_at: retrievedAt }
    }
    receipts.push({ path: relative, sha256, bytes: bytes.length, source_url: source.url, fetched_at: retrievedAt })
    if (derivedReceipt) receipts.push(derivedReceipt)
    documents.push({
      stock_id: source.stock_id, title: source.title, source_url: source.url,
      mops_filename: source.mops_filename ?? null,
      source_date_label: source.source_date_label ?? null,
      publication_time_verified: false, pdf_path: relative, extracted_path: derivedPath,
      page_count: extraction?.page_count ?? null,
      extraction_status: shouldExtract ? 'UNVERIFIED_DERIVATIVE' : extractionMode,
      warning,
    })
    } catch (error) {
      gaps.push({ stock_id: source.stock_id, source_url: source.url, mops_filename: source.mops_filename ?? null, reason: error.message })
    }
  }
  const manifest = { version: 'research-documents/v1', episode: episodeArg, as_of_date: asOfDate,
    retrieved_at: retrievedAt, retro_collected: taipeiDate > asOfDate, request_fingerprint: fingerprint,
    selection_context: selectionContext, documents, source_receipts: receipts, gaps,
    complete: gaps.length === 0 && documents.length === sources.length }
  safeOutput(podcastRoot, manifestPath, Buffer.from(JSON.stringify(manifest, null, 2) + '\n'))
  return { manifest, manifestPath }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.error('由 prepare-cowork-materials 呼叫 collectResearchDocuments；不推測公司來源 URL。')
  process.exitCode = 2
}
