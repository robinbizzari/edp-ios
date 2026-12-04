import AVFoundation
import ImageIO
import LocalAuthentication
import Photos
import UIKit

/// Coffre privé : des copies des photos dans l'appli (fichiers protégés par le chiffrement de l'iPhone),
/// visibles seulement après Face ID / code. Les originales quittent Photos (une confirmation iOS),
/// et peuvent y revenir avec « Remettre dans Photos ».
enum Vault {
    struct Item: Codable {
        var id: String
        var file: String
        var kind: String        // "i" ou "v"
        var date: Int64         // millisecondes
        var w: Int
        var h: Int
        var size: Int64
    }

    /// Ouvert jusqu'à ce que l'appli passe en arrière-plan.
    static var unlocked = false

    static var folder: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Coffre", isDirectory: true)
        if !FileManager.default.fileExists(atPath: base.path) {
            try? FileManager.default.createDirectory(at: base, withIntermediateDirectories: true,
                                                     attributes: [.protectionKey: FileProtectionType.complete])
        }
        return base
    }
    private static var indexURL: URL { folder.appendingPathComponent("index.json") }

    static func items() -> [Item] {
        guard let d = try? Data(contentsOf: indexURL) else { return [] }
        return (try? JSONDecoder().decode([Item].self, from: d)) ?? []
    }
    private static func save(_ list: [Item]) {
        if let d = try? JSONEncoder().encode(list) { try? d.write(to: indexURL, options: [.atomic, .completeFileProtection]) }
    }

    static func unlock(_ done: @escaping (Bool, String?) -> Void) {
        let context = LAContext()
        var error: NSError?
        guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &error) else {
            done(false, "Active un code sur ton iPhone pour utiliser le coffre."); return
        }
        context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "Ouvrir ton coffre Tri") { ok, _ in
            DispatchQueue.main.async { unlocked = ok; done(ok, ok ? nil : "Coffre non ouvert.") }
        }
    }

    static func list() -> [[String: Any]] {
        items().map { ["id": $0.id, "k": $0.kind, "d": $0.date, "w": $0.w, "h": $0.h, "size": $0.size] }
    }

    /// Copie les originaux dans le coffre puis les retire de Photos. Si tu annules la suppression, le coffre est remis comme avant.
    static func add(_ ids: [String], _ done: @escaping (Bool, Int) -> Void) {
        guard unlocked else { done(false, 0); return }
        let list = PhotoLibrary.assets(ids)
        var added: [Item] = []
        func step(_ i: Int) {
            guard i < list.count else { finish(); return }
            let asset = list[i]
            let video = asset.mediaType == .video
            let resources = PHAssetResource.assetResources(for: asset)
            guard let res = resources.first(where: { $0.type == (video ? .fullSizeVideo : .fullSizePhoto) })
                    ?? resources.first(where: { $0.type == (video ? .video : .photo) }) else { step(i + 1); return }
            let id = UUID().uuidString
            let ext = (res.originalFilename as NSString).pathExtension.lowercased()
            let name = "\(id).\(ext.isEmpty ? (video ? "mov" : "jpg") : ext)"
            let url = folder.appendingPathComponent(name)
            let options = PHAssetResourceRequestOptions()
            options.isNetworkAccessAllowed = true
            PHAssetResourceManager.default().writeData(for: res, toFile: url, options: options) { error in
                if error == nil {
                    try? FileManager.default.setAttributes([.protectionKey: FileProtectionType.complete], ofItemAtPath: url.path)
                    let size = Int64((try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0)
                    added.append(Item(id: id, file: name, kind: video ? "v" : "i",
                                      date: Int64((asset.creationDate ?? Date()).timeIntervalSince1970 * 1000),
                                      w: asset.pixelWidth, h: asset.pixelHeight, size: size))
                }
                step(i + 1)
            }
        }
        func finish() {
            guard !added.isEmpty else { DispatchQueue.main.async { done(false, 0) }; return }
            save(items() + added)
            PHPhotoLibrary.shared().performChanges({
                PHAssetChangeRequest.deleteAssets(list as NSArray)
            }, completionHandler: { ok, _ in
                if !ok {   // suppression refusée : on retire les copies, rien n'a bougé
                    let keep = Set(added.map(\.id))
                    for item in added { try? FileManager.default.removeItem(at: folder.appendingPathComponent(item.file)) }
                    save(items().filter { !keep.contains($0.id) })
                }
                DispatchQueue.main.async { done(ok, ok ? added.count : 0) }
            })
        }
        step(0)
    }

    /// Remet les photos dans Photos (même date) puis les retire du coffre.
    static func restore(_ ids: [String], _ done: @escaping (Bool, Int) -> Void) {
        guard unlocked else { done(false, 0); return }
        let wanted = Set(ids), chosen = items().filter { wanted.contains($0.id) }
        guard !chosen.isEmpty else { done(true, 0); return }
        PHPhotoLibrary.shared().performChanges({
            for item in chosen {
                let request = PHAssetCreationRequest.forAsset()
                request.addResource(with: item.kind == "v" ? .video : .photo, fileURL: folder.appendingPathComponent(item.file), options: nil)
                request.creationDate = Date(timeIntervalSince1970: Double(item.date) / 1000)
            }
        }, completionHandler: { ok, _ in
            if ok { remove(ids) }
            DispatchQueue.main.async { done(ok, ok ? chosen.count : 0) }
        })
    }

    /// Supprime pour de bon (l'interface demande confirmation avant).
    @discardableResult static func remove(_ ids: [String]) -> Int {
        let wanted = Set(ids), all = items()
        for item in all where wanted.contains(item.id) { try? FileManager.default.removeItem(at: folder.appendingPathComponent(item.file)) }
        save(all.filter { !wanted.contains($0.id) })
        return all.filter { wanted.contains($0.id) }.count
    }

    /// Image JPEG pour l'affichage (coffre ouvert seulement).
    static func jpeg(id: String, size: CGFloat) -> Data? {
        guard unlocked, let item = items().first(where: { $0.id == id }) else { return nil }
        let url = folder.appendingPathComponent(item.file)
        var image: UIImage?
        if item.kind == "v" {
            let generator = AVAssetImageGenerator(asset: AVURLAsset(url: url))
            generator.appliesPreferredTrackTransform = true
            generator.maximumSize = CGSize(width: size, height: size)
            if let cg = try? generator.copyCGImage(at: .zero, actualTime: nil) { image = UIImage(cgImage: cg) }
        } else if let data = try? Data(contentsOf: url), let source = CGImageSourceCreateWithData(data as CFData, nil),
                  let cg = CGImageSourceCreateThumbnailAtIndex(source, 0, [kCGImageSourceCreateThumbnailFromImageAlways: true,
                                                                          kCGImageSourceCreateThumbnailWithTransform: true,
                                                                          kCGImageSourceThumbnailMaxPixelSize: size] as CFDictionary) {
            image = UIImage(cgImage: cg)
        }
        return image?.jpegData(compressionQuality: 0.85)
    }

    static func fileURL(_ id: String) -> URL? {
        guard unlocked, let item = items().first(where: { $0.id == id }) else { return nil }
        return folder.appendingPathComponent(item.file)
    }
}
