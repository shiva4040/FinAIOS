import UIKit
import WebKit

extension Notification.Name {
    static let finaiosDeepLink = Notification.Name("finaiosDeepLinkNotification")
}

class ViewController: UIViewController, WKNavigationDelegate, WKScriptMessageHandler {
    private var webView: WKWebView!
    private let cloudLoginURL = "https://finaios.vercel.app/login?mobile=ios"

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground

        let config = WKWebViewConfiguration()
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

        if let url = URL(string: cloudLoginURL) {
            webView.load(URLRequest(url: url))
        }
    }

    @objc private func onDeepLinkNotification(_ note: Notification) {
        guard let url = note.object as? URL else { return }
        handleDeepLink(url: url)
    }

    func handleDeepLink(url: URL) {
        var components = URLComponents(string: "https://finaios.vercel.app/login")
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
