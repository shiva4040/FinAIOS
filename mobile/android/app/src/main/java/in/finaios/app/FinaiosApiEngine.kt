package `in`.finaios.app

import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLDecoder
import java.nio.charset.StandardCharsets
import java.security.SecureRandom
import java.text.SimpleDateFormat
import java.util.Base64
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID
import kotlin.math.ceil
import kotlin.math.max

class FinaiosApiEngine(
    private val dbHelper: FinaiosDbHelper,
    private val context: Context,
) {
    private val dbLock = Any()

    private val jwtSecret: String by lazy {
        val prefs = context.getSharedPreferences("finaios_secrets", Context.MODE_PRIVATE)
        val existing = prefs.getString("jwt_secret", null)
        if (!existing.isNullOrBlank()) {
            existing
        } else {
            val bytes = ByteArray(36)
            SecureRandom().nextBytes(bytes)
            val created = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)
            prefs.edit().putString("jwt_secret", created).apply()
            created
        }
    }

    fun handle(
        method: String,
        path: String,
        query: String,
        headers: Map<String, String>,
        bodyBytes: ByteArray,
    ): HttpResponseData {
        return try {
            val upper = method.uppercase(Locale.US)
            if (upper == "OPTIONS") {
                return HttpResponseData(204, "text/plain", ByteArray(0))
            }

            val cleanPath = path.trimEnd('/').ifEmpty { "/" }
            val queryMap = parseQuery(query)

            when {
                cleanPath == "/health" -> jsonResponse(
                    200,
                    JSONObject()
                        .put("status", "healthy")
                        .put("app", "FinAIOS")
                        .put("environment", "android")
                        .put("version", "1.0.5"),
                )
                cleanPath == "/ready" -> jsonResponse(200, JSONObject().put("status", "ready"))
                cleanPath.startsWith("/api/v1") -> routeApi(
                    upper,
                    cleanPath.removePrefix("/api/v1").ifEmpty { "/" },
                    queryMap,
                    headers,
                    bodyBytes,
                )
                else -> errorJson(404, "Endpoint not found")
            }
        } catch (e: Exception) {
            errorJson(500, e.message ?: "Internal server error")
        }
    }

    private fun routeApi(
        method: String,
        sub: String,
        q: Map<String, String>,
        headers: Map<String, String>,
        bodyBytes: ByteArray,
    ): HttpResponseData {
        // Public auth routes
        when {
            sub == "/auth/register" && method == "POST" -> return handleRegister(parseJsonBody(bodyBytes))
            sub == "/auth/login" && method == "POST" -> return handleLogin(parseJsonBody(bodyBytes))
            sub == "/auth/logout" && method == "POST" -> return jsonResponse(200, JSONObject().put("success", true))
            sub == "/auth/forgot-password" && method == "POST" -> return jsonResponse(
                200,
                JSONObject().put("message", "Password reset is handled directly in your local app settings."),
            )
            sub == "/auth/reset-password" && method == "POST" -> return jsonResponse(
                200,
                JSONObject().put("message", "Password updated."),
            )
        }

        val userId = resolveUserId(headers) ?: return errorJson(401, "Not authenticated")

        synchronized(dbLock) {
            val db = dbHelper.writableDatabase

            // Auth & User
            if (sub == "/auth/me" && method == "GET") return handleGetUser(db, userId)
            if (sub == "/auth/change-password" && method == "POST") return handleChangePassword(db, userId, parseJsonBody(bodyBytes))
            if (sub == "/users/me" && method == "GET") return handleGetUser(db, userId)
            if (sub == "/users/me" && (method == "PUT" || method == "PATCH")) return handleUpdateUser(db, userId, parseJsonBody(bodyBytes))

            // Settings
            if (sub == "/settings" && method == "GET") return handleGetSettings(db, userId)
            if (sub == "/settings" && (method == "PATCH" || method == "PUT")) return handleUpdateSettings(db, userId, parseJsonBody(bodyBytes))

            // Categories
            if (sub == "/categories" && method == "GET") return handleListCategories(db, userId, q["type"])
            if (sub == "/categories" && method == "POST") return handleCreateCategory(db, userId, parseJsonBody(bodyBytes))
            if (sub.startsWith("/categories/")) {
                val id = sub.removePrefix("/categories/")
                return when (method) {
                    "PUT", "PATCH" -> handleUpdateCategory(db, userId, id, parseJsonBody(bodyBytes))
                    "DELETE" -> handleDeleteCategory(db, userId, id)
                    else -> errorJson(405, "Method not allowed")
                }
            }

            // Dashboard
            if (sub == "/dashboard/summary" && method == "GET") return handleDashboardSummary(db, userId)

            // Income / Expense convenience routes
            if (sub.startsWith("/income")) {
                return handleTypedTransactionRoutes(db, userId, "income", sub.removePrefix("/income"), method, q, bodyBytes)
            }
            if (sub.startsWith("/expenses")) {
                return handleTypedTransactionRoutes(db, userId, "expense", sub.removePrefix("/expenses"), method, q, bodyBytes)
            }

            // Transactions
            if (sub == "/transactions/preview-csv" && method == "POST") return handleCsvPreview(bodyBytes, headers)
            if (sub == "/transactions/import-csv" && method == "POST") return handleCsvImport(db, userId, bodyBytes, headers)
            if (sub == "/transactions" && method == "GET") return handleListTransactions(db, userId, null, q)
            if (sub == "/transactions" && method == "POST") return handleCreateTransaction(db, userId, null, parseJsonBody(bodyBytes))
            if (sub.startsWith("/transactions/")) {
                val id = sub.removePrefix("/transactions/")
                return when (method) {
                    "GET" -> handleGetTransaction(db, userId, id)
                    "PUT", "PATCH" -> handleUpdateTransaction(db, userId, id, parseJsonBody(bodyBytes))
                    "DELETE" -> handleDeleteTransaction(db, userId, id)
                    else -> errorJson(405, "Method not allowed")
                }
            }

            // Customers
            if (sub == "/customers" && method == "GET") return handleListParties(db, "customers", userId, q)
            if (sub == "/customers" && method == "POST") return handleCreateParty(db, "customers", userId, parseJsonBody(bodyBytes))
            if (sub.startsWith("/customers/")) {
                val id = sub.removePrefix("/customers/")
                return when (method) {
                    "GET" -> handleGetParty(db, "customers", userId, id)
                    "PUT", "PATCH" -> handleUpdateParty(db, "customers", userId, id, parseJsonBody(bodyBytes))
                    "DELETE" -> handleDeleteParty(db, "customers", userId, id)
                    else -> errorJson(405, "Method not allowed")
                }
            }

            // Vendors
            if (sub == "/vendors" && method == "GET") return handleListParties(db, "vendors", userId, q)
            if (sub == "/vendors" && method == "POST") return handleCreateParty(db, "vendors", userId, parseJsonBody(bodyBytes))
            if (sub.startsWith("/vendors/")) {
                val id = sub.removePrefix("/vendors/")
                return when (method) {
                    "GET" -> handleGetParty(db, "vendors", userId, id)
                    "PUT", "PATCH" -> handleUpdateParty(db, "vendors", userId, id, parseJsonBody(bodyBytes))
                    "DELETE" -> handleDeleteParty(db, "vendors", userId, id)
                    else -> errorJson(405, "Method not allowed")
                }
            }

            // Invoices
            if (sub == "/invoices" && method == "GET") return handleListInvoices(db, userId, q)
            if (sub == "/invoices" && method == "POST") return handleCreateInvoice(db, userId, parseJsonBody(bodyBytes))
            if (sub.startsWith("/invoices/")) {
                val rest = sub.removePrefix("/invoices/")
                val parts = rest.split("/")
                val id = parts[0]
                val action = parts.getOrNull(1)
                return when {
                    action == "send" && method == "POST" -> handleSendInvoice(db, userId, id)
                    action == "cancel" && method == "POST" -> handleCancelInvoice(db, userId, id)
                    action == "payments" && method == "GET" -> handleListInvoicePayments(db, userId, id)
                    action == "payments" && method == "POST" -> handleRecordPayment(db, userId, id, parseJsonBody(bodyBytes))
                    action == "pdf" && method == "GET" -> handleInvoicePdf(db, userId, id)
                    action == null && method == "GET" -> handleGetInvoice(db, userId, id)
                    action == null && (method == "PUT" || method == "PATCH") -> handleUpdateInvoice(db, userId, id, parseJsonBody(bodyBytes))
                    action == null && method == "DELETE" -> handleDeleteInvoice(db, userId, id)
                    else -> errorJson(404, "Invoice route not found")
                }
            }

            // Payments
            if (sub == "/payments" && method == "GET") return handleListPayments(db, userId, q)
            if (sub.startsWith("/payments/") && sub.endsWith("/reverse") && method == "POST") {
                val id = sub.removePrefix("/payments/").removeSuffix("/reverse")
                return handleReversePayment(db, userId, id)
            }

            // Notifications
            if (sub == "/notifications" && method == "GET") return handleListNotifications(db, userId)
            if (sub == "/notifications/read-all" && method == "POST") {
                val cv = ContentValues().apply { put("is_read", 1) }
                db.update("notifications", cv, "user_id = ?", arrayOf(userId))
                return jsonResponse(200, JSONObject().put("success", true))
            }
            if (sub == "/notifications/clear-all" && method == "DELETE") {
                val deleted = db.delete("notifications", "user_id = ?", arrayOf(userId))
                return jsonResponse(200, JSONObject().put("success", true).put("message", "Cleared $deleted notifications"))
            }
            if (sub.startsWith("/notifications/") && sub.endsWith("/read") && (method == "PATCH" || method == "POST")) {
                val id = sub.removePrefix("/notifications/").removeSuffix("/read")
                val cv = ContentValues().apply { put("is_read", 1) }
                db.update("notifications", cv, "id = ? AND user_id = ?", arrayOf(id, userId))
                return jsonResponse(200, JSONObject().put("success", true))
            }
            if (sub.startsWith("/notifications/") && method == "DELETE") {
                val id = sub.removePrefix("/notifications/")
                db.delete("notifications", "id = ? AND user_id = ?", arrayOf(id, userId))
                return jsonResponse(200, JSONObject().put("success", true).put("message", "Notification deleted"))
            }

            if (sub == "/auth/providers" && method == "GET") {
                return jsonResponse(
                    200,
                    JSONObject()
                        .put("google_enabled", false)
                        .put("google_client_id", JSONObject.NULL)
                        .put("google_oauth_redirect_enabled", false),
                )
            }

            // Reports (both /reports/{type}?format=csv and /reports/{type}/export/csv)
            if (sub.startsWith("/reports/") && method == "GET") {
                val tail = sub.removePrefix("/reports/")
                val reqMap = q.toMutableMap()
                val cleanType = when {
                    tail.endsWith("/export/csv") -> {
                        reqMap["format"] = "csv"
                        tail.removeSuffix("/export/csv")
                    }
                    tail.endsWith("/export/pdf") -> {
                        reqMap["format"] = "pdf"
                        tail.removeSuffix("/export/pdf")
                    }
                    else -> tail
                }
                return handleReport(db, userId, cleanType, reqMap)
            }

            // Assistant
            if (sub == "/assistant/config") {
                return when (method) {
                    "GET" -> handleGetAssistantConfig(db, userId)
                    "PUT", "PATCH" -> handleUpdateAssistantConfig(db, userId, parseJsonBody(bodyBytes))
                    "DELETE" -> handleDeleteAssistantConfig(db, userId)
                    else -> errorJson(405, "Method not allowed")
                }
            }
            if (sub == "/assistant/config/test" && method == "POST") {
                // Network call happens inside assistant test helper without blocking DB writes long
                val body = parseJsonBody(bodyBytes)
                val prefs = loadAssistantPrefs(db, userId)
                return handleTestAssistantConfig(body, prefs)
            }
            if (sub == "/assistant/conversations" && method == "GET") {
                return handleListConversations(db, userId)
            }
            if (sub.startsWith("/assistant/conversations/")) {
                val rest = sub.removePrefix("/assistant/conversations/")
                if (rest.endsWith("/messages") && method == "GET") {
                    val convId = rest.removeSuffix("/messages")
                    return handleListConversationMessages(db, userId, convId)
                }
                return when (method) {
                    "GET" -> handleGetConversation(db, userId, rest)
                    "PATCH", "PUT" -> handleUpdateConversationTitle(db, userId, rest, parseJsonBody(bodyBytes))
                    "DELETE" -> handleDeleteConversation(db, userId, rest)
                    else -> errorJson(405, "Method not allowed")
                }
            }
            if (sub == "/assistant/chat" && method == "POST") {
                return handleAssistantChat(db, userId, parseJsonBody(bodyBytes))
            }

            // System Backup & Restore (survives phone uninstalls)
            if (sub == "/system/backup/status" && method == "GET") {
                return handleBackupStatus(db)
            }
            if (sub == "/system/backup/download" && method == "GET") {
                return handleBackupDownload()
            }
            if (sub == "/system/backup/restore" && method == "POST") {
                return handleBackupRestore(bodyBytes)
            }

            return errorJson(404, "Route not found: $sub")
        }
    }

    // ---- Auth ----

    private fun resolveUserId(headers: Map<String, String>): String? {
        val authHeader = headers.entries.firstOrNull { it.key.equals("authorization", ignoreCase = true) }?.value ?: return null
        if (!authHeader.startsWith("Bearer ", ignoreCase = true)) return null
        val token = authHeader.substring(7).trim()
        return FinaiosSecurity.verifyJwtSubject(token, jwtSecret)
    }

    private fun handleRegister(body: JSONObject): HttpResponseData {
        val name = body.optString("name", "").trim()
        val email = body.optString("email", "").trim().lowercase(Locale.US)
        val password = body.optString("password", "")
        val currency = body.optString("currency", "INR").ifBlank { "INR" }

        if (name.isEmpty() || email.isEmpty() || password.length < 6) {
            return errorJson(400, "Please enter a valid name, email, and password (min 6 characters).")
        }

        synchronized(dbLock) {
            val db = dbHelper.writableDatabase
            db.rawQuery("SELECT id FROM users WHERE lower(email) = ?", arrayOf(email)).use { c ->
                if (c.moveToFirst()) return errorJson(409, "An account with this email already exists.")
            }

            val id = UUID.randomUUID().toString()
            val now = nowIso()
            val hash = FinaiosSecurity.hashPassword(password)
            db.insertOrThrow(
                "users",
                null,
                ContentValues().apply {
                    put("id", id)
                    put("name", name)
                    put("email", email)
                    put("password_hash", hash)
                    put("is_active", 1)
                    put("created_at", now)
                },
            )
            db.insertOrThrow(
                "user_preferences",
                null,
                ContentValues().apply {
                    put("id", UUID.randomUUID().toString())
                    put("user_id", id)
                    put("currency", currency)
                    put("date_format", "YYYY-MM-DD")
                    put("language", "en")
                    put("theme", "system")
                    put("notification_preferences", """{"emailAlerts":true,"invoiceAlerts":true}""")
                    put("ai_provider", "auto")
                    put("updated_at", now)
                },
            )
            db.insert(
                "notifications",
                null,
                ContentValues().apply {
                    put("id", UUID.randomUUID().toString())
                    put("user_id", id)
                    put("type", "system")
                    put("title", "Welcome to FinAIOS")
                    put("message", "Your private offline financial ledger is ready on Android.")
                    put("is_read", 0)
                    put("created_at", now)
                },
            )

            val access = FinaiosSecurity.createJwt(id, email, jwtSecret)
            val refresh = FinaiosSecurity.createJwt(id, email, jwtSecret, 60L * 60L * 24L * 90L)
            return jsonResponse(
                201,
                JSONObject()
                    .put("success", true)
                    .put(
                        "user",
                        JSONObject()
                            .put("id", id)
                            .put("name", name)
                            .put("email", email)
                            .put("is_active", true)
                            .put("is_verified", false)
                            .put("created_at", now),
                    )
                    .put(
                        "tokens",
                        JSONObject()
                            .put("access_token", access)
                            .put("refresh_token", refresh)
                            .put("token_type", "bearer"),
                    ),
            )
        }
    }

    private fun handleLogin(body: JSONObject): HttpResponseData {
        val email = body.optString("email", "").trim().lowercase(Locale.US)
        val password = body.optString("password", "")
        if (email.isEmpty() || password.isEmpty()) {
            return errorJson(400, "Email and password are required.")
        }

        synchronized(dbLock) {
            val db = dbHelper.readableDatabase
            db.rawQuery(
                "SELECT id, name, email, password_hash, is_active, created_at FROM users WHERE lower(email) = ?",
                arrayOf(email),
            ).use { c ->
                if (!c.moveToFirst()) return errorJson(401, "Invalid email or password.")
                val id = c.getString(0)
                val name = c.getString(1)
                val mail = c.getString(2)
                val hash = c.getString(3)
                val active = c.getInt(4) == 1
                val createdAt = c.getString(5)
                if (!FinaiosSecurity.verifyPassword(password, hash)) {
                    return errorJson(401, "Invalid email or password.")
                }
                val access = FinaiosSecurity.createJwt(id, mail, jwtSecret)
                val refresh = FinaiosSecurity.createJwt(id, mail, jwtSecret, 60L * 60L * 24L * 90L)
                return jsonResponse(
                    200,
                    JSONObject()
                        .put("success", true)
                        .put(
                            "user",
                            JSONObject()
                                .put("id", id)
                                .put("name", name)
                                .put("email", mail)
                                .put("is_active", active)
                                .put("is_verified", false)
                                .put("created_at", createdAt),
                        )
                        .put(
                            "tokens",
                            JSONObject()
                                .put("access_token", access)
                                .put("refresh_token", refresh)
                                .put("token_type", "bearer"),
                        ),
                )
            }
        }
    }

    private fun handleGetUser(db: SQLiteDatabase, userId: String): HttpResponseData {
        db.rawQuery(
            "SELECT id, name, email, is_active, created_at FROM users WHERE id = ?",
            arrayOf(userId),
        ).use { c ->
            if (!c.moveToFirst()) return errorJson(404, "User not found")
            return jsonResponse(
                200,
                JSONObject()
                    .put("id", c.getString(0))
                    .put("name", c.getString(1))
                    .put("email", c.getString(2))
                    .put("is_active", c.getInt(3) == 1)
                    .put("is_verified", false)
                    .put("created_at", c.getString(4)),
            )
        }
    }

    private fun handleUpdateUser(db: SQLiteDatabase, userId: String, body: JSONObject): HttpResponseData {
        val cv = ContentValues()
        if (body.has("name")) cv.put("name", body.optString("name"))
        if (body.has("email")) cv.put("email", body.optString("email").trim().lowercase(Locale.US))
        if (cv.size() > 0) db.update("users", cv, "id = ?", arrayOf(userId))
        return handleGetUser(db, userId)
    }

    private fun handleChangePassword(db: SQLiteDatabase, userId: String, body: JSONObject): HttpResponseData {
        val current = body.optString("current_password", "")
        val next = body.optString("new_password", "")
        if (next.length < 6) return errorJson(400, "New password must be at least 6 characters.")
        db.rawQuery("SELECT password_hash FROM users WHERE id = ?", arrayOf(userId)).use { c ->
            if (!c.moveToFirst()) return errorJson(404, "User not found")
            if (!FinaiosSecurity.verifyPassword(current, c.getString(0))) {
                return errorJson(400, "Current password is incorrect.")
            }
        }
        val cv = ContentValues().apply { put("password_hash", FinaiosSecurity.hashPassword(next)) }
        db.update("users", cv, "id = ?", arrayOf(userId))
        return jsonResponse(200, JSONObject().put("message", "Password changed successfully."))
    }

    // ---- Settings ----

    private fun ensurePrefs(db: SQLiteDatabase, userId: String) {
        db.rawQuery("SELECT id FROM user_preferences WHERE user_id = ?", arrayOf(userId)).use { c ->
            if (c.moveToFirst()) return
        }
        db.insert(
            "user_preferences",
            null,
            ContentValues().apply {
                put("id", UUID.randomUUID().toString())
                put("user_id", userId)
                put("currency", "INR")
                put("date_format", "YYYY-MM-DD")
                put("language", "en")
                put("theme", "system")
                put("notification_preferences", """{"emailAlerts":true,"invoiceAlerts":true}""")
                put("ai_provider", "auto")
                put("updated_at", nowIso())
            },
        )
    }

    private fun handleGetSettings(db: SQLiteDatabase, userId: String): HttpResponseData {
        ensurePrefs(db, userId)
        db.rawQuery(
            "SELECT id, user_id, currency, date_format, language, theme, notification_preferences, updated_at FROM user_preferences WHERE user_id = ?",
            arrayOf(userId),
        ).use { c ->
            c.moveToFirst()
            val notifObj = try {
                JSONObject(c.getString(6) ?: "{}")
            } catch (_: Exception) {
                JSONObject()
            }
            val updated = c.getString(7)
            return jsonResponse(
                200,
                JSONObject()
                    .put("id", c.getString(0))
                    .put("user_id", c.getString(1))
                    .put("currency", c.getString(2))
                    .put("date_format", c.getString(3))
                    .put("language", c.getString(4))
                    .put("theme", c.getString(5))
                    .put("notification_preferences", notifObj)
                    .put("created_at", updated)
                    .put("updated_at", updated),
            )
        }
    }

    private fun handleUpdateSettings(db: SQLiteDatabase, userId: String, body: JSONObject): HttpResponseData {
        ensurePrefs(db, userId)
        val cv = ContentValues().apply { put("updated_at", nowIso()) }
        if (body.has("currency")) cv.put("currency", body.optString("currency"))
        if (body.has("date_format")) cv.put("date_format", body.optString("date_format"))
        if (body.has("language")) cv.put("language", body.optString("language"))
        if (body.has("theme")) cv.put("theme", body.optString("theme"))
        if (body.has("notification_preferences")) {
            val np = body.optJSONObject("notification_preferences")
            if (np != null) cv.put("notification_preferences", np.toString())
        }
        db.update("user_preferences", cv, "user_id = ?", arrayOf(userId))
        return handleGetSettings(db, userId)
    }

    // ---- Categories ----

    private fun handleListCategories(db: SQLiteDatabase, userId: String, type: String?): HttpResponseData {
        val args = mutableListOf(userId)
        val sql = buildString {
            append("SELECT id, user_id, name, type, icon, color, is_system FROM categories WHERE (user_id = ? OR is_system = 1)")
            if (!type.isNullOrBlank()) {
                append(" AND type = ?")
                args.add(type)
            }
            append(" ORDER BY is_system DESC, name ASC")
        }
        val arr = JSONArray()
        db.rawQuery(sql, args.toTypedArray()).use { c ->
            while (c.moveToNext()) {
                arr.put(
                    JSONObject()
                        .put("id", c.getString(0))
                        .put("user_id", if (c.isNull(1)) JSONObject.NULL else c.getString(1))
                        .put("name", c.getString(2))
                        .put("type", c.getString(3))
                        .put("icon", c.getString(4))
                        .put("color", c.getString(5))
                        .put("is_system", c.getInt(6) == 1),
                )
            }
        }
        return jsonResponse(200, arr)
    }

    private fun handleCreateCategory(db: SQLiteDatabase, userId: String, body: JSONObject): HttpResponseData {
        val name = body.optString("name", "").trim()
        val type = body.optString("type", "expense").ifBlank { "expense" }
        if (name.isEmpty()) return errorJson(400, "Category name is required.")
        val id = UUID.randomUUID().toString()
        val icon = body.optString("icon", "folder").ifBlank { "folder" }
        val color = body.optString("color", "#6366f1").ifBlank { "#6366f1" }
        db.insertOrThrow(
            "categories",
            null,
            ContentValues().apply {
                put("id", id)
                put("user_id", userId)
                put("name", name)
                put("type", type)
                put("icon", icon)
                put("color", color)
                put("is_system", 0)
            },
        )
        return jsonResponse(
            201,
            JSONObject()
                .put("id", id)
                .put("user_id", userId)
                .put("name", name)
                .put("type", type)
                .put("icon", icon)
                .put("color", color)
                .put("is_system", false),
        )
    }

    private fun handleUpdateCategory(db: SQLiteDatabase, userId: String, id: String, body: JSONObject): HttpResponseData {
        val cv = ContentValues()
        if (body.has("name")) cv.put("name", body.optString("name"))
        if (body.has("type")) cv.put("type", body.optString("type"))
        if (body.has("icon")) cv.put("icon", body.optString("icon"))
        if (body.has("color")) cv.put("color", body.optString("color"))
        if (cv.size() > 0) db.update("categories", cv, "id = ? AND user_id = ?", arrayOf(id, userId))
        db.rawQuery("SELECT id, user_id, name, type, icon, color, is_system FROM categories WHERE id = ?", arrayOf(id)).use { c ->
            if (!c.moveToFirst()) return errorJson(404, "Category not found")
            return jsonResponse(
                200,
                JSONObject()
                    .put("id", c.getString(0))
                    .put("user_id", if (c.isNull(1)) JSONObject.NULL else c.getString(1))
                    .put("name", c.getString(2))
                    .put("type", c.getString(3))
                    .put("icon", c.getString(4))
                    .put("color", c.getString(5))
                    .put("is_system", c.getInt(6) == 1),
            )
        }
    }

    private fun handleDeleteCategory(db: SQLiteDatabase, userId: String, id: String): HttpResponseData {
        val rows = db.delete("categories", "id = ? AND user_id = ? AND is_system = 0", arrayOf(id, userId))
        if (rows == 0) return errorJson(404, "Category not found or system category")
        return jsonResponse(200, JSONObject().put("deleted", true))
    }

    // ---- Transactions / Income / Expenses ----

    private fun handleTypedTransactionRoutes(
        db: SQLiteDatabase,
        userId: String,
        fixedType: String,
        sub: String,
        method: String,
        q: Map<String, String>,
        bodyBytes: ByteArray,
    ): HttpResponseData {
        return when {
            (sub.isEmpty() || sub == "/") && method == "GET" -> handleListTransactions(db, userId, fixedType, q)
            (sub.isEmpty() || sub == "/") && method == "POST" -> handleCreateTransaction(db, userId, fixedType, parseJsonBody(bodyBytes))
            sub == "/summary" && method == "GET" -> handleTypeSummary(db, userId, fixedType)
            sub == "/by-category" && method == "GET" -> handleByCategory(db, userId, fixedType)
            sub == "/trends" && method == "GET" -> handleTrends(db, userId, fixedType)
            sub.startsWith("/") -> {
                val id = sub.removePrefix("/")
                when (method) {
                    "GET" -> handleGetTransaction(db, userId, id)
                    "PUT", "PATCH" -> handleUpdateTransaction(db, userId, id, parseJsonBody(bodyBytes))
                    "DELETE" -> handleDeleteTransaction(db, userId, id)
                    else -> errorJson(405, "Method not allowed")
                }
            }
            else -> errorJson(404, "Not found")
        }
    }

    private fun handleListTransactions(db: SQLiteDatabase, userId: String, forcedType: String?, q: Map<String, String>): HttpResponseData {
        val args = mutableListOf(userId)
        val where = StringBuilder("t.user_id = ? AND t.is_deleted = 0")
        val typeFilter = forcedType ?: q["type"]
        if (!typeFilter.isNullOrBlank()) {
            where.append(" AND t.type = ?")
            args.add(typeFilter)
        }
        val catId = q["category_id"]
        if (!catId.isNullOrBlank()) {
            where.append(" AND t.category_id = ?")
            args.add(catId)
        }
        val search = q["search"]
        if (!search.isNullOrBlank()) {
            where.append(" AND (lower(t.description) LIKE ? OR lower(coalesce(t.reference,'')) LIKE ?)")
            val pat = "%${search.lowercase(Locale.US)}%"
            args.add(pat)
            args.add(pat)
        }
        val startDate = q["start_date"]
        if (!startDate.isNullOrBlank()) {
            where.append(" AND t.transaction_date >= ?")
            args.add(startDate)
        }
        val endDate = q["end_date"]
        if (!endDate.isNullOrBlank()) {
            where.append(" AND t.transaction_date <= ?")
            args.add(endDate)
        }

        val total = scalarInt(db, "SELECT COUNT(*) FROM transactions t WHERE $where", args.toTypedArray())
        val page = max(1, q["page"]?.toIntOrNull() ?: 1)
        val pageSize = max(1, q["page_size"]?.toIntOrNull() ?: 50)
        val offset = (page - 1) * pageSize

        val sql = """
            SELECT t.id, t.user_id, t.category_id, c.name, c.color, t.type, t.amount, t.currency,
                   t.description, t.transaction_date, t.payment_method, t.reference, t.notes, t.created_at
            FROM transactions t
            LEFT JOIN categories c ON t.category_id = c.id
            WHERE $where
            ORDER BY t.transaction_date DESC, t.created_at DESC
            LIMIT $pageSize OFFSET $offset
        """.trimIndent()

        val items = JSONArray()
        db.rawQuery(sql, args.toTypedArray()).use { c ->
            while (c.moveToNext()) items.put(cursorToTransaction(c))
        }
        val totalPages = max(1, ceil(total.toDouble() / pageSize.toDouble()).toInt())
        return jsonResponse(
            200,
            JSONObject()
                .put("items", items)
                .put("total", total)
                .put("page", page)
                .put("page_size", pageSize)
                .put("total_pages", totalPages),
        )
    }

    private fun handleCreateTransaction(db: SQLiteDatabase, userId: String, forcedType: String?, body: JSONObject): HttpResponseData {
        val type = (forcedType ?: body.optString("type", "expense")).lowercase(Locale.US)
        val amount = body.optDouble("amount", 0.0)
        val description = body.optString("description", "").trim()
        if (amount <= 0.0) return errorJson(400, "Amount must be greater than zero.")
        if (description.isEmpty()) return errorJson(400, "Description is required.")

        val id = UUID.randomUUID().toString()
        val now = nowIso()
        val txDate = body.optString("transaction_date", todayIso()).ifBlank { todayIso() }
        val currency = body.optString("currency", userCurrency(db, userId)).ifBlank { "INR" }
        val categoryId = body.optString("category_id", "").ifBlank { null }
        val method = body.optString("payment_method", "bank_transfer").ifBlank { "bank_transfer" }
        val ref = body.optString("reference", "").ifBlank { null }
        val notes = body.optString("notes", "").ifBlank { null }

        db.insertOrThrow(
            "transactions",
            null,
            ContentValues().apply {
                put("id", id)
                put("user_id", userId)
                if (categoryId != null) put("category_id", categoryId) else putNull("category_id")
                put("type", type)
                put("amount", amount)
                put("currency", currency)
                put("description", description)
                put("transaction_date", txDate)
                put("payment_method", method)
                if (ref != null) put("reference", ref) else putNull("reference")
                if (notes != null) put("notes", notes) else putNull("notes")
                put("is_deleted", 0)
                put("created_at", now)
            },
        )
        return handleGetTransaction(db, userId, id, 201)
    }

    private fun handleGetTransaction(db: SQLiteDatabase, userId: String, id: String, statusCode: Int = 200): HttpResponseData {
        val sql = """
            SELECT t.id, t.user_id, t.category_id, c.name, c.color, t.type, t.amount, t.currency,
                   t.description, t.transaction_date, t.payment_method, t.reference, t.notes, t.created_at
            FROM transactions t
            LEFT JOIN categories c ON t.category_id = c.id
            WHERE t.id = ? AND t.user_id = ? AND t.is_deleted = 0
        """.trimIndent()
        db.rawQuery(sql, arrayOf(id, userId)).use { c ->
            if (!c.moveToFirst()) return errorJson(404, "Transaction not found")
            return jsonResponse(statusCode, cursorToTransaction(c))
        }
    }

    private fun handleUpdateTransaction(db: SQLiteDatabase, userId: String, id: String, body: JSONObject): HttpResponseData {
        val cv = ContentValues()
        if (body.has("category_id")) {
            val cid = body.optString("category_id", "")
            if (cid.isBlank()) cv.putNull("category_id") else cv.put("category_id", cid)
        }
        if (body.has("type")) cv.put("type", body.optString("type"))
        if (body.has("amount")) cv.put("amount", body.optDouble("amount"))
        if (body.has("currency")) cv.put("currency", body.optString("currency"))
        if (body.has("description")) cv.put("description", body.optString("description"))
        if (body.has("transaction_date")) cv.put("transaction_date", body.optString("transaction_date"))
        if (body.has("payment_method")) cv.put("payment_method", body.optString("payment_method"))
        if (body.has("reference")) cv.put("reference", body.optString("reference"))
        if (body.has("notes")) cv.put("notes", body.optString("notes"))
        val updated = if (cv.size() > 0) db.update("transactions", cv, "id = ? AND user_id = ? AND is_deleted = 0", arrayOf(id, userId)) else 1
        if (updated == 0) return errorJson(404, "Transaction not found")
        return handleGetTransaction(db, userId, id)
    }

    private fun handleDeleteTransaction(db: SQLiteDatabase, userId: String, id: String): HttpResponseData {
        val cv = ContentValues().apply { put("is_deleted", 1) }
        val rows = db.update("transactions", cv, "id = ? AND user_id = ? AND is_deleted = 0", arrayOf(id, userId))
        if (rows == 0) return errorJson(404, "Transaction not found")
        return jsonResponse(200, JSONObject().put("deleted", true))
    }

    private fun handleTypeSummary(db: SQLiteDatabase, userId: String, type: String): HttpResponseData {
        val total = scalarDouble(
            db,
            "SELECT coalesce(SUM(amount),0) FROM transactions WHERE user_id = ? AND type = ? AND is_deleted = 0",
            arrayOf(userId, type),
        )
        val monthPrefix = todayIso().take(7)
        val thisMonth = scalarDouble(
            db,
            "SELECT coalesce(SUM(amount),0) FROM transactions WHERE user_id = ? AND type = ? AND is_deleted = 0 AND transaction_date LIKE ?",
            arrayOf(userId, type, "$monthPrefix%"),
        )
        val monthsCount = max(
            1,
            scalarInt(
                db,
                "SELECT COUNT(DISTINCT substr(transaction_date, 1, 7)) FROM transactions WHERE user_id = ? AND type = ? AND is_deleted = 0",
                arrayOf(userId, type),
            ),
        )
        return jsonResponse(
            200,
            JSONObject()
                .put("total", total)
                .put("this_month", thisMonth)
                .put("average_monthly", total / monthsCount.toDouble())
                .put("month_over_month_change_pct", 0.0),
        )
    }

    private fun handleByCategory(db: SQLiteDatabase, userId: String, type: String): HttpResponseData {
        val grandTotal = scalarDouble(
            db,
            "SELECT coalesce(SUM(amount),0) FROM transactions WHERE user_id = ? AND type = ? AND is_deleted = 0",
            arrayOf(userId, type),
        )
        val sql = """
            SELECT coalesce(c.name, 'Uncategorized') as cname,
                   coalesce(c.color, '#94a3b8') as ccolor,
                   SUM(t.amount) as total_amt,
                   COUNT(*) as cnt
            FROM transactions t
            LEFT JOIN categories c ON t.category_id = c.id
            WHERE t.user_id = ? AND t.type = ? AND t.is_deleted = 0
            GROUP BY cname, ccolor
            ORDER BY total_amt DESC
        """.trimIndent()
        val arr = JSONArray()
        db.rawQuery(sql, arrayOf(userId, type)).use { c ->
            while (c.moveToNext()) {
                val amt = c.getDouble(2)
                val pct = if (grandTotal > 0.0) (amt / grandTotal) * 100.0 else 0.0
                arr.put(
                    JSONObject()
                        .put("category_name", c.getString(0))
                        .put("category_color", c.getString(1))
                        .put("amount", amt)
                        .put("percentage", pct)
                        .put("transaction_count", c.getInt(3)),
                )
            }
        }
        return jsonResponse(200, arr)
    }

    private fun handleTrends(db: SQLiteDatabase, userId: String, type: String): HttpResponseData {
        val sql = """
            SELECT substr(transaction_date, 1, 7) as ym, SUM(amount) as total_amt
            FROM transactions
            WHERE user_id = ? AND type = ? AND is_deleted = 0
            GROUP BY ym
            ORDER BY ym ASC
            LIMIT 12
        """.trimIndent()
        val arr = JSONArray()
        db.rawQuery(sql, arrayOf(userId, type)).use { c ->
            while (c.moveToNext()) {
                val ym = c.getString(0)
                val amt = c.getDouble(1)
                arr.put(
                    JSONObject()
                        .put("month", ym)
                        .put("label", ym)
                        .put("amount", amt)
                        .put("total", amt),
                )
            }
        }
        return jsonResponse(200, arr)
    }

    // ---- CSV Preview & Import ----

    private fun extractCsvText(bodyBytes: ByteArray, headers: Map<String, String>): String {
        val raw = String(bodyBytes, StandardCharsets.UTF_8)
        val ct = headers.entries.firstOrNull { it.key.equals("content-type", ignoreCase = true) }?.value ?: ""
        if (!ct.contains("multipart/form-data", ignoreCase = true)) return raw
        val boundaryMatch = Regex("boundary=([^;\\s]+)").find(ct) ?: return raw
        val boundary = "--" + boundaryMatch.groupValues[1].trim('"')
        val part = raw.split(boundary).firstOrNull { it.contains("filename=") || it.contains("name=\"file\"") } ?: return raw
        val idx = part.indexOf("\r\n\r\n").takeIf { it >= 0 } ?: part.indexOf("\n\n").takeIf { it >= 0 } ?: return raw
        val offset = if (part.startsWith("\r\n\r\n", idx)) 4 else 2
        return part.substring(idx + offset).trimEnd('\r', '\n', '-')
    }

    private fun handleCsvPreview(bodyBytes: ByteArray, headers: Map<String, String>): HttpResponseData {
        val csvText = extractCsvText(bodyBytes, headers)
        val lines = csvText.lines().filter { it.isNotBlank() }
        if (lines.isEmpty()) return errorJson(400, "Empty CSV file.")
        val headerCols = lines.first().split(",").map { it.trim().trim('"') }
        val sampleRows = JSONArray()
        for (line in lines.drop(1).take(15)) {
            val vals = line.split(",").map { it.trim().trim('"') }
            val arr = JSONArray()
            headerCols.indices.forEach { idx -> arr.put(vals.getOrElse(idx) { "" }) }
            sampleRows.put(arr)
        }
        return jsonResponse(
            200,
            JSONObject()
                .put("delimiter", ",")
                .put("encoding", "utf-8")
                .put("headers", JSONArray(headerCols))
                .put("sample_rows", sampleRows)
                .put("total_rows", max(0, lines.size - 1)),
        )
    }

    private fun handleCsvImport(db: SQLiteDatabase, userId: String, bodyBytes: ByteArray, headers: Map<String, String>): HttpResponseData {
        val csvText = extractCsvText(bodyBytes, headers)
        val rawBody = String(bodyBytes, StandardCharsets.UTF_8)
        var mappedDate = ""
        var mappedDesc = ""
        var mappedAmt = ""
        var mappedType = ""
        var defaultType = "expense"
        val mapMatch = Regex("name=\"mapping\"[\\r\\n]+\\s*(\\{.*?\\})", RegexOption.DOT_MATCHES_ALL).find(rawBody)
        if (mapMatch != null) {
            try {
                val mJson = JSONObject(mapMatch.groupValues[1])
                mappedDate = mJson.optString("date", "")
                mappedDesc = mJson.optString("description", "")
                mappedAmt = mJson.optString("amount", "")
                mappedType = mJson.optString("type", "")
                defaultType = mJson.optString("default_type", "expense").ifBlank { "expense" }
            } catch (_: Exception) {
            }
        }

        val lines = csvText.lines().filter { it.isNotBlank() }
        if (lines.size < 2) return errorJson(400, "CSV needs a header row and at least one data row.")
        val rawCols = lines.first().split(",").map { it.trim().trim('"') }
        val colsLower = rawCols.map { it.lowercase(Locale.US) }
        val currency = userCurrency(db, userId)
        var imported = 0
        var rejected = 0
        val errors = JSONArray()

        for ((rowIdx, line) in lines.drop(1).withIndex()) {
            val vals = line.split(",").map { it.trim().trim('"') }
            fun col(preferred: String, fallbacks: List<String>): String {
                if (preferred.isNotBlank()) {
                    val exact = rawCols.indexOf(preferred)
                    if (exact >= 0) return vals.getOrElse(exact) { "" }
                }
                for (fb in fallbacks) {
                    val i = colsLower.indexOf(fb)
                    if (i >= 0) return vals.getOrElse(i) { "" }
                }
                return ""
            }
            val amtRaw = col(mappedAmt, listOf("amount", "amt", "total", "value")).replace(Regex("[₹$,\\s]"), "")
            val amt = amtRaw.toDoubleOrNull()
            if (amt == null || amt <= 0.0) {
                rejected++
                errors.put(JSONObject().put("row_number", rowIdx + 2).put("reason", "Invalid amount"))
                continue
            }
            val desc = col(mappedDesc, listOf("description", "desc", "narration", "memo")).ifBlank { "Imported transaction" }
            val rawTypeVal = col(mappedType, listOf("type", "dr_cr")).lowercase(Locale.US)
            val type = when {
                rawTypeVal == "income" || rawTypeVal == "credit" -> "income"
                rawTypeVal == "expense" || rawTypeVal == "debit" -> "expense"
                else -> if (defaultType == "income") "income" else "expense"
            }
            val date = col(mappedDate, listOf("transaction_date", "date")).ifBlank { todayIso() }
            db.insert(
                "transactions",
                null,
                ContentValues().apply {
                    put("id", UUID.randomUUID().toString())
                    put("user_id", userId)
                    putNull("category_id")
                    put("type", type)
                    put("amount", amt)
                    put("currency", currency)
                    put("description", desc)
                    put("transaction_date", date)
                    put("payment_method", "bank_transfer")
                    put("is_deleted", 0)
                    put("created_at", nowIso())
                },
            )
            imported++
        }
        return jsonResponse(
            200,
            JSONObject()
                .put("imported_count", imported)
                .put("duplicates_skipped", 0)
                .put("rejected_count", rejected)
                .put("total_rows", lines.size - 1)
                .put("errors", errors),
        )
    }

    // ---- Customers & Vendors ----

    private fun handleListParties(db: SQLiteDatabase, table: String, userId: String, q: Map<String, String>): HttpResponseData {
        val args = mutableListOf(userId)
        val where = StringBuilder("user_id = ?")
        val search = q["search"]
        if (!search.isNullOrBlank()) {
            where.append(" AND (lower(name) LIKE ? OR lower(coalesce(email,'')) LIKE ? OR lower(coalesce(company,'')) LIKE ?)")
            val pat = "%${search.lowercase(Locale.US)}%"
            args.add(pat); args.add(pat); args.add(pat)
        }
        val total = scalarInt(db, "SELECT COUNT(*) FROM $table WHERE $where", args.toTypedArray())
        val items = JSONArray()
        db.rawQuery(
            "SELECT id, user_id, name, email, phone, company, address, tax_number, notes, created_at FROM $table WHERE $where ORDER BY name ASC",
            args.toTypedArray(),
        ).use { c ->
            while (c.moveToNext()) items.put(cursorToParty(c))
        }
        return jsonResponse(
            200,
            JSONObject().put("items", items).put("total", total).put("page", 1).put("page_size", 100).put("total_pages", 1),
        )
    }

    private fun handleCreateParty(db: SQLiteDatabase, table: String, userId: String, body: JSONObject): HttpResponseData {
        val name = body.optString("name", "").trim()
        if (name.isEmpty()) return errorJson(400, "Name is required.")
        val id = UUID.randomUUID().toString()
        val now = nowIso()
        db.insertOrThrow(
            table,
            null,
            ContentValues().apply {
                put("id", id)
                put("user_id", userId)
                put("name", name)
                put("email", body.optString("email", "").ifBlank { null })
                put("phone", body.optString("phone", "").ifBlank { null })
                put("company", body.optString("company", "").ifBlank { null })
                put("address", body.optString("address", "").ifBlank { null })
                put("tax_number", body.optString("tax_number", "").ifBlank { null })
                put("notes", body.optString("notes", "").ifBlank { null })
                put("created_at", now)
            },
        )
        return handleGetParty(db, table, userId, id, 201)
    }

    private fun handleGetParty(db: SQLiteDatabase, table: String, userId: String, id: String, statusCode: Int = 200): HttpResponseData {
        db.rawQuery(
            "SELECT id, user_id, name, email, phone, company, address, tax_number, notes, created_at FROM $table WHERE id = ? AND user_id = ?",
            arrayOf(id, userId),
        ).use { c ->
            if (!c.moveToFirst()) return errorJson(404, "Record not found")
            return jsonResponse(statusCode, cursorToParty(c))
        }
    }

    private fun handleUpdateParty(db: SQLiteDatabase, table: String, userId: String, id: String, body: JSONObject): HttpResponseData {
        val cv = ContentValues()
        for (field in listOf("name", "email", "phone", "company", "address", "tax_number", "notes")) {
            if (body.has(field)) cv.put(field, body.optString(field, "").ifBlank { null })
        }
        val rows = if (cv.size() > 0) db.update(table, cv, "id = ? AND user_id = ?", arrayOf(id, userId)) else 1
        if (rows == 0) return errorJson(404, "Record not found")
        return handleGetParty(db, table, userId, id)
    }

    private fun handleDeleteParty(db: SQLiteDatabase, table: String, userId: String, id: String): HttpResponseData {
        val rows = db.delete(table, "id = ? AND user_id = ?", arrayOf(id, userId))
        if (rows == 0) return errorJson(404, "Record not found")
        return jsonResponse(200, JSONObject().put("deleted", true))
    }

    // ---- Invoices & Payments ----

    private fun handleListInvoices(db: SQLiteDatabase, userId: String, q: Map<String, String>): HttpResponseData {
        val args = mutableListOf(userId)
        val where = StringBuilder("i.user_id = ?")
        val status = q["status"]
        if (!status.isNullOrBlank()) {
            where.append(" AND i.status = ?")
            args.add(status)
        }
        val sql = """
            SELECT i.id, i.user_id, i.customer_id, coalesce(c.name, 'Customer') as customer_name,
                   i.invoice_number, i.issue_date, i.due_date, i.status, i.currency,
                   i.subtotal, i.tax_total, i.discount_total, i.total_amount, i.amount_paid,
                   i.balance_due, i.notes, i.created_at
            FROM invoices i
            LEFT JOIN customers c ON i.customer_id = c.id
            WHERE $where
            ORDER BY i.created_at DESC
        """.trimIndent()
        val items = JSONArray()
        db.rawQuery(sql, args.toTypedArray()).use { c ->
            while (c.moveToNext()) {
                val invId = c.getString(0)
                items.put(cursorToInvoice(c, loadInvoiceItems(db, invId)))
            }
        }
        return jsonResponse(
            200,
            JSONObject().put("items", items).put("total", items.length()).put("page", 1).put("page_size", 100).put("total_pages", 1),
        )
    }

    private fun handleCreateInvoice(db: SQLiteDatabase, userId: String, body: JSONObject): HttpResponseData {
        val customerId = body.optString("customer_id", "").trim()
        if (customerId.isEmpty()) return errorJson(400, "Customer is required.")
        val itemsJson = body.optJSONArray("items") ?: JSONArray()
        if (itemsJson.length() == 0) return errorJson(400, "At least one invoice line item is required.")

        val id = UUID.randomUUID().toString()
        val now = nowIso()
        val invNum = body.optString("invoice_number", "").ifBlank {
            "INV-${todayIso().replace("-", "")}-${UUID.randomUUID().toString().take(4).uppercase(Locale.US)}"
        }
        val issueDate = body.optString("issue_date", todayIso()).ifBlank { todayIso() }
        val dueDate = body.optString("due_date", issueDate).ifBlank { issueDate }
        val currency = body.optString("currency", userCurrency(db, userId)).ifBlank { "INR" }
        val discount = body.optDouble("discount_total", 0.0)

        var subtotal = 0.0
        var taxTotal = 0.0

        db.beginTransaction()
        try {
            for (i in 0 until itemsJson.length()) {
                val item = itemsJson.getJSONObject(i)
                val qty = item.optDouble("quantity", 1.0)
                val price = item.optDouble("unit_price", 0.0)
                val rate = item.optDouble("tax_rate", 0.0)
                val base = qty * price
                val tax = base * (rate / 100.0)
                val lineTotal = base + tax
                subtotal += base
                taxTotal += tax
                db.insertOrThrow(
                    "invoice_items",
                    null,
                    ContentValues().apply {
                        put("id", UUID.randomUUID().toString())
                        put("invoice_id", id)
                        put("description", item.optString("description", "Item"))
                        put("quantity", qty)
                        put("unit_price", price)
                        put("tax_rate", rate)
                        put("line_total", lineTotal)
                    },
                )
            }
            val totalAmount = max(0.0, subtotal + taxTotal - discount)
            db.insertOrThrow(
                "invoices",
                null,
                ContentValues().apply {
                    put("id", id)
                    put("user_id", userId)
                    put("customer_id", customerId)
                    put("invoice_number", invNum)
                    put("issue_date", issueDate)
                    put("due_date", dueDate)
                    put("status", body.optString("status", "Draft").ifBlank { "Draft" })
                    put("currency", currency)
                    put("subtotal", subtotal)
                    put("tax_total", taxTotal)
                    put("discount_total", discount)
                    put("total_amount", totalAmount)
                    put("amount_paid", 0.0)
                    put("balance_due", totalAmount)
                    put("notes", body.optString("notes", "").ifBlank { null })
                    put("created_at", now)
                },
            )
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
        return handleGetInvoice(db, userId, id, 201)
    }

    private fun handleGetInvoice(db: SQLiteDatabase, userId: String, id: String, statusCode: Int = 200): HttpResponseData {
        val sql = """
            SELECT i.id, i.user_id, i.customer_id, coalesce(c.name, 'Customer') as customer_name,
                   i.invoice_number, i.issue_date, i.due_date, i.status, i.currency,
                   i.subtotal, i.tax_total, i.discount_total, i.total_amount, i.amount_paid,
                   i.balance_due, i.notes, i.created_at
            FROM invoices i
            LEFT JOIN customers c ON i.customer_id = c.id
            WHERE i.id = ? AND i.user_id = ?
        """.trimIndent()
        db.rawQuery(sql, arrayOf(id, userId)).use { c ->
            if (!c.moveToFirst()) return errorJson(404, "Invoice not found")
            return jsonResponse(statusCode, cursorToInvoice(c, loadInvoiceItems(db, id)))
        }
    }

    private fun handleUpdateInvoice(db: SQLiteDatabase, userId: String, id: String, body: JSONObject): HttpResponseData {
        val cv = ContentValues()
        if (body.has("status")) cv.put("status", body.optString("status"))
        if (body.has("issue_date")) cv.put("issue_date", body.optString("issue_date"))
        if (body.has("due_date")) cv.put("due_date", body.optString("due_date"))
        if (body.has("notes")) cv.put("notes", body.optString("notes"))
        if (cv.size() > 0) db.update("invoices", cv, "id = ? AND user_id = ?", arrayOf(id, userId))
        return handleGetInvoice(db, userId, id)
    }

    private fun handleDeleteInvoice(db: SQLiteDatabase, userId: String, id: String): HttpResponseData {
        db.delete("payments", "invoice_id = ? AND user_id = ?", arrayOf(id, userId))
        db.delete("invoice_items", "invoice_id = ?", arrayOf(id))
        val rows = db.delete("invoices", "id = ? AND user_id = ?", arrayOf(id, userId))
        if (rows == 0) return errorJson(404, "Invoice not found")
        return jsonResponse(200, JSONObject().put("deleted", true))
    }

    private fun handleSendInvoice(db: SQLiteDatabase, userId: String, id: String): HttpResponseData {
        db.update("invoices", ContentValues().apply { put("status", "Sent") }, "id = ? AND user_id = ?", arrayOf(id, userId))
        return handleGetInvoice(db, userId, id)
    }

    private fun handleCancelInvoice(db: SQLiteDatabase, userId: String, id: String): HttpResponseData {
        db.update("invoices", ContentValues().apply { put("status", "Cancelled") }, "id = ? AND user_id = ?", arrayOf(id, userId))
        return handleGetInvoice(db, userId, id)
    }

    private fun handleListInvoicePayments(db: SQLiteDatabase, userId: String, invoiceId: String): HttpResponseData {
        val arr = JSONArray()
        db.rawQuery(
            "SELECT id, user_id, invoice_id, amount, payment_date, payment_method, reference, notes, is_reversed, created_at FROM payments WHERE invoice_id = ? AND user_id = ? ORDER BY created_at DESC",
            arrayOf(invoiceId, userId),
        ).use { c ->
            while (c.moveToNext()) arr.put(cursorToPayment(c))
        }
        return jsonResponse(200, arr)
    }

    private fun handleRecordPayment(db: SQLiteDatabase, userId: String, invoiceId: String, body: JSONObject): HttpResponseData {
        val amount = body.optDouble("amount", 0.0)
        if (amount <= 0.0) return errorJson(400, "Payment amount must be greater than zero.")
        db.rawQuery("SELECT total_amount, amount_paid, balance_due, invoice_number FROM invoices WHERE id = ? AND user_id = ?", arrayOf(invoiceId, userId)).use { c ->
            if (!c.moveToFirst()) return errorJson(404, "Invoice not found")
            val total = c.getDouble(0)
            val paid = c.getDouble(1)
            val newPaid = paid + amount
            val newBal = max(0.0, total - newPaid)
            val newStatus = if (newBal <= 0.009) "Paid" else "Partial"

            val pid = UUID.randomUUID().toString()
            db.insertOrThrow(
                "payments",
                null,
                ContentValues().apply {
                    put("id", pid)
                    put("user_id", userId)
                    put("invoice_id", invoiceId)
                    put("amount", amount)
                    put("payment_date", body.optString("payment_date", todayIso()).ifBlank { todayIso() })
                    put("payment_method", body.optString("payment_method", "bank_transfer").ifBlank { "bank_transfer" })
                    put("reference", body.optString("reference", "").ifBlank { null })
                    put("notes", body.optString("notes", "").ifBlank { null })
                    put("is_reversed", 0)
                    put("created_at", nowIso())
                },
            )
            db.update(
                "invoices",
                ContentValues().apply {
                    put("amount_paid", newPaid)
                    put("balance_due", newBal)
                    put("status", newStatus)
                },
                "id = ? AND user_id = ?",
                arrayOf(invoiceId, userId),
            )
            return handleGetInvoice(db, userId, invoiceId)
        }
    }

    private fun handleListPayments(db: SQLiteDatabase, userId: String, q: Map<String, String>): HttpResponseData {
        val items = JSONArray()
        db.rawQuery(
            """
            SELECT p.id, p.user_id, p.invoice_id, p.amount, p.payment_date, p.payment_method,
                   p.reference, p.notes, p.is_reversed, p.created_at, i.invoice_number
            FROM payments p
            LEFT JOIN invoices i ON p.invoice_id = i.id
            WHERE p.user_id = ?
            ORDER BY p.created_at DESC
            """.trimIndent(),
            arrayOf(userId),
        ).use { c ->
            while (c.moveToNext()) {
                items.put(cursorToPayment(c).put("invoice_number", c.getString(10) ?: ""))
            }
        }
        return jsonResponse(
            200,
            JSONObject().put("items", items).put("total", items.length()).put("page", 1).put("page_size", 100).put("total_pages", 1),
        )
    }

    private fun handleReversePayment(db: SQLiteDatabase, userId: String, paymentId: String): HttpResponseData {
        db.rawQuery("SELECT invoice_id, amount, is_reversed FROM payments WHERE id = ? AND user_id = ?", arrayOf(paymentId, userId)).use { c ->
            if (!c.moveToFirst()) return errorJson(404, "Payment not found")
            if (c.getInt(2) == 1) return errorJson(400, "Payment already reversed")
            val invoiceId = c.getString(0)
            val amt = c.getDouble(1)
            db.update("payments", ContentValues().apply { put("is_reversed", 1) }, "id = ? AND user_id = ?", arrayOf(paymentId, userId))
            db.rawQuery("SELECT total_amount, amount_paid FROM invoices WHERE id = ?", arrayOf(invoiceId)).use { inv ->
                if (inv.moveToFirst()) {
                    val tot = inv.getDouble(0)
                    val newPaid = max(0.0, inv.getDouble(1) - amt)
                    val newBal = max(0.0, tot - newPaid)
                    val status = when {
                        newPaid <= 0.009 -> "Sent"
                        newBal > 0.009 -> "Partial"
                        else -> "Paid"
                    }
                    db.update(
                        "invoices",
                        ContentValues().apply {
                            put("amount_paid", newPaid)
                            put("balance_due", newBal)
                            put("status", status)
                        },
                        "id = ?",
                        arrayOf(invoiceId),
                    )
                }
            }
            return jsonResponse(200, JSONObject().put("reversed", true))
        }
    }

    private fun handleInvoicePdf(db: SQLiteDatabase, userId: String, id: String): HttpResponseData {
        val resp = handleGetInvoice(db, userId, id)
        if (resp.status != 200) return resp
        val inv = JSONObject(String(resp.body, StandardCharsets.UTF_8))
        val lines = mutableListOf(
            "Invoice: ${inv.optString("invoice_number")}",
            "Customer: ${inv.optString("customer_name")}",
            "Status: ${inv.optString("status")}",
            "Issue Date: ${inv.optString("issue_date")}   Due Date: ${inv.optString("due_date")}",
            "Subtotal: ${inv.optString("currency")} ${"%.2f".format(inv.optDouble("subtotal"))}",
            "Tax: ${inv.optString("currency")} ${"%.2f".format(inv.optDouble("tax_total"))}",
            "Total: ${inv.optString("currency")} ${"%.2f".format(inv.optDouble("total_amount"))}",
            "Balance Due: ${inv.optString("currency")} ${"%.2f".format(inv.optDouble("balance_due"))}",
        )
        val pdfBytes = FinaiosSecurity.buildSimplePdf("FinAIOS Invoice", lines)
        return HttpResponseData(
            200,
            "application/pdf",
            pdfBytes,
            mapOf("Content-Disposition" to "attachment; filename=\"${inv.optString("invoice_number")}.pdf\""),
        )
    }

    // ---- Dashboard & Reports ----

    private fun handleDashboardSummary(db: SQLiteDatabase, userId: String): HttpResponseData {
        val totalIncome = scalarDouble(
            db,
            "SELECT coalesce(SUM(amount),0) FROM transactions WHERE user_id = ? AND type = 'income' AND is_deleted = 0",
            arrayOf(userId),
        )
        val totalExpense = scalarDouble(
            db,
            "SELECT coalesce(SUM(amount),0) FROM transactions WHERE user_id = ? AND type = 'expense' AND is_deleted = 0",
            arrayOf(userId),
        )
        val outstanding = scalarDouble(
            db,
            "SELECT coalesce(SUM(balance_due),0) FROM invoices WHERE user_id = ? AND status NOT IN ('Paid','Cancelled')",
            arrayOf(userId),
        )
        val net = totalIncome - totalExpense

        val recentTx = JSONArray()
        db.rawQuery(
            """
            SELECT t.id, t.user_id, t.category_id, c.name, c.color, t.type, t.amount, t.currency,
                   t.description, t.transaction_date, t.payment_method, t.reference, t.notes, t.created_at
            FROM transactions t LEFT JOIN categories c ON t.category_id = c.id
            WHERE t.user_id = ? AND t.is_deleted = 0
            ORDER BY t.transaction_date DESC, t.created_at DESC LIMIT 8
            """.trimIndent(),
            arrayOf(userId),
        ).use { c -> while (c.moveToNext()) recentTx.put(cursorToTransaction(c)) }

        val recentInv = JSONArray()
        db.rawQuery(
            """
            SELECT i.id, i.user_id, i.customer_id, coalesce(c.name,'Customer'),
                   i.invoice_number, i.issue_date, i.due_date, i.status, i.currency,
                   i.subtotal, i.tax_total, i.discount_total, i.total_amount, i.amount_paid,
                   i.balance_due, i.notes, i.created_at
            FROM invoices i LEFT JOIN customers c ON i.customer_id = c.id
            WHERE i.user_id = ? ORDER BY i.created_at DESC LIMIT 6
            """.trimIndent(),
            arrayOf(userId),
        ).use { c -> while (c.moveToNext()) recentInv.put(cursorToInvoice(c, JSONArray())) }

        val monthNames = listOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
        val incMap = DoubleArray(12)
        val expMap = DoubleArray(12)
        val activeYear = todayIso().take(4)
        db.rawQuery(
            """
            SELECT substr(transaction_date, 6, 2) as mm,
                   SUM(CASE WHEN type='income' THEN amount ELSE 0 END) as inc,
                   SUM(CASE WHEN type='expense' THEN amount ELSE 0 END) as exp
            FROM transactions WHERE user_id = ? AND is_deleted = 0 AND transaction_date LIKE ?
            GROUP BY mm
            """.trimIndent(),
            arrayOf(userId, "$activeYear%"),
        ).use { c ->
            while (c.moveToNext()) {
                val mIdx = (c.getString(0)?.toIntOrNull() ?: 0) - 1
                if (mIdx in 0..11) {
                    incMap[mIdx] = c.getDouble(1)
                    expMap[mIdx] = c.getDouble(2)
                }
            }
        }
        val cashFlow = JSONArray()
        for (i in 0..11) {
            val inc = incMap[i]
            val exp = expMap[i]
            cashFlow.put(
                JSONObject()
                    .put("month", i + 1)
                    .put("month_name", monthNames[i])
                    .put("income", inc)
                    .put("expense", exp)
                    .put("net_cashflow", inc - exp),
            )
        }

        return jsonResponse(
            200,
            JSONObject()
                .put("total_balance", net)
                .put("total_income", totalIncome)
                .put("total_expenses", totalExpense)
                .put("net_cash_flow", net)
                .put("outstanding_invoices_amount", outstanding)
                .put("recent_transactions", recentTx)
                .put("recent_invoices", recentInv)
                .put("monthly_cash_flow", cashFlow)
                .put("expense_breakdown", JSONArray(String(handleByCategory(db, userId, "expense").body, StandardCharsets.UTF_8)))
                .put("income_breakdown", JSONArray(String(handleByCategory(db, userId, "income").body, StandardCharsets.UTF_8))),
        )
    }

    private fun handleReport(db: SQLiteDatabase, userId: String, reportType: String, q: Map<String, String>): HttpResponseData {
        val format = q["format"]?.lowercase(Locale.US) ?: "json"
        val income = scalarDouble(db, "SELECT coalesce(SUM(amount),0) FROM transactions WHERE user_id = ? AND type='income' AND is_deleted=0", arrayOf(userId))
        val expense = scalarDouble(db, "SELECT coalesce(SUM(amount),0) FROM transactions WHERE user_id = ? AND type='expense' AND is_deleted=0", arrayOf(userId))
        val net = income - expense
        val cur = userCurrency(db, userId)

        if (format == "csv") {
            val sb = StringBuilder("Date,Type,Description,Amount,Currency\n")
            db.rawQuery(
                "SELECT transaction_date, type, description, amount, currency FROM transactions WHERE user_id = ? AND is_deleted = 0 ORDER BY transaction_date DESC",
                arrayOf(userId),
            ).use { c ->
                while (c.moveToNext()) {
                    sb.append(FinaiosSecurity.sanitizeCsvCell(c.getString(0))).append(',')
                    sb.append(FinaiosSecurity.sanitizeCsvCell(c.getString(1))).append(',')
                    sb.append(FinaiosSecurity.sanitizeCsvCell(c.getString(2))).append(',')
                    sb.append(c.getDouble(3)).append(',')
                    sb.append(FinaiosSecurity.sanitizeCsvCell(c.getString(4))).append('\n')
                }
            }
            return HttpResponseData(
                200,
                "text/csv; charset=utf-8",
                sb.toString().toByteArray(StandardCharsets.UTF_8),
                mapOf("Content-Disposition" to "attachment; filename=\"finaios-$reportType.csv\""),
            )
        }

        if (format == "pdf") {
            val lines = mutableListOf(
                "Report: $reportType",
                "Generated: ${todayIso()}",
                "Total Income: $cur ${"%.2f".format(income)}",
                "Total Expenses: $cur ${"%.2f".format(expense)}",
                "Net Balance: $cur ${"%.2f".format(net)}",
            )
            return HttpResponseData(
                200,
                "application/pdf",
                FinaiosSecurity.buildSimplePdf("FinAIOS Financial Report", lines),
                mapOf("Content-Disposition" to "attachment; filename=\"finaios-$reportType.pdf\""),
            )
        }

        return jsonResponse(
            200,
            JSONObject()
                .put("report_type", reportType)
                .put("currency", cur)
                .put("total_income", income)
                .put("total_expenses", expense)
                .put("net_profit", net)
                .put("summary", JSONObject().put("income", income).put("expenses", expense).put("net", net)),
        )
    }

    // ---- Notifications ----

    private fun handleListNotifications(db: SQLiteDatabase, userId: String): HttpResponseData {
        val items = JSONArray()
        var unread = 0
        db.rawQuery(
            "SELECT id, type, title, message, is_read, created_at FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50",
            arrayOf(userId),
        ).use { c ->
            while (c.moveToNext()) {
                val read = c.getInt(4) == 1
                if (!read) unread++
                items.put(
                    JSONObject()
                        .put("id", c.getString(0))
                        .put("type", c.getString(1))
                        .put("title", c.getString(2))
                        .put("message", c.getString(3))
                        .put("is_read", read)
                        .put("created_at", c.getString(5)),
                )
            }
        }
        return jsonResponse(200, JSONObject().put("items", items).put("unread_count", unread))
    }

    // ---- AI Assistant (BYOK Gemini / OpenAI + Local SQL Fallback) ----

    private data class AssistantPrefs(val provider: String, val model: String, val apiKey: String)

    private fun loadAssistantPrefs(db: SQLiteDatabase, userId: String): AssistantPrefs {
        ensurePrefs(db, userId)
        db.rawQuery("SELECT ai_provider, ai_model, ai_api_key FROM user_preferences WHERE user_id = ?", arrayOf(userId)).use { c ->
            c.moveToFirst()
            val p = c.getString(0) ?: "auto"
            val m = c.getString(1) ?: ""
            val k = c.getString(2) ?: ""
            return AssistantPrefs(p, m, k)
        }
    }

    private fun handleGetAssistantConfig(db: SQLiteDatabase, userId: String): HttpResponseData {
        val prefs = loadAssistantPrefs(db, userId)
        val effective = when {
            prefs.apiKey.startsWith("AIza") || prefs.apiKey.startsWith("AQ.") -> "gemini"
            prefs.apiKey.startsWith("sk-") -> "openai"
            prefs.apiKey.isNotBlank() && prefs.provider != "auto" -> prefs.provider
            else -> "local"
        }
        val configured = prefs.apiKey.isNotBlank()
        return jsonResponse(
            200,
            JSONObject()
                .put("configured", configured)
                .put("provider", effective)
                .put("preferred_provider", prefs.provider)
                .put("model", prefs.model.ifBlank { JSONObject.NULL })
                .put("masked_key", FinaiosSecurity.maskApiKey(prefs.apiKey) ?: JSONObject.NULL)
                .put("source", if (configured) "user" else "none")
                .put("free_tokens_used", 0)
                .put("free_tokens_limit", 0)
                .put("free_tokens_remaining", 0)
                .put("trial_exhausted", false),
        )
    }

    private fun handleUpdateAssistantConfig(db: SQLiteDatabase, userId: String, body: JSONObject): HttpResponseData {
        ensurePrefs(db, userId)
        val cv = ContentValues().apply { put("updated_at", nowIso()) }
        if (body.has("provider")) cv.put("ai_provider", body.optString("provider", "auto"))
        if (body.has("model")) cv.put("ai_model", body.optString("model", ""))
        if (body.has("api_key")) {
            val key = body.optString("api_key", "").trim()
            if (key.isNotEmpty()) cv.put("ai_api_key", key)
        }
        db.update("user_preferences", cv, "user_id = ?", arrayOf(userId))
        return handleGetAssistantConfig(db, userId)
    }

    private fun handleDeleteAssistantConfig(db: SQLiteDatabase, userId: String): HttpResponseData {
        db.update(
            "user_preferences",
            ContentValues().apply {
                put("ai_provider", "auto")
                putNull("ai_model")
                putNull("ai_api_key")
                put("updated_at", nowIso())
            },
            "user_id = ?",
            arrayOf(userId),
        )
        return handleGetAssistantConfig(db, userId)
    }

    private fun handleTestAssistantConfig(body: JSONObject, saved: AssistantPrefs): HttpResponseData {
        val key = body.optString("api_key", "").ifBlank { saved.apiKey }.trim()
        val reqProvider = body.optString("provider", saved.provider).ifBlank { "auto" }
        val resolved = when {
            reqProvider == "gemini" || (reqProvider == "auto" && (key.startsWith("AIza") || key.startsWith("AQ."))) -> "gemini"
            reqProvider == "openai" || (reqProvider == "auto" && key.startsWith("sk-")) -> "openai"
            key.isBlank() -> "local"
            else -> reqProvider
        }
        if (resolved == "local" || key.isBlank()) {
            return jsonResponse(
                200,
                JSONObject()
                    .put("ok", true)
                    .put("provider", "local")
                    .put("model", JSONObject.NULL)
                    .put("detail", "Offline FinAIOS Assistant active (paste a Gemini or OpenAI API key anytime)."),
            )
        }
        val rawModel = body.optString("model", saved.model).trim()
        val normalizedModel = when (rawModel.lowercase(Locale.US)) {
            "", "gemini-lite", "gemini lite", "flash-lite", "gemini-3.5-flash-lite" ->
                if (resolved == "gemini") "gemini-2.5-flash-lite" else "gpt-4o-mini"
            else -> rawModel
        }
        val candidates = if (resolved == "gemini") {
            listOf(normalizedModel, "gemini-2.5-flash-lite", "gemini-2.5-flash", "gemini-2.0-flash-lite", "gemini-2.0-flash").distinct()
        } else {
            listOf(normalizedModel)
        }
        val start = System.currentTimeMillis()
        var workingModel = normalizedModel
        var lastResult: Result<String> = Result.failure(IllegalStateException("Connection failed"))
        for (cand in candidates) {
            lastResult = callExternalLlm(resolved, cand, key, "Reply with OK.", "Ping")
            if (lastResult.isSuccess) {
                workingModel = cand
                break
            }
            if (!lastResult.exceptionOrNull()?.message.orEmpty().contains("404")) break
        }
        val ms = System.currentTimeMillis() - start
        return if (lastResult.isSuccess) {
            jsonResponse(
                200,
                JSONObject()
                    .put("ok", true)
                    .put("provider", resolved)
                    .put("model", workingModel)
                    .put("latency_ms", ms)
                    .put("detail", "Connected cleanly to ${resolved.uppercase(Locale.US)} ($workingModel) in ${ms}ms."),
            )
        } else {
            jsonResponse(
                200,
                JSONObject()
                    .put("ok", false)
                    .put("provider", resolved)
                    .put("model", normalizedModel)
                    .put("detail", lastResult.exceptionOrNull()?.message ?: "Connection failed"),
            )
        }
    }

    private fun handleListConversations(db: SQLiteDatabase, userId: String): HttpResponseData {
        val arr = JSONArray()
        db.rawQuery(
            "SELECT id, title, created_at, updated_at FROM ai_conversations WHERE user_id = ? ORDER BY updated_at DESC LIMIT 30",
            arrayOf(userId),
        ).use { c ->
            while (c.moveToNext()) {
                arr.put(
                    JSONObject()
                        .put("id", c.getString(0))
                        .put("title", c.getString(1))
                        .put("created_at", c.getString(2))
                        .put("updated_at", c.getString(3)),
                )
            }
        }
        return jsonResponse(200, arr)
    }

    private fun handleGetConversation(db: SQLiteDatabase, userId: String, convId: String): HttpResponseData {
        db.rawQuery("SELECT id, title, created_at, updated_at FROM ai_conversations WHERE id = ? AND user_id = ?", arrayOf(convId, userId)).use { c ->
            if (!c.moveToFirst()) return errorJson(404, "Conversation not found")
            val msgs = JSONArray()
            db.rawQuery("SELECT id, role, content, created_at FROM ai_messages WHERE conversation_id = ? ORDER BY created_at ASC", arrayOf(convId)).use { mc ->
                while (mc.moveToNext()) {
                    msgs.put(
                        JSONObject()
                            .put("id", mc.getString(0))
                            .put("role", mc.getString(1))
                            .put("content", mc.getString(2))
                            .put("created_at", mc.getString(3)),
                    )
                }
            }
            return jsonResponse(
                200,
                JSONObject()
                    .put("id", c.getString(0))
                    .put("title", c.getString(1))
                    .put("created_at", c.getString(2))
                    .put("updated_at", c.getString(3))
                    .put("messages", msgs),
            )
        }
    }

    private fun handleListConversationMessages(db: SQLiteDatabase, userId: String, convId: String): HttpResponseData {
        db.rawQuery("SELECT id FROM ai_conversations WHERE id = ? AND user_id = ?", arrayOf(convId, userId)).use { c ->
            if (!c.moveToFirst()) return errorJson(404, "Conversation not found")
        }
        val msgs = JSONArray()
        db.rawQuery("SELECT id, role, content, created_at FROM ai_messages WHERE conversation_id = ? ORDER BY created_at ASC", arrayOf(convId)).use { mc ->
            while (mc.moveToNext()) {
                msgs.put(
                    JSONObject()
                        .put("id", mc.getString(0))
                        .put("conversation_id", convId)
                        .put("role", mc.getString(1))
                        .put("content", mc.getString(2))
                        .put("created_at", mc.getString(3)),
                )
            }
        }
        return jsonResponse(200, msgs)
    }

    private fun handleUpdateConversationTitle(db: SQLiteDatabase, userId: String, convId: String, body: JSONObject): HttpResponseData {
        val title = body.optString("title", "").trim()
        if (title.isNotEmpty()) {
            db.update("ai_conversations", ContentValues().apply { put("title", title); put("updated_at", nowIso()) }, "id = ? AND user_id = ?", arrayOf(convId, userId))
        }
        return handleGetConversation(db, userId, convId)
    }

    private fun handleDeleteConversation(db: SQLiteDatabase, userId: String, convId: String): HttpResponseData {
        db.delete("ai_messages", "conversation_id = ?", arrayOf(convId))
        val rows = db.delete("ai_conversations", "id = ? AND user_id = ?", arrayOf(convId, userId))
        if (rows == 0) return errorJson(404, "Conversation not found")
        return jsonResponse(200, JSONObject().put("deleted", true))
    }

    private fun handleAssistantChat(db: SQLiteDatabase, userId: String, body: JSONObject): HttpResponseData {
        val message = body.optString("message", "").trim()
        if (message.isEmpty()) return errorJson(400, "Message is required.")

        val now = nowIso()
        val convId = body.optString("conversation_id", "").ifBlank { UUID.randomUUID().toString() }
        val exists = scalarInt(db, "SELECT COUNT(*) FROM ai_conversations WHERE id = ? AND user_id = ?", arrayOf(convId, userId)) > 0
        if (!exists) {
            db.insert(
                "ai_conversations",
                null,
                ContentValues().apply {
                    put("id", convId)
                    put("user_id", userId)
                    put("title", message.take(48))
                    put("created_at", now)
                    put("updated_at", now)
                },
            )
        } else {
            db.update("ai_conversations", ContentValues().apply { put("updated_at", now) }, "id = ?", arrayOf(convId))
        }

        db.insert(
            "ai_messages",
            null,
            ContentValues().apply {
                put("id", UUID.randomUUID().toString())
                put("conversation_id", convId)
                put("role", "user")
                put("content", message)
                put("created_at", now)
            },
        )

        val cur = userCurrency(db, userId)
        val income = scalarDouble(db, "SELECT coalesce(SUM(amount),0) FROM transactions WHERE user_id = ? AND type='income' AND is_deleted=0", arrayOf(userId))
        val expense = scalarDouble(db, "SELECT coalesce(SUM(amount),0) FROM transactions WHERE user_id = ? AND type='expense' AND is_deleted=0", arrayOf(userId))
        val outstanding = scalarDouble(db, "SELECT coalesce(SUM(balance_due),0) FROM invoices WHERE user_id = ? AND status NOT IN ('Paid','Cancelled')", arrayOf(userId))
        val txCount = scalarInt(db, "SELECT COUNT(*) FROM transactions WHERE user_id = ? AND is_deleted=0", arrayOf(userId))

        val ledgerContext = """
            You are FinAIOS Assistant running natively on the user's Android device.
            Live Ledger Snapshot ($cur):
            - Total Income: ${"%.2f".format(income)}
            - Total Expenses: ${"%.2f".format(expense)}
            - Net Balance: ${"%.2f".format(income - expense)}
            - Unpaid Invoices Due: ${"%.2f".format(outstanding)}
            - Recorded Transactions: $txCount
            Be concise, helpful, and accurate based strictly on these numbers.
        """.trimIndent()

        val prefs = loadAssistantPrefs(db, userId)
        val effective = when {
            prefs.apiKey.startsWith("AIza") || prefs.apiKey.startsWith("AQ.") -> "gemini"
            prefs.apiKey.startsWith("sk-") -> "openai"
            prefs.provider in listOf("gemini", "openai") && prefs.apiKey.isNotBlank() -> prefs.provider
            else -> "local"
        }

        var usedProvider = "local"
        var usedModel = "offline-ledger"
        var replyText = ""

        if (effective != "local" && prefs.apiKey.isNotBlank()) {
            usedModel = prefs.model.ifBlank { if (effective == "gemini") "gemini-2.5-flash" else "gpt-4o-mini" }
            val result = callExternalLlm(effective, usedModel, prefs.apiKey, ledgerContext, message)
            if (result.isSuccess) {
                usedProvider = effective
                replyText = result.getOrThrow()
            }
        }

        if (replyText.isBlank()) {
            usedProvider = "local"
            usedModel = "offline-ledger"
            replyText = buildOfflineReply(message, cur, income, expense, outstanding, txCount)
        }

        db.insert(
            "ai_messages",
            null,
            ContentValues().apply {
                put("id", UUID.randomUUID().toString())
                put("conversation_id", convId)
                put("role", "assistant")
                put("content", replyText)
                put("created_at", nowIso())
            },
        )

        return jsonResponse(
            200,
            JSONObject()
                .put("conversation_id", convId)
                .put("message", replyText)
                .put("tools_called", JSONArray())
                .put("provider_used", usedProvider)
                .put("key_source", if (usedProvider == "local") "none" else "user")
                .put("free_tokens_used", 0)
                .put("free_tokens_limit", 0)
                .put("free_tokens_remaining", 0)
                .put("trial_exhausted", false)
                .put("created_at", nowIso()),
        )
    }

    private fun buildOfflineReply(q: String, cur: String, income: Double, expense: Double, outstanding: Double, count: Int): String {
        val net = income - expense
        val lower = q.lowercase(Locale.US)
        return when {
            "invoice" in lower || "due" in lower ->
                "You currently have $cur ${"%.2f".format(outstanding)} in unpaid invoice balances."
            "income" in lower || "earn" in lower ->
                "Total recorded income is $cur ${"%.2f".format(income)} across your ledger ($count total transactions)."
            "expense" in lower || "spend" in lower ->
                "Total recorded expenses are $cur ${"%.2f".format(expense)}, leaving a net balance of $cur ${"%.2f".format(net)}."
            else ->
                "FinAIOS Ledger Summary ($cur): Income ${"%.2f".format(income)} | Expenses ${"%.2f".format(expense)} | Net ${"%.2f".format(net)} | Unpaid Invoices ${"%.2f".format(outstanding)}. Add your Gemini or OpenAI key in Settings for cloud reasoning."
        }
    }

    private fun callExternalLlm(provider: String, model: String, apiKey: String, systemPrompt: String, userMsg: String): Result<String> {
        return try {
            val endpoint = if (provider == "gemini") {
                "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
            } else {
                "https://api.openai.com/v1/chat/completions"
            }
            val conn = (URL(endpoint).openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 15_000
                readTimeout = 25_000
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
                setRequestProperty("Authorization", "Bearer $apiKey")
            }
            val payload = JSONObject()
                .put("model", model)
                .put(
                    "messages",
                    JSONArray()
                        .put(JSONObject().put("role", "system").put("content", systemPrompt))
                        .put(JSONObject().put("role", "user").put("content", userMsg)),
                )
            OutputStreamWriter(conn.outputStream, StandardCharsets.UTF_8).use { it.write(payload.toString()) }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val bodyStr = BufferedReader(InputStreamReader(stream, StandardCharsets.UTF_8)).use { it.readText() }
            if (code !in 200..299) {
                return Result.failure(IllegalStateException("Provider HTTP $code: ${bodyStr.take(180)}"))
            }
            val parsed = JSONObject(bodyStr)
            val content = parsed.getJSONArray("choices").getJSONObject(0).getJSONObject("message").getString("content")
            Result.success(content)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    // ---- Cursor & DB Helpers ----

    private fun cursorToTransaction(c: Cursor): JSONObject {
        return JSONObject()
            .put("id", c.getString(0))
            .put("user_id", c.getString(1))
            .put("category_id", if (c.isNull(2)) JSONObject.NULL else c.getString(2))
            .put("category_name", c.getString(3) ?: "Uncategorized")
            .put("category_color", c.getString(4) ?: "#94a3b8")
            .put("type", c.getString(5))
            .put("amount", c.getDouble(6))
            .put("currency", c.getString(7))
            .put("description", c.getString(8))
            .put("transaction_date", c.getString(9))
            .put("payment_method", c.getString(10))
            .put("reference", if (c.isNull(11)) "" else c.getString(11))
            .put("notes", if (c.isNull(12)) "" else c.getString(12))
            .put("created_at", c.getString(13))
    }

    private fun cursorToParty(c: Cursor): JSONObject {
        return JSONObject()
            .put("id", c.getString(0))
            .put("user_id", c.getString(1))
            .put("name", c.getString(2))
            .put("email", if (c.isNull(3)) "" else c.getString(3))
            .put("phone", if (c.isNull(4)) "" else c.getString(4))
            .put("company", if (c.isNull(5)) "" else c.getString(5))
            .put("address", if (c.isNull(6)) "" else c.getString(6))
            .put("tax_number", if (c.isNull(7)) "" else c.getString(7))
            .put("notes", if (c.isNull(8)) "" else c.getString(8))
            .put("created_at", c.getString(9))
    }

    private fun loadInvoiceItems(db: SQLiteDatabase, invoiceId: String): JSONArray {
        val arr = JSONArray()
        db.rawQuery(
            "SELECT id, description, quantity, unit_price, tax_rate, line_total FROM invoice_items WHERE invoice_id = ?",
            arrayOf(invoiceId),
        ).use { c ->
            while (c.moveToNext()) {
                arr.put(
                    JSONObject()
                        .put("id", c.getString(0))
                        .put("description", c.getString(1))
                        .put("quantity", c.getDouble(2))
                        .put("unit_price", c.getDouble(3))
                        .put("tax_rate", c.getDouble(4))
                        .put("line_total", c.getDouble(5)),
                )
            }
        }
        return arr
    }

    private fun cursorToInvoice(c: Cursor, items: JSONArray): JSONObject {
        return JSONObject()
            .put("id", c.getString(0))
            .put("user_id", c.getString(1))
            .put("customer_id", c.getString(2))
            .put("customer_name", c.getString(3))
            .put("invoice_number", c.getString(4))
            .put("issue_date", c.getString(5))
            .put("due_date", c.getString(6))
            .put("status", c.getString(7))
            .put("currency", c.getString(8))
            .put("subtotal", c.getDouble(9))
            .put("tax_total", c.getDouble(10))
            .put("discount_total", c.getDouble(11))
            .put("total_amount", c.getDouble(12))
            .put("amount_paid", c.getDouble(13))
            .put("balance_due", c.getDouble(14))
            .put("notes", if (c.isNull(15)) "" else c.getString(15))
            .put("created_at", c.getString(16))
            .put("items", items)
    }

    private fun cursorToPayment(c: Cursor): JSONObject {
        return JSONObject()
            .put("id", c.getString(0))
            .put("user_id", c.getString(1))
            .put("invoice_id", c.getString(2))
            .put("amount", c.getDouble(3))
            .put("payment_date", c.getString(4))
            .put("payment_method", c.getString(5))
            .put("reference", if (c.isNull(6)) "" else c.getString(6))
            .put("notes", if (c.isNull(7)) "" else c.getString(7))
            .put("is_reversed", c.getInt(8) == 1)
            .put("created_at", c.getString(9))
    }

    private fun userCurrency(db: SQLiteDatabase, userId: String): String {
        db.rawQuery("SELECT currency FROM user_preferences WHERE user_id = ?", arrayOf(userId)).use { c ->
            return if (c.moveToFirst()) c.getString(0) ?: "INR" else "INR"
        }
    }

    private fun scalarInt(db: SQLiteDatabase, sql: String, args: Array<String>): Int {
        db.rawQuery(sql, args).use { c -> return if (c.moveToFirst()) c.getInt(0) else 0 }
    }

    private fun scalarDouble(db: SQLiteDatabase, sql: String, args: Array<String>): Double {
        db.rawQuery(sql, args).use { c -> return if (c.moveToFirst()) c.getDouble(0) else 0.0 }
    }

    private fun parseQuery(query: String): Map<String, String> {
        if (query.isBlank()) return emptyMap()
        val out = mutableMapOf<String, String>()
        for (pair in query.split("&")) {
            val eq = pair.indexOf('=')
            if (eq > 0) {
                val k = URLDecoder.decode(pair.substring(0, eq), "UTF-8")
                val v = URLDecoder.decode(pair.substring(eq + 1), "UTF-8")
                out[k] = v
            }
        }
        return out
    }

    private fun parseJsonBody(bodyBytes: ByteArray): JSONObject {
        if (bodyBytes.isEmpty()) return JSONObject()
        val raw = String(bodyBytes, StandardCharsets.UTF_8).trim()
        return if (raw.startsWith("{")) JSONObject(raw) else JSONObject()
    }

    private fun jsonResponse(status: Int, payload: JSONObject): HttpResponseData {
        return HttpResponseData(status, "application/json; charset=utf-8", payload.toString().toByteArray(StandardCharsets.UTF_8))
    }

    private fun jsonResponse(status: Int, payload: JSONArray): HttpResponseData {
        return HttpResponseData(status, "application/json; charset=utf-8", payload.toString().toByteArray(StandardCharsets.UTF_8))
    }

    private fun errorJson(status: Int, detail: String): HttpResponseData {
        return jsonResponse(status, JSONObject().put("detail", detail))
    }

    private fun nowIso(): String {
        val sdf = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US)
        sdf.timeZone = TimeZone.getTimeZone("UTC")
        return sdf.format(Date())
    }

    private fun todayIso(): String {
        val sdf = SimpleDateFormat("yyyy-MM-dd", Locale.US)
        sdf.timeZone = TimeZone.getTimeZone("UTC")
        return sdf.format(Date())
    }

    private fun handleBackupStatus(db: SQLiteDatabase): HttpResponseData {
        val backupLocation = dbHelper.mirrorBackupToPhone()
        val dbFile = dbHelper.getDatabaseFile()
        val usersCnt = scalarInt(db, "SELECT COUNT(*) FROM users", emptyArray())
        val txCnt = scalarInt(db, "SELECT COUNT(*) FROM transactions WHERE is_deleted = 0", emptyArray())
        return jsonResponse(
            200,
            JSONObject()
                .put("db_path", dbFile.absolutePath)
                .put("backup_path", backupLocation.ifBlank { dbFile.absolutePath })
                .put("db_size_bytes", if (dbFile.exists()) dbFile.length() else 0L)
                .put("backup_exists", backupLocation.isNotBlank())
                .put("backup_size_bytes", if (dbFile.exists()) dbFile.length() else 0L)
                .put("backup_updated_at", nowIso())
                .put("users_count", usersCnt)
                .put("transactions_count", txCnt)
                .put("auto_restore_supported", true),
        )
    }

    private fun handleBackupDownload(): HttpResponseData {
        dbHelper.mirrorBackupToPhone()
        val dbFile = dbHelper.getDatabaseFile()
        if (!dbFile.exists()) return errorJson(404, "Mobile database not initialized.")
        val bytes = dbFile.readBytes()
        return HttpResponseData(
            status = 200,
            contentType = "application/x-sqlite3",
            body = bytes,
            extraHeaders = mapOf("Content-Disposition" to "attachment; filename=\"FinAIOS-Database-Backup.db\""),
        )
    }

    private fun handleBackupRestore(bodyBytes: ByteArray): HttpResponseData {
        val magic = "SQLite format 3\u0000".toByteArray(StandardCharsets.US_ASCII)
        var startIdx = -1
        outer@ for (i in 0..(bodyBytes.size - magic.size)) {
            for (j in magic.indices) {
                if (bodyBytes[i + j] != magic[j]) continue@outer
            }
            startIdx = i
            break
        }
        if (startIdx < 0) return errorJson(400, "Invalid SQLite database backup (.db) file.")

        // Trim multipart boundary tail if uploaded via FormData
        val tmpFile = java.io.File.createTempFile("finaios_restore_", ".db", context.cacheDir)
        return try {
            val rawSlice = bodyBytes.copyOfRange(startIdx, bodyBytes.size)
            val tailBoundary = "\r\n--".toByteArray(StandardCharsets.US_ASCII)
            var endIdx = rawSlice.size
            for (i in 100..(rawSlice.size - tailBoundary.size)) {
                var matched = true
                for (j in tailBoundary.indices) {
                    if (rawSlice[i + j] != tailBoundary[j]) {
                        matched = false
                        break
                    }
                }
                if (matched) {
                    endIdx = i
                    break
                }
            }
            tmpFile.writeBytes(rawSlice.copyOfRange(0, endIdx))
            var valid = false
            var restoredUsers = 0
            var restoredTx = 0
            SQLiteDatabase.openDatabase(tmpFile.absolutePath, null, SQLiteDatabase.OPEN_READONLY).use { testDb ->
                testDb.rawQuery("SELECT COUNT(*) FROM users", null).use { c ->
                    if (c.moveToFirst()) {
                        restoredUsers = c.getInt(0)
                        valid = true
                    }
                }
                try {
                    testDb.rawQuery("SELECT COUNT(*) FROM transactions WHERE is_deleted = 0", null).use { c ->
                        if (c.moveToFirst()) restoredTx = c.getInt(0)
                    }
                } catch (_: Exception) {
                }
            }
            if (!valid) return errorJson(400, "Uploaded file is missing FinAIOS user tables.")
            dbHelper.close()
            tmpFile.copyTo(dbHelper.getDatabaseFile(), overwrite = true)
            dbHelper.mirrorBackupToPhone()
            jsonResponse(
                200,
                JSONObject()
                    .put("restored", true)
                    .put("users_count", restoredUsers)
                    .put("transactions_count", restoredTx)
                    .put("message", "Database restored on phone ($restoredUsers account(s), $restoredTx transaction(s))."),
            )
        } catch (e: Exception) {
            errorJson(400, "Restore failed: ${e.message ?: "Invalid database"}")
        } finally {
            tmpFile.delete()
        }
    }
}
