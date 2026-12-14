package `in`.finaios.app

import android.Manifest
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.speech.RecognizerIntent
import android.speech.tts.TextToSpeech
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import `in`.finaios.app.data.FinaiosApi
import `in`.finaios.app.data.FinaiosStore
import `in`.finaios.app.ui.ApkUpdateUiState
import `in`.finaios.app.ui.FinaiosApp
import `in`.finaios.app.ui.FinaiosTheme
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale

class MainActivity : AppCompatActivity() {

    private var isLoggedInState by mutableStateOf(false)
    private var apkUpdateUiState by mutableStateOf(ApkUpdateUiState())

    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var pendingVoiceCallback: ((String) -> Unit)? = null
    private var screenOffReceiver: BroadcastReceiver? = null
    @Volatile private var pendingApkFile: File? = null

    private val voiceLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val spoken = result.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull() ?: ""
        val cb = pendingVoiceCallback
        pendingVoiceCallback = null
        if (spoken.isNotBlank()) cb?.invoke(spoken)
    }

    private val audioPermLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (granted) launchSpeechRecognizer() else pendingVoiceCallback = null
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        isLoggedInState = FinaiosStore.getAccessToken(this).isNotBlank()
        handleIntentDeepLink(intent)

        tts = TextToSpeech(this) { status ->
            ttsReady = (status == TextToSpeech.SUCCESS)
        }

        screenOffReceiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context?, intent: Intent?) {
                if (intent?.action == Intent.ACTION_SCREEN_OFF && FinaiosStore.isLockOnScreenOff(this@MainActivity)) {
                    FinaiosStore.clearSession(this@MainActivity)
                    isLoggedInState = false
                }
            }
        }
        ContextCompat.registerReceiver(
            this,
            screenOffReceiver,
            IntentFilter(Intent.ACTION_SCREEN_OFF),
            ContextCompat.RECEIVER_NOT_EXPORTED
        )

        setContent {
            FinaiosTheme {
                FinaiosApp(
                    context = this,
                    isLoggedIn = isLoggedInState,
                    apkUpdateState = apkUpdateUiState,
                    onLoginSuccess = { isLoggedInState = true },
                    onLogout = {
                        FinaiosApi.logoutAsync(this)
                        isLoggedInState = false
                    },
                    onStartGoogleLogin = {
                        val origin = FinaiosStore.getServerOrigin(this)
                        val url = "$origin/api/v1/auth/google/login?return_to=finaios://login"
                        try {
                            CustomTabsIntent.Builder().build().launchUrl(this, Uri.parse(url))
                        } catch (_: Exception) {
                            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                        }
                    },
                    onStartInAppApkUpdate = { url -> startInAppApkDownload(url) },
                    onStartVoiceInput = { cb ->
                        pendingVoiceCallback = cb
                        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                            launchSpeechRecognizer()
                        } else {
                            audioPermLauncher.launch(Manifest.permission.RECORD_AUDIO)
                        }
                    },
                    onSpeakText = { text -> speakOut(text) }
                )
            }
        }
    }

    private fun launchSpeechRecognizer() {
        try {
            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, "hi-IN")
            }
            voiceLauncher.launch(intent)
        } catch (_: Exception) {
            pendingVoiceCallback = null
        }
    }

    private fun speakOut(text: String) {
        if (!ttsReady || text.isBlank()) return
        val locale = if (text.any { it in '\u0900'..'\u097F' }) Locale("hi", "IN") else Locale("en", "IN")
        tts?.setLanguage(locale)
        tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, "finaios_${System.currentTimeMillis()}")
    }

    private fun startInAppApkDownload(apkUrl: String) {
        if (apkUrl.isBlank() || apkUpdateUiState.status == "downloading") return
        apkUpdateUiState = ApkUpdateUiState(status = "downloading", progress = 0, message = "Downloading FinAIOS update...")
        Thread {
            try {
                val dir = File(cacheDir, "updates").apply { mkdirs() }
                val outFile = File(dir, "FinAIOS-Update.apk")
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
                    if (c.responseCode in 300..399) {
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
                if (activeConn.responseCode !in 200..299) throw IllegalStateException("HTTP ${activeConn.responseCode}")
                val total = activeConn.contentLengthLong
                activeConn.inputStream.use { input ->
                    FileOutputStream(outFile).use { output ->
                        val buf = ByteArray(16384)
                        var read: Int
                        var downloaded = 0L
                        while (input.read(buf).also { read = it } != -1) {
                            output.write(buf, 0, read)
                            downloaded += read
                            if (total > 0) {
                                val pct = ((downloaded * 100L) / total).toInt().coerceIn(0, 99)
                                runOnUiThread {
                                    apkUpdateUiState = ApkUpdateUiState("downloading", pct, "Downloading... $pct%")
                                }
                            }
                        }
                        output.flush()
                    }
                }
                activeConn.disconnect()
                runOnUiThread { launchApkInstaller(outFile) }
            } catch (e: Exception) {
                runOnUiThread {
                    apkUpdateUiState = ApkUpdateUiState("failed", 0, "Download failed: ${e.message ?: "Error"}")
                }
            }
        }.start()
    }

    private fun launchApkInstaller(apkFile: File) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packageManager.canRequestPackageInstalls()) {
                pendingApkFile = apkFile
                apkUpdateUiState = ApkUpdateUiState("permission_required", 100, "Allow 'Install unknown apps' for FinAIOS.")
                startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:$packageName")))
                return
            }
            val uri = FileProvider.getUriForFile(this, "$packageName.fileprovider", apkFile)
            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            apkUpdateUiState = ApkUpdateUiState("installing", 100, "Installer opened.")
            startActivity(intent)
        } catch (e: Exception) {
            apkUpdateUiState = ApkUpdateUiState("failed", 0, "Installer error: ${e.message ?: "Error"}")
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

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIntentDeepLink(intent)
    }

    private fun handleIntentDeepLink(intent: Intent?) {
        val data = intent?.data ?: return
        if (data.scheme != "finaios") return
        val access = data.getQueryParameter("google_access_token") ?: data.getQueryParameter("access_token")
        val refresh = data.getQueryParameter("google_refresh_token") ?: data.getQueryParameter("refresh_token")
        if (!access.isNullOrBlank()) {
            FinaiosStore.saveTokens(this, access, refresh)
            isLoggedInState = true
            Thread { FinaiosApi.fetchMe(this) }.start()
        }
    }

    override fun onDestroy() {
        try {
            screenOffReceiver?.let { unregisterReceiver(it) }
        } catch (_: Exception) {
        }
        tts?.shutdown()
        super.onDestroy()
    }
}
