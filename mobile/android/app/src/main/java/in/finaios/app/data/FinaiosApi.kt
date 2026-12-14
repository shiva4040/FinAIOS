package `in`.finaios.app.data

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

data class ApiResult<T>(
    val ok: Boolean,
    val data: T? = null,
    val error: String? = null
)

data class UserProfile(
    val id: String = "",
    val name: String = "",
    val email: String = "",
    val currency: String = "INR"
)

data class TransactionItem(
    val id: String,
    val type: String,
    val amount: Double,
    val description: String,
    val category: String,
    val date: String
)

data class UdhaarItem(
    val id: String,
    val partyName: String,
    val phone: String,
    val direction: String,
    val amount: Double,
    val remaining: Double,
    val status: String,
    val notes: String,
    val createdAt: String
)

data class DashboardSummary(
    val totalIncome: Double = 0.0,
    val totalExpense: Double = 0.0,
    val netProfit: Double = 0.0,
    val pendingReceivable: Double = 0.0,
    val pendingPayable: Double = 0.0
)

data class UpdateInfo(
    val currentVersion: String,
    val latestVersion: String,
    val updateAvailable: Boolean,
    val releaseNotes: String,
    val downloadUrl: String
)

object FinaiosStore {
    private const val PREFS = "finaios_native_prefs"
    private const val KEY_ACCESS = "access_token"
    private const val KEY_REFRESH = "refresh_token"
    private const val KEY_SERVER = "server_origin"
    private const val KEY_LOCK_SCREEN = "lock_on_screen_off"
    private const val KEY_USER_JSON = "cached_user_json"
    const val DEFAULT_ORIGIN = "https://finaios.onrender.com"

    private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun getServerOrigin(ctx: Context): String {
        val custom = prefs(ctx).getString(KEY_SERVER, "")?.trim()?.trimEnd('/') ?: ""
        return if (custom.startsWith("http://") || custom.startsWith("https://")) custom else DEFAULT_ORIGIN
    }

    fun getAccessToken(ctx: Context): String = prefs(ctx).getString(KEY_ACCESS, "") ?: ""
    fun getRefreshToken(ctx: Context): String = prefs(ctx).getString(KEY_REFRESH, "") ?: ""

    fun saveTokens(ctx: Context, access: String, refresh: String?) {
        prefs(ctx).edit()
            .putString(KEY_ACCESS, access)
            .apply {
                if (!refresh.isNullOrBlank()) putString(KEY_REFRESH, refresh)
            }
            .apply()
    }

    fun saveUser(ctx: Context, obj: JSONObject?) {
        prefs(ctx).edit().putString(KEY_USER_JSON, obj?.toString() ?: "").apply()
    }

    fun loadCachedUser(ctx: Context): UserProfile? {
        val raw = prefs(ctx).getString(KEY_USER_JSON, "") ?: ""
        if (raw.isBlank()) return null
        return try {
            val o = JSONObject(raw)
            UserProfile(
                id = o.optString("id"),
                name = o.optString("name", "FinAIOS User"),
                email = o.optString("email"),
                currency = o.optString("currency", "INR")
            )
        } catch (_: Exception) {
            null
        }
    }

    fun clearSession(ctx: Context) {
        prefs(ctx).edit()
            .remove(KEY_ACCESS)
            .remove(KEY_REFRESH)
            .remove(KEY_USER_JSON)
            .apply()
    }

    fun isLockOnScreenOff(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_LOCK_SCREEN, false)
    fun setLockOnScreenOff(ctx: Context, enabled: Boolean) {
        prefs(ctx).edit().putBoolean(KEY_LOCK_SCREEN, enabled).apply()
    }

    fun getAppVersion(ctx: Context): String {
        return try {
            ctx.packageManager.getPackageInfo(ctx.packageName, 0).versionName ?: "2.2.4"
        } catch (_: Exception) {
            "2.2.4"
        }
    }

    fun getAppSignatureSha256(ctx: Context): String {
        return try {
            val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                PackageManager.GET_SIGNING_CERTIFICATES
            } else {
                @Suppress("DEPRECATION")
                PackageManager.GET_SIGNATURES
            }
            val pkg = ctx.packageManager.getPackageInfo(ctx.packageName, flags)
            val sigBytes = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                pkg.signingInfo?.apkContentsSigners?.firstOrNull()?.toByteArray()
            } else {
                @Suppress("DEPRECATION")
                pkg.signatures?.firstOrNull()?.toByteArray()
            } ?: return ""
            val digest = MessageDigest.getInstance("SHA-256").digest(sigBytes)
            digest.joinToString("") { "%02X".format(it) }
        } catch (_: Exception) {
            ""
        }
    }
}

object FinaiosApi {

    private fun request(
        ctx: Context,
        method: String,
        path: String,
        body: JSONObject? = null,
        auth: Boolean = true
    ): ApiResult<String> {
        var conn: HttpURLConnection? = null
        return try {
            val base = FinaiosStore.getServerOrigin(ctx)
            val url = URL("$base/api/v1$path")
            conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = method
                connectTimeout = 20000
                readTimeout = 30000
                setRequestProperty("Accept", "application/json")
                setRequestProperty("Content-Type", "application/json")
                if (auth) {
                    val token = FinaiosStore.getAccessToken(ctx)
                    if (token.isNotBlank()) setRequestProperty("Authorization", "Bearer $token")
                }
                if (body != null) {
                    doOutput = true
                    OutputStreamWriter(outputStream, Charsets.UTF_8).use { it.write(body.toString()) }
                }
            }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.let { BufferedReader(InputStreamReader(it, Charsets.UTF_8)).readText() } ?: ""
            if (code in 200..299) {
                ApiResult(true, data = text)
            } else {
                val msg = try {
                    val errObj = JSONObject(text)
                    errObj.optString("detail").ifBlank { errObj.optString("message", "HTTP $code") }
                } catch (_: Exception) {
                    "HTTP $code"
                }
                ApiResult(false, error = msg)
            }
        } catch (e: Exception) {
            ApiResult(false, error = e.message ?: "Network error")
        } finally {
            conn?.disconnect()
        }
    }

    fun login(ctx: Context, email: String, password: String): ApiResult<UserProfile> {
        val res = request(
            ctx,
            "POST",
            "/auth/login",
            JSONObject().apply {
                put("email", email.trim())
                put("password", password)
                put("remember_me", true)
            },
            auth = false
        )
        if (!res.ok) return ApiResult(false, error = res.error)
        return try {
            val obj = JSONObject(res.data ?: "{}")
            val access = obj.optString("access_token")
            val refresh = obj.optString("refresh_token")
            if (access.isBlank()) return ApiResult(false, error = "Invalid server response")
            FinaiosStore.saveTokens(ctx, access, refresh)
            fetchMe(ctx)
        } catch (e: Exception) {
            ApiResult(false, error = e.message ?: "Login parse error")
        }
    }

    fun register(ctx: Context, name: String, email: String, password: String): ApiResult<UserProfile> {
        val res = request(
            ctx,
            "POST",
            "/auth/register",
            JSONObject().apply {
                put("name", name.trim())
                put("email", email.trim())
                put("password", password)
            },
            auth = false
        )
        if (!res.ok) return ApiResult(false, error = res.error)
        return login(ctx, email, password)
    }

    fun fetchMe(ctx: Context): ApiResult<UserProfile> {
        val res = request(ctx, "GET", "/auth/me")
        if (!res.ok) return ApiResult(false, error = res.error)
        return try {
            val o = JSONObject(res.data ?: "{}")
            FinaiosStore.saveUser(ctx, o)
            ApiResult(
                true,
                UserProfile(
                    id = o.optString("id"),
                    name = o.optString("name", "FinAIOS User"),
                    email = o.optString("email"),
                    currency = o.optString("currency", "INR")
                )
            )
        } catch (e: Exception) {
            ApiResult(false, error = e.message)
        }
    }

    fun logoutAsync(ctx: Context) {
        val refresh = FinaiosStore.getRefreshToken(ctx)
        FinaiosStore.clearSession(ctx)
        if (refresh.isNotBlank()) {
            Thread {
                request(ctx, "POST", "/auth/logout", JSONObject().apply { put("refresh_token", refresh) }, auth = false)
            }.start()
        }
    }

    fun getDashboardSummary(ctx: Context): ApiResult<DashboardSummary> {
        val res = request(ctx, "GET", "/dashboard/summary?period=month&currency=INR")
        if (!res.ok) return ApiResult(false, error = res.error)
        return try {
            val o = JSONObject(res.data ?: "{}")
            ApiResult(
                true,
                DashboardSummary(
                    totalIncome = o.optDouble("total_income", o.optDouble("income", 0.0)),
                    totalExpense = o.optDouble("total_expense", o.optDouble("expense", 0.0)),
                    netProfit = o.optDouble("net_profit", o.optDouble("balance", 0.0)),
                    pendingReceivable = o.optDouble("pending_receivable", 0.0),
                    pendingPayable = o.optDouble("pending_payable", 0.0)
                )
            )
        } catch (e: Exception) {
            ApiResult(false, error = e.message)
        }
    }

    fun getTransactions(ctx: Context, typeFilter: String? = null): ApiResult<List<TransactionItem>> {
        val qs = if (!typeFilter.isNullOrBlank() && typeFilter != "all") "?type=$typeFilter&limit=50" else "?limit=50"
        val res = request(ctx, "GET", "/transactions$qs")
        if (!res.ok) return ApiResult(false, error = res.error)
        return try {
            val raw = res.data ?: "[]"
            val arr = if (raw.trim().startsWith("[")) JSONArray(raw) else JSONObject(raw).optJSONArray("items") ?: JSONArray()
            val list = mutableListOf<TransactionItem>()
            for (i in 0 until arr.length()) {
                val o = arr.getJSONObject(i)
                list.add(
                    TransactionItem(
                        id = o.optString("id"),
                        type = o.optString("type", "expense"),
                        amount = o.optDouble("amount", 0.0),
                        description = o.optString("description", "Transaction"),
                        category = o.optJSONObject("category")?.optString("name") ?: o.optString("category_name", "General"),
                        date = o.optString("transaction_date", o.optString("created_at", "")).take(16)
                    )
                )
            }
            ApiResult(true, list)
        } catch (e: Exception) {
            ApiResult(false, error = e.message)
        }
    }

    fun createTransaction(ctx: Context, type: String, amount: Double, description: String): ApiResult<Boolean> {
        val res = request(
            ctx,
            "POST",
            "/transactions",
            JSONObject().apply {
                put("type", type)
                put("amount", amount)
                put("description", description.ifBlank { if (type == "income") "Income" else "Expense" })
                put("currency", "INR")
            }
        )
        return if (res.ok) ApiResult(true, true) else ApiResult(false, error = res.error)
    }

    fun deleteTransaction(ctx: Context, id: String): ApiResult<Boolean> {
        val res = request(ctx, "DELETE", "/transactions/$id")
        return if (res.ok) ApiResult(true, true) else ApiResult(false, error = res.error)
    }

    fun listUdhaar(ctx: Context): ApiResult<List<UdhaarItem>> {
        val res = request(ctx, "GET", "/udhaar")
        if (!res.ok) return ApiResult(false, error = res.error)
        return try {
            val raw = res.data ?: "[]"
            val arr = if (raw.trim().startsWith("[")) JSONArray(raw) else JSONObject(raw).optJSONArray("items") ?: JSONArray()
            val list = mutableListOf<UdhaarItem>()
            for (i in 0 until arr.length()) {
                val o = arr.getJSONObject(i)
                list.add(
                    UdhaarItem(
                        id = o.optString("id"),
                        partyName = o.optString("party_name", "Customer"),
                        phone = o.optString("phone", ""),
                        direction = o.optString("direction", "given"),
                        amount = o.optDouble("amount", 0.0),
                        remaining = o.optDouble("remaining_amount", o.optDouble("amount", 0.0)),
                        status = o.optString("status", "pending"),
                        notes = o.optString("notes", ""),
                        createdAt = o.optString("created_at", "").take(16)
                    )
                )
            }
            ApiResult(true, list)
        } catch (e: Exception) {
            ApiResult(false, error = e.message)
        }
    }

    fun createUdhaar(ctx: Context, partyName: String, amount: Double, direction: String, phone: String, notes: String): ApiResult<Boolean> {
        val res = request(
            ctx,
            "POST",
            "/udhaar",
            JSONObject().apply {
                put("party_name", partyName.trim())
                put("amount", amount)
                put("direction", direction)
                if (phone.isNotBlank()) put("phone", phone.trim())
                if (notes.isNotBlank()) put("notes", notes.trim())
            }
        )
        return if (res.ok) ApiResult(true, true) else ApiResult(false, error = res.error)
    }

    fun chatCopilot(ctx: Context, message: String, conversationId: String?): ApiResult<Pair<String, String?>> {
        val res = request(
            ctx,
            "POST",
            "/assistant/chat",
            JSONObject().apply {
                put("message", message)
                if (!conversationId.isNullOrBlank()) put("conversation_id", conversationId)
                put("currency", "INR")
                put("input_channel", "voice")
            }
        )
        if (!res.ok) return ApiResult(false, error = res.error)
        return try {
            val o = JSONObject(res.data ?: "{}")
            val reply = o.optString("reply", o.optString("message", "Done."))
            val convId = o.optString("conversation_id").takeIf { it.isNotBlank() }
            ApiResult(true, reply to convId)
        } catch (e: Exception) {
            ApiResult(false, error = e.message)
        }
    }

    fun checkUpdates(ctx: Context, force: Boolean = false): ApiResult<UpdateInfo> {
        val res = request(ctx, "GET", "/system/updates?force=${if (force) "true" else "false"}&client_os=android", auth = false)
        if (!res.ok) return ApiResult(false, error = res.error)
        return try {
            val o = JSONObject(res.data ?: "{}")
            val current = FinaiosStore.getAppVersion(ctx)
            val latest = o.optString("latest_version", current).removePrefix("v").removePrefix("V").trim()
            val newer = isVersionNewer(latest, current)
            val dlUrl = o.optString("download_url").ifBlank {
                "https://github.com/shiva4040/finAI/releases/download/v$latest/FinAIOS-Android.apk"
            }
            ApiResult(
                true,
                UpdateInfo(
                    currentVersion = current,
                    latestVersion = latest,
                    updateAvailable = newer,
                    releaseNotes = o.optString("release_notes", ""),
                    downloadUrl = dlUrl
                )
            )
        } catch (e: Exception) {
            ApiResult(false, error = e.message)
        }
    }

    private fun isVersionNewer(latest: String, current: String): Boolean {
        val a = latest.split(".").map { it.toIntOrNull() ?: 0 }
        val b = current.split(".").map { it.toIntOrNull() ?: 0 }
        for (i in 0..2) {
            val av = a.getOrElse(i) { 0 }
            val bv = b.getOrElse(i) { 0 }
            if (av > bv) return true
            if (av < bv) return false
        }
        return false
    }
}
