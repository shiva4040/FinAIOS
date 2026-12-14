package `in`.finaios.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.Dialog
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.speech.tts.TextToSpeech
import android.util.Base64
import android.view.Gravity
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.content.ContextCompat
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewFeature
import java.io.File
import java.security.MessageDigest
import java.util.Locale

class MainActivity : AppCompatActivity() {

    companion object {
        private const val CLOUD_LOGIN_URL = "https://finaios.vercel.app/login?mobile=android"
    }

    private lateinit var webView: WebView
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var pendingSpeechText: String? = null
    private var pendingSpeechLang: String = "en-IN"
    private var fileChooserCallback: ValueCallback<Array<Uri>>? = null
    private var pendingPermissionRequest: PermissionRequest? = null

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
            userAgentString = (userAgentString ?: "").replace("; wv", "")
        }
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true)
            loadWithOverviewMode = true
            userAgentString = (userAgentString ?: "").replace("; wv", "")
        }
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
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val uri = request?.url ?: return false
                val s = uri.toString()
                if (s.startsWith("finaios://")) {
                    handleDeepLink(uri)
                    return true
                }
                val host = uri.host ?: ""
                if (host.contains("accounts.google.com") || s.contains("/api/v1/auth/google/login")) {
                    openInAppLoginDialog(s)
                    return true
                }
                return false
            }
        }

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
            webView.loadUrl(CLOUD_LOGIN_URL)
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
        webView.loadUrl("https://finaios.vercel.app/login$query$frag")
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        syncSystemThemeWithWebView()
    }

    private fun syncSystemThemeWithWebView() {
        val isNight = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
            Configuration.UI_MODE_NIGHT_YES
        if (WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) {
            WebSettingsCompat.setAlgorithmicDarkeningAllowed(webView.settings, !isNight)
        }
    }
}
