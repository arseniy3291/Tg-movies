import Foundation
import SwiftSoup

enum CinemaError: LocalizedError {
    case message(String)
    var errorDescription: String? { if case .message(let message) = self { return message }; return nil }
}

private enum LookupFailure: String, Error {
    case unavailable, denied, offline, timeout, secureConnection

    static func classify(_ error: Error) -> Self {
        if let failure = error as? Self { return failure }
        guard let error = error as? URLError else { return .unavailable }
        switch error.code {
        case .notConnectedToInternet: return .offline
        case .timedOut: return .timeout
        case .secureConnectionFailed, .serverCertificateUntrusted, .serverCertificateHasBadDate,
             .serverCertificateHasUnknownRoot, .serverCertificateNotYetValid: return .secureConnection
        default: return .unavailable
        }
    }
}

actor CinemaAPI {
    let shield: String
    private let resources: URL
    private let mediaCatalogue: URL?
    private let key: String
    private let session: URLSession
    private var cache: [URL: (Date, Data)] = [:]
    private var cacheBytes = 0
    private var inFlight: [URL: Task<Data, Error>] = [:]
    private let metadataOrigin = "https://kinopoiskapiunofficial.tech"
    private let hd = "https://lv.hdrezka.inc", kg = "https://kinogo.la"
    init(resources: URL, metadataKey: String, shield: String, mediaCatalogue: URL? = nil, session: URLSession? = nil) {
        self.resources = resources; key = metadataKey; self.shield = shield; self.mediaCatalogue = mediaCatalogue
        let config = URLSessionConfiguration.ephemeral; config.timeoutIntervalForRequest = 25
        self.session = session ?? URLSession(configuration: config)
    }
    func handle(_ request: LocalRequest) async -> LocalResponse {
        do {
            let q = request.query
            if request.path == "/api/player-proxy" { return try proxy(request) }
            if request.path == "/api/image" || request.path == "/api/hdrezka/image" {
                let raw = request.path == "/api/image" ? q["url",default:""] : hd + q["path",default:""]
                guard let url = URL(string:raw), url.scheme == "https", let host = url.host,
                      host.hasSuffix(".kinopoisk.ru") || ["kinopoiskapiunofficial.tech","lv.hdrezka.inc"].contains(host) else { throw CinemaError.message("Недопустимый постер") }
                var upstream = URLRequest(url:url); upstream.setValue("Mozilla/5.0",forHTTPHeaderField:"User-Agent")
                if host == "kinopoiskapiunofficial.tech" { upstream.setValue(key,forHTTPHeaderField:"X-API-KEY") }
                // The catalogue shows many posters from the same host. Reuse
                // the session's connections instead of opening a session per poster.
                let (data, response) = try await session.data(for: upstream)
                guard let http = response as? HTTPURLResponse,
                      http.statusCode == 200, let mime = http.mimeType, mime.hasPrefix("image/"),
                      data.count <= 8 * 1024 * 1024 else { return .json(["error": "Постер недоступен"], status: 502) }
                return LocalResponse(mime: mime, data: data, headers: ["Cache-Control": "private, max-age=3600"])
            }
            if request.path == "/api/video-sources" {
                let configured = try MediaCatalogue.sources(for: q["id", default: ""], from: mediaCatalogue)
                if configured.contains(where: { $0["trailer"] as? Bool != true }) {
                    return .json(["sources": configured])
                }
                let titles = [q["title"], q["originalTitle"]].compactMap { $0?.trimmingCharacters(in: .whitespacesAndNewlines) }
                guard let title = titles.first(where: { !$0.isEmpty }) else {
                    return .json(["error": "Требуется название фильма"], status: 400)
                }
                return .json(await sources(title: title, year: String(q["year", default: ""].prefix(4))))
            }
            if request.path == "/api/movie" { return try await movie(q["id", default: q["url", default: ""]]) }
            if ["/api/popular", "/api/discover", "/api/search"].contains(request.path) {
                guard let path = try Catalog.path(for: request) else { return .json([] as [String]) }
                let response = try await Catalog.cards(from: fetch(metadataOrigin + path, metadata: true))
                guard request.path != "/api/search", var cards = try JSONSerialization.jsonObject(with: response.data) as? [[String: Any]] else { return response }
                let year = Calendar.current.component(.year, from: Date())
                await withTaskGroup(of: (Int, [String: Any]?).self) { group in
                    for (index, card) in cards.enumerated() {
                        guard Int(String(describing: card["year"] ?? "")) == year,
                              (card["rating"] as? String ?? "").isEmpty,
                              (card["productionStatus"] as? String ?? "").isEmpty,
                              (card["releaseDate"] as? String ?? "").isEmpty,
                              let id = card["id"] as? String, id.allSatisfy(\.isNumber) else { continue }
                        group.addTask {
                            do {
                                let data = try await self.fetch(self.metadataOrigin + "/api/v2.2/films/" + id, metadata: true)
                                return (index, try JSONSerialization.jsonObject(with: data) as? [String: Any])
                            } catch { return (index, nil) }
                        }
                    }
                    for await (index, detail) in group {
                        guard let detail else { continue }
                        for key in ["productionStatus", "releaseDate", "premiereDate", "premiereRu"] {
                            if let value = detail[key] as? String, !value.isEmpty {
                                cards[index][key == "premiereDate" || key == "premiereRu" ? "releaseDate" : key] = value
                            }
                        }
                    }
                }
                return .json(cards)
            }
            if request.path.hasPrefix("/api/") { return .json(["error":"Неизвестный API"],status:404) }
            let name = request.path == "/" ? "index.html" : String(request.path.dropFirst())
            guard !name.contains(".."), !name.contains("\\"), !name.contains("\0") else { return .json(["error":"Invalid path"],status:400) }
            let candidate = resources.appendingPathComponent("public").appendingPathComponent(name)
            let file = FileManager.default.fileExists(atPath:candidate.path) ? candidate : resources.appendingPathComponent("public/index.html")
            let mime = ["js":"application/javascript", "css":"text/css", "svg":"image/svg+xml", "png":"image/png", "jpg":"image/jpeg"][file.pathExtension] ?? "text/html; charset=utf-8"
            return LocalResponse(mime:mime,data:try Data(contentsOf:file))
        } catch { return .json(["error":"Не удалось загрузить данные: " + error.localizedDescription],status:502) }
    }
    // Only the two GETs used to locate a player are eligible for a retry.
    // The search and detail page share the same deadline, below the UI timeout.
    static func lookupData(_ request: URLRequest, deadline: Date,
                           send: (URLRequest) async throws -> (Data, URLResponse)) async throws -> (Data, URLResponse) {
        var next = request
        for attempt in 0...1 {
            try Task.checkCancellation()
            let remaining = deadline.timeIntervalSinceNow
            guard remaining > 0 else { throw URLError(.timedOut) }
            next.timeoutInterval = min(remaining, attempt == 0 ? 8 : 5)
            do { return try await send(next) }
            catch let error as URLError {
                guard attempt == 0, request.httpMethod == "GET", deadline.timeIntervalSinceNow > 1,
                      [.timedOut, .networkConnectionLost, .cannotConnectToHost, .cannotFindHost, .dnsLookupFailed].contains(error.code)
                else { throw error }
                try await Task.sleep(nanoseconds: 350_000_000)
            }
        }
        throw URLError(.timedOut)
    }

    private func fetch(_ raw: String, metadata: Bool = false, deadline: Date? = nil) async throws -> Data {
        guard let url = URL(string: raw) else { throw CinemaError.message("Неверный адрес") }
        if let hit = cache[url], Date().timeIntervalSince(hit.0) < 120 { return hit.1 }
        if let pending = inFlight[url] { return try await pending.value }

        var request = URLRequest(url: url)
        request.setValue("Mozilla/5.0", forHTTPHeaderField: "User-Agent")
        if metadata {
            request.setValue(key, forHTTPHeaderField: "X-API-KEY")
        } else {
            request.timeoutInterval = 8
            request.setValue("ru,en;q=0.8", forHTTPHeaderField: "Accept-Language")
        }
        let pending = Task { [session, request] in
            let (data, response): (Data, URLResponse)
            if let deadline {
                (data, response) = try await Self.lookupData(request, deadline: deadline) { try await session.data(for: $0) }
                if let http = response as? HTTPURLResponse, [401, 403].contains(http.statusCode) { throw LookupFailure.denied }
                guard !data.isEmpty else { throw LookupFailure.unavailable }
            } else {
                (data, response) = try await session.data(for: request)
            }
            guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
                throw CinemaError.message("Источник вернул HTTP \((response as? HTTPURLResponse)?.statusCode ?? 0)")
            }
            guard data.count <= 8 * 1024 * 1024 else { throw CinemaError.message("Ответ слишком большой") }
            return data
        }
        inFlight[url] = pending
        defer { inFlight[url] = nil }
        let data = try await pending.value
        cacheBytes -= cache.removeValue(forKey: url)?.1.count ?? 0
        let limit = 16 * 1024 * 1024
        while cacheBytes + data.count > limit || cache.count >= 100 {
            guard let oldest = cache.min(by: { $0.value.0 < $1.value.0 })?.key,
                  let evicted = cache.removeValue(forKey: oldest) else { break }
            cacheBytes -= evicted.1.count
        }
        cache[url] = (Date(), data)
        cacheBytes += data.count
        return data
    }

    private func movie(_ raw: String) async throws -> LocalResponse {
        let id = raw.components(separatedBy: "/").last ?? ""
        if id.hasPrefix("hd_") { return .json(try await hdMovie(id)) }
        guard !id.isEmpty, id.utf8.allSatisfy({ (48...57).contains($0) }) else {
            throw CinemaError.message("Неверный ID фильма")
        }
        async let staff = try? fetch(metadataOrigin + "/api/v1/staff?filmId=" + id, metadata: true)
        let film = try await fetch(metadataOrigin + "/api/v2.2/films/" + id, metadata: true)
        let response = try await Catalog.movie(id: id, film: film, staff: staff)
        guard let metadata = try JSONSerialization.jsonObject(with: film) as? [String: Any],
              metadata["serial"] as? Bool == true || ["TV_SERIES", "MINI_SERIES", "TV_SHOW"].contains(metadata["type"] as? String ?? ""),
              var movie = try JSONSerialization.jsonObject(with: response.data) as? [String: Any] else { return response }
        if let data = try? await fetch(metadataOrigin + "/api/v2.2/films/" + id + "/seasons", metadata: true) {
            movie["seasons"] = Self.seasonCatalogue(data)
        }
        return .json(movie)
    }

    static func seasonCatalogue(_ data: Data, now: Date = Date()) -> [[String: Any]] {
        guard let result = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let items = result["items"] as? [[String: Any]] else { return [] }
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = TimeZone(identifier: "Europe/Moscow")
        formatter.dateFormat = "yyyy-MM-dd"
        let today = formatter.string(from: now)
        return items.compactMap { season -> (Int, [String: Any])? in
            guard let number = season["number"] as? Int, number >= 0,
                  let rows = season["episodes"] as? [[String: Any]] else { return nil }
            var released = Set<Int>(), unreleased = Set<Int>()
            for row in rows {
                guard let episode = row["episodeNumber"] as? Int, episode > 0 else { continue }
                if let date = row["releaseDate"] as? String,
                   date.range(of: #"^\d{4}-\d{2}-\d{2}$"#, options: .regularExpression) != nil, date > today {
                    unreleased.insert(episode)
                } else { released.insert(episode) }
            }
            return (number, ["number": number, "episodes": released.subtracting(unreleased).sorted(), "unreleased": unreleased.sorted()])
        }.sorted { $0.0 < $1.0 }.map { $0.1 }
    }
    private func hdMovie(_ id:String) async throws -> [String:Any] {
        var encoded = String(id.dropFirst(3)).replacingOccurrences(of:"-",with:"+").replacingOccurrences(of:"_",with:"/")
        encoded += String(repeating:"=",count:(4-encoded.count%4)%4)
        guard let data = Data(base64Encoded:encoded),let path = String(data:data,encoding:.utf8),path.range(of:"^/(filmy|serialy|multfilmy|anime)/[0-9]+-[a-z0-9-]+\\.html$",options:.regularExpression) != nil else { throw CinemaError.message("Неверная карточка") }
        let doc = try SwiftSoup.parse(String(decoding:await fetch(hd+path),as:UTF8.self),hd)
        var result:[String:Any] = ["id":id,"provider":"hdrezka","url":"/movie/"+id,"title":try doc.select(".innerPost h1").text(),"description":try doc.select(".postText").text(),"poster":try doc.select(".postImg img").first()?.attr("abs:src") ?? "","videoSources":[]]
        for row in try doc.select(".post__info tr") {
            let label = try row.select("td").first()?.text() ?? "",value = try row.select("td").last()?.text() ?? ""
            for (match,key) in [("Дата выхода","year"),("Жанр","genre"),("Страна","countries"),("Режиссер","directors"),("Время","length")] where label.contains(match) { result[key] = value }
        };return result
    }
    private func sources(title:String,year:String) async -> [String:Any] {
        async let hdr = findSources(title:title,year:year,base:hd,provider:"hdrezka")
        async let kng = findSources(title:title,year:year,base:kg,provider:"kinogo")
        let (h,k) = await (hdr,kng)
        let order = ["Kinogo · Плеер 2","HDRezka · Плеер 3","Kinogo · Смотреть онлайн","HDRezka · Смотреть онлайн","HDRezka · Плеер 1"]
        func rank(_ s:[String:Any]) -> Int { (s["trailer"] as? Bool) == true ? 99 : order.firstIndex(of:s["name"] as? String ?? "") ?? 90 }
        let rows = (k.0+h.0).enumerated().sorted { rank($0.element) == rank($1.element) ? $0.offset < $1.offset : rank($0.element) < rank($1.element) }.map(\.element)
        let hasVideo = rows.contains { ($0["trailer"] as? Bool) != true }
        let failures = [h.2, k.2].compactMap { $0 }
        let status = hasVideo ? "available" : (failures.isEmpty ? "notFound" : "unavailable")
        var result: [String:Any] = ["sources": rows, "hdrezkaUrl": h.1, "kinogoUrl": k.1, "lookupStatus": status]
        if !hasVideo, let cause = [LookupFailure.offline, .secureConnection, .timeout, .denied].first(where: failures.contains) {
            result["lookupError"] = cause.rawValue
        }
        return result
    }
    private func norm(_ s:String) -> String {
        s.lowercased().replacingOccurrences(of:"ё",with:"е").replacingOccurrences(of:"\\([0-9]{4}[^)]*\\)",with:"",options:.regularExpression).replacingOccurrences(of:"[^a-zа-я0-9]+",with:" ",options:.regularExpression).trimmingCharacters(in:.whitespaces)
    }
    private func findSources(title:String,year:String,base:String,provider:String) async -> ([[String:Any]],String,LookupFailure?) {
        guard !title.isEmpty else { return ([],base,nil) }
        do {
            let deadline = Date().addingTimeInterval(17)
            let isHD = provider == "hdrezka"
            let search = base+(isHD ? "/index.php?do=search&subaction=search&story=" : "/search/")+PlayerRewrite.encode(title)
            let doc = try SwiftSoup.parse(String(decoding:await fetch(search, deadline: deadline),as:UTF8.self),base)
            guard try doc.select("#dle-content").first() != nil else { return ([], search, .unavailable) }
            let target = norm(title)
            guard !target.isEmpty else { return ([], search, nil) }
            var best:String?,score = 0
            for link in try doc.select(isHD ? "#dle-content .postTitle a" : "#dle-content .shortstorytitle h2 a") {
                let candidate = norm(try link.text())
                var value = candidate == target ? 10 : (!candidate.isEmpty && (candidate.contains(target) || target.contains(candidate)) ? 5 : 0)
                guard value > 0 else { continue }
                if let card = link.parents().array().first(where: { $0.hasClass(isHD ? "postItem":"movie") }),!year.isEmpty,try card.text().contains(year) { value += 4 }
                let href = try link.attr("abs:href")
                if value > score && href.hasPrefix(base+"/") { score = value;best = href }
            }
            guard let page = best else { return ([],search,nil) }
            let detail = try SwiftSoup.parse(String(decoding:await fetch(page, deadline: deadline),as:UTF8.self),page)
            let frames = try detail.select(isHD ? ".playerWrap .player-tabs [data-src], .playerWrap .player-container iframe" : "#preroll .box iframe")
            let tabs = try detail.select(".player-tabs li").array()
            var rows:[[String:Any]] = [],seen:Set<String> = []
            for (i,frame) in frames.enumerated() {
                let lazy = try frame.attr("data-src").trimmingCharacters(in: .whitespacesAndNewlines)
                let raw = try lazy.isEmpty ? frame.attr("src").trimmingCharacters(in: .whitespacesAndNewlines) : lazy
                guard !raw.isEmpty, let url = URL(string: raw, relativeTo: URL(string: page))?.absoluteURL,
                      PlayerRewrite.validRemote(url), seen.insert(url.absoluteString).inserted else { continue }
                let label = isHD ? (frame.tagName() == "iframe" ? "Смотреть онлайн":try frame.text()) : (i < tabs.count ? try tabs[i].text():"Плеер \(i+1)")
                let host = url.host?.lowercased() ?? ""
                let trailer = label.lowercased().contains("трейлер") || label.lowercased().contains("trailer")
                    || host == "youtube.com" || host.hasSuffix(".youtube.com") || host == "youtu.be"
                    || url.path.lowercased().contains("/trailer/")
                rows.append(["source":provider,"name":(isHD ? "HDRezka · ":"Kinogo · ")+label,"type":"iframe","url":trailer ? url.absoluteString:PlayerRewrite.proxyURL(url.absoluteString,ref:base + "/"),"directUrl":url.absoluteString,"trailer":trailer])
            };return (rows,page,nil)
        } catch { return ([], base, LookupFailure.classify(error)) }
    }
    private func proxy(_ request:LocalRequest) throws -> LocalResponse {
        let q = request.query,raw = q["url",default:""],ref = q["ref",default:hd+"/"]
        guard let url = URL(string:raw), PlayerRewrite.validRemote(url), let referer = URL(string:ref),PlayerRewrite.validRemote(referer) else { throw CinemaError.message("Недопустимый источник") }
        if PlayerRewrite.isAd(raw) { return LocalResponse(mime:"application/xml",data:Data("<VAST version=\"3.0\"></VAST>".utf8)) }
        guard ["GET","POST","HEAD"].contains(request.method) else { return .json(["error":"Method not allowed"],status:405) }
        var upstream = URLRequest(url:url);upstream.httpMethod = request.method
        if request.method == "POST" { upstream.httpBody = request.body }
        upstream.setValue(request.headers["user-agent"] ?? "Mozilla/5.0",forHTTPHeaderField:"User-Agent")
        upstream.setValue(request.headers["accept"] ?? "*/*", forHTTPHeaderField: "Accept")
        upstream.setValue("ru,en;q=0.8", forHTTPHeaderField: "Accept-Language")
        upstream.setValue(ref,forHTTPHeaderField:"Referer");upstream.setValue("https://"+referer.host!+(referer.port.map{":\($0)"} ?? ""),forHTTPHeaderField:"Origin")
        upstream.setValue("identity",forHTTPHeaderField:"Accept-Encoding")
        for name in ["content-type","range","if-range","borth","authorization","accepts-block","x-requested-with"] { if let value = request.headers[name] { upstream.setValue(value,forHTTPHeaderField:name) } }
        return LocalResponse(proxy:upstream)
    }
}
