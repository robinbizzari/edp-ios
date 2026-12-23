import AVFoundation
import ImageIO
import Photos
import UIKit
import UniformTypeIdentifiers

import CryptoKit

extension PhotoLibrary {
    // All journal access and conversions run on this private queue. Never wait on the UI thread.
    private static let jobs = DispatchQueue(label: "tri.optimisation", qos: .userInitiated)
    private static var busy = false // main thread only
    private static var ledger: [String: Pair] = [:]
    private static var loaded = false
    private static var potential: Int64 = 0
    private struct Pair: Codable {
        let old, job: String
        let before: Int64
        let modified: Date?
        var new = ""
        var after: Int64 = 0
        var digest = Data()
        var copyDate: Date?
        var verified = false
        var saved: Int64 { verified ? max(0,before-after) : 0 }
    }
    private enum Failure: String, Error {
        case access, unavailable, cloud, offline, storage, format, conversion, save, verify, interrupted, pending, cancelled, timeout, journal
    }
    private static func folder() throws -> URL {
        let fm = FileManager.default
        let dir = try fm.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true).appendingPathComponent("TriPairs")
        try fm.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }
    private static func path(_ id: String) throws -> URL {
        let name = SHA256.hash(data: Data(id.utf8)).map { String(format:"%02x",$0) }.joined()
        return try folder().appendingPathComponent(name + ".json")
    }
    private static func put(_ pair: Pair) throws {
        try JSONEncoder().encode(pair).write(to: path(pair.old), options: .atomic)
        potential += pair.saved - (ledger[pair.old]?.saved ?? 0)
        ledger[pair.old] = pair
    }
    private static func drop(_ p: Pair) throws {
        try FileManager.default.removeItem(at: path(p.old))
        potential -= p.saved
        ledger.removeValue(forKey:p.old)
    }
    private static func loadJournal() throws {
        if loaded { return }
        ledger = [:]; potential = 0
        let fm = FileManager.default
        if let files = try? fm.contentsOfDirectory(at:fm.temporaryDirectory,includingPropertiesForKeys:nil) {
            for file in files where file.lastPathComponent.hasPrefix("tri-") &&
                UUID(uuidString:String(file.deletingPathExtension().lastPathComponent.dropFirst(4))) != nil {
                discard(file)
            }
        }
        for url in try FileManager.default.contentsOfDirectory(at: folder(), includingPropertiesForKeys: nil) where url.pathExtension == "json" {
            let p = try JSONDecoder().decode(Pair.self, from: Data(contentsOf:url))
            guard try path(p.old).lastPathComponent == url.lastPathComponent else { throw Failure.journal }
            ledger[p.old] = p; potential += p.saved
        }
        // Old builds did not record a digest. Never approve their originals for deletion.
        for item in UserDefaults.standard.array(forKey:"tri.space.pending") as? [[String:Any]] ?? [] {
            guard let old = item["old"] as? String, let new = item["new"] as? String else { throw Failure.journal }
            if ledger[old] == nil { try put(Pair(old:old, job:"legacy", before:0, modified:nil, new:new)) }
        }
        UserDefaults.standard.removeObject(forKey:"tri.space.pending")
        loaded = true
    }
    // Public resource API. Count actual bytes including the paired motion track.
    private static func originalBytes(_ asset: PHAsset) throws -> Int64 {
        let resources = PHAssetResource.assetResources(for:asset)
        var kinds: [PHAssetResourceType] = asset.mediaType == .video ? [.video] : [.photo]
        if asset.mediaSubtypes.contains(.photoLive) { kinds.append(.pairedVideo) }
        var total: Int64 = 0
        for kind in kinds {
            guard let resource = resources.first(where:{ $0.type == kind }) else { throw Failure.unavailable }
            total += try stream(resource, expected:nil)
        }
        return total
    }

    private static func tempFile(_ ext: String) -> URL {
        FileManager.default.temporaryDirectory.appendingPathComponent("tri-\(UUID().uuidString).\(ext)")
    }

    private static func fileSize(_ url: URL) -> Int64 {
        Int64((try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0)
    }

    /// Appelle une seule fois (réponse normale ou délai dépassé, selon ce qui arrive en premier).
    private final class Once<T> {
        private var f: ((T) -> Void)?
        private let lock = NSLock()
        init(_ f: @escaping (T) -> Void) { self.f = f }
        func call(_ v: T) { lock.lock(); let g = f; f = nil; lock.unlock(); g?(v) }
    }


    private enum Prepared { case file(URL), noGain, failed, problem(Failure) }
    private static func discard(_ url: URL) { try? FileManager.default.removeItem(at:url) }

    private static func waitFor<T>(_ start: (@escaping (T)->Void)->Void) -> T {
        let signal = DispatchSemaphore(value:0)
        var value: T!
        let once = Once<T> { value = $0; signal.signal() }
        start { once.call($0) }
        signal.wait()
        return value
    }
    private static func readDigest(_ url: URL) throws -> Data {
        let handle = try FileHandle(forReadingFrom:url)
        defer { try? handle.close() }
        var hash = SHA256()
        while let chunk = try handle.read(upToCount: 524288), !chunk.isEmpty { hash.update(data:chunk) }
        return Data(hash.finalize())
    }
    private static func validate(_ url: URL, asset: PHAsset) throws {
        guard fileSize(url) > 0 else { throw Failure.conversion }
        if asset.mediaType == .video {
            let movie = AVURLAsset(url:url)
            guard movie.isPlayable, !movie.tracks(withMediaType:.video).isEmpty,
                  abs(movie.duration.seconds - asset.duration) < 0.5 else { throw Failure.verify }
        } else {
            guard let src = CGImageSourceCreateWithURL(url as CFURL,nil),
                  CGImageSourceGetStatus(src) == .statusComplete, CGImageSourceGetCount(src) == 1,
                  let image = CGImageSourceCreateThumbnailAtIndex(src,0,[
                    kCGImageSourceCreateThumbnailFromImageAlways:true,
                    kCGImageSourceThumbnailMaxPixelSize:512] as CFDictionary),
                  image.width > 0, image.height > 0 else { throw Failure.verify }
        }
    }
    // Read the stored resource back in chunks. Never trust a placeholder alone.
    private static func check(_ p: Pair, _ copy: PHAsset) throws {
        guard p.old != p.new, copy.localIdentifier == p.new, p.after > 0, p.after < p.before,
              let resource = PHAssetResource.assetResources(for:copy).first(where: {
                $0.type == (copy.mediaType == .video ? .video : .photo)
              }) else { throw Failure.verify }
        let count = try stream(resource,expected:p.digest)
        guard count == p.after else { throw Failure.verify }
    }
    private static func stream(_ resource: PHAssetResource, expected: Data?) throws -> Int64 {
        let manager = PHAssetResourceManager.default()
        let opts = PHAssetResourceRequestOptions()
        opts.isNetworkAccessAllowed = true
        let signal = DispatchSemaphore(value:0)
        var hash = SHA256()
        var count: Int64 = 0
        var problem: Failure? = nil
        let lock = NSLock()
        let request = manager.requestData(for:resource,options:opts,dataReceivedHandler:{ data in
            lock.lock(); defer { lock.unlock() }
            if expected != nil { hash.update(data:data) }; count += Int64(data.count)
        },completionHandler:{ error in
            lock.lock()
            if let error = error as NSError? {
                problem = error.code == NSURLErrorNotConnectedToInternet ? .offline : .cloud
            } else if let expected = expected, Data(hash.finalize()) != expected { problem = .verify }
            lock.unlock(); signal.signal()
        })
        if signal.wait(timeout:.now() + (resource.type == .video ? 900 : 120)) == .timedOut {
            manager.cancelDataRequest(request); throw Failure.timeout
        }
        if let problem = problem { throw problem }
        guard count > 0 else { throw Failure.verify }
        return count
    }
    private static func prepare(_ mode: String, _ asset: PHAsset, _ strong: Bool, _ phase: @escaping (String)->Void, _ out: @escaping (Prepared) -> Void) {
        switch mode {
        case "live":
            guard asset.mediaSubtypes.contains(.photoLive) else { out(.noGain); return }
            imageData(asset) { data, uti, issue in
                if let issue = issue { out(.problem(issue)); return }
                phase("convert")
                guard let data = data else { out(.failed); return }
                let ext = uti.flatMap { UTType($0)?.preferredFilenameExtension } ?? "heic"
                let url = tempFile(ext)
                do { try data.write(to: url); out(.file(url)) } catch { discard(url); out(.failed) }
            }
        case "jpg":
            guard asset.mediaType == .image, !asset.mediaSubtypes.contains(.photoLive) else { out(.noGain); return }
            imageData(asset) { data, uti, issue in
                if let issue = issue { out(.problem(issue)); return }
                phase("convert")
                autoreleasepool {
                    guard let data = data, let uti = uti, let type = UTType(uti),
                          let source = CGImageSourceCreateWithData(data as CFData, nil) else { out(.failed); return }
                    // déjà en HEIC (ou autre) : rien à gagner
                    guard type.conforms(to: .jpeg) || type.conforms(to: .png) else { out(.noGain); return }
                    let url = tempFile("heic")
                    guard CGImageSourceGetCount(source) == 1, let dest = CGImageDestinationCreateWithURL(url as CFURL, UTType.heic.identifier as CFString, 1, nil) else { discard(url); out(.failed); return }
                    CGImageDestinationAddImageFromSource(dest, source, 0, [kCGImageDestinationLossyCompressionQuality: 0.8] as CFDictionary)
                    if CGImageDestinationFinalize(dest) { out(.file(url)) } else { discard(url); out(.failed) }
                }
            }
        default:
            guard asset.mediaType == .video else { out(.noGain); return }
            exportVideo(asset, strong, phase, out)
        }
    }

    /// Photo en pleine qualité (téléchargée depuis iCloud si besoin), 90 s maximum.
    private static func imageData(_ asset: PHAsset, _ done: @escaping (Data?, String?, Failure?) -> Void) {
        let once = Once<(Data?, String?, Failure?)> { v in DispatchQueue.global(qos: .userInitiated).async { done(v.0, v.1, v.2) } }
        let options = PHImageRequestOptions()
        options.isNetworkAccessAllowed = true
        options.version = .current
        options.deliveryMode = .highQualityFormat
        let req = PHImageManager.default().requestImageDataAndOrientation(for: asset, options: options) { data, uti, _, info in
            let error = info?[PHImageErrorKey] as? NSError
            let issue: Failure? = data != nil ? nil : (error?.code == NSURLErrorNotConnectedToInternet ? .offline : (info?[PHImageResultIsInCloudKey] as? Bool == true ? .cloud : .unavailable))
            once.call((data, uti, issue)) }
        DispatchQueue.global().asyncAfter(deadline: .now() + 90) {
            PHImageManager.default().cancelImageRequest(req)
            once.call((nil, nil, .timeout))
        }
    }


    private static func exportVideo(_ asset: PHAsset, _ strong: Bool, _ phase: @escaping (String)->Void, _ out: @escaping (Prepared)->Void) {
        let options = PHVideoRequestOptions()
        options.isNetworkAccessAllowed = true
        options.version = .current
        options.deliveryMode = .highQualityFormat
        let received = Once<AVAsset?> { av in
            DispatchQueue.global(qos:.userInitiated).async {
                guard av != nil else { out(.problem(.cloud)); return }
                phase("convert")
                let preset = strong ? AVAssetExportPreset1280x720 : AVAssetExportPresetHEVC1920x1080
                guard let av = av, let session = AVAssetExportSession(asset:av,presetName:preset),
                      session.supportedFileTypes.contains(.mov) else { out(.failed); return }
                let url = tempFile("mov")
                session.outputURL = url; session.outputFileType = .mov
                let deadline = DispatchWorkItem { [weak session] in session?.cancelExport() }
                DispatchQueue.global().asyncAfter(deadline:.now()+1800,execute:deadline)
                session.exportAsynchronously {
                    deadline.cancel()
                    let movie = AVURLAsset(url:url)
                    guard session.status == .completed,
                          av.tracks(withMediaType:.audio).isEmpty || !movie.tracks(withMediaType:.audio).isEmpty,
                          !av.tracks(withMediaType:.video).contains(where:{ $0.hasMediaCharacteristic(.containsHDRVideo) }) || movie.tracks(withMediaType:.video).contains(where:{ $0.hasMediaCharacteristic(.containsHDRVideo) })
                    else { discard(url); out(.failed); return }
                    out(.file(url))
                }
            }
        }
        let req = PHImageManager.default().requestAVAsset(forVideo:asset,options:options) { av,_,_ in received.call(av) }
        DispatchQueue.global().asyncAfter(deadline:.now()+240) {
            received.call(nil); PHImageManager.default().cancelImageRequest(req)
        }
    }
    private static func createOne(_ asset: PHAsset, _ url: URL, _ pair: Pair) throws -> Pair {
        var p = pair
        let ok: Bool = waitFor { complete in
            let albums = PHAssetCollection.fetchAssetCollectionsContaining(asset, with:.album, options:nil)
            var created: String?
            PHPhotoLibrary.shared().performChanges({
                let request = PHAssetCreationRequest.forAsset()
                let opts = PHAssetResourceCreationOptions()
                if let name = PHAssetResource.assetResources(for:asset).first?.originalFilename {
                    let stem = (name as NSString).deletingPathExtension as NSString
                    opts.originalFilename = stem.appendingPathExtension(url.pathExtension.uppercased()) ?? name
                }
                request.addResource(with:asset.mediaType == .video ? .video : .photo,fileURL:url,options:opts)
                request.creationDate = asset.creationDate
                request.location = asset.location
                request.isFavorite = asset.isFavorite
                if let placeholder = request.placeholderForCreatedAsset {
                    created = placeholder.localIdentifier
                    albums.enumerateObjects { album,_,_ in
                        if album.canPerform(.addContent) {
                            PHAssetCollectionChangeRequest(for:album)?.addAssets([placeholder] as NSArray)
                        }
                    }
                }
            },completionHandler:{ success,_ in
                if success { p.new = created ?? "" }
                complete(success)
            })
        }
        guard ok else { try drop(p); throw Failure.save }
        guard !p.new.isEmpty else { throw Failure.verify }
        try put(p)
        return p
    }
    // A crash between creation and verification may leave a known pair.
    // Re-check the exact bytes before offering any action. Unknown IDs stay blocked.
    private static func recover() throws {
        for var p in Array(ledger.values) where !p.verified && !p.new.isEmpty && !p.digest.isEmpty {
            guard let original = assets([p.old]).first, let copy = assets([p.new]).first,
                  p.modified != nil, original.modificationDate == p.modified,
                  copy.modificationDate != nil, original.mediaType == copy.mediaType,
                  copy.mediaType == .video || (copy.pixelWidth == original.pixelWidth && copy.pixelHeight == original.pixelHeight),
                  (try? check(p,copy)) != nil else { continue }
            p.verified = true; p.copyDate = copy.modificationDate
            try put(p)
        }
    }
    private static func active() throws {
        guard DispatchQueue.main.sync(execute:{ UIApplication.shared.applicationState == .active }) else { throw Failure.interrupted }
        let status = PHPhotoLibrary.authorizationStatus(for:.readWrite)
        guard status == .authorized || status == .limited else { throw Failure.access }
    }
    private static func convert(_ id:String, _ mode:String, _ strong:Bool, _ job:String,
                                _ stage:@escaping (String)->Void) throws -> [String:Any] {
        try active()
        guard ledger[id] == nil, !job.isEmpty, ["jpg","bigvid","live"].contains(mode) else { throw Failure.pending }
        guard let asset = assets([id]).first else { throw Failure.unavailable }
        guard (mode == "bigvid") == (asset.mediaType == .video),
              (mode == "live") == asset.mediaSubtypes.contains(.photoLive) else { throw Failure.format }
        let resources = PHAssetResource.assetResources(for:asset)
        guard !resources.contains(where:{ $0.type == .adjustmentData || $0.type == .alternatePhoto }),
              !asset.mediaSubtypes.contains(.videoHighFrameRate), !asset.mediaSubtypes.contains(.videoTimelapse),
              !asset.isHidden, asset.burstIdentifier == nil else { throw Failure.format }
        stage("fetch")
        let before = try originalBytes(asset)
        try active()
        if let available = try? FileManager.default.temporaryDirectory.resourceValues(forKeys:[.volumeAvailableCapacityForImportantUsageKey]).volumeAvailableCapacityForImportantUsage,
           available < before + 32_000_000 { throw Failure.storage }
        stage("fetch")
        let result: Prepared = waitFor { callback in prepare(mode,asset,strong,stage,callback) }
        switch result {
        case .failed: throw Failure.conversion
        case .problem(let error): throw error
        case .noGain: throw Failure.format
        case .file(let url):
            defer { discard(url) }
            stage("verify")
            try validate(url,asset:asset)
            let after = fileSize(url)
            guard Double(after) < Double(before)*0.9 else { return ["noGain":[id],"before":before,"after":after] }
            var p = Pair(old:id,job:job,before:before,modified:asset.modificationDate,after:after,digest:try readDigest(url))
            try active()
            stage("save")
            try put(p)
            p = try createOne(asset,url,p)
            stage("read")
            guard let copy = assets([p.new]).first, copy.mediaType == asset.mediaType,
                  copy.mediaType == .video || (copy.pixelWidth == asset.pixelWidth && copy.pixelHeight == asset.pixelHeight)
                  else { throw Failure.verify }
            do { try check(p,copy) } catch { throw Failure.verify }
            guard copy.modificationDate != nil, p.modified != nil else { throw Failure.verify }
            p.verified = true; p.copyDate = copy.modificationDate
            try put(p)
            return ["created":1,"before":before,"after":after,"new":p.new]
        }
    }

    private static func writableAlbums(_ asset: PHAsset) -> Set<String> {
        var ids = Set<String>()
        PHAssetCollection.fetchAssetCollectionsContaining(asset,with:.album,options:nil).enumerateObjects { album,_,_ in
            if album.canPerform(.addContent) { ids.insert(album.localIdentifier) }
        }
        return ids
    }

    private static func finish(_ undo:Bool, _ expected:[String], _ stage:@escaping (String)->Void) throws -> [String:Any] {
        try active()
        let selected = Set(expected)
        let rows = ledger.values.filter { selected.contains($0.new) }
        guard !rows.isEmpty, Set(rows.map{$0.job}).count == 1, rows.count == expected.count, Set(rows.map{$0.new}) == Set(expected),
              Set(expected).count == rows.count, Set(expected).isDisjoint(with:ledger.keys) else { throw Failure.pending }
        var victims:[PHAsset] = []
        var dates:[String:Date] = [:]
        for (index,p) in rows.enumerated() {
            try active()
            stage("review \(index+1)/\(rows.count)")
            guard let original = assets([p.old]).first, let copy = assets([p.new]).first,
                  let originalDate = original.modificationDate, let copyDate = copy.modificationDate,
                  original.mediaType == copy.mediaType else { throw Failure.unavailable }
            if undo {
                guard try originalBytes(original) == p.before else { throw Failure.unavailable }
                guard p.verified, copyDate == p.copyDate, originalDate == p.modified else { throw Failure.verify }
            } else {
                guard p.verified, p.saved > 0, originalDate == p.modified, copyDate == p.copyDate,
                      original.isFavorite == copy.isFavorite, !original.isHidden, !copy.isHidden,
                      original.canPerform(.delete),
                      writableAlbums(original).isSubset(of:writableAlbums(copy)) else { throw Failure.verify }
                try check(p,copy)
            }
            dates[p.old] = originalDate; dates[p.new] = copyDate
            victims.append(undo ? copy : original)
        }
        try active()
        let latest = assets(Array(dates.keys))
        guard latest.count == dates.count, latest.allSatisfy({ dates[$0.localIdentifier] == $0.modificationDate }) else { throw Failure.verify }
        stage("confirm")
        let ok: Bool = waitFor { complete in
            PHPhotoLibrary.shared().performChanges({
                PHAssetChangeRequest.deleteAssets(victims as NSArray)
            },completionHandler:{ ok,_ in complete(ok) })
        }
        guard ok else { throw Failure.cancelled }
        let gain = undo ? 0 : rows.reduce(Int64(0)) { $0 + $1.saved }
        for p in rows { try drop(p) }
        return ["done":true,"count":rows.count,"saved":gain]
    }

    static func space(_ action:String, _ payload:[String:Any], _ stage:@escaping (String)->Void,
                      _ reply:@escaping (Bool,Any)->Void) {
        guard !busy else { reply(false,"pending"); return }
        busy = true
        jobs.async {
            let emit: (String)->Void = { text in DispatchQueue.main.async { stage(text) } }
            var response:[String:Any] = [:]
            do {
                try loadJournal()
                let ids = payload["ids"] as? [String] ?? []
                switch action {
                case "space.pending":
                    if payload["recover"] as? Bool == true { try recover() }
                    response = ["version":2,"count":ledger.count,"saved":potential,
                                "pairs":ledger.values.map { p -> [String:Any] in
                        ["old":p.old,"new":p.new,"verified":p.verified,"job":p.job,"before":p.before,"after":p.after]
                    }]
                case "space.lot":
                    guard ids.count == 1 else { throw Failure.format }
                    response = try convert(ids[0],payload["mode"] as? String ?? "",payload["strong"] as? Bool ?? false,
                                           payload["job"] as? String ?? "",emit)
                case "space.finish","space.undo":
                    guard payload["confirmed"] as? Bool == true else { throw Failure.cancelled }
                    response = try finish(action == "space.undo",ids,emit)
                default: throw Failure.format
                }
            } catch {
                response = ["error":(error as? Failure)?.rawValue ?? "journal"]
            }
            DispatchQueue.main.async { busy = false; reply(true,response) }
        }
    }
}
