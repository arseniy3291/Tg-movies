import SwiftUI
import WebKit
import CineGramCore

struct CinemaWebView: View {
    @State private var loading = true
    @State private var error: String?
    @State private var attempt = 0
    var body: some View {
        ZStack {
            CinemaBrowser(loading: $loading, error: $error).id(attempt)
            if let error {
                VStack(spacing: 20) {
                    Text("Не удалось открыть CineGram").font(.headline)
                    Text(error).multilineTextAlignment(.center)
                    Button("Повторить") { self.error = nil; loading = true; attempt += 1 }
                        .buttonStyle(.borderedProminent).tint(.red)
                }.padding().frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(Color.black).foregroundStyle(.white)
            } else if loading {
                ProgressView("Загрузка CineGram…").padding().background(Color.black.opacity(0.8))
                    .foregroundStyle(.white)
            }
        }
    }
}

private struct CinemaBrowser: UIViewRepresentable {
    @Binding var loading: Bool
    @Binding var error: String?
    func makeCoordinator() -> Coordinator { Coordinator(loading: $loading, error: $error) }
    func makeUIView(context:Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        let deviceClass = UIDevice.current.userInterfaceIdiom == .pad ? "cinegram-ipad" : "cinegram-iphone"
        let markDevice = WKUserScript(source: """
        (function() {
          window.cinegramNativeDevice = '\(deviceClass)';
          function mark() { document.documentElement.classList.add(window.cinegramNativeDevice); }
          if (document.documentElement) mark();
          else document.addEventListener('DOMContentLoaded', mark, { once: true });
        })();
        """, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        config.userContentController.addUserScript(markDevice)
        config.websiteDataStore = .default()
        config.allowsInlineMediaPlayback = true
        config.allowsPictureInPictureMediaPlayback = true
        config.allowsAirPlayForMediaPlayback = false
        // The user taps Watch before the asynchronous lookup. By the time the
        // embedded player probes its first frame, WebKit has lost that gesture.
        config.mediaTypesRequiringUserActionForPlayback = []
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        config.preferences.isElementFullscreenEnabled = true
        let view = WKWebView(frame:.zero,configuration:config)
        view.navigationDelegate = context.coordinator;view.uiDelegate = context.coordinator
        view.isOpaque = false;view.backgroundColor = .black;view.scrollView.backgroundColor = .black
        view.scrollView.contentInsetAdjustmentBehavior = .never
        view.allowsBackForwardNavigationGestures = true
        view.load(URLRequest(url:URL(string:LocalServer.origin)!))
        return view
    }
    func updateUIView(_ uiView:WKWebView,context:Context) {}
    final class Coordinator:NSObject,WKNavigationDelegate,WKUIDelegate {
        private var loading: Binding<Bool>
        private var error: Binding<String?>
        init(loading: Binding<Bool>, error: Binding<String?>) {
            self.loading = loading; self.error = error
        }
        func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
            print("CineGram: local page committed")
            loading.wrappedValue = false
        }
        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            loading.wrappedValue = false
            webView.evaluateJavaScript("JSON.stringify({ready:document.readyState,body:!!document.body,children:document.body?.children.length})") { result, _ in
                print("CineGram: page loaded \(result ?? "unknown")")
            }
        }
        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError failure: Error) { show(failure) }
        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError failure: Error) { show(failure) }
        private func show(_ failure: Error) {
            guard (failure as NSError).code != NSURLErrorCancelled else { return }
            print("CineGram: navigation failed \(failure)")
            loading.wrappedValue = false
            error.wrappedValue = failure.localizedDescription
        }
        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            loading.wrappedValue = false
            error.wrappedValue = "Процесс интерфейса завершился. Нажмите «Повторить»."
        }
        func webView(_ webView:WKWebView,decidePolicyFor navigationAction:WKNavigationAction,decisionHandler:@escaping(WKNavigationActionPolicy)->Void) {
            guard navigationAction.targetFrame?.isMainFrame == true else { decisionHandler(.allow);return }
            guard let url = navigationAction.request.url else { decisionHandler(.cancel);return }
            if url.scheme == "http" && url.host == "127.0.0.1" && url.port == 31849 { decisionHandler(.allow);return }
            if navigationAction.navigationType == .linkActivated && ["https","http"].contains(url.scheme ?? "") { UIApplication.shared.open(url) }
            decisionHandler(.cancel)
        }
        func webView(_ webView:WKWebView,createWebViewWith configuration:WKWebViewConfiguration,for navigationAction:WKNavigationAction,windowFeatures:WKWindowFeatures) -> WKWebView? {
            if navigationAction.navigationType == .linkActivated, let url = navigationAction.request.url,["https","http"].contains(url.scheme ?? "") { UIApplication.shared.open(url) }
            return nil
        }
        func webView(_ webView:WKWebView,requestMediaCapturePermissionFor origin:WKSecurityOrigin,initiatedByFrame frame:WKFrameInfo,type:WKMediaCaptureType,decisionHandler:@escaping(WKPermissionDecision)->Void) { decisionHandler(.deny) }
    }
}
