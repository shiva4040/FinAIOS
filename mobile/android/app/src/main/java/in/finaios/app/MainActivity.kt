package `in`.finaios.app

import android.Manifest
import android.app.Activity
import android.content.BroadcastReceiver
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.provider.Settings
import android.speech.tts.TextToSpeech
import android.util.Base64
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import org.json.JSONObject
import org.mozilla.geckoview.AllowOrDeny
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoRuntime
import org.mozilla.geckoview.GeckoRuntimeSettings
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoView
import org.mozilla.geckoview.WebExtension
import java.io.BufferedInputStream
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URL
import java.security.MessageDigest
import java.util.Locale

class MainActivity : AppCompatActivity() {

    companion object {
        private const val CLOUD_LOGIN_URL = "https://finaios.vercel.app/login?mobile=android"

        @Volatile
        private var sharedRuntime: GeckoRuntime? = null

        @Synchronized
        fun getRuntime(context: Context): GeckoRuntime {
            val existing = sharedRuntime
            if (existing != null) return existing
            val settings = GeckoRuntimeSettings.Builder()
                .javaScriptEnabled(true)
                .consoleOutput(false)
                .build()
            return GeckoRuntime.create(context.applicationContext, settings).also {
                sharedRuntime = it
            }
        }
    }

    private lateinit var geckoView: GeckoView
    private lateinit var geckoSession: GeckoSession
    private lateinit var geckoRuntime: GeckoRuntime
    private var activePort: WebExtension.Port? = null
    private var canGoBackState = false

    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var pendingSpeechText: String? = null
    private var pendingSpeechLang: String = "en-IN"

    private var pendingAndroidPermCallback: GeckoSession.PermissionDelegate.Callback? = null
    private var pendingAndroidPermList: Array<out String>? = null
    private var screenOffReceiver: BroadcastReceiver? = null

    private var localServerSocket: ServerSocket? = null
    private var localServerPort: Int = 0
    @Volatile private var serverRunning = false

    @Volatile private var apkUpdateState: String = "idle"
    @Volatile private var apkUpdateProgress: Int = 0
    @Volatile private var apkDownloadedBytes: Long = 0L
    @Volatile private var apkTotalBytes: Long = 0L
    @Volatile private var apkUpdateMessage: String = ""
    @Volatile private var pendingApkFile: File? = null

    private val audioPermLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { results ->
        val cb = pendingAndroidPermCallback
        val perms = pendingAndroidPermList
        pendingAndroidPermCallback = null
        pendingAndroidPermList = null
        if (cb != null) {
            val allGranted = perms?.all { results[it] == true } ?: results.values.all { it }
            if (allGranted) cb.grant() else cb.reject()
        }
    }

    private fun hasBundledDist(): Boolean {
        return try {
            assets.open("dist/index.html").use { true }
        } catch (_: Exception) {
            false
        }
    }

    private fun mimeTypeFor(path: String): String {
        val lower = path.lowercase()
        return when {
            lower.endsWith(".html") -> "text/html; charset=utf-8"
            lower.endsWith(".js") || lower.endsWith(".mjs") -> "application/javascript; charset=utf-8"
            lower.endsWith(".css") -> "text/css; charset=utf-8"
            lower.endsWith(".json") -> "application/json; charset=utf-8"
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

    private fun startLocalAssetServerIfNeeded() {
        if (!hasBundledDist() || localServerPort > 0) return
        try {
            val server = ServerSocket(0, 32, InetAddress.getByName("127.0.0.1"))
            localServerSocket = server
            localServerPort = server.localPort
            serverRunning = true
            Thread {
                while (serverRunning && !server.isClosed) {
                    try {
                        val client = server.accept()
                        Thread { handleLocalHttpClient(client) }.start()
                    } catch (_: Exception) {
                        if (!serverRunning) break
                    }
                }
            }.start()
        } catch (_: Exception) {
            localServerPort = 0
        }
    }

    private fun handleLocalHttpClient(socket: Socket) {
        socket.use { s ->
            try {
                val reader = BufferedInputStream(s.getInputStream()).bufferedReader()
                val requestLine = reader.readLine() ?: return
                while (true) {
                    val line = reader.readLine() ?: break
                    if (line.isEmpty()) break
                }
                val parts = requestLine.split(" ")
                val rawTarget = if (parts.size >= 2) parts[1] else "/"
                val pathOnly = rawTarget.substringBefore("?").trimStart('/')
                val candidate = if (pathOnly.isEmpty() || !pathOnly.contains('.')) {
                    "dist/index.html"
                } else {
                    "dist/$pathOnly"
                }

                val (resolvedPath, bytes) = try {
                    candidate to assets.open(candidate).use { it.readBytes() }
                } catch (_: Exception) {
                    if (pathOnly.contains('.')) {
                        val notFound = "Not Found".toByteArray()
                        val out = s.getOutputStream()
                        out.write("HTTP/1.1 404 Not Found\r\nContent-Length: ${notFound.size}\r\nConnection: close\r\n\r\n".toByteArray())
                        out.write(notFound)
                        out.flush()
                        return
                    }
                    "dist/index.html" to assets.open("dist/index.html").use { it.readBytes() }
                }

                val mime = mimeTypeFor(resolvedPath)
                val header = "HTTP/1.1 200 OK\r\nContent-Type: $mime\r\nContent-Length: ${bytes.size}\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n"
                val out = s.getOutputStream()
                out.write(header.toByteArray())
                out.write(bytes)
                out.flush()
            } catch (_: Exception) {
            }
        }
    }

    private fun appOrigin(): String {
        return if (localServerPort > 0) "http://127.0.0.1:$localServerPort" else "https://finaios.vercel.app"
    }

    private fun appStartUrl(): String = "${appOrigin()}/login?mobile=android"

    private fun getAppVersionName(): String {
        return try {
            packageManager.getPackageInfo(packageName, 0).versionName ?: BuildConfig.VERSION_NAME
        } catch (_: Exception) {
            BuildConfig.VERSION_NAME
        }
    }

    private fun getAppSignatureSha256(): String {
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

    private fun pushMetaToPort(port: WebExtension.Port?) {
        port ?: return
        try {
            val appSig = getAppSignatureSha256()
            val valid = appSig.isNotBlank() && appSig.equals(BuildConfig.EXPECTED_CERT_SHA256, ignoreCase = true)
            val meta = JSONObject().apply {
                put("appVersion", getAppVersionName())
                put("appSignature", appSig)
                put("expectedSignature", BuildConfig.EXPECTED_CERT_SHA256)
                put("signatureValid", valid)
            }
            port.postMessage(JSONObject().apply {
                put("type", "meta")
                put("data", meta)
            })
        } catch (_: Exception) {
        }
    }

    private fun pushApkStatusToPort() {
        val port = activePort ?: return
        try {
            val st = JSONObject().apply {
                put("status", apkUpdateState)
                put("progress", apkUpdateProgress)
                put("downloaded_bytes", apkDownloadedBytes)
                put("total_bytes", apkTotalBytes)
                put("message", apkUpdateMessage)
            }
            port.postMessage(JSONObject().apply {
                put("type", "apkStatus")
                put("data", st)
            })
        } catch (_: Exception) {
        }
    }

    private fun saveDownloadFile(base64Data: String, filename: String, mimeType: String) {
        try {
            val safeName = File(filename.ifBlank { "finaios_export.dat" }).name
                .replace(Regex("[^a-zA-Z0-9._-]"), "_")
            val rawBytes = Base64.decode(base64Data, Base64.DEFAULT)
            val resolvedMime = mimeType.ifBlank { "application/octet-stream" }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val values = ContentValues().apply {
                    put(MediaStore.MediaColumns.DISPLAY_NAME, safeName)
                    put(MediaStore.MediaColumns.MIME_TYPE, resolvedMime)
                    put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/FinAIOS")
                }
                val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                if (uri != null) {
                    contentResolver.openOutputStream(uri)?.use { it.write(rawBytes) }
                }
            } else {
                @Suppress("DEPRECATION")
                val dlDir = File(
                    Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
                    "FinAIOS"
                ).apply { mkdirs() }
                File(dlDir, safeName).writeBytes(rawBytes)
            }
        } catch (_: Exception) {
        }
    }

    private fun speakText(text: String, lang: String) {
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

    private fun startInAppApkUpdate(apkUrl: String) {
        if (apkUrl.isBlank() || apkUpdateState == "downloading") return
        apkUpdateState = "downloading"
        apkUpdateProgress = 0
        apkDownloadedBytes = 0L
        apkTotalBytes = 0L
        apkUpdateMessage = "Downloading FinAIOS update..."
        pushApkStatusToPort()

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
                        var lastPush = 0L
                        while (input.read(buf).also { read = it } != -1) {
                            output.write(buf, 0, read)
                            downloaded += read
                            apkDownloadedBytes = downloaded
                            if (total > 0) {
                                apkUpdateProgress = ((downloaded * 100L) / total).toInt().coerceIn(0, 99)
                            }
                            val now = System.currentTimeMillis()
                            if (now - lastPush > 250) {
                                lastPush = now
                                pushApkStatusToPort()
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
                pushApkStatusToPort()
                runOnUiThread { launchApkInstaller(outFile) }
            } catch (e: Exception) {
                apkUpdateState = "failed"
                apkUpdateMessage = "Update download failed: ${e.message ?: "Network error"}"
                pushApkStatusToPort()
            }
        }.start()
    }

    private fun launchApkInstaller(apkFile: File) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packageManager.canRequestPackageInstalls()) {
                pendingApkFile = apkFile
                apkUpdateState = "permission_required"
                apkUpdateMessage = "Allow 'Install unknown apps' for FinAIOS to complete the in-app update."
                pushApkStatusToPort()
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
            pushApkStatusToPort()
            startActivity(installIntent)
        } catch (e: Exception) {
            apkUpdateState = "failed"
            apkUpdateMessage = "Could not open installer: ${e.message ?: "Error"}"
            pushApkStatusToPort()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        startLocalAssetServerIfNeeded()

        tts = TextToSpeech(this) { status ->
            ttsReady = (status == TextToSpeech.SUCCESS)
            val queued = pendingSpeechText
            if (ttsReady && !queued.isNullOrBlank()) {
                val queuedLang = pendingSpeechLang
                pendingSpeechText = null
                speakText(queued, queuedLang)
            }
        }

        geckoRuntime = getRuntime(this)
        syncSystemThemeWithGecko()

        geckoSession = GeckoSession()
        geckoSession.navigationDelegate = object : GeckoSession.NavigationDelegate {
            override fun onCanGoBack(session: GeckoSession, canGoBack: Boolean) {
                canGoBackState = canGoBack
            }

            override fun onLoadRequest(
                session: GeckoSession,
                request: GeckoSession.NavigationDelegate.LoadRequest
            ): GeckoResult<AllowOrDeny>? {
                val s = request.uri
                if (s.startsWith("finaios://")) {
                    handleDeepLink(Uri.parse(s))
                    return GeckoResult.fromValue(AllowOrDeny.DENY)
                }
                if (s.contains("accounts.google.com") || s.contains("/api/v1/auth/google/login")) {
                    try {
                        CustomTabsIntent.Builder().build().launchUrl(this@MainActivity, Uri.parse(s))
                    } catch (_: Exception) {
                        startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(s)))
                    }
                    return GeckoResult.fromValue(AllowOrDeny.DENY)
                }
                return GeckoResult.fromValue(AllowOrDeny.ALLOW)
            }
        }

        geckoSession.permissionDelegate = object : GeckoSession.PermissionDelegate {
            override fun onAndroidPermissionsRequest(
                session: GeckoSession,
                permissions: Array<out String>?,
                callback: GeckoSession.PermissionDelegate.Callback
            ) {
                val perms = permissions ?: emptyArray()
                val missing = perms.filter {
                    ContextCompat.checkSelfPermission(this@MainActivity, it) != PackageManager.PERMISSION_GRANTED
                }
                if (missing.isEmpty()) {
                    callback.grant()
                } else {
                    pendingAndroidPermCallback = callback
                    pendingAndroidPermList = perms
                    audioPermLauncher.launch(missing.toTypedArray())
                }
            }

            override fun onContentPermissionRequest(
                session: GeckoSession,
                perm: GeckoSession.PermissionDelegate.ContentPermission
            ): GeckoResult<Int>? {
                return GeckoResult.fromValue(GeckoSession.PermissionDelegate.ContentPermission.VALUE_ALLOW)
            }
        }

        val portDelegate = object : WebExtension.PortDelegate {
            override fun onPortMessage(message: Any, port: WebExtension.Port) {
                val obj = message as? JSONObject ?: return
                when (obj.optString("action")) {
                    "init" -> {
                        pushMetaToPort(port)
                        pushApkStatusToPort()
                    }
                    "speak" -> speakText(obj.optString("text"), obj.optString("lang", "en-IN"))
                    "stopSpeaking" -> runOnUiThread { tts?.stop() }
                    "saveDownloadFile" -> saveDownloadFile(
                        obj.optString("base64Data"),
                        obj.optString("filename", "finaios_export.dat"),
                        obj.optString("mimeType", "application/octet-stream")
                    )
                    "downloadAndInstallApk" -> startInAppApkUpdate(obj.optString("apkUrl"))
                }
            }

            override fun onDisconnect(port: WebExtension.Port) {
                if (activePort == port) activePort = null
            }
        }

        val messageDelegate = object : WebExtension.MessageDelegate {
            override fun onConnect(port: WebExtension.Port) {
                activePort = port
                port.setDelegate(portDelegate)
                pushMetaToPort(port)
                pushApkStatusToPort()
            }
        }

        geckoRuntime.webExtensionController.ensureBuiltIn(
            "resource://android/assets/finaios_bridge/",
            "finaios_bridge@finaios.in"
        ).accept(
            { ext -> ext?.setMessageDelegate(messageDelegate, "finaios_bridge") },
            { _ -> }
        )

        geckoView = GeckoView(this)
        setContentView(geckoView)
        geckoSession.open(geckoRuntime)
        geckoView.setSession(geckoSession)

        screenOffReceiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context?, intent: Intent?) {
                if (intent?.action == Intent.ACTION_SCREEN_OFF) {
                    try {
                        activePort?.postMessage(JSONObject().apply { put("type", "screenOffLock") })
                    } catch (_: Exception) {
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
                if (canGoBackState) {
                    geckoSession.goBack()
                } else {
                    finish()
                }
            }
        })

        if (!handleIntentDeepLink(intent)) {
            geckoSession.loadUri(appStartUrl())
        }
    }

    override fun onResume() {
        super.onResume()
        val pending = pendingApkFile
        if (pending != null && pending.exists() && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && packageManager.canRequestPackageInstalls()) {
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
        serverRunning = false
        try {
            localServerSocket?.close()
        } catch (_: Exception) {
        }
        try {
            geckoSession.close()
        } catch (_: Exception) {
        }
        tts?.shutdown()
        super.onDestroy()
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
        geckoSession.loadUri("${appOrigin()}/login$query$frag")
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        syncSystemThemeWithGecko()
    }

    private fun syncSystemThemeWithGecko() {
        val isNight = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
            Configuration.UI_MODE_NIGHT_YES
        try {
            geckoRuntime.settings.preferredColorScheme = if (isNight) {
                GeckoRuntimeSettings.COLOR_SCHEME_DARK
            } else {
                GeckoRuntimeSettings.COLOR_SCHEME_LIGHT
            }
        } catch (_: Exception) {
        }
    }
}
