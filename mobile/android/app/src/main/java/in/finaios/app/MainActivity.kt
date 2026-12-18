package `in`.finaios.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.Dialog
import android.content.BroadcastReceiver
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.provider.Settings
import android.speech.tts.TextToSpeech
import android.util.Base64
import android.view.Gravity
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialException
import androidx.lifecycle.lifecycleScope
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewFeature
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.Locale

class MainActivity : AppCompatActivity() {

    companion object {
        private const val LOCAL_APP_ORIGIN = "https://appassets.androidplatform.net"
        private const val LOCAL_LOGIN_URL = "$LOCAL_APP_ORIGIN/login?mobile=android"
        private const val CLOUD_LOGIN_URL = "https://finaios.vercel.app/login?mobile=android"
    }

    private fun hasBundledDist(): Boolean {
        return try {
            assets.open("dist/index.html").use { true }
        } catch (_: Exception) {
            false
        }
    }

    private fun appStartUrl(): String = if (hasBundledDist()) LOCAL_LOGIN_URL else CLOUD_LOGIN_URL

    private fun mimeTypeFor(path: String): String {
        val lower = path.lowercase()
        return when {
            lower.endsWith(".html") -> "text/html"
            lower.endsWith(".js") || lower.endsWith(".mjs") -> "application/javascript"
            lower.endsWith(".css") -> "text/css"
            lower.endsWith(".json") -> "application/json"
            lower.endsWith(".svg") -> "image/svg+xml"
            lower.endsWith(".png") -> "image/png"
            lower.endsWith(".jpg") || lower.endsWith(".jpeg") -> "image/jpeg"
            lower.endsWith(".webp") -> "image/webp"
            lower.endsWith(".ico") -> "image/x-icon"
            lower.endsWith(".woff2") -> "font/woff2"
            lower.endsWith(".woff") -> "font/woff"
            else -> "application/octet-stream"
        }
    }

    private fun serveBundledAsset(urlPath: String): WebResourceResponse? {
        val clean = urlPath.trimStart('/')
        val candidate = if (clean.isEmpty() || !clean.contains('.')) "dist/index.html" else "dist/$clean"
        return try {
            val stream = assets.open(candidate)
            WebResourceResponse(mimeTypeFor(candidate), "UTF-8", stream)
        } catch (_: Exception) {
            if (clean.contains('.')) null else try {
                WebResourceResponse("text/html", "UTF-8", assets.open("dist/index.html"))
            } catch (_: Exception) {
                null
            }
        }
    }

    private lateinit var webView: WebView
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var pendingSpeechText: String? = null
    private var pendingSpeechLang: String = "en-IN"
    private var fileChooserCallback: ValueCallback<Array<Uri>>? = null
    private var pendingPermissionRequest: PermissionRequest? = null
    private var screenOffReceiver: BroadcastReceiver? = null
    @Volatile private var apkUpdateState: String = "idle"
    @Volatile private var apkUpdateProgress: Int = 0
    @Volatile private var apkDownloadedBytes: Long = 0L
    @Volatile private var apkTotalBytes: Long = 0L
    @Volatile private var apkUpdateMessage: String = ""
    @Volatile private var pendingApkFile: File? = null

    private val audioPermLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        val req = pendingPermissionRequest
        pendingPermissionRequest = null
        if (req != null) {
            if (granted) req.grant(req.resources) else req.deny()
        }
    }

    private val filePickerLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val cb = fileChooserCallback
        fileChooserCallback = null
        if (cb == null) return@registerForActivityResult
        if (result.resultCode == Activity.RESULT_OK) {
            val uri = result.data?.data
            cb.onReceiveValue(if (uri != null) arrayOf(uri) else emptyArray())
        } else {
            cb.onReceiveValue(emptyArray())
        }
    }

    inner class NativeDownloadBridge {
        @JavascriptInterface
        fun getAppVersion(): String {
            return try {
                packageManager.getPackageInfo(packageName, 0).versionName ?: BuildConfig.VERSION_NAME
            } catch (_: Exception) {
                BuildConfig.VERSION_NAME
            }
        }

        @JavascriptInterface
        fun getAppSignature(): String {
            return try {
                val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    PackageManager.GET_SIGNING_CERTIFICATES
                } else {
                    @Suppress("DEPRECATION")
                    PackageManager.GET_SIGNATURES
                }
                val pkgInfo = packageManager.getPackageInfo(packageName, flags)
                val sigBytes = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    pkgInfo.signingInfo?.apkContentsSigners?.firstOrNull()?.toByteArray()
                } else {
                    @Suppress("DEPRECATION")
                    pkgInfo.signatures?.firstOrNull()?.toByteArray()
                } ?: return ""
                val digest = MessageDigest.getInstance("SHA-256").digest(sigBytes)
                digest.joinToString("") { "%02X".format(it) }
            } catch (_: Exception) {
                ""
            }
        }

        @JavascriptInterface
        fun getExpectedSignature(): String = BuildConfig.EXPECTED_CERT_SHA256

        @JavascriptInterface
        fun isSignatureValid(): Boolean {
            val current = getAppSignature()
            return current.isNotBlank() && current.equals(BuildConfig.EXPECTED_CERT_SHA256, ignoreCase = true)
        }

        @JavascriptInterface
        fun saveAuthSession(accessToken: String, refreshToken: String) {
            try {
                getSharedPreferences("finaios_auth", Context.MODE_PRIVATE).edit()
                    .putString("access_token", accessToken)
                    .putString("refresh_token", refreshToken)
                    .apply()
            } catch (_: Exception) {
            }
        }

        @JavascriptInterface
        fun getAuthSession(): String {
            return try {
                val p = getSharedPreferences("finaios_auth", Context.MODE_PRIVATE)
                val access = p.getString("access_token", "") ?: ""
                val refresh = p.getString("refresh_token", "") ?: ""
                if (access.isBlank()) "" else JSONObject().apply {
                    put("access_token", access)
                    put("refresh_token", refresh)
                }.toString()
            } catch (_: Exception) {
                ""
            }
        }

        @JavascriptInterface
        fun clearAuthSession() {
            try {
                getSharedPreferences("finaios_auth", Context.MODE_PRIVATE).edit().clear().apply()
            } catch (_: Exception) {
            }
        }

        @JavascriptInterface
        fun startNativeGoogleSignIn(serverClientId: String) {
            val cid = serverClientId.trim()
            if (cid.isBlank()) return
            runOnUiThread {
                val cm = CredentialManager.create(this@MainActivity)
                val googleOption = GetGoogleIdOption.Builder()
                    .setServerClientId(cid)
                    .setFilterByAuthorizedAccounts(false)
                    .setAutoSelectEnabled(true)
                    .build()
                val req = GetCredentialRequest.Builder()
                    .addCredentialOption(googleOption)
                    .build()
                lifecycleScope.launch {
                    try {
                        val res = cm.getCredential(request = req, context = this@MainActivity)
                        val cred = res.credential
                        if (cred is CustomCredential &&
                            cred.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
                        ) {
                            val tokenCred = GoogleIdTokenCredential.createFrom(cred.data)
                            val quoted = JSONObject.quote(tokenCred.idToken)
                            webView.evaluateJavascript(
                                "window.__finaiosNativeGoogleResult && window.__finaiosNativeGoogleResult($quoted, null)",
                                null
                            )
                        } else {
                            webView.evaluateJavascript(
                                "window.__finaiosNativeGoogleResult && window.__finaiosNativeGoogleResult(null, 'Unsupported credential')",
                                null
                            )
                        }
                    } catch (e: GetCredentialException) {
                        val msg = JSONObject.quote(e.message ?: "Google Sign-In cancelled")
                        webView.evaluateJavascript(
                            "window.__finaiosNativeGoogleResult && window.__finaiosNativeGoogleResult(null, $msg)",
                            null
                        )
                    } catch (e: Exception) {
                        val msg = JSONObject.quote(e.message ?: "Google Sign-In failed")
                        webView.evaluateJavascript(
                            "window.__finaiosNativeGoogleResult && window.__finaiosNativeGoogleResult(null, $msg)",
                            null
                        )
                    }
                }
            }
        }

        @JavascriptInterface
        fun getApkUpdateStatus(): String {
            return JSONObject().apply {
                put("status", apkUpdateState)
                put("progress", apkUpdateProgress)
                put("downloaded_bytes", apkDownloadedBytes)
                put("total_bytes", apkTotalBytes)
                put("message", apkUpdateMessage)
            }.toString()
        }

        @JavascriptInterface
        fun downloadAndInstallApk(apkUrl: String): String {
            if (apkUrl.isBlank()) {
                return JSONObject().apply {
                    put("started", false)
                    put("message", "Invalid APK download URL.")
                }.toString()
            }
            if (apkUpdateState == "downloading") {
                return JSONObject().apply {
                    put("started", true)
                    put("message", apkUpdateMessage)
                }.toString()
            }
            apkUpdateState = "downloading"
            apkUpdateProgress = 0
            apkDownloadedBytes = 0L
            apkTotalBytes = 0L
            apkUpdateMessage = "Downloading FinAIOS update..."

            Thread {
                try {
                    val updatesDir = File(cacheDir, "updates").apply { mkdirs() }
                    val outFile = File(updatesDir, "FinAIOS-Update.apk")
                    if (outFile.exists()) outFile.delete()

                    var currentUrl = apkUrl
                    var conn: HttpURLConnection? = null
                    var redirects = 0
                    while (redirects < 6) {
                        val c = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                            instanceFollowRedirects = false
                            connectTimeout = 20000
                            readTimeout = 30000
                            setRequestProperty("User-Agent", "FinAIOS-Android/${BuildConfig.VERSION_NAME}")
                        }
                        val code = c.responseCode
                        if (code in 300..399) {
                            val loc = c.getHeaderField("Location")
                            c.disconnect()
                            if (loc.isNullOrBlank()) throw IllegalStateException("Redirect missing location")
                            currentUrl = loc
                            redirects++
                        } else {
                            conn = c
                            break
                        }
                    }

                    val activeConn = conn ?: throw IllegalStateException("Too many redirects")
                    if (activeConn.responseCode !in 200..299) {
                        throw IllegalStateException("HTTP ${activeConn.responseCode}")
                    }
                    val total = activeConn.contentLengthLong
                    apkTotalBytes = if (total > 0) total else 0L

                    activeConn.inputStream.use { input ->
                        FileOutputStream(outFile).use { output ->
                            val buf = ByteArray(16384)
                            var read: Int
                            var downloaded = 0L
                            while (input.read(buf).also { read = it } != -1) {
                                output.write(buf, 0, read)
                                downloaded += read
                                apkDownloadedBytes = downloaded
                                if (total > 0) {
                                    apkUpdateProgress = ((downloaded * 100L) / total).toInt().coerceIn(0, 99)
                                }
                            }
                            output.flush()
                        }
                    }
                    activeConn.disconnect()

                    if (!outFile.exists() || outFile.length() < 200_000L) {
                        throw IllegalStateException("Downloaded APK appears incomplete.")
                    }

                    apkUpdateProgress = 100
                    apkUpdateState = "installing"
                    apkUpdateMessage = "Opening Android package installer..."
                    runOnUiThread { launchApkInstaller(outFile) }
                } catch (e: Exception) {
                    apkUpdateState = "failed"
                    apkUpdateMessage = "Update download failed: ${e.message ?: "Network error"}"
                }
            }.start()

            return JSONObject().apply {
                put("started", true)
                put("message", apkUpdateMessage)
            }.toString()
        }

        @JavascriptInterface
        fun saveDownloadFile(base64Data: String, filename: String, mimeType: String): String {
            return try {
                val safeName = File(filename.ifBlank { "finaios_export.dat" }).name
                    .replace(Regex("[^a-zA-Z0-9._-]"), "_")
                val rawBytes = Base64.decode(base64Data, Base64.DEFAULT)
                val resolvedMime = mimeType.ifBlank { "application/octet-stream" }

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    val values = ContentValues().apply {
                        put(MediaStore.MediaColumns.DISPLAY_NAME, safeName)
                        put(MediaStore.MediaColumns.MIME_TYPE, resolvedMime)
                        put(MediaStore.MediaColumns.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/FinAIOS")
                    }
                    val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                        ?: return ""
                    contentResolver.openOutputStream(uri)?.use { out ->
                        out.write(rawBytes)
                    }
                    "Downloads/FinAIOS/$safeName"
                } else {
                    @Suppress("DEPRECATION")
                    val dlDir = File(
                        Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
                        "FinAIOS"
                    ).apply { mkdirs() }
                    val target = File(dlDir, safeName)
                    target.writeBytes(rawBytes)
                    target.absolutePath
                }
            } catch (_: Exception) {
                ""
            }
        }

        @JavascriptInterface
        fun speak(text: String, lang: String) {
            runOnUiThread {
                if (text.isBlank()) return@runOnUiThread
                if (!ttsReady) {
                    pendingSpeechText = text
                    pendingSpeechLang = lang
                    return@runOnUiThread
                }
                val locale = if (lang.lowercase().startsWith("hi")) Locale("hi", "IN") else Locale("en", "IN")
                val res = tts?.setLanguage(locale) ?: TextToSpeech.LANG_NOT_SUPPORTED
                if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                    tts?.setLanguage(Locale.getDefault())
                }
                tts?.setSpeechRate(0.96f)
                tts?.setPitch(1.0f)
                tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, "finaios_${System.currentTimeMillis()}")
            }
        }

        @JavascriptInterface
        fun stopSpeaking() {
            runOnUiThread {
                tts?.stop()
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        tts = TextToSpeech(this) { status ->
            ttsReady = (status == TextToSpeech.SUCCESS)
            val queued = pendingSpeechText
            if (ttsReady && !queued.isNullOrBlank()) {
                val queuedLang = pendingSpeechLang
                pendingSpeechText = null
                NativeDownloadBridge().speak(queued, queuedLang)
            }
        }

        webView = WebView(this)
        setContentView(webView)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            useWideViewPort = true
            loadWithOverviewMode = true
            userAgentString = (userAgentString ?: "").replace("; wv", "")
        }
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true)
        webView.addJavascriptInterface(NativeDownloadBridge(), "FinaiosNative")
        syncSystemThemeWithWebView()

        webView.setDownloadListener { url, _, _, _, _ ->
            if (!url.isNullOrBlank()) {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                } catch (_: Exception) {
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest?) {
                if (request == null) return
                runOnUiThread {
                    val needsAudio = request.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)
                    if (needsAudio && ContextCompat.checkSelfPermission(
                            this@MainActivity,
                            Manifest.permission.RECORD_AUDIO
                        ) != PackageManager.PERMISSION_GRANTED
                    ) {
                        pendingPermissionRequest = request
                        audioPermLauncher.launch(Manifest.permission.RECORD_AUDIO)
                    } else {
                        request.grant(request.resources)
                    }
                }
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                fileChooserCallback?.onReceiveValue(emptyArray())
                fileChooserCallback = filePathCallback
                val intent = try {
                    fileChooserParams?.createIntent() ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "*/*"
                    }
                } catch (_: Exception) {
                    Intent(Intent.ACTION_GET_CONTENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "*/*"
                    }
                }
                return try {
                    filePickerLauncher.launch(intent)
                    true
                } catch (_: Exception) {
                    fileChooserCallback = null
                    false
                }
            }
        }
        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView?,
                request: WebResourceRequest?
            ): WebResourceResponse? {
                val uri = request?.url ?: return null
                if (uri.host == "appassets.androidplatform.net") {
                    return serveBundledAsset(uri.path ?: "")
                }
                return super.shouldInterceptRequest(view, request)
            }

            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val uri = request?.url ?: return false
                val s = uri.toString()
                if (s.startsWith("finaios://")) {
                    handleDeepLink(uri)
                    return true
                }
                return false
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                if (request?.isForMainFrame == true) {
                    val offlineHtml = """
                        <!DOCTYPE html>
                        <html><head><meta name="viewport" content="width=device-width,initial-scale=1">
                        <style>
                          body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:#09090b;color:#f8fafc;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:24px;text-align:center}
                          .card{max-width:340px;background:#141417;border:1px solid rgba(255,255,255,.12);border-radius:20px;padding:28px 22px}
                          h2{margin:0 0 8px;font-size:20px}
                          p{margin:0 0 20px;font-size:14px;color:#94a3b8;line-height:1.5}
                          button{background:#4f46e5;color:#fff;border:0;border-radius:12px;padding:12px 20px;font-size:14px;font-weight:600;width:100%}
                        </style></head>
                        <body><div class="card">
                          <h2>FinAIOS Offline</h2>
                          <p>इंटरनेट बंद है। आपका डेटा क्लाउड से सिंक करने के लिए इंटरनेट चालू करें और फिर से कोशिश करें।</p>
                          <button onclick="location.href='$CLOUD_LOGIN_URL'">फिर से कनेक्ट करें</button>
                        </div></body></html>
                    """.trimIndent()
                    view?.loadDataWithBaseURL(null, offlineHtml, "text/html", "UTF-8", null)
                }
            }
        }

        screenOffReceiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context?, intent: Intent?) {
                if (intent?.action == Intent.ACTION_SCREEN_OFF) {
                    runOnUiThread {
                        webView.evaluateJavascript(
                            "window.__finaiosImmediateLockLogout && window.__finaiosImmediateLockLogout()",
                            null
                        )
                    }
                }
            }
        }
        ContextCompat.registerReceiver(
            this,
            screenOffReceiver,
            IntentFilter(Intent.ACTION_SCREEN_OFF),
            ContextCompat.RECEIVER_NOT_EXPORTED
        )

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    finish()
                }
            }
        })

        if (!handleIntentDeepLink(intent)) {
            webView.loadUrl(appStartUrl())
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun openInAppLoginDialog(url: String) {
        val dialog = Dialog(this, android.R.style.Theme_DeviceDefault_Light_NoActionBar_Fullscreen)
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(Color.WHITE)
        }
        val topBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(32, 24, 32, 24)
            setBackgroundColor(Color.parseColor("#F8FAFC"))
        }
        val titleView = TextView(this).apply {
            text = "Sign in with Google — FinAIOS"
            textSize = 15f
            setTextColor(Color.parseColor("#0F172A"))
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        val closeBtn = TextView(this).apply {
            text = "✕"
            textSize = 18f
            setPadding(24, 8, 8, 8)
            setTextColor(Color.parseColor("#475569"))
            setOnClickListener { dialog.dismiss() }
        }
        topBar.addView(titleView)
        topBar.addView(closeBtn)

        val oauthWebView = WebView(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                1f
            )
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.userAgentString = (settings.userAgentString ?: "").replace("; wv", "")
        }
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(oauthWebView, true)

        oauthWebView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val u = request?.url ?: return false
                val str = u.toString()
                if (str.startsWith("finaios://")) {
                    CookieManager.getInstance().flush()
                    dialog.dismiss()
                    handleDeepLink(u)
                    return true
                }
                if (str.contains("access_token=") || str.contains("google_error=")) {
                    CookieManager.getInstance().flush()
                    dialog.dismiss()
                    webView.loadUrl(str)
                    return true
                }
                return false
            }
        }

        root.addView(topBar)
        root.addView(oauthWebView)
        dialog.setContentView(root)
        dialog.setOnDismissListener {
            try {
                oauthWebView.destroy()
            } catch (_: Exception) {
            }
        }
        dialog.show()
        oauthWebView.loadUrl(url)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIntentDeepLink(intent)
    }

    private fun handleIntentDeepLink(intent: Intent?): Boolean {
        val data = intent?.data ?: return false
        if (data.scheme == "finaios") {
            handleDeepLink(data)
            return true
        }
        return false
    }

    private fun handleDeepLink(uri: Uri) {
        val rawQ = uri.encodedQuery?.takeIf { it.isNotBlank() }
        val query = if (rawQ != null) "?mobile=android&$rawQ&t=${System.currentTimeMillis()}" else "?mobile=android&t=${System.currentTimeMillis()}"
        val frag = uri.encodedFragment?.let { "#$it" } ?: ""
        val baseOrigin = if (hasBundledDist()) LOCAL_APP_ORIGIN else "https://finaios.vercel.app"
        webView.loadUrl("$baseOrigin/login$query$frag")
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        syncSystemThemeWithWebView()
    }

    override fun onResume() {
        super.onResume()
        val pending = pendingApkFile
        if (pending != null && pending.exists() && packageManager.canRequestPackageInstalls()) {
            pendingApkFile = null
            launchApkInstaller(pending)
        }
    }

    override fun onDestroy() {
        try {
            screenOffReceiver?.let { unregisterReceiver(it) }
        } catch (_: Exception) {
        }
        screenOffReceiver = null
        super.onDestroy()
    }

    private fun launchApkInstaller(apkFile: File) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packageManager.canRequestPackageInstalls()) {
                pendingApkFile = apkFile
                apkUpdateState = "permission_required"
                apkUpdateMessage = "Allow 'Install unknown apps' for FinAIOS to complete the in-app update."
                val permIntent = Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:$packageName")
                ).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
                startActivity(permIntent)
                return
            }
            val apkUri = FileProvider.getUriForFile(this, "$packageName.fileprovider", apkFile)
            val installIntent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(apkUri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            apkUpdateState = "installing"
            apkUpdateMessage = "Installer opened. Tap Install to finish."
            startActivity(installIntent)
        } catch (e: Exception) {
            apkUpdateState = "failed"
            apkUpdateMessage = "Could not open installer: ${e.message ?: "Error"}"
        }
    }

    private fun syncSystemThemeWithWebView() {
        val isNight = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
            Configuration.UI_MODE_NIGHT_YES
        if (WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) {
            WebSettingsCompat.setAlgorithmicDarkeningAllowed(webView.settings, !isNight)
        }
    }
}
