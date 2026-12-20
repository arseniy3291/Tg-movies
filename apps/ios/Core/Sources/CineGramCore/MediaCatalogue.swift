import Foundation

/// Explicitly configured direct media that the catalogue operator is allowed to play.
enum MediaCatalogue {
    static func sources(for id: String, from file: URL?) throws -> [[String: Any]] {
        guard !id.isEmpty, let file, FileManager.default.fileExists(atPath: file.path) else { return [] }
        let attributes = try FileManager.default.attributesOfItem(atPath: file.path)
        guard (attributes[.size] as? NSNumber)?.intValue ?? 0 <= 1024 * 1024 else {
            throw CinemaError.message("Медиакаталог слишком большой")
        }
        let data = try Data(contentsOf: file)
        guard let catalogue = try JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            throw CinemaError.message("Неверный формат медиакаталога")
        }
        let entries = catalogue[id] as? [[String: Any]] ?? []
        return entries.compactMap { entry -> [String: Any]? in
            guard let type = entry["type"] as? String, ["video", "hls"].contains(type) else { return nil }
            let variants = entry["streams"] as? [[String: Any]] ?? [entry]
            let streams = variants.compactMap { normalize($0, defaultType: type) }
            guard !streams.isEmpty else { return nil }
            return ["name": entry["name"] as? String ?? "CineGram", "type": type,
                    "streams": streams, "trailer": entry["trailer"] as? Bool ?? false]
        }
    }

    private static func remoteURL(_ value: Any?) -> String? {
        guard let raw = value as? String, let url = URL(string: raw),
              url.scheme?.lowercased() == "https", let host = url.host, !host.isEmpty,
              url.user == nil, url.password == nil else { return nil }
        return url.absoluteString
    }

    private static func normalize(_ stream: [String: Any], defaultType: String) -> [String: Any]? {
        let type = stream["type"] as? String ?? defaultType
        guard ["video", "hls"].contains(type), let url = remoteURL(stream["url"]) else { return nil }
        var result: [String: Any] = ["url": url, "type": type]
        for field in ["version", "season", "episode", "translation", "quality"] {
            if let value = stream[field], value is String || value is NSNumber { result[field] = value }
        }
        if let subtitles = stream["subtitles"] as? [[String: Any]] {
            result["subtitles"] = subtitles.compactMap { item -> [String: Any]? in
                guard let url = remoteURL(item["url"]) else { return nil }
                return ["url": url, "language": item["language"] as? String ?? "ru",
                        "label": item["label"] as? String ?? "Субтитры"]
            }
        }
        if let segments = stream["segments"] as? [[String: Any]] {
            result["segments"] = segments.filter { item in
                guard let kind = item["kind"] as? String, ["intro", "credits"].contains(kind),
                      let start = item["start"] as? Double, let end = item["end"] as? Double else { return false }
                return start.isFinite && end.isFinite && start >= 0 && end > start
            }
        }
        if let thumbnails = stream["thumbnails"] as? [[String: Any]] {
            result["thumbnails"] = thumbnails.compactMap { item -> [String: Any]? in
                guard let url = remoteURL(item["url"]), let start = item["start"] as? Double,
                      let end = item["end"] as? Double, start.isFinite, end.isFinite,
                      start >= 0, end > start else { return nil }
                return ["url": url, "start": start, "end": end]
            }
        }
        return result
    }
}
