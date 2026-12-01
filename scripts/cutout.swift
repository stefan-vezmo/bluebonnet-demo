// Cut out the foreground of a photo using Apple's Vision framework
// (VNGenerateForegroundInstanceMaskRequest, the engine behind Preview's "Remove Background").
//
// Usage:
//   swift scripts/cutout.swift <outDir> <image> [--crop x,y,w,h] [--keep "x,y;x,y;..."]
//                              [--full] [--erode px] [--feather px] [--name file]
//
//   --crop     crop the original to this rectangle before cut-out (pixels, top-left origin)
//   --keep     polygon (in original-image pixels, top-left origin); anything outside it is made
//              transparent. Used to cut off the stand/plate/table below the cake.
//   --full     output a full-frame image the same pixel size as the original (transparent
//              everywhere except the subject) so it lines up exactly when stacked on the photo.
//              Without --full the output is trimmed to the subject (the original behaviour).
//   --erode    (with --full) shrink the mask by this many pixels, e.g. 1.5 — removes the
//              background-coloured halo around the subject
//   --feather  (with --full) soften the mask edge with a Gaussian blur of this radius, e.g. 0.8
//   --levels   (with --full) lo,hi — remap mask alpha so lo→0 and hi→1 before eroding, e.g. 0.3,0.9.
//              Drops the faint edge pixels that are mostly background colour.
//   --name     output file name without extension (default: the input's name)
//
// Writes <outDir>/<name>.png. The original is never modified.
import Foundation
import Vision
import CoreImage
import ImageIO
import UniformTypeIdentifiers

func fail(_ msg: String) -> Never { FileHandle.standardError.write((msg + "\n").data(using: .utf8)!); exit(1) }

var args = Array(CommandLine.arguments.dropFirst())
guard args.count >= 2 else { fail("usage: swift cutout.swift <outDir> <image> [--crop x,y,w,h] [--keep \"x,y;...\"] [--full] [--erode px] [--feather px] [--name file]") }
let outDir = URL(fileURLWithPath: args.removeFirst())
let inURL = URL(fileURLWithPath: args.removeFirst())
var crop: CGRect? = nil
var keep: [CGPoint] = []
var full = false
var erode: Double = 0
var feather: Double = 0
var levels: (Double, Double)? = nil
var name = inURL.deletingPathExtension().lastPathComponent
while !args.isEmpty {
    let flag = args.removeFirst()
    if flag == "--full" { full = true; continue }
    guard !args.isEmpty else { fail("missing value for \(flag)") }
    let value = args.removeFirst()
    switch flag {
    case "--crop":
        let n = value.split(separator: ",").compactMap { Double($0) }
        guard n.count == 4 else { fail("--crop needs x,y,w,h") }
        crop = CGRect(x: n[0], y: n[1], width: n[2], height: n[3])
    case "--keep":
        keep = value.split(separator: ";").map { p in
            let n = p.split(separator: ",").compactMap { Double($0.trimmingCharacters(in: .whitespaces)) }
            guard n.count == 2 else { fail("bad --keep point: \(p)") }
            return CGPoint(x: n[0], y: n[1])
        }
    case "--erode":   guard let v = Double(value) else { fail("bad --erode") }; erode = v
    case "--feather": guard let v = Double(value) else { fail("bad --feather") }; feather = v
    case "--levels":
        let n = value.split(separator: ",").compactMap { Double($0) }
        guard n.count == 2, n[1] > n[0] else { fail("--levels needs lo,hi") }
        levels = (n[0], n[1])
    case "--name":    name = value
    default: fail("unknown option \(flag)")
    }
}

guard let src = CGImageSourceCreateWithURL(inURL as CFURL, nil),
      let original = CGImageSourceCreateImageAtIndex(src, 0, nil) else { fail("cannot read \(inURL.path)") }
var image = original
let origin = crop?.origin ?? .zero
if let crop { image = image.cropping(to: crop) ?? image }   // CGImage.cropping uses top-left origin

// 1. Vision foreground mask (all detected instances).
let handler = VNImageRequestHandler(cgImage: image)
let request = VNGenerateForegroundInstanceMaskRequest()
try handler.perform([request])
guard let result = request.results?.first else { fail("\(inURL.lastPathComponent): no foreground found") }

try FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)
let outURL = outDir.appendingPathComponent(name + ".png")
let sRGB = CGColorSpace(name: CGColorSpace.sRGB)!

func writePNG(_ img: CGImage) {
    let dest = CGImageDestinationCreateWithURL(outURL as CFURL, UTType.png.identifier as CFString, 1, nil)!
    CGImageDestinationAddImage(dest, img, nil)
    guard CGImageDestinationFinalize(dest) else { fail("write failed") }
}

if full {
    // ---------- Full-frame output: same size as the original, mask cleaned ----------
    let FW = original.width, FH = original.height
    let canvas = CGRect(x: 0, y: 0, width: FW, height: FH)
    let ctx = CIContext(options: [.workingColorSpace: sRGB])

    // Soft mask (0…1) at the size of the (cropped) image, as grey RGB with opaque alpha.
    let maskBuffer = try result.generateScaledMaskForImage(forInstances: result.allInstances, from: handler)
    let rawMask = CIImage(cvPixelBuffer: maskBuffer)
    let grey = CIVector(x: 1, y: 0, z: 0, w: 0)
    var mask = rawMask.applyingFilter("CIColorMatrix", parameters: [
        "inputRVector": grey, "inputGVector": grey, "inputBVector": grey,
        "inputAVector": CIVector(x: 0, y: 0, z: 0, w: 0),
        "inputBiasVector": CIVector(x: 0, y: 0, z: 0, w: 1)
    ])
    // Place a cropped mask back at its position in the full frame (CI uses a bottom-left origin).
    if let crop {
        mask = mask.transformed(by: CGAffineTransform(translationX: crop.minX, y: CGFloat(FH) - crop.maxY))
    }
    mask = mask.composited(over: CIImage(color: .black).cropped(to: canvas)).cropped(to: canvas)

    // Keep polygon → multiply.
    if !keep.isEmpty {
        let g = CGContext(data: nil, width: FW, height: FH, bitsPerComponent: 8, bytesPerRow: FW,
                          space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)!
        g.setFillColor(gray: 0, alpha: 1); g.fill(canvas)
        g.addLines(between: keep.map { CGPoint(x: $0.x, y: CGFloat(FH) - $0.y) }); g.closePath()
        g.setFillColor(gray: 1, alpha: 1); g.fillPath()
        mask = mask.applyingFilter("CIMultiplyCompositing", parameters: [kCIInputBackgroundImageKey: CIImage(cgImage: g.makeImage()!)])
    }
    // Harden the soft edge, shrink, then feather.
    if let (lo, hi) = levels {
        let k = 1 / (hi - lo), v = CIVector(x: k, y: 0, z: 0, w: 0)
        mask = mask.applyingFilter("CIColorMatrix", parameters: [
            "inputRVector": v, "inputGVector": CIVector(x: 0, y: k, z: 0, w: 0), "inputBVector": CIVector(x: 0, y: 0, z: k, w: 0),
            "inputAVector": CIVector(x: 0, y: 0, z: 0, w: 1),
            "inputBiasVector": CIVector(x: -lo * k, y: -lo * k, z: -lo * k, w: 0)
        ]).applyingFilter("CIColorClamp")
    }
    if erode > 0 {
        mask = mask.clampedToExtent().applyingFilter("CIMorphologyMinimum", parameters: [kCIInputRadiusKey: erode]).cropped(to: canvas)
    }
    if feather > 0 {
        mask = mask.clampedToExtent().applyingFilter("CIGaussianBlur", parameters: [kCIInputRadiusKey: feather]).cropped(to: canvas)
    }

    let photo = CIImage(cgImage: original)
    let cut = photo.applyingFilter("CIBlendWithMask", parameters: [
        kCIInputBackgroundImageKey: CIImage(color: .clear).cropped(to: canvas),
        kCIInputMaskImageKey: mask
    ]).cropped(to: canvas)
    guard let out = ctx.createCGImage(cut, from: canvas, format: .RGBA8, colorSpace: sRGB) else { fail("render failed") }
    writePNG(out)
    print("\(inURL.lastPathComponent): \(result.allInstances.count) instance(s) -> \(outURL.path) [\(out.width)x\(out.height), full frame, levels \(levels.map { "\($0.0)–\($0.1)" } ?? "none"), erode \(erode)px, feather \(feather)px]")
    exit(0)
}

// ---------- Trimmed output (original behaviour) ----------
let buffer = try result.generateMaskedImage(ofInstances: result.allInstances, from: handler,
                                            croppedToInstancesExtent: false)
let ci = CIImage(cvPixelBuffer: buffer)
guard let masked = CIContext().createCGImage(ci, from: ci.extent) else { fail("render failed") }

// 2. Draw into an RGBA canvas, clipped to the keep polygon.
let W = masked.width, H = masked.height
guard let cg = CGContext(data: nil, width: W, height: H, bitsPerComponent: 8, bytesPerRow: W * 4,
                         space: sRGB,
                         bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { fail("context failed") }
if !keep.isEmpty {
    // polygon is in original top-left coords -> crop-relative, bottom-left origin
    let pts = keep.map { CGPoint(x: $0.x - origin.x, y: CGFloat(H) - ($0.y - origin.y)) }
    cg.addLines(between: pts); cg.closePath(); cg.clip()
}
cg.draw(masked, in: CGRect(x: 0, y: 0, width: W, height: H))

// 3. Trim to the opaque bounding box.
let px = cg.data!.bindMemory(to: UInt8.self, capacity: W * H * 4)
var minX = W, minY = H, maxX = -1, maxY = -1
for y in 0..<H { for x in 0..<W where px[(y * W + x) * 4 + 3] > 8 {
    minX = min(minX, x); maxX = max(maxX, x); minY = min(minY, y); maxY = max(maxY, y)
} }
guard maxX >= 0, let fullImg = cg.makeImage(),
      let trimmed = fullImg.cropping(to: CGRect(x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1))
else { fail("\(inURL.lastPathComponent): nothing left after masking") }

writePNG(trimmed)
print("\(inURL.lastPathComponent): \(result.allInstances.count) instance(s) -> \(outURL.path) [\(trimmed.width)x\(trimmed.height)]")
