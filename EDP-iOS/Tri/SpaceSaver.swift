import AVFoundation
import ImageIO
import Photos
import UIKit
import UniformTypeIdentifiers

/// Gagner de la place sans perdre de souvenirs : Live Photos → photos fixes, JPG/PNG → HEIC, vidéos compressées.
///
/// Pensé pour des milliers de photos :
/// 1. l'appli envoie de petits lots ; pour chacun, on prépare les fichiers légers puis on crée les copies dans Photos
///    tout de suite (créer ne demande aucune confirmation) : le travail fait est gardé même si l'appli s'arrête ;
/// 2. chaque paire (original → copie) est notée sur le téléphone ;
/// 3. à la fin, UNE seule confirmation iOS supprime tous les originaux (ils vont dans « Supprimés récemment »).
/// Chaque étape a un délai maximum : une photo iCloud qui ne vient pas ne bloque plus la file.
extension PhotoLibrary {

    struct LotResult { var created = 0; var saved: Int64 = 0; var noGain: [String] = []; var failed: [String] = []; var error: String? }

    /// Paires en attente (original, copie, octets gagnés), gardées tant que les originaux n'ont pas été supprimés.
    private static let pendingKey = "tri.space.pending"
    static var pending: [[String: Any]] {
        get { UserDefaults.standard.array(forKey: pendingKey) as? [[String: Any]] ?? [] }
        set { UserDefaults.standard.set(newValue, forKey: pendingKey) }
    }
    static func pendingInfo() -> [String: Any] {
        let p = pending
        return ["count": p.count, "saved": p.reduce(Int64(0)) { $0 + (($1["saved"] as? NSNumber)?.int64Value ?? 0) }]
    }

    /// Poids total d'une photo dans la photothèque (toutes ses ressources : la vidéo d'une Live Photo comprise).
    static func bytes(_ asset: PHAsset) -> Int64 {
        PHAssetResource.assetResources(for: asset).reduce(Int64(0)) { sum, r in
            sum + ((r.value(forKey: "fileSize") as? NSNumber)?.int64Value ?? 0)
        }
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

    /// Ce que donne la préparation d'un élément.
    private enum Prepared { case file(URL), noGain, failed }

    // MARK: Un lot

    /// mode : "live", "jpg" ou "bigvid". Prépare chaque élément, puis crée toutes les copies d'un coup (sans confirmation).
    static func convertLot(mode: String, ids: [String], strong: Bool,
                           progress: @escaping (Int) -> Void, _ done: @escaping (LotResult) -> Void) {
        let list = assets(ids)
        var r = LotResult()
        // déjà supprimées entre-temps : on ne les propose plus
        let found = Set(list.map { $0.localIdentifier })
        r.failed = ids.filter { !found.contains($0) }
        var ready: [(PHAsset, URL)] = []

        func step(_ i: Int) {
            guard i < list.count else { create(ready, r, done); return }
            let asset = list[i]
            prepare(mode, asset, strong) { result in
                switch result {
                case .file(let url):
                    // on ne garde que si c'est vraiment plus léger (10 % au moins)
                    if Double(fileSize(url)) < Double(bytes(asset)) * 0.9 { ready.append((asset, url)) }
                    else { try? FileManager.default.removeItem(at: url); r.noGain.append(asset.localIdentifier) }
                case .noGain: r.noGain.append(asset.localIdentifier)
                case .failed: r.failed.append(asset.localIdentifier)
                }
                DispatchQueue.main.async { progress(i + 1) }
                DispatchQueue.global(qos: .userInitiated).async { step(i + 1) }
            }
        }
        DispatchQueue.global(qos: .userInitiated).async { step(0) }
    }

    private static func prepare(_ mode: String, _ asset: PHAsset, _ strong: Bool, _ out: @escaping (Prepared) -> Void) {
        switch mode {
        case "live":
            guard asset.mediaSubtypes.contains(.photoLive) else { out(.noGain); return }
            imageData(asset) { data, uti in
                guard let data = data else { out(.failed); return }
                let ext = uti.flatMap { UTType($0)?.preferredFilenameExtension } ?? "heic"
                let url = tempFile(ext)
                out((try? data.write(to: url)) != nil ? .file(url) : .failed)
            }
        case "jpg":
            guard asset.mediaType == .image, !asset.mediaSubtypes.contains(.photoLive) else { out(.noGain); return }
            imageData(asset) { data, uti in
                autoreleasepool {
                    guard let data = data, let uti = uti, let type = UTType(uti),
                          let source = CGImageSourceCreateWithData(data as CFData, nil) else { out(.failed); return }
                    // déjà en HEIC (ou autre) : rien à gagner
                    guard type.conforms(to: .jpeg) || type.conforms(to: .png) else { out(.noGain); return }
                    let url = tempFile("heic")
                    guard let dest = CGImageDestinationCreateWithURL(url as CFURL, UTType.heic.identifier as CFString, 1, nil) else { out(.failed); return }
                    CGImageDestinationAddImageFromSource(dest, source, 0, [kCGImageDestinationLossyCompressionQuality: 0.8] as CFDictionary)
                    out(CGImageDestinationFinalize(dest) ? .file(url) : .failed)
                }
            }
        default:
            guard asset.mediaType == .video else { out(.noGain); return }
            exportVideo(asset, strong, out)
        }
    }

    /// Photo en pleine qualité (téléchargée depuis iCloud si besoin), 90 s maximum.
    private static func imageData(_ asset: PHAsset, _ done: @escaping (Data?, String?) -> Void) {
        let once = Once<(Data?, String?)> { v in DispatchQueue.global(qos: .userInitiated).async { done(v.0, v.1) } }
        let options = PHImageRequestOptions()
        options.isNetworkAccessAllowed = true
        options.version = .current
        options.deliveryMode = .highQualityFormat
        let req = PHImageManager.default().requestImageDataAndOrientation(for: asset, options: options) { data, uti, _, _ in once.call((data, uti)) }
        DispatchQueue.global().asyncAfter(deadline: .now() + 90) {
            PHImageManager.default().cancelImageRequest(req)
            once.call((nil, nil))
        }
    }

    /// Vidéo recompressée (HEVC 1080p, ou 720p pour « plus léger ») : 4 min pour la récupérer, 15 min pour l'exporter.
    private static func exportVideo(_ asset: PHAsset, _ strong: Bool, _ out: @escaping (Prepared) -> Void) {
        let once = Once<Prepared>(out)
        let options = PHVideoRequestOptions()
        options.isNetworkAccessAllowed = true
        options.version = .current
        options.deliveryMode = .highQualityFormat
        let req = PHImageManager.default().requestAVAsset(forVideo: asset, options: options) { av, _, _ in
            let preset = strong ? AVAssetExportPreset1280x720 : AVAssetExportPresetHEVC1920x1080
            guard let av = av, let session = AVAssetExportSession(asset: av, presetName: preset) else { once.call(.failed); return }
            let url = tempFile("mov")
            session.outputURL = url
            session.outputFileType = .mov
            session.shouldOptimizeForNetworkUse = true
            DispatchQueue.global().asyncAfter(deadline: .now() + 900) { session.cancelExport() }
            session.exportAsynchronously { once.call(session.status == .completed ? .file(url) : .failed) }
        }
        DispatchQueue.global().asyncAfter(deadline: .now() + 240) {
            PHImageManager.default().cancelImageRequest(req)
            once.call(.failed)   // sans effet si la vidéo est déjà arrivée (l'export a son propre délai)
        }
    }

    /// Crée les copies (même date, lieu, favori, albums, nom) et note chaque paire. Aucune confirmation demandée.
    private static func create(_ items: [(PHAsset, URL)], _ base: LotResult, _ done: @escaping (LotResult) -> Void) {
        guard !items.isEmpty else { DispatchQueue.main.async { done(base) }; return }
        let albums: [[PHAssetCollection]] = items.map { item in
            var list: [PHAssetCollection] = []
            PHAssetCollection.fetchAssetCollectionsContaining(item.0, with: .album, options: nil).enumerateObjects { c, _, _ in
                if c.canPerform(.addContent) { list.append(c) }
            }
            return list
        }
        var newIds: [String?] = Array(repeating: nil, count: items.count)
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
                    newIds[index] = placeholder.localIdentifier
                    for album in albums[index] { PHAssetCollectionChangeRequest(for: album)?.addAssets([placeholder] as NSArray) }
                }
            }
        }, completionHandler: { ok, error in
            var r = base
            if ok {
                var p = pending
                for (index, (asset, file)) in items.enumerated() {
                    guard let n = newIds[index] else { continue }
                    p.append(["old": asset.localIdentifier, "new": n, "saved": max(0, bytes(asset) - fileSize(file))])
                    r.created += 1
                    r.saved += max(0, bytes(asset) - fileSize(file))
                }
                pending = p
            } else {
                r.error = error?.localizedDescription ?? "Photos n’a pas accepté les copies."
                r.failed += items.map { $0.0.localIdentifier }
            }
            for (_, file) in items { try? FileManager.default.removeItem(at: file) }
            DispatchQueue.main.async { done(r) }
        })
    }

    // MARK: Fin : une seule confirmation

    /// Supprime tous les originaux déjà copiés (ils vont dans « Supprimés récemment »).
    static func finishPending(_ done: @escaping (Bool, Int, Int64, String?) -> Void) {
        let p = pending
        let saved = p.reduce(Int64(0)) { $0 + (($1["saved"] as? NSNumber)?.int64Value ?? 0) }
        let olds = assets(p.compactMap { $0["old"] as? String })
        guard !olds.isEmpty else { pending = []; done(true, 0, 0, nil); return }
        PHPhotoLibrary.shared().performChanges({
            PHAssetChangeRequest.deleteAssets(olds as NSArray)
        }, completionHandler: { ok, error in
            if ok { pending = [] }
            let refused = (error as NSError?).map { $0.domain == "PHPhotosErrorDomain" && $0.code == 3072 } ?? false
            DispatchQueue.main.async { done(ok, ok ? olds.count : 0, ok ? saved : 0, ok || refused ? nil : error?.localizedDescription) }
        })
    }

    /// Changement d'avis : on retire les copies, les originaux restent comme avant.
    static func undoPending(_ done: @escaping (Bool) -> Void) {
        let news = assets(pending.compactMap { $0["new"] as? String })
        guard !news.isEmpty else { pending = []; done(true); return }
        PHPhotoLibrary.shared().performChanges({
            PHAssetChangeRequest.deleteAssets(news as NSArray)
        }, completionHandler: { ok, _ in
            if ok { pending = [] }
            DispatchQueue.main.async { done(ok) }
        })
    }
}
