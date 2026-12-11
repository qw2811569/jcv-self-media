import CoreGraphics
import CryptoKit
import Foundation
import PDFKit
import Vision

let TOOL_VERSION = "relay-pdftext-swift/1.1.0"
let DEFAULT_DPI = 200
let MIN_DPI = 72
let MAX_DPI = 600
let DEFAULT_MAX_PAGES = 300
let DEFAULT_MAX_PAGE_DIM_PT = 2500.0
let DEFAULT_MAX_RENDER_PIXELS = 25_000_000
let DEFAULT_LANGUAGES = ["zh-Hant", "en-US"]

func emitJSON(_ object: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys]),
          let text = String(data: data, encoding: .utf8) else {
        print("{\"ok\":false,\"code\":\"pdf_json_encode_failed\",\"detail\":\"\"}")
        return
    }
    print(text)
}

func fail(_ code: String, _ detail: String = "") -> Never {
    emitJSON(["ok": false, "code": code, "detail": detail])
    exit(2)
}

func sysctlString(_ name: String) -> String {
    var size: Int = 0
    guard sysctlbyname(name, nil, &size, nil, 0) == 0, size > 0 else {
        return ""
    }
    var buf = [CChar](repeating: 0, count: size)
    guard sysctlbyname(name, &buf, &size, nil, 0) == 0 else {
        return ""
    }
    if let end = buf.firstIndex(of: 0) {
        return String(decoding: buf[..<end].map { UInt8(bitPattern: $0) }, as: UTF8.self)
    }
    return String(decoding: buf.map { UInt8(bitPattern: $0) }, as: UTF8.self)
}

func macOSVersionString() -> String {
    let v = ProcessInfo.processInfo.operatingSystemVersion
    return "\(v.majorVersion).\(v.minorVersion).\(v.patchVersion)"
}

func archString() -> String {
    let m = sysctlString("hw.machine")
    return m.isEmpty ? "unknown" : m
}

func visionRevisionValue() -> Int {
    let req = VNRecognizeTextRequest()
    req.recognitionLevel = .accurate
    return req.revision
}

final class ImageScanState {
    var count = 0
    var inlineImageCount = 0
    var uncertain = false
    var inInlineImage = false
    var depth: Int
    var parentContentStream: CGPDFContentStreamRef?
    var currentResources: CGPDFDictionaryRef?

    init(depth: Int, parentContentStream: CGPDFContentStreamRef? = nil, currentResources: CGPDFDictionaryRef? = nil) {
        self.depth = depth
        self.parentContentStream = parentContentStream
        self.currentResources = currentResources
    }
}

func scanContentStreamForInlineImages(_ cs: CGPDFContentStreamRef, state: ImageScanState) {
    guard let opTable = CGPDFOperatorTableCreate() else {
        state.uncertain = true
        return
    }
    defer { CGPDFOperatorTableRelease(opTable) }

    let box = Unmanaged.passRetained(state)
    let opBox = box.toOpaque()
    defer { box.release() }

    CGPDFOperatorTableSetCallback(opTable, "BI") { _, info in
        guard let info = info else { return }
        let st = Unmanaged<ImageScanState>.fromOpaque(info).takeUnretainedValue()
        st.inInlineImage = true
    }
    CGPDFOperatorTableSetCallback(opTable, "EI") { _, info in
        guard let info = info else { return }
        let st = Unmanaged<ImageScanState>.fromOpaque(info).takeUnretainedValue()
        st.inlineImageCount += 1
        st.inInlineImage = false
    }

    let scanner = CGPDFScannerCreate(cs, opTable, opBox)
    defer { CGPDFScannerRelease(scanner) }

    let ok = CGPDFScannerScan(scanner)
    if !ok || state.inInlineImage {
        if state.inInlineImage {
            state.inlineImageCount += 1
            state.inInlineImage = false
        }
        state.uncertain = true
    }
}

func inspectResourcesDict(_ res: CGPDFDictionaryRef, depth: Int, state: ImageScanState, parentCS: CGPDFContentStreamRef?) {
    if depth > 8 {
        state.uncertain = true
        return
    }

    let prevDepth = state.depth
    let prevCS = state.parentContentStream
    let prevRes = state.currentResources
    state.depth = depth
    state.parentContentStream = parentCS
    state.currentResources = res
    defer {
        state.depth = prevDepth
        state.parentContentStream = prevCS
        state.currentResources = prevRes
    }

    var xobjObj: CGPDFObjectRef?
    if CGPDFDictionaryGetObject(res, "XObject", &xobjObj), let xo = xobjObj {
        var xobjDict: CGPDFDictionaryRef?
        if CGPDFObjectGetValue(xo, .dictionary, &xobjDict), let xd = xobjDict {
            let box = Unmanaged.passRetained(state)
            CGPDFDictionaryApplyFunction(xd, { _, obj, info in
                guard let info = info else { return }
                let st = Unmanaged<ImageScanState>.fromOpaque(info).takeUnretainedValue()
                var stream: CGPDFStreamRef?
                guard CGPDFObjectGetValue(obj, .stream, &stream),
                      let s = stream,
                      let sDict = CGPDFStreamGetDictionary(s) else {
                    st.uncertain = true
                    return
                }
                var subtypePtr: UnsafePointer<CChar>?
                guard CGPDFDictionaryGetName(sDict, "Subtype", &subtypePtr), let sPtr = subtypePtr else {
                    st.uncertain = true
                    return
                }
                let subtype = String(cString: sPtr)
                if subtype == "Image" {
                    st.count += 1
                } else if subtype == "Form" {
                    if st.depth >= 8 {
                        st.uncertain = true
                        return
                    }
                    var formResObj: CGPDFObjectRef?
                    var formResDict: CGPDFDictionaryRef?
                    if CGPDFDictionaryGetObject(sDict, "Resources", &formResObj), let fro = formResObj {
                        var fd: CGPDFDictionaryRef?
                        if CGPDFObjectGetValue(fro, .dictionary, &fd), let resolved = fd {
                            formResDict = resolved
                            inspectResourcesDict(resolved, depth: st.depth + 1, state: st, parentCS: st.parentContentStream)
                        } else {
                            st.uncertain = true
                        }
                    }
                    if let parent = st.parentContentStream, let resolvedRes = formResDict ?? st.currentResources {
                        let subCS = CGPDFContentStreamCreateWithStream(s, resolvedRes, parent)
                        scanContentStreamForInlineImages(subCS, state: st)
                        CGPDFContentStreamRelease(subCS)
                    } else {
                        st.uncertain = true
                    }
                } else {
                    st.uncertain = true
                }
            }, box.toOpaque())
            box.release()
        } else {
            state.uncertain = true
        }
    }

    var patObj: CGPDFObjectRef?
    if CGPDFDictionaryGetObject(res, "Pattern", &patObj), let po = patObj {
        var patDict: CGPDFDictionaryRef?
        if CGPDFObjectGetValue(po, .dictionary, &patDict), let pd = patDict {
            let box = Unmanaged.passRetained(state)
            CGPDFDictionaryApplyFunction(pd, { _, obj, info in
                guard let info = info else { return }
                let st = Unmanaged<ImageScanState>.fromOpaque(info).takeUnretainedValue()
                let objType = CGPDFObjectGetType(obj)
                if objType == .stream {
                    var stream: CGPDFStreamRef?
                    guard CGPDFObjectGetValue(obj, .stream, &stream),
                          let s = stream,
                          let sDict = CGPDFStreamGetDictionary(s) else {
                        st.uncertain = true
                        return
                    }
                    if st.depth >= 8 {
                        st.uncertain = true
                        return
                    }
                    var patResObj: CGPDFObjectRef?
                    var patResDict: CGPDFDictionaryRef?
                    if CGPDFDictionaryGetObject(sDict, "Resources", &patResObj), let pro = patResObj {
                        var pd2: CGPDFDictionaryRef?
                        if CGPDFObjectGetValue(pro, .dictionary, &pd2), let resolved = pd2 {
                            patResDict = resolved
                            inspectResourcesDict(resolved, depth: st.depth + 1, state: st, parentCS: st.parentContentStream)
                        } else {
                            st.uncertain = true
                        }
                    }
                    if let parent = st.parentContentStream, let resolvedRes = patResDict ?? st.currentResources {
                        let patCS = CGPDFContentStreamCreateWithStream(s, resolvedRes, parent)
                        scanContentStreamForInlineImages(patCS, state: st)
                        CGPDFContentStreamRelease(patCS)
                    } else {
                        st.uncertain = true
                    }
                } else if objType == .dictionary {
                    var shDict: CGPDFDictionaryRef?
                    var patType: CGPDFInteger = 0
                    if CGPDFObjectGetValue(obj, .dictionary, &shDict),
                       let sd = shDict,
                       CGPDFDictionaryGetInteger(sd, "PatternType", &patType),
                       patType == 2 {
                        // Shading pattern (PatternType 2): pure vector/shading, no bitmap inside.
                    } else {
                        st.uncertain = true
                    }
                } else {
                    st.uncertain = true
                }
            }, box.toOpaque())
            box.release()
        } else {
            state.uncertain = true
        }
    }
}

func sha256Hex(_ data: Data) -> String {
    let digest = SHA256.hash(data: data)
    return digest.map { String(format: "%02x", $0) }.joined()
}

func detectEmbeddedImages(cgPage: CGPDFPage) -> (count: Int, uncertain: Bool) {
    let state = ImageScanState(depth: 0)
    let pageCS = CGPDFContentStreamCreateWithPage(cgPage)
    defer { CGPDFContentStreamRelease(pageCS) }
    state.parentContentStream = pageCS

    scanContentStreamForInlineImages(pageCS, state: state)

    guard let pageDict = cgPage.dictionary else {
        state.uncertain = true
        let total = state.count + state.inlineImageCount
        return (max(total, 1), true)
    }

    var cur: CGPDFDictionaryRef? = pageDict
    var depth = 0
    var foundResources = false
    while let dict = cur, depth < 16 {
        var resObj: CGPDFObjectRef?
        if CGPDFDictionaryGetObject(dict, "Resources", &resObj), let ro = resObj {
            foundResources = true
            var resDict: CGPDFDictionaryRef?
            if CGPDFObjectGetValue(ro, .dictionary, &resDict), let res = resDict {
                inspectResourcesDict(res, depth: 0, state: state, parentCS: pageCS)
            } else {
                state.uncertain = true
            }
            break
        }
        var parentObj: CGPDFObjectRef?
        if CGPDFDictionaryGetObject(dict, "Parent", &parentObj), let po = parentObj {
            var parentDict: CGPDFDictionaryRef?
            if CGPDFObjectGetValue(po, .dictionary, &parentDict) {
                cur = parentDict
                depth += 1
            } else {
                state.uncertain = true
                break
            }
        } else {
            break
        }
    }
    if !foundResources && depth >= 16 {
        state.uncertain = true
    }

    let total = state.count + state.inlineImageCount
    let finalCount = state.uncertain ? max(total, 1) : total
    return (finalCount, state.uncertain)
}

func countPageAnnotations(page: PDFPage, cgPage: CGPDFPage) -> Int {
    var rawCount = 0
    if let pageDict = cgPage.dictionary {
        var annotsObj: CGPDFObjectRef?
        if CGPDFDictionaryGetObject(pageDict, "Annots", &annotsObj), let ao = annotsObj {
            var annotsArr: CGPDFArrayRef?
            if CGPDFObjectGetValue(ao, .array, &annotsArr), let arr = annotsArr {
                rawCount = CGPDFArrayGetCount(arr)
            } else if CGPDFObjectGetType(ao) != .null {
                rawCount = 1
            }
        }
    }
    return max(page.annotations.count, rawCount)
}

struct Options {
    var info = false
    var inputPath: String?
    var dpi = DEFAULT_DPI
    var maxPages = DEFAULT_MAX_PAGES
    var maxPageDimPt = DEFAULT_MAX_PAGE_DIM_PT
    var maxRenderPixels = DEFAULT_MAX_RENDER_PIXELS
    var languages = DEFAULT_LANGUAGES
}

func parseArgs() -> Options {
    var opts = Options()
    let args = CommandLine.arguments
    var i = 1
    while i < args.count {
        let arg = args[i]
        switch arg {
        case "--info":
            opts.info = true
            i += 1
        case "--input":
            guard i + 1 < args.count else { fail("pdf_bad_args", "missing_input") }
            opts.inputPath = args[i + 1]
            i += 2
        case "--dpi":
            guard i + 1 < args.count, let v = Int(args[i + 1]), v >= MIN_DPI, v <= MAX_DPI else {
                fail("pdf_bad_args", "invalid_dpi")
            }
            opts.dpi = v
            i += 2
        case "--max-pages":
            guard i + 1 < args.count, let v = Int(args[i + 1]), v >= 1 else {
                fail("pdf_bad_args", "invalid_max_pages")
            }
            opts.maxPages = v
            i += 2
        case "--max-page-dim-pt":
            guard i + 1 < args.count, let v = Double(args[i + 1]), v > 0, v.isFinite else {
                fail("pdf_bad_args", "invalid_max_page_dim_pt")
            }
            opts.maxPageDimPt = v
            i += 2
        case "--max-render-pixels":
            guard i + 1 < args.count, let v = Int(args[i + 1]), v > 0 else {
                fail("pdf_bad_args", "invalid_max_render_pixels")
            }
            opts.maxRenderPixels = v
            i += 2
        case "--languages":
            guard i + 1 < args.count else { fail("pdf_bad_args", "missing_languages") }
            let parts = args[i + 1].split(separator: ",").map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
            if parts.isEmpty {
                fail("pdf_bad_args", "empty_languages")
            }
            opts.languages = parts
            i += 2
        default:
            fail("pdf_bad_args", "unknown_arg")
        }
    }
    return opts
}

func runInfo() {
    emitJSON([
        "ok": true,
        "tool_version": TOOL_VERSION,
        "macos_version": macOSVersionString(),
        "macos_build": sysctlString("kern.osversion"),
        "arch": archString(),
        "vision_revision": visionRevisionValue(),
        "default_dpi": DEFAULT_DPI,
        "default_languages": DEFAULT_LANGUAGES,
    ])
}

func looksLikeZeroPagePDF(_ data: Data) -> Bool {
    guard let text = String(data: data, encoding: .isoLatin1) else {
        return false
    }
    let hasTrailer = text.contains("xref") && text.contains("trailer") && text.contains("%%EOF")
    let hasCatalog = text.contains("/Type /Catalog") || text.contains("/Type/Catalog")
    let hasPages = text.contains("/Type /Pages") || text.contains("/Type/Pages")
    let hasCountZero = text.range(of: #"/Count\s+0\b"#, options: .regularExpression) != nil
    let hasEmptyKids = text.range(of: #"/Kids\s*\[\s*\]"#, options: .regularExpression) != nil
    let hasLeafPage = text.range(of: #"/Type\s*/Page(?![sA-Za-z])"#, options: .regularExpression) != nil
    return hasTrailer && hasCatalog && hasPages && hasCountZero && hasEmptyKids && !hasLeafPage
}

func runExtract(_ opts: Options) {
    guard let inputPath = opts.inputPath, !inputPath.isEmpty else {
        fail("pdf_bad_args", "input_required")
    }
    let url = URL(fileURLWithPath: inputPath)
    let data: Data
    do {
        data = try Data(contentsOf: url)
    } catch {
        fail("pdf_not_found", url.lastPathComponent)
    }
    if data.isEmpty {
        fail("pdf_empty", url.lastPathComponent)
    }
    let magic = Data("%PDF-".utf8)
    if data.count < 5 || data.prefix(5) != magic {
        fail("pdf_invalid_magic", url.lastPathComponent)
    }
    let sourceSha256 = sha256Hex(data)

    guard let provider = CGDataProvider(data: data as CFData),
          let cgDoc = CGPDFDocument(provider) else {
        if looksLikeZeroPagePDF(data) {
            fail("pdf_zero_pages", "zero_page_catalog")
        }
        fail("pdf_corrupt", "cgpdf_init_failed")
    }
    if cgDoc.isEncrypted && !cgDoc.isUnlocked {
        fail("pdf_encrypted", "cgpdf_locked")
    }

    guard let doc = PDFDocument(data: data) else {
        if looksLikeZeroPagePDF(data) {
            fail("pdf_zero_pages", "zero_page_catalog")
        }
        fail("pdf_corrupt", "pdfdocument_init_failed")
    }
    if doc.isLocked {
        fail("pdf_encrypted", "pdfdocument_locked")
    }

    let pageCount = doc.pageCount
    if pageCount == 0 {
        fail("pdf_zero_pages", url.lastPathComponent)
    }
    if pageCount > opts.maxPages {
        fail("pdf_too_many_pages", "count=\(pageCount),max=\(opts.maxPages)")
    }

    guard let srgb = CGColorSpace(name: CGColorSpace.sRGB) else {
        fail("pdf_corrupt", "colorspace_unavailable")
    }

    var pagesOut: [[String: Any]] = []
    pagesOut.reserveCapacity(pageCount)
    var visionRevision = visionRevisionValue()

    for index in 0..<pageCount {
        autoreleasepool {
            let pageNum = index + 1
            guard let page = doc.page(at: index),
                  let cgPage = page.pageRef else {
                fail("pdf_corrupt", "missing_page_\(pageNum)")
            }

            let cropBox = cgPage.getBoxRect(.cropBox)
            let rotation = ((Int(cgPage.rotationAngle) % 360) + 360) % 360
            let swapped = (rotation == 90 || rotation == 270)
            let displayW = Double(swapped ? cropBox.height : cropBox.width)
            let displayH = Double(swapped ? cropBox.width : cropBox.height)

            if !displayW.isFinite || !displayH.isFinite || displayW <= 0 || displayH <= 0 {
                fail("pdf_corrupt", "invalid_page_bounds_\(pageNum)")
            }
            if displayW > opts.maxPageDimPt || displayH > opts.maxPageDimPt {
                fail("pdf_page_too_large", "page=\(pageNum),pt=\(Int(displayW.rounded()))x\(Int(displayH.rounded()))")
            }

            let scale = Double(opts.dpi) / 72.0
            let pxW = max(1, Int((displayW * scale).rounded()))
            let pxH = max(1, Int((displayH * scale).rounded()))
            if pxW > opts.maxRenderPixels / max(1, pxH) {
                fail("pdf_page_too_large", "page=\(pageNum),px=\(pxW)x\(pxH)")
            }

            let imageScan = detectEmbeddedImages(cgPage: cgPage)
            let embeddedImages = imageScan.count
            let imageDetectionUncertain = imageScan.uncertain
            let annotationCount = countPageAnnotations(page: page, cgPage: cgPage)
            let nativeText = page.string ?? ""

            guard let ctx = CGContext(
                data: nil,
                width: pxW,
                height: pxH,
                bitsPerComponent: 8,
                bytesPerRow: pxW * 4,
                space: srgb,
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
            ) else {
                fail("pdf_corrupt", "cgcontext_failed_\(pageNum)")
            }

            ctx.setFillColor(red: 1.0, green: 1.0, blue: 1.0, alpha: 1.0)
            ctx.fill(CGRect(x: 0, y: 0, width: pxW, height: pxH))

            ctx.saveGState()
            ctx.scaleBy(x: CGFloat(pxW) / CGFloat(displayW), y: CGFloat(pxH) / CGFloat(displayH))
            let ptRect = CGRect(x: 0, y: 0, width: displayW, height: displayH)
            let transform = cgPage.getDrawingTransform(.cropBox, rect: ptRect, rotate: 0, preserveAspectRatio: true)
            ctx.concatenate(transform)
            ctx.drawPDFPage(cgPage)
            for annot in page.annotations {
                annot.draw(with: .cropBox, in: ctx)
            }
            ctx.restoreGState()

            guard let rawBuf = ctx.data else {
                fail("pdf_corrupt", "cgcontext_no_data_\(pageNum)")
            }
            var nonWhitePixels = 0
            let bytesPerRow = ctx.bytesPerRow
            let ptr = rawBuf.assumingMemoryBound(to: UInt8.self)
            for y in 0..<pxH {
                let row = ptr + y * bytesPerRow
                for x in 0..<pxW {
                    let off = x * 4
                    if row[off] < 255 || row[off + 1] < 255 || row[off + 2] < 255 {
                        nonWhitePixels += 1
                    }
                }
            }

            guard let cgImage = ctx.makeImage() else {
                fail("pdf_corrupt", "cgimage_failed_\(pageNum)")
            }

            let request = VNRecognizeTextRequest()
            request.recognitionLevel = .accurate
            request.recognitionLanguages = opts.languages
            request.usesLanguageCorrection = true
            visionRevision = request.revision

            let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
            do {
                try handler.perform([request])
            } catch {
                fail("pdf_ocr_failed", "page_\(pageNum)")
            }

            guard let observations = request.results else {
                fail("pdf_ocr_failed", "nil_results_page_\(pageNum)")
            }
            var ocrLines: [[String: Any]] = []
            ocrLines.reserveCapacity(observations.count)
            for obs in observations {
                guard let candidate = obs.topCandidates(1).first else {
                    fail("pdf_ocr_failed", "missing_candidate_page_\(pageNum)")
                }
                let box = obs.boundingBox
                ocrLines.append([
                    "text": candidate.string,
                    "confidence": Double(candidate.confidence),
                    "bbox": [
                        "x": Double(box.origin.x),
                        "y": Double(box.origin.y),
                        "width": Double(box.size.width),
                        "height": Double(box.size.height),
                    ],
                ])
            }

            pagesOut.append([
                "page_number": pageNum,
                "native_text": nativeText,
                "ocr_lines": ocrLines,
                "embedded_image_count": embeddedImages,
                "image_detection_uncertain": imageDetectionUncertain,
                "annotation_count": annotationCount,
                "non_white_pixels": nonWhitePixels,
                "page_size_pt": [
                    "width": displayW,
                    "height": displayH,
                ],
                "render_size_px": [
                    "width": pxW,
                    "height": pxH,
                ],
                "rotation": rotation,
            ])
        }
    }

    emitJSON([
        "ok": true,
        "source_sha256": sourceSha256,
        "tool_version": TOOL_VERSION,
        "macos_version": macOSVersionString(),
        "macos_build": sysctlString("kern.osversion"),
        "arch": archString(),
        "vision_revision": visionRevision,
        "vision_languages": opts.languages,
        "dpi": opts.dpi,
        "is_encrypted": doc.isEncrypted,
        "page_count": pageCount,
        "pages": pagesOut,
    ])
}

let opts = parseArgs()
if opts.info {
    runInfo()
} else {
    runExtract(opts)
}
