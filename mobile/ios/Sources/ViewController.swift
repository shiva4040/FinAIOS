import UIKit
import WebKit

extension Notification.Name {
    static let finaiosDeepLink = Notification.Name("finaiosDeepLinkNotification")
}

private final class FinaiosBundleSchemeHandler: NSObject, WKURLSchemeHandler {
    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url,
              let distRoot = Bundle.main.resourceURL?.appendingPathComponent("dist", isDirectory: true) else {
            urlSchemeTask.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        var relPath = url.path.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        if relPath.isEmpty || !relPath.contains(".") {
            relPath = "index.html"
        }
        var fileURL = distRoot.appendingPathComponent(relPath)
        if !FileManager.default.fileExists(atPath: fileURL.path) {
            fileURL = distRoot.appendingPathComponent("index.html")
        }
        guard let data = try? Data(contentsOf: fileURL) else {
            urlSchemeTask.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        let ext = fileURL.pathExtension.lowercased()
        let mime: String = {
            switch ext {
            case "html": return "text/html"
            case "js", "mjs": return "application/javascript"
            case "css": return "text/css"
            case "json": return "application/json"
            case "svg": return "image/svg+xml"
            case "png": return "image/png"
            case "jpg", "jpeg": return "image/jpeg"
            case "webp": return "image/webp"
            case "ico": return "image/x-icon"
            case "woff2": return "font/woff2"
            case "woff": return "font/woff"
            default: return "application/octet-stream"
            }
        }()
        let response = URLResponse(url: url, mimeType: mime, expectedContentLength: data.count, textEncodingName: "utf-8")
        urlSchemeTask.didReceive(response)
        urlSchemeTask.didReceive(data)
        urlSchemeTask.didFinish()
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {}
}

class ViewController: UIViewController, WKNavigationDelegate, WKScriptMessageHandler {
    private var webView: WKWebView!
    private let localLoginURL = "finaios-app://local/login?mobile=ios"
    private let cloudLoginURL = "https://finaios.vercel.app/login?mobile=ios"

    private var hasBundledDist: Bool {
        guard let distIndex = Bundle.main.resourceURL?.appendingPathComponent("dist/index.html") else {
            return false
        }
        return FileManager.default.fileExists(atPath: distIndex.path)
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground

        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(FinaiosBundleSchemeHandler(), forURLScheme: "finaios-app")
        config.websiteDataStore = .default()
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        config.allowsInlineMediaPlayback = true
        config.userContentController.add(self, name: "finaiosDownload")

        webView = WKWebView(frame: .zero, configuration: config)
        webView.translatesAutoresizingMaskIntoConstraints = false
        webView.navigationDelegate = self
        webView.isOpaque = false
        webView.backgroundColor = .systemBackground
        webView.scrollView.backgroundColor = .systemBackground
        webView.allowsBackForwardNavigationGestures = true
        webView.customUserAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"

        view.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            webView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
        ])

        NotificationCenter.default.addObserver(
            self,
            selector: #selector(onDeepLinkNotification(_:)),
            name: .finaiosDeepLink,
            object: nil
        )

        let startURL = hasBundledDist ? localLoginURL : cloudLoginURL
        if let url = URL(string: startURL) {
            webView.load(URLRequest(url: url))
        }
    }

    @objc private func onDeepLinkNotification(_ note: Notification) {
        guard let url = note.object as? URL else { return }
        handleDeepLink(url: url)
    }

    func handleDeepLink(url: URL) {
        let base = hasBundledDist ? "finaios-app://local/login" : "https://finaios.vercel.app/login"
        var components = URLComponents(string: base)
        let incoming = URLComponents(url: url, resolvingAgainstBaseURL: false)
        components?.percentEncodedQuery = incoming?.percentEncodedQuery
        components?.percentEncodedFragment = incoming?.percentEncodedFragment
        if let target = components?.url {
            DispatchQueue.main.async {
                self.webView.load(URLRequest(url: target))
            }
        }
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        if let url = navigationAction.request.url {
            if url.scheme == "finaios" {
                handleDeepLink(url: url)
                decisionHandler(.cancel)
                return
            }
            let s = url.absoluteString
            if (url.host?.contains("accounts.google.com") ?? false) || s.contains("/api/v1/auth/google/login") {
                UIApplication.shared.open(url)
                decisionHandler(.cancel)
                return
            }
        }
        decisionHandler(.allow)
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "finaiosDownload",
              let body = message.body as? [String: Any],
              let b64 = body["base64"] as? String,
              let data = Data(base64Encoded: b64) else { return }
        let rawName = (body["filename"] as? String ?? "finaios-export.dat")
        let safeName = URL(fileURLWithPath: rawName).lastPathComponent
        let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first!
        let dir = docs.appendingPathComponent("Downloads", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let targetUrl = dir.appendingPathComponent(safeName)
        do {
            try data.write(to: targetUrl, options: .atomic)
            DispatchQueue.main.async {
                let sheet = UIActivityViewController(activityItems: [targetUrl], applicationActivities: nil)
                sheet.popoverPresentationController?.sourceView = self.view
                self.present(sheet, animated: true)
            }
        } catch {
            // ignore write failure
        }
    }
}
