import Foundation
import ImageIO
import UniformTypeIdentifiers
import CoreGraphics

@main struct TestPhotos {
    static func main() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dir) }
        let ctx = CGContext(data:nil,width:640,height:480,bitsPerComponent:8,bytesPerRow:0,
                            space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:CGImageAlphaInfo.noneSkipLast.rawValue)!
        ctx.setFillColor(red:0.2,green:0.4,blue:0.8,alpha:1)
        ctx.fill(CGRect(x:0,y:0,width:640,height:480))
        ctx.setFillColor(red:0.9,green:0.5,blue:0.2,alpha:1)
        ctx.fill(CGRect(x:12,y:12,width:300,height:110))
        for type in [UTType.jpeg,UTType.png] {
            let input = dir.appendingPathComponent("source."+type.preferredFilenameExtension!)
            let output = dir.appendingPathComponent(type.identifier+".heic")
            let dest = CGImageDestinationCreateWithURL(input as CFURL,type.identifier as CFString,1,nil)!
            CGImageDestinationAddImage(dest,ctx.makeImage()!,nil)
            precondition(CGImageDestinationFinalize(dest))
            try TriPhotoCodec.encode(input,to:output)
            let src = CGImageSourceCreateWithURL(output as CFURL,nil)!
            let image = CGImageSourceCreateImageAtIndex(src,0,nil)!
            precondition(image.width == 640 && image.height == 480)
            print("HEIC OK",type.identifier)
        }
        let bad = dir.appendingPathComponent("truncated.jpg")
        try Data([0xff,0xd8]).write(to:bad)
        do {
            try TriPhotoCodec.encode(bad,to:dir.appendingPathComponent("bad.heic"))
            fatalError("Invalid input accepted")
        } catch { print("Invalid file rejected") }
    }
}
