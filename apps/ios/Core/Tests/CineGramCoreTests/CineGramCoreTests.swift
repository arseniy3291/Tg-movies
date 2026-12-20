import Testing
import Foundation
@testable import CineGramCore

final class FixtureProtocol:URLProtocol {
    override class func canInit(with request:URLRequest) -> Bool { true }
    override class func canonicalRequest(for request:URLRequest) -> URLRequest { request }
    override func startLoading() {
        let url = request.url!,path = url.path
        if url.host == "kinogo.la" && ["/search/Film + One", "/film.html"].contains(path) {
            let html = path == "/film.html" ? """
            <div id="dle-content">
              <ul class="player-tabs"><li>Смотреть онлайн</li><li>Плеер 2</li><li>Trailer</li></ul>
              <div id="preroll"><div class="box">
                <iframe data-src="" src="https://player.example/first"></iframe>
                <iframe data-src="https://player.example/second"></iframe>
                <iframe src="https://player.example/preview"></iframe>
              </div></div>
            </div>
            """ : """
            <div id="dle-content">
              <div class="movie"><div class="shortstorytitle"><h2><a href="/old.html">Film + One (1990)</a></h2></div></div>
              <div class="movie"><div class="shortstorytitle"><h2><a href="/film.html">Film + One (2020)</a></h2></div></div>
            </div>
            """
            client?.urlProtocol(self, didReceive: HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil,
                                headerFields: ["Content-Type": "text/html"])!, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: Data(html.utf8))
            client?.urlProtocolDidFinishLoading(self)
            return
        }
        if path == "/poster.png" {
            client?.urlProtocol(self, didReceive: HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: ["Content-Type": "image/png"])!, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: Data([137, 80, 78, 71]))
            client?.urlProtocolDidFinishLoading(self)
            return
        }
        let card = #"{"kinopoiskId":1254840,"nameRu":"Киберсталкер","nameOriginal":"Stalk","year":2019,"posterUrl":"https://st.kp.yandex.net/poster.jpg","ratingKinopoisk":7.2,"genres":[{"genre":"триллер"}]}"#
        let body:String
        if path.contains("collections") { body = "{\"items\":[\(card)]}" }
        else if path.contains("staff") { body = "[]" }
        else if path.contains("/films/1254840") { body = card }
        else { body = "{\"films\":[\(card)]}" }
        guard request.value(forHTTPHeaderField:"X-API-KEY") == "test-key" else { client?.urlProtocol(self,didFailWithError:URLError(.userAuthenticationRequired));return }
        client?.urlProtocol(self,didReceive:HTTPURLResponse(url:url,statusCode:200,httpVersion:nil,headerFields:["Content-Type":"application/json"])!,cacheStoragePolicy:.notAllowed)
        client?.urlProtocol(self,didLoad:Data(body.utf8));client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}
}
struct CineGramCoreTests {
    @Test func seasonCatalogueSeparatesFutureEpisodes() throws {
        let data = Data(#"{"items":[{"number":1,"episodes":[{"episodeNumber":1,"releaseDate":"2020-01-01"},{"episodeNumber":5,"releaseDate":"2020-01-02"},{"episodeNumber":8,"releaseDate":"2099-01-01"}]}]}"#.utf8)
        let seasons = CinemaAPI.seasonCatalogue(data)
        #expect(seasons.count == 1)
        #expect(seasons[0]["episodes"] as? [Int] == [1, 5])
        #expect(seasons[0]["unreleased"] as? [Int] == [8])
    }

    @Test func lookupRetriesInterruptedGETWithinBudget() async throws {
        let url = URL(string: "https://example.test/search")!
        var attempts = 0
        let (data, _) = try await CinemaAPI.lookupData(URLRequest(url: url), deadline: Date().addingTimeInterval(6)) { request in
            attempts += 1
            #expect(request.timeoutInterval > 0 && request.timeoutInterval <= 6)
            if attempts == 1 { throw URLError(.networkConnectionLost) }
            return (Data([1]), HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: nil)!)
        }
        #expect(data == Data([1]))
        #expect(attempts == 2)
    }

    @Test func lookupStopsOnTimeoutOrPermanentFailure() async {
        let url = URL(string: "https://example.test/search")!
        for (code, expected) in [(URLError.Code.timedOut, 2), (.secureConnectionFailed, 1), (.cancelled, 1)] {
            var attempts = 0
            do {
                _ = try await CinemaAPI.lookupData(URLRequest(url: url), deadline: Date().addingTimeInterval(15)) { _ in
                    attempts += 1
                    throw URLError(code)
                }
                Issue.record("Expected lookup to fail")
            } catch { #expect((error as? URLError)?.code == code) }
            #expect(attempts == expected)
        }
    }

    @Test func lookupDoesNotRetryHTTPRefusal() async throws {
        let url = URL(string: "https://example.test/search")!
        var attempts = 0
        let (_, response) = try await CinemaAPI.lookupData(URLRequest(url: url), deadline: Date().addingTimeInterval(10)) { _ in
            attempts += 1
            return (Data(), HTTPURLResponse(url: url, statusCode: 403, httpVersion: nil, headerFields: nil)!)
        }
        #expect((response as? HTTPURLResponse)?.statusCode == 403)
        #expect(attempts == 1)
    }

    @Test func testSignedHLSKeysAndSegments() {
        let input = "#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"../key?token=a%2Fb\"\nseg.ts?token=x%2Fy\n"
        let result = PlayerRewrite.hls(input,base:"https://cdn.example/show/master.m3u8",ref:"https://player.example/embed/1")
        let decoded = result.removingPercentEncoding!
        expectTrue(decoded.contains("url=https://cdn.example/key?token=a%2Fb"))
        expectTrue(decoded.contains("url=https://cdn.example/show/seg.ts?token=x%2Fy"))
        expectTrue(decoded.contains("ref=https://player.example/embed/1"))
    }
    @Test func testCSSSpritesKeepFragmentOutsideQuery() {
        let result = PlayerRewrite.css("a{mask:url(#local)}b{background:url(../icons.svg#gear)}",base:"https://player.example/css/main.css",ref:"https://player.example/embed/1")
        expectTrue(result.contains("url(#local)"));expectTrue(result.contains("&sub=1#gear"))
        expectTrue(result.removingPercentEncoding!.contains("url=https://player.example/icons.svg"))
    }
    @Test func testInlineKeysRemainEmbedded() {
        let body = "#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"data:application/octet-stream;base64,AAAA\""
        expectEqual(PlayerRewrite.hls(body,base:"https://cdn.example/list",ref:"https://player.example/"),body)
    }
    @Test func testHTMLInstallsShieldAndPreservesScriptLiterals() throws {
        let html = #"<html><head><script src="https://doubleclick.net/ad.js"></script><script>var url='https://player.example/api';</script></head><body><video src="/film.mp4"></video></body></html>"#
        let shield = "<script data-name=\"test-shield\">window.original="+PlayerRewrite.jsonString(PlayerRewrite.sourceToken)+";</script>"
        let result = try PlayerRewrite.html(html,target:"https://player.example/embed/1",shield:shield)
        expectFalse(result.contains("doubleclick.net"));expectTrue(result.contains("test-shield"))
        expectFalse(result.contains(PlayerRewrite.sourceToken));expectTrue(result.contains("var url='https://player.example/api';"))
        expectTrue(result.contains("playsinline"));expectTrue(result.contains("api/player-proxy"))
    }
    @Test func testPlayerScriptsKeepOperatorsAndQueryStrings() throws {
        let code = #"if (a && b < 3) { play("https://media.example/?a=1&b=2"); }"#
        let html = "<script>\(code)</script><script>const options = {ads: adsConfig};\(code)</script>"
        let page = try PlayerRewrite.html(html, target: "https://player.example/embed", shield: "")
        expectEqual(page.components(separatedBy: code).count, 3)
        expectTrue(page.contains("ads: {}"))
    }
    @Test func testProxyPreservesRawPOSTAndAuthRange() async throws {
        let api = CinemaAPI(resources:URL(fileURLWithPath:"/tmp"),metadataKey:"test-key",shield:"")
        let body = Data(#""signed-payload""#.utf8)
        let req = LocalRequest(method:"POST",target:"/api/player-proxy?url=https%3A%2F%2Fplayer.example%2Fapi&ref=https%3A%2F%2Fplayer.example%2Fembed",headers:["borth":"token","range":"bytes=12-","content-type":"application/json"],body:body)
        let response = await api.handle(req)
        let upstream = try requireValue(response.proxy)
        expectEqual(upstream.httpMethod,"POST");expectEqual(upstream.httpBody,body)
        expectEqual(upstream.value(forHTTPHeaderField:"Borth"),"token")
        expectEqual(upstream.value(forHTTPHeaderField:"Range"),"bytes=12-")
        expectEqual(upstream.value(forHTTPHeaderField:"Referer"),"https://player.example/embed")
    }
    @Test func testCatalogAndMovieMatchFrontendContract() async throws {
        let config = URLSessionConfiguration.ephemeral;config.protocolClasses = [FixtureProtocol.self]
        let api = CinemaAPI(resources:URL(fileURLWithPath:"/tmp"),metadataKey:"test-key",shield:"",session:URLSession(configuration:config))
        let popular = await api.handle(LocalRequest(target:"/api/popular?type=series"))
        let cards = try requireValue(JSONSerialization.jsonObject(with:popular.data) as? [[String:Any]])
        expectEqual(cards.first?["id"] as? String,"1254840");expectEqual(cards.first?["rating"] as? String,"7.2")
        let search = await api.handle(LocalRequest(target:"/api/search?q=Stalk&page=2"))
        expectEqual(search.status, 200)
        let results = try requireValue(JSONSerialization.jsonObject(with: search.data) as? [[String: Any]])
        expectEqual(results.first?["originalTitle"] as? String, "Stalk")
        let detail = await api.handle(LocalRequest(target:"/api/movie?url=%2Fmovie%2F1254840"))
        let movie = try requireValue(JSONSerialization.jsonObject(with:detail.data) as? [String:Any])
        expectEqual(movie["title"] as? String,"Киберсталкер");expectNotNil(movie["videoSources"])
    }
    @Test func testConfiguredDirectMediaMatchesPlayerContract() async throws {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: file) }
        let catalogue = #"{"123":[{"name":"CineGram","type":"hls","streams":[{"url":"https://media.example/episode.m3u8","season":2,"episode":5,"quality":"1080p","translation":"Оригинал","download":true},{"url":"http://media.example/insecure.m3u8"},{"url":"https://user:password@media.example/file.mp4"}]}]}"#
        try Data(catalogue.utf8).write(to: file)
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [FixtureProtocol.self]
        let api = CinemaAPI(resources: URL(fileURLWithPath: "/tmp"), metadataKey: "test-key", shield: "",
                            mediaCatalogue: file, session: URLSession(configuration: configuration))
        let response = await api.handle(LocalRequest(target: "/api/video-sources?id=123&title=Fixture"))
        expectEqual(response.status, 200)
        let result = try requireValue(JSONSerialization.jsonObject(with: response.data) as? [String: Any])
        let entries = try requireValue(result["sources"] as? [[String: Any]])
        let streams = try requireValue(entries.first?["streams"] as? [[String: Any]])
        expectEqual(streams.count, 1)
        expectEqual(streams.first?["url"] as? String, "https://media.example/episode.m3u8")
        expectEqual(streams.first?["type"] as? String, "hls")
        expectEqual(streams.first?["season"] as? Int, 2)
        expectEqual(streams.first?["episode"] as? Int, 5)
        expectEqual(streams.first?["quality"] as? String, "1080p")
        expectTrue(streams.first?["downloadUrl"] == nil)
    }
    @Test func testMovieLookupKeepsSecondProviderWhenFirstFails() async throws {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [FixtureProtocol.self]
        let api = CinemaAPI(resources: URL(fileURLWithPath: "/tmp"), metadataKey: "test-key", shield: "",
                            session: URLSession(configuration: config))
        let request = LocalRequest(target: "/api/video-sources?title=&originalTitle=Film+%2B+One&year=2020")
        let response = await api.handle(request)
        let result = try requireValue(JSONSerialization.jsonObject(with: response.data) as? [String: Any])
        let sources = try requireValue(result["sources"] as? [[String: Any]])
        expectEqual(result["lookupStatus"] as? String, "available")
        expectEqual(result["kinogoUrl"] as? String, "https://kinogo.la/film.html")
        expectEqual(sources.compactMap { $0["name"] as? String }, ["Kinogo · Плеер 2", "Kinogo · Смотреть онлайн", "Kinogo · Trailer"])
        expectEqual(sources.last?["trailer"] as? Bool, true)
        expectTrue(sources.first?["url"] as? String == PlayerRewrite.proxyURL("https://player.example/second", ref: "https://kinogo.la/"))
    }
    @Test func testSourceFailureIsNotReportedAsMissingMovie() async throws {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [FixtureProtocol.self]
        let api = CinemaAPI(resources: URL(fileURLWithPath: "/tmp"), metadataKey: "test-key", shield: "", session: URLSession(configuration: config))
        let response = await api.handle(LocalRequest(target: "/api/video-sources?id=123&title=Fixture"))
        let result = try requireValue(JSONSerialization.jsonObject(with: response.data) as? [String: Any])
        expectEqual(result["lookupStatus"] as? String, "unavailable")
        expectEqual((result["sources"] as? [[String: Any]])?.count, 0)
    }
    @Test func testLocalServerServesBundledUIForMovieRoutes() async throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at:directory.appendingPathComponent("public"),withIntermediateDirectories:true)
        try Data("<title>CineGram fixture</title>".utf8).write(to:directory.appendingPathComponent("public/index.html"))
        defer { try? FileManager.default.removeItem(at:directory) }
        let server = LocalServer(resources:directory,metadataKey:"test-key",shield:"")
        try await withCheckedThrowingContinuation { (continuation:CheckedContinuation<Void,Error>) in
            do { try server.start { continuation.resume(with:$0) } } catch { continuation.resume(throwing:error) }
        }
        defer { server.stop() }
        let (data,response) = try await URLSession.shared.data(from:URL(string:LocalServer.origin+"/movie/1254840")!)
        expectEqual((response as? HTTPURLResponse)?.statusCode,200);expectTrue(String(decoding:data,as:UTF8.self).contains("CineGram fixture"))
    }
    @Test func testTraversalCannotReadOutsideBundledAssets() async throws {
        let api = CinemaAPI(resources:URL(fileURLWithPath:"/tmp"),metadataKey:"test-key",shield:"")
        let response = await api.handle(LocalRequest(target:"/%2e%2e/private-file"))
        expectEqual(response.status,400)
    }
    @Test func testSuccessfulPosterIsCacheable() async {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [FixtureProtocol.self]
        let api = CinemaAPI(resources: URL(fileURLWithPath: "/tmp"), metadataKey: "test-key", shield: "", session: URLSession(configuration: config))
        let response = await api.handle(LocalRequest(target: "/api/image?url=https%3A%2F%2Fst.kinopoisk.ru%2Fposter.png"))
        expectEqual(response.status, 200)
        expectEqual(response.mime, "image/png")
        expectEqual(response.headers["Cache-Control"], "private, max-age=3600")
        expectEqual(response.data, Data([137, 80, 78, 71]))
    }
    @Test func testPrivateDestinationsAreRejected() {
        for value in ["http://player.example/","https://127.0.0.1/","https://10.0.0.1/","https://localhost/","https://[::1]/"] { expectFalse(PlayerRewrite.validRemote(URL(string:value)!)) }
        expectTrue(PlayerRewrite.validRemote(URL(string:"https://cdn.example/film.m3u8")!))
    }
}

private func expectTrue(_ value:Bool,sourceLocation:SourceLocation = #_sourceLocation) { #expect(value,sourceLocation:sourceLocation) }
private func expectFalse(_ value:Bool,sourceLocation:SourceLocation = #_sourceLocation) { #expect(!value,sourceLocation:sourceLocation) }
private func expectEqual<T:Equatable>(_ lhs:T,_ rhs:T,sourceLocation:SourceLocation = #_sourceLocation) { #expect(lhs == rhs,sourceLocation:sourceLocation) }
private func expectNotNil<T>(_ value:T?,sourceLocation:SourceLocation = #_sourceLocation) { #expect(value != nil,sourceLocation:sourceLocation) }
private func requireValue<T>(_ value:T?,sourceLocation:SourceLocation = #_sourceLocation) throws -> T { try #require(value,sourceLocation:sourceLocation) }
