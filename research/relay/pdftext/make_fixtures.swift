import AppKit
import CoreGraphics
import CoreText
import Foundation
import PDFKit

func fail(_ msg: String) -> Never {
    fputs("make_fixtures error: \(msg)\n", stderr)
    exit(2)
}

func resolveCJKFont(size: CGFloat) -> CTFont {
    let candidates = [
        "PingFangTC-Regular",
        "HiraginoSansGB-W3",
        "STHeitiTC-Light",
        "AppleSDGothicNeo-Regular",
    ]
    for name in candidates {
        let f = CTFontCreateWithName(name as CFString, size, nil)
        let resolvedName = CTFontCopyPostScriptName(f) as String
        if resolvedName != "LastResort" {
            return f
        }
    }
    return NSFont.systemFont(ofSize: size) as CTFont
}

func drawTextBlock(ctx: CGContext, text: String, rect: CGRect, fontSize: CGFloat, color: CGColor = CGColor(red: 0, green: 0, blue: 0, alpha: 1)) {
    let font = resolveCJKFont(size: fontSize)
    let para = NSMutableParagraphStyle()
    para.lineSpacing = fontSize * 0.35
    let attrs: [NSAttributedString.Key: Any] = [
        .font: font,
        .foregroundColor: color,
        .paragraphStyle: para,
    ]
    let attrStr = NSAttributedString(string: text, attributes: attrs)
    let framesetter = CTFramesetterCreateWithAttributedString(attrStr as CFAttributedString)
    let path = CGPath(rect: rect, transform: nil)
    let frame = CTFramesetterCreateFrame(framesetter, CFRange(location: 0, length: 0), path, nil)
    CTFrameDraw(frame, ctx)
}

func drawVerticalColumns(ctx: CGContext, columns: [String], pageSize: CGSize, fontSize: CGFloat, rightMargin: CGFloat = 70, topMargin: CGFloat = 80) {
    let font = resolveCJKFont(size: fontSize)
    let attrs: [NSAttributedString.Key: Any] = [
        .font: font,
        .foregroundColor: CGColor(red: 0, green: 0, blue: 0, alpha: 1),
    ]
    let colStep: CGFloat = fontSize * 1.9
    let charStep: CGFloat = fontSize * 1.3
    for (colIdx, colText) in columns.enumerated() {
        let x = pageSize.width - rightMargin - CGFloat(colIdx) * colStep
        var y = pageSize.height - topMargin
        for ch in colText {
            let line = CTLineCreateWithAttributedString(NSAttributedString(string: String(ch), attributes: attrs))
            ctx.textPosition = CGPoint(x: x, y: y)
            CTLineDraw(line, ctx)
            y -= charStep
        }
    }
}

func renderTextToImage(widthPx: Int, heightPx: Int, draw: (CGContext, CGSize) -> Void) -> CGImage {
    guard let srgb = CGColorSpace(name: CGColorSpace.sRGB),
          let ctx = CGContext(
              data: nil,
              width: widthPx,
              height: heightPx,
              bitsPerComponent: 8,
              bytesPerRow: 0,
              space: srgb,
              bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
          ) else {
        fail("failed to create bitmap context")
    }
    ctx.setFillColor(red: 1, green: 1, blue: 1, alpha: 1)
    ctx.fill(CGRect(x: 0, y: 0, width: widthPx, height: heightPx))
    draw(ctx, CGSize(width: widthPx, height: heightPx))
    guard let img = ctx.makeImage() else {
        fail("failed to make CGImage")
    }
    return img
}

func writeSinglePagePDF(url: URL, size: CGSize = CGSize(width: 612, height: 792), draw: (CGContext, CGSize) -> Void) {
    var mediaBox = CGRect(origin: .zero, size: size)
    guard let ctx = CGContext(url as CFURL, mediaBox: &mediaBox, nil) else {
        fail("failed to create PDF context at \(url.path)")
    }
    ctx.beginPDFPage(nil)
    ctx.setFillColor(red: 1, green: 1, blue: 1, alpha: 1)
    ctx.fill(mediaBox)
    draw(ctx, size)
    ctx.endPDFPage()
    ctx.closePDF()
}

func drawPureTextPage(ctx: CGContext, size: CGSize) {
    let text = """
    測試科技 2026 Q4 法說會摘要
    • 毛利率維持 45.8%，營收季增 12.3%
    • 若原料成本不變，產能利用率將維持高檔
    • 先進封裝載板交期由 8 週拉長到 12 週
    • 備註：本頁為程式合成純文字測試頁
    """
    drawTextBlock(ctx: ctx, text: text, rect: CGRect(x: 48, y: 80, width: size.width - 96, height: size.height - 140), fontSize: 16)
}

func drawFullImagePage(ctx: CGContext, size: CGSize) {
    let scale: CGFloat = 200.0 / 72.0
    let wPx = Int((size.width * scale).rounded())
    let hPx = Int((size.height * scale).rounded())
    let img = renderTextToImage(widthPx: wPx, heightPx: hPx) { bctx, bsize in
        bctx.saveGState()
        bctx.scaleBy(x: scale, y: scale)
        let text = """
        圖片辨識合成測試頁 2026
        • 測試設備出貨量季增 18.5%
        • 預期明年資本支出為 240 億元
        • 若客戶拉貨放緩，庫存天數將上升
        """
        drawTextBlock(ctx: bctx, text: text, rect: CGRect(x: 48, y: 120, width: size.width - 96, height: size.height - 180), fontSize: 20)
        bctx.restoreGState()
        _ = bsize
    }
    ctx.draw(img, in: CGRect(origin: .zero, size: size))
}

func drawMixedPage(ctx: CGContext, size: CGSize) {
    let topText = """
    混合頁面測試：上半部為內建文字層
    • 2026 年第三季營收表現穩定
    • 公司維持全年資本支出目標不變
    """
    drawTextBlock(ctx: ctx, text: topText, rect: CGRect(x: 48, y: size.height * 0.55, width: size.width - 96, height: size.height * 0.35), fontSize: 16)

    let boxW: CGFloat = size.width - 96
    let boxH: CGFloat = size.height * 0.38
    let scale: CGFloat = 200.0 / 72.0
    let img = renderTextToImage(widthPx: Int((boxW * scale).rounded()), heightPx: Int((boxH * scale).rounded())) { bctx, _ in
        bctx.saveGState()
        bctx.scaleBy(x: scale, y: scale)
        let imgText = """
        附圖測試數據 2026
        先進封裝產能擴增 30%
        產品平均售價調漲 10%
        """
        drawTextBlock(ctx: bctx, text: imgText, rect: CGRect(x: 16, y: 20, width: boxW - 32, height: boxH - 40), fontSize: 20)
        bctx.restoreGState()
    }
    ctx.draw(img, in: CGRect(x: 48, y: 60, width: boxW, height: boxH))
}

func drawBlankPage(ctx: CGContext, size: CGSize) {
    ctx.setFillColor(red: 1, green: 1, blue: 1, alpha: 1)
    ctx.fill(CGRect(origin: .zero, size: size))
}

func drawVerticalTextFrame(ctx: CGContext, text: String, rect: CGRect, fontSize: CGFloat) {
    let font = resolveCJKFont(size: fontSize)
    let attrs: [CFString: Any] = [
        kCTFontAttributeName: font,
        kCTForegroundColorAttributeName: CGColor(red: 0, green: 0, blue: 0, alpha: 1),
        kCTVerticalFormsAttributeName: true,
    ]
    let attrStr = CFAttributedStringCreate(nil, text as CFString, attrs as CFDictionary)!
    let framesetter = CTFramesetterCreateWithAttributedString(attrStr)
    let path = CGPath(rect: rect, transform: nil)
    let frameAttrs: [CFString: Any] = [
        kCTFrameProgressionAttributeName: CTFrameProgression.rightToLeft.rawValue,
    ]
    let frame = CTFramesetterCreateFrame(framesetter, CFRange(location: 0, length: 0), path, frameAttrs as CFDictionary)
    CTFrameDraw(frame, ctx)
}

func drawVerticalNativePage(ctx: CGContext, size: CGSize) {
    let text = "測試公司法說會報告，產能利用率維持九成，毛利率預估四成以上。\n營收年增百分之二十，未見庫存異常上升。"
    drawVerticalTextFrame(
        ctx: ctx,
        text: text,
        rect: CGRect(x: 60, y: 120, width: size.width - 120, height: size.height - 200),
        fontSize: 22
    )
}

func drawVerticalImagePage(ctx: CGContext, size: CGSize) {
    let scale: CGFloat = 200.0 / 72.0
    let wPx = Int((size.width * scale).rounded())
    let hPx = Int((size.height * scale).rounded())
    let img = renderTextToImage(widthPx: wPx, heightPx: hPx) { bctx, _ in
        bctx.saveGState()
        bctx.scaleBy(x: scale, y: scale)
        let text = "直書圖片測試頁，營收年增百分之二十，未見庫存異常上升。"
        drawVerticalTextFrame(
            ctx: bctx,
            text: text,
            rect: CGRect(x: 60, y: 120, width: size.width - 120, height: size.height - 200),
            fontSize: 26
        )
        bctx.restoreGState()
    }
    ctx.draw(img, in: CGRect(origin: .zero, size: size))
}

func drawZhEnNumPage(ctx: CGContext, size: CGSize) {
    let text = """
    AI 伺服器電源模組 2026H2 出貨量年增 25.4%，ASP 約 USD 1,280
    CoWoS-L 產能 2027Q1 預計達 45,000 片/月，毛利率 53.2%
    Server PSU efficiency 97.5% at 800V DC bus
    """
    drawTextBlock(ctx: ctx, text: text, rect: CGRect(x: 48, y: 100, width: size.width - 96, height: size.height - 160), fontSize: 16)
}

var outDir: String?
let args = CommandLine.arguments
var idx = 1
while idx < args.count {
    if args[idx] == "--out-dir", idx + 1 < args.count {
        outDir = args[idx + 1]
        idx += 2
    } else {
        fail("unknown arg \(args[idx])")
    }
}
guard let outPath = outDir else { fail("missing --out-dir") }
let dirURL = URL(fileURLWithPath: outPath, isDirectory: true)
try FileManager.default.createDirectory(at: dirURL, withIntermediateDirectories: true)

writeSinglePagePDF(url: dirURL.appendingPathComponent("pure_text.pdf"), draw: drawPureTextPage)
writeSinglePagePDF(url: dirURL.appendingPathComponent("full_image.pdf"), draw: drawFullImagePage)
writeSinglePagePDF(url: dirURL.appendingPathComponent("mixed.pdf"), draw: drawMixedPage)
writeSinglePagePDF(url: dirURL.appendingPathComponent("blank.pdf"), draw: drawBlankPage)
writeSinglePagePDF(url: dirURL.appendingPathComponent("zh_en_num.pdf"), draw: drawZhEnNumPage)
writeSinglePagePDF(url: dirURL.appendingPathComponent("oversized.pdf"), size: CGSize(width: 4000, height: 4000), draw: drawPureTextPage)

do {
    let url = dirURL.appendingPathComponent("vertical.pdf")
    let size = CGSize(width: 612, height: 792)
    var mediaBox = CGRect(origin: .zero, size: size)
    guard let ctx = CGContext(url as CFURL, mediaBox: &mediaBox, nil) else { fail("vertical context failed") }
    ctx.beginPDFPage(nil)
    drawBlankPage(ctx: ctx, size: size)
    drawVerticalNativePage(ctx: ctx, size: size)
    ctx.endPDFPage()
    ctx.beginPDFPage(nil)
    drawBlankPage(ctx: ctx, size: size)
    drawVerticalImagePage(ctx: ctx, size: size)
    ctx.endPDFPage()
    ctx.closePDF()
}

do {
    let url = dirURL.appendingPathComponent("determinism_combo.pdf")
    let size = CGSize(width: 612, height: 792)
    var mediaBox = CGRect(origin: .zero, size: size)
    guard let ctx = CGContext(url as CFURL, mediaBox: &mediaBox, nil) else { fail("combo context failed") }
    let drawers: [(CGContext, CGSize) -> Void] = [
        drawPureTextPage,
        drawFullImagePage,
        drawMixedPage,
        drawBlankPage,
        drawVerticalNativePage,
        drawZhEnNumPage,
    ]
    for draw in drawers {
        ctx.beginPDFPage(nil)
        drawBlankPage(ctx: ctx, size: size)
        draw(ctx, size)
        ctx.endPDFPage()
    }
    ctx.closePDF()
}

do {
    guard let doc = PDFDocument(url: dirURL.appendingPathComponent("pure_text.pdf")) else {
        fail("failed to reopen pure_text.pdf")
    }
    let encURL = dirURL.appendingPathComponent("encrypted.pdf")
    let ok = doc.write(to: encURL, withOptions: [
        PDFDocumentWriteOption.userPasswordOption: "test-user-pw",
        PDFDocumentWriteOption.ownerPasswordOption: "test-owner-pw",
    ])
    if !ok {
        fail("failed to write encrypted.pdf")
    }
}

do {
    let annotBase = dirURL.appendingPathComponent("_annot_base.pdf")
    writeSinglePagePDF(url: annotBase, draw: drawBlankPage)
    guard let doc = PDFDocument(url: annotBase), let page = doc.page(at: 0) else {
        fail("failed to create annotation base page")
    }
    let annot = PDFAnnotation(
        bounds: CGRect(x: 72, y: 600, width: 420, height: 60),
        forType: .freeText,
        withProperties: nil
    )
    annot.contents = "僅註解文字測試 2026 毛利率 45.8%"
    annot.font = NSFont.systemFont(ofSize: 16)
    annot.fontColor = NSColor.black
    annot.color = NSColor.clear
    page.addAnnotation(annot)
    let annotOut = dirURL.appendingPathComponent("annotation_only.pdf")
    if !doc.write(to: annotOut) {
        fail("failed to write annotation_only.pdf")
    }
    try? FileManager.default.removeItem(at: annotBase)
}

print("OK")
