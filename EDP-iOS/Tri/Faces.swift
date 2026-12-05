import Photos
import UIKit
import Vision

/// Qualité des visages (yeux ouverts, net, bien cadré) pour choisir la meilleure photo d'un groupe.
/// Analyse sur une image réduite (512 px), sur l'appareil, en arrière-plan. -1 = aucun visage.
enum Faces {
    static func quality(_ ids: [String], _ done: @escaping ([[String: Any]]) -> Void) {
        DispatchQueue.global(qos: .utility).async {
            let options = PHImageRequestOptions()
            options.isSynchronous = true
            options.deliveryMode = .highQualityFormat
            options.resizeMode = .fast
            options.isNetworkAccessAllowed = false
            var out: [[String: Any]] = []
            for asset in PhotoLibrary.assets(ids) where asset.mediaType == .image {
                var image: UIImage?
                PHImageManager.default().requestImage(for: asset, targetSize: CGSize(width: 512, height: 512), contentMode: .aspectFit, options: options) { img, _ in image = img }
                guard let cg = image?.cgImage else { continue }
                let request = VNDetectFaceCaptureQualityRequest()
                try? VNImageRequestHandler(cgImage: cg, options: [:]).perform([request])
                let scores = (request.results ?? []).compactMap { $0.faceCaptureQuality }.map(Double.init)
                out.append(["id": asset.localIdentifier, "q": scores.isEmpty ? -1 : scores.reduce(0, +) / Double(scores.count)])
            }
            DispatchQueue.main.async { done(out) }
        }
    }
}
