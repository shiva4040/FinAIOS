/**
 * Universal native-aware file download helper.
 * Saves directly into the real OS Downloads directory on Desktop (PyWebView),
 * Android WebView (MediaStore.Downloads), iOS WKWebView (Files/Share), or Browser.
 */

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function saveFileDownload(blobOrData, filename = 'finaios-export.dat', mimeType = 'application/octet-stream') {
  const safeName = String(filename || 'finaios-export.dat').replace(/[<>:"/\\|?*]+/g, '_').trim() || 'finaios-export.dat';
  const blob =
    blobOrData instanceof Blob
      ? blobOrData
      : new Blob([blobOrData], { type: mimeType });

  // 1. Desktop PyWebView Native Bridge -> writes straight to OS ~/Downloads folder
  if (typeof window !== 'undefined' && window.pywebview?.api?.save_download_file) {
    try {
      const buffer = await blob.arrayBuffer();
      const b64 = arrayBufferToBase64(buffer);
      const res = await window.pywebview.api.save_download_file(safeName, b64);
      if (res?.saved) {
        return { filename: res.filename || safeName, path: res.path, native: true, platform: 'desktop' };
      }
    } catch (err) {
      console.warn('Desktop native download bridge fallback:', err);
    }
  }

  // 2. Android WebView JavascriptInterface -> writes directly into MediaStore Downloads/FinAIOS
  if (typeof window !== 'undefined' && window.FinaiosNative?.saveDownloadFile) {
    try {
      const buffer = await blob.arrayBuffer();
      const b64 = arrayBufferToBase64(buffer);
      const savedPath = window.FinaiosNative.saveDownloadFile(b64, safeName, blob.type || mimeType);
      if (savedPath) {
        return { filename: safeName, path: savedPath, native: true, platform: 'android' };
      }
    } catch (err) {
      console.warn('Android native download bridge fallback:', err);
    }
  }

  // 3. iOS WKWebView messageHandler -> saves into Files / FinAIOS Downloads & shares
  if (typeof window !== 'undefined' && window.webkit?.messageHandlers?.finaiosDownload) {
    try {
      const buffer = await blob.arrayBuffer();
      const b64 = arrayBufferToBase64(buffer);
      window.webkit.messageHandlers.finaiosDownload.postMessage({
        filename: safeName,
        mimeType: blob.type || mimeType,
        base64: b64,
      });
      return { filename: safeName, path: `Files/FinAIOS/${safeName}`, native: true, platform: 'ios' };
    } catch (err) {
      console.warn('iOS native download bridge fallback:', err);
    }
  }

  // 4. Standard Web Browser Download (deferred ObjectURL revocation so slow reads never abort)
  const downloadUrl = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = downloadUrl;
  link.download = safeName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => {
    try {
      window.URL.revokeObjectURL(downloadUrl);
    } catch {}
  }, 30000);
  return { filename: safeName, path: `Downloads/${safeName}`, native: false, platform: 'web' };
}
