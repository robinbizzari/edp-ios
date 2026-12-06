import AVFoundation
import ImageIO
import Photos
import UIKit
import UniformTypeIdentifiers

/// Gagner de la place sans perdre de souvenirs : Live Photos → photos fixes, JPG/PNG → HEIC, vidéos compressées.
/// Chaque photo est recréée (même date, lieu, favori, albums) puis l'originale part dans « Supprimés récemment »,
/// le tout en UNE confirmation iOS. Rien n'est remplacé si le nouveau fichier n'est pas plus léger.
extension PhotoLibrary {

    /// Poids total d'une photo dans la photothèque (toutes ses ressources : la vidéo d'une Live Photo comprise).
    static func bytes(_ asset: PHAsset) -> Int64 {
        PHAssetResource.assetResources(for: asset).reduce(Int64(0)) { sum, r in
            sum + ((r.value(forKey: "fileSize") as? NSNumber)?.int64Value ?? 0)
        }
    }

    private static func tempFile(_ ext: String) -> URL {
        FileManager.default.temporaryDirectory.appendingPathComponent("tri-\(UUID().uuidString).\(ext)")
    }

    /// Réponse « rien à gagner » d'une préparation (photo déjà en HEIC…) : notée comme déjà légère.
    private static let noGainURL = URL(fileURLWithPath: "/tri-no-gain")

    private static func fileSize(_ url: URL) -> Int64 {
        Int64((try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0)
    }

    /// Bilan d'un lot : fait (iOS a confirmé), nombre allégé, octets gagnés, photos déjà légères (à ne plus proposer), échecs.
    struct Result { var ok = true; var count = 0; var saved: Int64 = 0; var noGain: [String] = []; var failed = 0; var error: String? }

    /// Remplace chaque photo par son nouveau fichier.
    private static func replace(_ items: [(PHAsset, URL)], _ base: Result, _ done: @escaping (Result) -> Void) {
        guard !items.isEmpty else { DispatchQueue.main.async { done(base) }; return }
        let before = items.reduce(Int64(0)) { $0 + bytes($1.0) }
        let after = items.reduce(Int64(0)) { $0 + fileSize($1.1) }
        // albums de chaque photo, pour y remettre la nouvelle
        let albums: [[PHAssetCollection]] = items.map { item in
            var list: [PHAssetCollection] = []
            PHAssetCollection.fetchAssetCollectionsContaining(item.0, with: .album, options: nil).enumerateObjects { c, _, _ in
                if c.canPerform(.addContent) { list.append(c) }
            }
            return list
        }
        PHPhotoLibrary.shared().performChanges({
            for (index, (asset, file)) in items.enumerated() {
                let request = PHAssetCreationRequest.forAsset()
                let opts = PHAssetResourceCreationOptions()
                // même nom qu'avant, avec la bonne extension (IMG_1234.JPG → IMG_1234.HEIC)
                if let name = PHAssetResource.assetResources(for: asset).first?.originalFilename {
                    opts.originalFilename = ((name as NSString).deletingPathExtension as NSString).appendingPathExtension(file.pathExtension.uppercased()) ?? name
                }
                request.addResource(with: asset.mediaType == .video ? .video : .photo, fileURL: file, options: opts)
                request.creationDate = asset.creationDate
                request.location = asset.location
                request.isFavorite = asset.isFavorite
                if let placeholder = request.placeholderForCreatedAsset {
                    for album in albums[index] { PHAssetCollectionChangeRequest(for: album)?.addAssets([placeholder] as NSArray) }
                }
            }
            PHAssetChangeRequest.deleteAssets(items.map { $0.0 } as NSArray)
        }, completionHandler: { ok, error in
            for (_, file) in items { try? FileManager.default.removeItem(at: file) }
            var r = base
            r.ok = ok
            if ok { r.count = items.count; r.saved = max(0, before - after) }
            else if let e = error as NSError?, !(e.domain == "PHPhotosErrorDomain" && e.code == 3072) { r.error = e.localizedDescription }   // 3072 = l'utilisateur a refusé
            DispatchQueue.main.async { done(r) }
        })
    }

    /// Prépare les fichiers un par un (pour ne pas saturer la mémoire), puis remplace en une fois.
    private static func prepareEach(_ list: [PHAsset], progress: ((Int, Int) -> Void)?,
                                    make: @escaping (PHAsset, @escaping (URL?) -> Void) -> Void,
                                    _ done: @escaping ([(PHAsset, URL)], Result) -> Void) {
        var out: [(PHAsset, URL)] = []
        var r = Result()
        func step(_ i: Int) {
            guard i < list.count else { done(out, r); return }
            make(list[i]) { url in
                if url == noGainURL { r.noGain.append(list[i].localIdentifier) }
                else if let url = url {
                    // on ne garde que si c'est vraiment plus léger (10 % au moins) ; sinon on le note pour ne plus le proposer
                    if Double(fileSize(url)) < Double(bytes(list[i])) * 0.9 { out.append((list[i], url)) }
                    else { try? FileManager.default.removeItem(at: url); r.noGain.append(list[i].localIdentifier) }
                } else { r.failed += 1 }
                DispatchQueue.main.async { progress?(i + 1, list.count) }
                step(i + 1)
            }
        }
        step(0)
    }

    private static func imageData(_ asset: PHAsset, _ done: @escaping (Data?, String?) -> Void) {
        let options = PHImageRequestOptions()
        options.isNetworkAccessAllowed = true
        options.version = .current
        options.deliveryMode = .highQualityFormat
        PHImageManager.default().requestImageDataAndOrientation(for: asset, options: options) { data, uti, _, _ in done(data, uti) }
    }

    // MARK: Live Photos → photos fixes

    static func liveToStill(_ ids: [String], progress: ((Int, Int) -> Void)?, _ done: @escaping (Result) -> Void) {
        let list = assets(ids).filter { $0.mediaSubtypes.contains(.photoLive) }
        prepareEach(list, progress: progress, make: { asset, out in
            imageData(asset) { data, uti in
                guard let data = data else { out(nil); return }
                let ext = uti.flatMap { UTType($0)?.preferredFilenameExtension } ?? "heic"
                let url = tempFile(ext)
                out((try? data.write(to: url)) != nil ? url : nil)
            }
        }) { items, r in replace(items, r, done) }
    }

    // MARK: JPG / PNG → HEIC (même image, métadonnées gardées)

    static func toHEIC(_ ids: [String], progress: ((Int, Int) -> Void)?, _ done: @escaping (Result) -> Void) {
        let list = assets(ids).filter { $0.mediaType == .image && !$0.mediaSubtypes.contains(.photoLive) }
        prepareEach(list, progress: progress, make: { asset, out in
            imageData(asset) { data, uti in
                DispatchQueue.global(qos: .userInitiated).async {
                    guard let data = data, let uti = uti, let type = UTType(uti),
                          let source = CGImageSourceCreateWithData(data as CFData, nil) else { out(nil); return }
                    // déjà en HEIC : rien à faire, on ne la proposera plus
                    guard type.conforms(to: .jpeg) || type.conforms(to: .png) else { out(noGainURL); return }
                    let url = tempFile("heic")
                    guard let dest = CGImageDestinationCreateWithURL(url as CFURL, UTType.heic.identifier as CFString, 1, nil) else { out(nil); return }
                    CGImageDestinationAddImageFromSource(dest, source, 0, [kCGImageDestinationLossyCompressionQuality: 0.8] as CFDictionary)
                    out(CGImageDestinationFinalize(dest) ? url : nil)
                }
            }
        }) { items, r in replace(items, r, done) }
    }

    // MARK: Vidéos compressées (HEVC 1080p, ou 720p pour « forte »)

    static func compressVideos(_ ids: [String], strong: Bool, progress: ((Int, Int) -> Void)?, _ done: @escaping (Result) -> Void) {
        let list = assets(ids).filter { $0.mediaType == .video }
        prepareEach(list, progress: progress, make: { asset, out in
            let options = PHVideoRequestOptions()
            options.isNetworkAccessAllowed = true
            options.version = .current
            options.deliveryMode = .highQualityFormat
            PHImageManager.default().requestAVAsset(forVideo: asset, options: options) { av, _, _ in
                let preset = strong ? AVAssetExportPreset1280x720 : AVAssetExportPresetHEVC1920x1080
                guard let av = av, let session = AVAssetExportSession(asset: av, presetName: preset) else { out(nil); return }
                let url = tempFile("mov")
                session.outputURL = url
                session.outputFileType = .mov
                session.shouldOptimizeForNetworkUse = true
                session.exportAsynchronously {
                    out(session.status == .completed ? url : nil)
                }
            }
        }) { items, r in replace(items, r, done) }
    }
}
