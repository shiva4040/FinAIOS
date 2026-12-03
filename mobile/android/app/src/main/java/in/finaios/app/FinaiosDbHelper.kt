package `in`.finaios.app

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import java.io.File
import java.util.UUID

class FinaiosDbHelper(private val appContext: Context) : SQLiteOpenHelper(appContext, "finaios_mobile.db", null, 1) {

    init {
        restoreFromPhoneBackupIfEmpty()
    }

    fun getDatabaseFile(): File = appContext.getDatabasePath("finaios_mobile.db")

    fun mirrorBackupToPhone(): String {
        val dbFile = getDatabaseFile()
        if (!dbFile.exists()) return ""
        val backupDir = File(appContext.filesDir, "FinAIOS_Backups").apply { mkdirs() }
        val localMirror = File(backupDir, "finaios_phone_backup.db")
        try {
            dbFile.copyTo(localMirror, overwrite = true)
        } catch (_: Exception) {
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                val resolver = appContext.contentResolver
                val collection = MediaStore.Downloads.EXTERNAL_CONTENT_URI
                val sel = "${MediaStore.MediaColumns.DISPLAY_NAME} = ?"
                val args = arrayOf("finaios_phone_backup.db")
                resolver.query(collection, arrayOf(MediaStore.MediaColumns._ID), sel, args, null)?.use { c ->
                    while (c.moveToNext()) {
                        val id = c.getLong(0)
                        resolver.delete(android.content.ContentUris.withAppendedId(collection, id), null, null)
                    }
                }
                val cv = ContentValues().apply {
                    put(MediaStore.MediaColumns.DISPLAY_NAME, "finaios_phone_backup.db")
                    put(MediaStore.MediaColumns.MIME_TYPE, "application/x-sqlite3")
                    put(MediaStore.MediaColumns.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/FinAIOS")
                }
                val uri = resolver.insert(collection, cv)
                if (uri != null) {
                    resolver.openOutputStream(uri)?.use { out ->
                        dbFile.inputStream().use { inp -> inp.copyTo(out) }
                    }
                    return "Downloads/FinAIOS/finaios_phone_backup.db"
                }
            } catch (_: Exception) {
            }
        }
        return localMirror.absolutePath
    }

    fun restoreFromPhoneBackupIfEmpty() {
        val dbFile = getDatabaseFile()
        val hasUsers = try {
            if (!dbFile.exists()) false else SQLiteDatabase.openDatabase(
                dbFile.absolutePath, null, SQLiteDatabase.OPEN_READONLY
            ).use { db ->
                db.rawQuery("SELECT COUNT(*) FROM users", null).use { c -> c.moveToFirst() && c.getInt(0) > 0 }
            }
        } catch (_: Exception) {
            false
        }
        if (hasUsers) return

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                val resolver = appContext.contentResolver
                val collection = MediaStore.Downloads.EXTERNAL_CONTENT_URI
                val sel = "${MediaStore.MediaColumns.DISPLAY_NAME} = ?"
                val args = arrayOf("finaios_phone_backup.db")
                resolver.query(collection, arrayOf(MediaStore.MediaColumns._ID), sel, args, "${MediaStore.MediaColumns.DATE_MODIFIED} DESC")?.use { c ->
                    if (c.moveToFirst()) {
                        val id = c.getLong(0)
                        val uri = android.content.ContentUris.withAppendedId(collection, id)
                        dbFile.parentFile?.mkdirs()
                        resolver.openInputStream(uri)?.use { inp ->
                            dbFile.outputStream().use { out -> inp.copyTo(out) }
                        }
                    }
                }
            } catch (_: Exception) {
            }
        }
    }

    override fun onConfigure(db: SQLiteDatabase) {
        super.onConfigure(db)
        db.setForeignKeyConstraintsEnabled(true)
    }

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                email TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                is_active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS user_preferences (
                id TEXT PRIMARY KEY,
                user_id TEXT UNIQUE NOT NULL,
                currency TEXT NOT NULL DEFAULT 'INR',
                date_format TEXT NOT NULL DEFAULT 'YYYY-MM-DD',
                language TEXT NOT NULL DEFAULT 'en',
                theme TEXT NOT NULL DEFAULT 'system',
                notification_preferences TEXT NOT NULL DEFAULT '{"emailAlerts":true,"invoiceAlerts":true}',
                ai_provider TEXT NOT NULL DEFAULT 'auto',
                ai_model TEXT,
                ai_api_key TEXT,
                updated_at TEXT NOT NULL
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS categories (
                id TEXT PRIMARY KEY,
                user_id TEXT,
                name TEXT NOT NULL,
                type TEXT NOT NULL,
                icon TEXT NOT NULL DEFAULT 'folder',
                color TEXT NOT NULL DEFAULT '#6366f1',
                is_system INTEGER NOT NULL DEFAULT 0
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS customers (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                name TEXT NOT NULL,
                email TEXT,
                phone TEXT,
                company TEXT,
                address TEXT,
                tax_number TEXT,
                notes TEXT,
                created_at TEXT NOT NULL
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS vendors (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                name TEXT NOT NULL,
                email TEXT,
                phone TEXT,
                company TEXT,
                address TEXT,
                tax_number TEXT,
                notes TEXT,
                created_at TEXT NOT NULL
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS transactions (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                category_id TEXT,
                type TEXT NOT NULL,
                amount REAL NOT NULL,
                currency TEXT NOT NULL DEFAULT 'INR',
                description TEXT NOT NULL,
                transaction_date TEXT NOT NULL,
                payment_method TEXT NOT NULL DEFAULT 'bank_transfer',
                reference TEXT,
                notes TEXT,
                is_deleted INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS invoices (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                customer_id TEXT NOT NULL,
                invoice_number TEXT NOT NULL,
                issue_date TEXT NOT NULL,
                due_date TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'Draft',
                currency TEXT NOT NULL DEFAULT 'INR',
                subtotal REAL NOT NULL DEFAULT 0,
                tax_total REAL NOT NULL DEFAULT 0,
                discount_total REAL NOT NULL DEFAULT 0,
                total_amount REAL NOT NULL DEFAULT 0,
                amount_paid REAL NOT NULL DEFAULT 0,
                balance_due REAL NOT NULL DEFAULT 0,
                notes TEXT,
                created_at TEXT NOT NULL
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS invoice_items (
                id TEXT PRIMARY KEY,
                invoice_id TEXT NOT NULL,
                description TEXT NOT NULL,
                quantity REAL NOT NULL,
                unit_price REAL NOT NULL,
                tax_rate REAL NOT NULL DEFAULT 0,
                line_total REAL NOT NULL
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS payments (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                invoice_id TEXT NOT NULL,
                amount REAL NOT NULL,
                payment_date TEXT NOT NULL,
                payment_method TEXT NOT NULL,
                reference TEXT,
                notes TEXT,
                is_reversed INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS notifications (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                type TEXT NOT NULL,
                title TEXT NOT NULL,
                message TEXT NOT NULL,
                is_read INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS ai_conversations (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                title TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS ai_messages (
                id TEXT PRIMARY KEY,
                conversation_id TEXT NOT NULL,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """.trimIndent()
        )

        seedSystemCategories(db)
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) = Unit

    fun seedSystemCategories(db: SQLiteDatabase) {
        db.rawQuery("SELECT COUNT(*) FROM categories WHERE is_system = 1", null).use { c ->
            if (c.moveToFirst() && c.getInt(0) > 0) return
        }
        val defaults = listOf(
            Triple("Salary", "income", "#10b981"),
            Triple("Freelance", "income", "#06b6d4"),
            Triple("Consulting", "income", "#3b82f6"),
            Triple("Other Income", "income", "#14b8a6"),
            Triple("Office & Workspace", "expense", "#f59e0b"),
            Triple("Software & Subscriptions", "expense", "#6366f1"),
            Triple("Travel & Commute", "expense", "#ef4444"),
            Triple("Food & Dining", "expense", "#f97316"),
            Triple("Miscellaneous", "expense", "#94a3b8"),
        )
        for ((name, type, color) in defaults) {
            val cv = ContentValues().apply {
                put("id", UUID.randomUUID().toString())
                putNull("user_id")
                put("name", name)
                put("type", type)
                put("icon", "folder")
                put("color", color)
                put("is_system", 1)
            }
            db.insert("categories", null, cv)
        }
    }
}
