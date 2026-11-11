import AppKit
import PDFKit
let root = CommandLine.arguments[1]
let doc = PDFDocument(url: URL(fileURLWithPath: root + "/2026h1-presentation.pdf"))!
for n in [12,14] {
 let page = doc.page(at: n-1)!
 let bounds = page.bounds(for: .mediaBox)
 let image = NSImage(size: NSSize(width: bounds.width * 2, height: bounds.height * 2))
 image.lockFocus()
 NSColor.white.setFill()
 NSRect(origin: .zero, size: image.size).fill()
 let ctx = NSGraphicsContext.current!.cgContext
 ctx.scaleBy(x: 2, y: 2)
 page.draw(with: .mediaBox, to: ctx)
 image.unlockFocus()
 let bitmap = NSBitmapImageRep(data: image.tiffRepresentation!)!
 try bitmap.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: root + "/presentation-p\(n).png"))
}
