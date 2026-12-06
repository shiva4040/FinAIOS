import UIKit
import WebKit

class ViewController: UIViewController, WKNavigationDelegate, WKScriptMessageHandler {
    private var webView: WKWebView!
    private var server: LocalHttpServer?
    private var started = false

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

        view.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            webView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
        ])

        let engine = FinaiosApiEngine()
        let localServer = LocalHttpServer(engine: engine)
        self.server = localServer
        localServer.start { [weak self] port in
            guard let self = self, port > 0, !self.started else { return }
            self.started = true
            DispatchQueue.main.async {
                if let url = URL(string: "http://127.0.0.1:\(port)/login") {
                    self.webView.load(URLRequest(url: url))
                }
            }
        }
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

    deinit {
        server?.stop()
    }
}
