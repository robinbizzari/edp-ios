import Foundation
import ImageIO
import UniformTypeIdentifiers

/// File-based ImageIO path shared with the macOS smoke tests.
enum TriPhotoCodec {
    enum Issue: Error { case unsupported, invalid, encode }

    static func encode(_ sourceURL: URL, to output: URL) throws {
        let options = [kCGImageSourceShouldCache: false] as CFDictionary
        guard let source = CGImageSourceCreateWithURL(sourceURL as CFURL, options),
              CGImageSourceGetCount(source) == 1,
              let name = CGImageSourceGetType(source),
              let type = UTType(name as String),
              type.conforms(to: .jpeg) || type.conforms(to: .png),
              let props = CGImageSourceCopyPropertiesAtIndex(source, 0, options) as? [CFString: Any],
              let w = props[kCGImagePropertyPixelWidth] as? Int,
              let h = props[kCGImagePropertyPixelHeight] as? Int,
              w > 0, h > 0, w <= 64_000_000 / h else { throw Issue.unsupported }
        guard let dest = CGImageDestinationCreateWithURL(output as CFURL, UTType.heic.identifier as CFString, 1, nil)
        else { throw Issue.encode }
        CGImageDestinationAddImageFromSource(dest, source, 0, [kCGImageDestinationLossyCompressionQuality: 0.8] as CFDictionary)
        guard CGImageDestinationFinalize(dest) else { throw Issue.encode }
        guard let check = CGImageSourceCreateWithURL(output as CFURL, options),
              CGImageSourceGetStatus(check) == .statusComplete,
              let result = CGImageSourceCopyPropertiesAtIndex(check, 0, options) as? [CFString: Any],
              result[kCGImagePropertyPixelWidth] as? Int == w,
              result[kCGImagePropertyPixelHeight] as? Int == h,
              (props[kCGImagePropertyOrientation] as? Int ?? 1) == (result[kCGImagePropertyOrientation] as? Int ?? 1),
              props[kCGImagePropertyHasAlpha] as? Bool != true || result[kCGImagePropertyHasAlpha] as? Bool == true
        else { throw Issue.invalid }
    }
}
