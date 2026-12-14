(function () {
  let nativePort = null;
  let cachedMeta = {
    appVersion: "2.2.4",
    appSignature: "",
    expectedSignature: "",
    signatureValid: true,
    apkStatus: JSON.stringify({
      status: "idle",
      progress: 0,
      downloaded_bytes: 0,
      total_bytes: 0,
      message: ""
    })
  };

  function injectPageBridge() {
    const script = document.createElement("script");
    script.textContent = `
      (function() {
        if (window.FinaiosNative && window.FinaiosNative.__isGeckoBridge) return;
        let _meta = ${JSON.stringify(cachedMeta)};
        window.addEventListener("finaios:meta-sync", function(ev) {
          if (ev && ev.detail) _meta = Object.assign({}, _meta, ev.detail);
        });
        window.addEventListener("finaios:screen-off-lock", function() {
          if (typeof window.__finaiosImmediateLockLogout === "function") {
            window.__finaiosImmediateLockLogout();
          }
        });
        window.FinaiosNative = {
          __isGeckoBridge: true,
          getAppVersion: function() { return _meta.appVersion || "2.2.4"; },
          getAppSignature: function() { return _meta.appSignature || ""; },
          getExpectedSignature: function() { return _meta.expectedSignature || ""; },
          isSignatureValid: function() { return Boolean(_meta.signatureValid); },
          getApkUpdateStatus: function() { return _meta.apkStatus || '{"status":"idle","progress":0}'; },
          downloadAndInstallApk: function(apkUrl) {
            window.postMessage({ __finaiosBridge: true, action: "downloadAndInstallApk", apkUrl: apkUrl }, "*");
            return JSON.stringify({ started: true, message: "Downloading FinAIOS update..." });
          },
          saveDownloadFile: function(base64Data, filename, mimeType) {
            window.postMessage({ __finaiosBridge: true, action: "saveDownloadFile", base64Data: base64Data, filename: filename, mimeType: mimeType }, "*");
            return "queued";
          },
          speak: function(text, lang) {
            window.postMessage({ __finaiosBridge: true, action: "speak", text: text, lang: lang }, "*");
          },
          stopSpeaking: function() {
            window.postMessage({ __finaiosBridge: true, action: "stopSpeaking" }, "*");
          }
        };
      })();
    `;
    (document.head || document.documentElement).prepend(script);
    script.remove();
  }

  function syncMetaToPage() {
    try {
      window.dispatchEvent(new CustomEvent("finaios:meta-sync", { detail: cachedMeta }));
    } catch (_) {}
  }

  try {
    nativePort = browser.runtime.connectNative("finaios_bridge");
    nativePort.onMessage.addListener((msg) => {
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "meta") {
        cachedMeta = Object.assign({}, cachedMeta, msg.data || {});
        syncMetaToPage();
      } else if (msg.type === "apkStatus") {
        cachedMeta.apkStatus = JSON.stringify(msg.data || {});
        syncMetaToPage();
      } else if (msg.type === "screenOffLock") {
        window.dispatchEvent(new CustomEvent("finaios:screen-off-lock"));
      }
    });
    nativePort.postMessage({ action: "init" });
  } catch (e) {
    // ignore if port unavailable
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || !data.__finaiosBridge || !nativePort) return;
    try {
      nativePort.postMessage(data);
    } catch (_) {}
  });

  injectPageBridge();
})();
