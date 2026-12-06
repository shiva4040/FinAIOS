import Foundation
import CryptoKit
import Network
import SQLite3

struct HttpResponse {
    var status: Int = 200
    var contentType: String = "application/json; charset=utf-8"
    var body: Data = Data()
    var extraHeaders: [String: String] = [:]
}

enum FinaiosCrypto {
    static func hashPassword(_ password: String) -> String {
        var saltBytes = [UInt8](repeating: 0, count: 16)
        _ = SecRandomCopyBytes(kSecRandomDefault, saltBytes.count, &saltBytes)
        let salt = Data(saltBytes)
        let derived = pbkdf2Like(password: password, salt: salt)
        return "\(salt.base64EncodedString()):\(derived.base64EncodedString())"
    }

    static func verifyPassword(_ password: String, stored: String) -> Bool {
        let parts = stored.split(separator: ":")
        guard parts.count == 2,
              let salt = Data(base64Encoded: String(parts[0])),
              let expected = Data(base64Encoded: String(parts[1])) else {
            return false
        }
        let actual = pbkdf2Like(password: password, salt: salt)
        return actual == expected
    }

    private static func pbkdf2Like(password: String, salt: Data) -> Data {
        var key = SymmetricKey(data: Data(password.utf8))
        var block = salt
        for _ in 0..<2500 {
            let mac = HMAC<SHA256>.authenticationCode(for: block, using: key)
            block = Data(mac)
            key = SymmetricKey(data: block)
        }
        return block
    }

    static func createJwt(userId: String, email: String, secret: String, ttl: TimeInterval = 60 * 60 * 24 * 30) -> String {
        let now = Int(Date().timeIntervalSince1970)
        let exp = now + Int(ttl)
        let header = ["alg": "HS256", "typ": "JWT"]
        let payload: [String: Any] = ["sub": userId, "email": email, "iat": now, "exp": exp]
        guard let hData = try? JSONSerialization.data(withJSONObject: header),
              let pData = try? JSONSerialization.data(withJSONObject: payload) else {
            return ""
        }
        let signingInput = "\(b64Url(hData)).\(b64Url(pData))"
        let sig = HMAC<SHA256>.authenticationCode(for: Data(signingInput.utf8), using: SymmetricKey(data: Data(secret.utf8)))
        return "\(signingInput).\(b64Url(Data(sig)))"
    }

    static func verifyJwtSubject(_ token: String, secret: String) -> String? {
        let parts = token.split(separator: ".")
        guard parts.count == 3 else { return nil }
        let signingInput = "\(parts[0]).\(parts[1])"
        let expected = HMAC<SHA256>.authenticationCode(for: Data(signingInput.utf8), using: SymmetricKey(data: Data(secret.utf8)))
        guard let actual = b64UrlDecode(String(parts[2])), Data(expected) == actual else {
            return nil
        }
        guard let pData = b64UrlDecode(String(parts[1])),
              let obj = try? JSONSerialization.jsonObject(with: pData) as? [String: Any] else {
            return nil
        }
        if let exp = obj["exp"] as? Int, Int(Date().timeIntervalSince1970) > exp {
            return nil
        }
        return obj["sub"] as? String
    }

    static func maskApiKey(_ raw: String?) -> String? {
        guard let key = raw?.trimmingCharacters(in: .whitespacesAndNewlines), !key.isEmpty else { return nil }
        if key.count <= 8 { return String(repeating: "*", count: key.count) }
        return "\(key.prefix(4))****\(key.suffix(4))"
    }

    static func sanitizeCsvCell(_ raw: String?) -> String {
        let s = raw ?? ""
        let safe: String
        if let first = s.first, ["=", "+", "-", "@", "\t", "\r"].contains(first) {
            safe = "'" + s
        } else {
            safe = s
        }
        return "\"\(safe.replacingOccurrences(of: "\"", with: "\"\""))\""
    }

    static func buildSimplePdf(title: String, lines: [String]) -> Data {
        func esc(_ s: String) -> String {
            s.replacingOccurrences(of: "\\", with: "\\\\")
                .replacingOccurrences(of: "(", with: "\\(")
                .replacingOccurrences(of: ")", with: "\\)")
        }
        var stream = "BT\n/F1 15 Tf\n48 750 Td\n(\(esc(title))) Tj\n/F1 10 Tf\n0 -24 Td\n"
        for line in lines.prefix(44) {
            stream += "(\(esc(line))) Tj\n0 -15 Td\n"
        }
        stream += "ET\n"
        let objs = [
            "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
            "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
            "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n",
            "4 0 obj << /Length \(stream.utf8.count) >> stream\n\(stream)endstream\nendobj\n",
            "5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
        ]
        var pdf = "%PDF-1.4\n"
        var offsets: [Int] = []
        for obj in objs {
            offsets.append(pdf.utf8.count)
            pdf += obj
        }
        let xrefPos = pdf.utf8.count
        pdf += "xref\n0 \(objs.count + 1)\n0000000000 65535 f \n"
        for off in offsets {
            pdf += String(format: "%010d 00000 n \n", off)
        }
        pdf += "trailer << /Size \(objs.count + 1) /Root 1 0 R >>\nstartxref\n\(xrefPos)\n%%EOF\n"
        return Data(pdf.utf8)
    }

    private static func b64Url(_ data: Data) -> String {
        data.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    private static func b64UrlDecode(_ str: String) -> Data? {
        var base = str.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        let rem = base.count % 4
        if rem > 0 { base += String(repeating: "=", count: 4 - rem) }
        return Data(base64Encoded: base)
    }
}

final class FinaiosApiEngine {
    private var db: OpaquePointer?
    private let queue = DispatchQueue(label: "in.finaios.db.queue")
    private let jwtSecret: String

    init() {
        let defaults = UserDefaults.standard
        if let saved = defaults.string(forKey: "finaios_jwt_secret"), !saved.isEmpty {
            jwtSecret = saved
        } else {
            var bytes = [UInt8](repeating: 0, count: 36)
            _ = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
            let created = Data(bytes).base64EncodedString()
            defaults.set(created, forKey: "finaios_jwt_secret")
            jwtSecret = created
        }

        let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first!
        let dbUrl = docs.appendingPathComponent("finaios_mobile.db")
        if sqlite3_open(dbUrl.path, &db) == SQLITE_OK {
            createTables()
        }
    }

    deinit {
        if db != nil { sqlite3_close(db) }
    }

    private func createTables() {
        let stmts = [
            "PRAGMA foreign_keys = ON;",
            """
            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL, is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL
            );
            """,
            """
            CREATE TABLE IF NOT EXISTS user_preferences (
                id TEXT PRIMARY KEY, user_id TEXT UNIQUE NOT NULL, currency TEXT NOT NULL DEFAULT 'INR',
                date_format TEXT NOT NULL DEFAULT 'YYYY-MM-DD', language TEXT NOT NULL DEFAULT 'en',
                theme TEXT NOT NULL DEFAULT 'system',
                notification_preferences TEXT NOT NULL DEFAULT '{"emailAlerts":true,"invoiceAlerts":true}',
                ai_provider TEXT NOT NULL DEFAULT 'auto', ai_model TEXT, ai_api_key TEXT, updated_at TEXT NOT NULL
            );
            """,
            """
            CREATE TABLE IF NOT EXISTS categories (
                id TEXT PRIMARY KEY, user_id TEXT, name TEXT NOT NULL, type TEXT NOT NULL,
                icon TEXT NOT NULL DEFAULT 'folder', color TEXT NOT NULL DEFAULT '#6366f1', is_system INTEGER NOT NULL DEFAULT 0
            );
            """,
            """
            CREATE TABLE IF NOT EXISTS customers (
                id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, email TEXT, phone TEXT,
                company TEXT, address TEXT, tax_number TEXT, notes TEXT, created_at TEXT NOT NULL
            );
            """,
            """
            CREATE TABLE IF NOT EXISTS vendors (
                id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, email TEXT, phone TEXT,
                company TEXT, address TEXT, tax_number TEXT, notes TEXT, created_at TEXT NOT NULL
            );
            """,
            """
            CREATE TABLE IF NOT EXISTS transactions (
                id TEXT PRIMARY KEY, user_id TEXT NOT NULL, category_id TEXT, type TEXT NOT NULL,
                amount REAL NOT NULL, currency TEXT NOT NULL DEFAULT 'INR', description TEXT NOT NULL,
                transaction_date TEXT NOT NULL, payment_method TEXT NOT NULL DEFAULT 'bank_transfer',
                reference TEXT, notes TEXT, is_deleted INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
            );
            """,
            """
            CREATE TABLE IF NOT EXISTS invoices (
                id TEXT PRIMARY KEY, user_id TEXT NOT NULL, customer_id TEXT NOT NULL, invoice_number TEXT NOT NULL,
                issue_date TEXT NOT NULL, due_date TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Draft',
                currency TEXT NOT NULL DEFAULT 'INR', subtotal REAL NOT NULL DEFAULT 0, tax_total REAL NOT NULL DEFAULT 0,
                discount_total REAL NOT NULL DEFAULT 0, total_amount REAL NOT NULL DEFAULT 0,
                amount_paid REAL NOT NULL DEFAULT 0, balance_due REAL NOT NULL DEFAULT 0, notes TEXT, created_at TEXT NOT NULL
            );
            """,
            """
            CREATE TABLE IF NOT EXISTS invoice_items (
                id TEXT PRIMARY KEY, invoice_id TEXT NOT NULL, description TEXT NOT NULL,
                quantity REAL NOT NULL, unit_price REAL NOT NULL, tax_rate REAL NOT NULL DEFAULT 0, line_total REAL NOT NULL
            );
            """,
            """
            CREATE TABLE IF NOT EXISTS payments (
                id TEXT PRIMARY KEY, user_id TEXT NOT NULL, invoice_id TEXT NOT NULL, amount REAL NOT NULL,
                payment_date TEXT NOT NULL, payment_method TEXT NOT NULL, reference TEXT, notes TEXT,
                is_reversed INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
            );
            """,
            """
            CREATE TABLE IF NOT EXISTS notifications (
                id TEXT PRIMARY KEY, user_id TEXT NOT NULL, type TEXT NOT NULL, title TEXT NOT NULL,
                message TEXT NOT NULL, is_read INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
            );
            """,
            """
            CREATE TABLE IF NOT EXISTS ai_conversations (
                id TEXT PRIMARY KEY, user_id TEXT NOT NULL, title TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
            );
            """,
            """
            CREATE TABLE IF NOT EXISTS ai_messages (
                id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL
            );
            """
        ]
        for s in stmts { sqlite3_exec(db, s, nil, nil, nil) }

        let countRows = query("SELECT COUNT(*) as c FROM categories WHERE is_system = 1")
        if (countRows.first?["c"] as? Int64 ?? 0) == 0 {
            let defaults = [
                ("Salary", "income", "#10b981"),
                ("Freelance", "income", "#06b6d4"),
                ("Consulting", "income", "#3b82f6"),
                ("Other Income", "income", "#14b8a6"),
                ("Office & Workspace", "expense", "#f59e0b"),
                ("Software & Subscriptions", "expense", "#6366f1"),
                ("Travel & Commute", "expense", "#ef4444"),
                ("Food & Dining", "expense", "#f97316"),
                ("Miscellaneous", "expense", "#94a3b8"),
            ]
            for (name, type, color) in defaults {
                exec(
                    "INSERT INTO categories (id, user_id, name, type, icon, color, is_system) VALUES (?, NULL, ?, ?, 'folder', ?, 1)",
                    [UUID().uuidString, name, type, color]
                )
            }
        }
    }

    func handle(method: String, path: String, query queryStr: String, headers: [String: String], body: Data) -> HttpResponse {
        queue.sync {
            let upper = method.uppercased()
            if upper == "OPTIONS" {
                return HttpResponse(status: 204, contentType: "text/plain", body: Data())
            }
            var clean = path
            while clean.count > 1 && clean.hasSuffix("/") { clean.removeLast() }
            let q = parseQuery(queryStr)

            if clean == "/health" {
                return json(200, ["status": "healthy", "app": "FinAIOS", "environment": "ios", "version": "1.0.5"])
            }
            if clean == "/ready" {
                return json(200, ["status": "ready"])
            }
            guard clean.hasPrefix("/api/v1") else {
                return errorJson(404, "Endpoint not found")
            }
            var sub = String(clean.dropFirst("/api/v1".count))
            if sub.isEmpty { sub = "/" }
            return routeApi(method: upper, sub: sub, q: q, headers: headers, bodyData: body)
        }
    }

    private func routeApi(method: String, sub: String, q: [String: String], headers: [String: String], bodyData: Data) -> HttpResponse {
        let jsonBody = (try? JSONSerialization.jsonObject(with: bodyData) as? [String: Any]) ?? [:]

        if sub == "/auth/register" && method == "POST" { return register(jsonBody) }
        if sub == "/auth/login" && method == "POST" { return login(jsonBody) }
        if sub == "/auth/logout" && method == "POST" { return json(200, ["success": true]) }
        if sub == "/auth/forgot-password" && method == "POST" { return json(200, ["message": "Use settings to update your local password."]) }
        if sub == "/auth/reset-password" && method == "POST" { return json(200, ["message": "Password updated."]) }

        guard let userId = resolveUserId(headers) else {
            return errorJson(401, "Not authenticated")
        }

        if sub == "/auth/me" || sub == "/users/me" {
            if method == "PUT" || method == "PATCH" {
                if let name = jsonBody["name"] as? String { exec("UPDATE users SET name = ? WHERE id = ?", [name, userId]) }
                if let email = jsonBody["email"] as? String { exec("UPDATE users SET email = ? WHERE id = ?", [email.lowercased(), userId]) }
            }
            guard let u = query("SELECT id, name, email, is_active, created_at FROM users WHERE id = ?", [userId]).first else {
                return errorJson(404, "User not found")
            }
            return json(200, [
                "id": u["id"] ?? "",
                "name": u["name"] ?? "",
                "email": u["email"] ?? "",
                "is_active": (u["is_active"] as? Int64 ?? 1) == 1,
                "is_verified": false,
                "created_at": u["created_at"] ?? "",
            ])
        }

        if sub == "/auth/change-password" && method == "POST" {
            let cur = jsonBody["current_password"] as? String ?? ""
            let next = jsonBody["new_password"] as? String ?? ""
            guard next.count >= 6 else { return errorJson(400, "New password must be at least 6 characters.") }
            guard let u = query("SELECT password_hash FROM users WHERE id = ?", [userId]).first,
                  let hash = u["password_hash"] as? String,
                  FinaiosCrypto.verifyPassword(cur, stored: hash) else {
                return errorJson(400, "Current password is incorrect.")
            }
            exec("UPDATE users SET password_hash = ? WHERE id = ?", [FinaiosCrypto.hashPassword(next), userId])
            return json(200, ["message": "Password updated successfully."])
        }

        if sub == "/settings" {
            if method == "PATCH" || method == "PUT" {
                if let c = jsonBody["currency"] as? String { exec("UPDATE user_preferences SET currency = ?, updated_at = ? WHERE user_id = ?", [c, nowIso(), userId]) }
                if let d = jsonBody["date_format"] as? String { exec("UPDATE user_preferences SET date_format = ?, updated_at = ? WHERE user_id = ?", [d, nowIso(), userId]) }
                if let l = jsonBody["language"] as? String { exec("UPDATE user_preferences SET language = ?, updated_at = ? WHERE user_id = ?", [l, nowIso(), userId]) }
                if let t = jsonBody["theme"] as? String { exec("UPDATE user_preferences SET theme = ?, updated_at = ? WHERE user_id = ?", [t, nowIso(), userId]) }
                if let np = jsonBody["notification_preferences"] as? [String: Any],
                   let npData = try? JSONSerialization.data(withJSONObject: np),
                   let npStr = String(data: npData, encoding: .utf8) {
                    exec("UPDATE user_preferences SET notification_preferences = ?, updated_at = ? WHERE user_id = ?", [npStr, nowIso(), userId])
                }
            }
            return getSettings(userId)
        }

        if sub == "/categories" {
            if method == "GET" {
                var sql = "SELECT id, user_id, name, type, icon, color, is_system FROM categories WHERE (user_id = ? OR is_system = 1)"
                var args: [Any?] = [userId]
                if let t = q["type"], !t.isEmpty { sql += " AND type = ?"; args.append(t) }
                sql += " ORDER BY is_system DESC, name ASC"
                let rows = query(sql, args).map { r -> [String: Any] in
                    [
                        "id": r["id"] ?? "",
                        "user_id": r["user_id"] ?? NSNull(),
                        "name": r["name"] ?? "",
                        "type": r["type"] ?? "expense",
                        "icon": r["icon"] ?? "folder",
                        "color": r["color"] ?? "#6366f1",
                        "is_system": (r["is_system"] as? Int64 ?? 0) == 1,
                    ]
                }
                return json(200, rows)
            }
            if method == "POST" {
                let id = UUID().uuidString
                let name = (jsonBody["name"] as? String ?? "").trimmingCharacters(in: .whitespaces)
                guard !name.isEmpty else { return errorJson(400, "Name required") }
                let type = jsonBody["type"] as? String ?? "expense"
                let icon = jsonBody["icon"] as? String ?? "folder"
                let color = jsonBody["color"] as? String ?? "#6366f1"
                exec("INSERT INTO categories (id, user_id, name, type, icon, color, is_system) VALUES (?, ?, ?, ?, ?, ?, 0)",
                     [id, userId, name, type, icon, color])
                return json(201, ["id": id, "user_id": userId, "name": name, "type": type, "icon": icon, "color": color, "is_system": false])
            }
        }
        if sub.hasPrefix("/categories/") {
            let cid = String(sub.dropFirst("/categories/".count))
            if method == "DELETE" {
                exec("DELETE FROM categories WHERE id = ? AND user_id = ? AND is_system = 0", [cid, userId])
                return json(200, ["deleted": true])
            }
        }

        if sub == "/dashboard/summary" && method == "GET" {
            return dashboardSummary(userId)
        }

        if sub.hasPrefix("/income") {
            let rest = String(sub.dropFirst("/income".count))
            return typedTransactions(userId: userId, type: "income", sub: rest, method: method, q: q, body: jsonBody)
        }
        if sub.hasPrefix("/expenses") {
            let rest = String(sub.dropFirst("/expenses".count))
            return typedTransactions(userId: userId, type: "expense", sub: rest, method: method, q: q, body: jsonBody)
        }
        if sub == "/transactions" {
            if method == "GET" { return listTransactions(userId: userId, forcedType: nil, q: q) }
            if method == "POST" { return createTransaction(userId: userId, forcedType: nil, body: jsonBody) }
        }
        if sub.hasPrefix("/transactions/") {
            let id = String(sub.dropFirst("/transactions/".count))
            if method == "DELETE" {
                exec("UPDATE transactions SET is_deleted = 1 WHERE id = ? AND user_id = ?", [id, userId])
                return json(200, ["deleted": true])
            }
            if method == "PUT" || method == "PATCH" {
                updateTransaction(userId: userId, id: id, body: jsonBody)
            }
            if let tx = query("SELECT t.*, c.name as category_name, c.color as category_color FROM transactions t LEFT JOIN categories c ON t.category_id = c.id WHERE t.id = ? AND t.user_id = ? AND t.is_deleted = 0", [id, userId]).first {
                return json(200, mapTx(tx))
            }
            return errorJson(404, "Transaction not found")
        }

        if sub == "/customers" || sub.hasPrefix("/customers/") {
            return handleParties(table: "customers", base: "/customers", sub: sub, method: method, userId: userId, q: q, body: jsonBody)
        }
        if sub == "/vendors" || sub.hasPrefix("/vendors/") {
            return handleParties(table: "vendors", base: "/vendors", sub: sub, method: method, userId: userId, q: q, body: jsonBody)
        }

        if sub == "/invoices" || sub.hasPrefix("/invoices/") {
            return handleInvoices(sub: sub, method: method, userId: userId, q: q, body: jsonBody)
        }

        if sub == "/payments" && method == "GET" {
            let rows = query("SELECT p.*, i.invoice_number FROM payments p LEFT JOIN invoices i ON p.invoice_id = i.id WHERE p.user_id = ? ORDER BY p.created_at DESC", [userId]).map { r -> [String: Any] in
                [
                    "id": r["id"] ?? "",
                    "user_id": r["user_id"] ?? "",
                    "invoice_id": r["invoice_id"] ?? "",
                    "invoice_number": r["invoice_number"] ?? "",
                    "amount": r["amount"] as? Double ?? 0.0,
                    "payment_date": r["payment_date"] ?? "",
                    "payment_method": r["payment_method"] ?? "bank_transfer",
                    "reference": r["reference"] ?? "",
                    "notes": r["notes"] ?? "",
                    "is_reversed": (r["is_reversed"] as? Int64 ?? 0) == 1,
                    "created_at": r["created_at"] ?? "",
                ]
            }
            return json(200, ["items": rows, "total": rows.count, "page": 1, "page_size": 100, "total_pages": 1])
        }

        if sub == "/notifications" && method == "GET" {
            let rows = query("SELECT id, type, title, message, is_read, created_at FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50", [userId])
            var unread = 0
            let items = rows.map { r -> [String: Any] in
                let read = (r["is_read"] as? Int64 ?? 0) == 1
                if !read { unread += 1 }
                return ["id": r["id"] ?? "", "type": r["type"] ?? "system", "title": r["title"] ?? "", "message": r["message"] ?? "", "is_read": read, "created_at": r["created_at"] ?? ""]
            }
            return json(200, ["items": items, "unread_count": unread])
        }
        if sub == "/notifications/read-all" && method == "POST" {
            exec("UPDATE notifications SET is_read = 1 WHERE user_id = ?", [userId])
            return json(200, ["success": true])
        }
        if sub == "/notifications/clear-all" && method == "DELETE" {
            exec("DELETE FROM notifications WHERE user_id = ?", [userId])
            return json(200, ["success": true, "message": "Notifications cleared"])
        }
        if sub.hasPrefix("/notifications/") && sub.hasSuffix("/read") {
            let nid = String(sub.dropFirst("/notifications/".count).dropLast("/read".count))
            exec("UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?", [nid, userId])
            return json(200, ["success": true])
        }
        if sub.hasPrefix("/notifications/") && method == "DELETE" {
            let nid = String(sub.dropFirst("/notifications/".count))
            exec("DELETE FROM notifications WHERE id = ? AND user_id = ?", [nid, userId])
            return json(200, ["success": true, "message": "Notification deleted"])
        }
        if sub == "/auth/providers" && method == "GET" {
            return json(200, ["google_enabled": false, "google_client_id": NSNull(), "google_oauth_redirect_enabled": false])
        }

        if sub.hasPrefix("/reports/") && method == "GET" {
            let tail = String(sub.dropFirst("/reports/".count))
            var reqQ = q
            var rt = tail
            if tail.hasSuffix("/export/csv") {
                reqQ["format"] = "csv"
                rt = String(tail.dropLast("/export/csv".count))
            } else if tail.hasSuffix("/export/pdf") {
                reqQ["format"] = "pdf"
                rt = String(tail.dropLast("/export/pdf".count))
            }
            return handleReport(userId: userId, reportType: rt, q: reqQ)
        }

        if sub == "/assistant/config" {
            if method == "PUT" || method == "PATCH" {
                if let p = jsonBody["provider"] as? String { exec("UPDATE user_preferences SET ai_provider = ?, updated_at = ? WHERE user_id = ?", [p, nowIso(), userId]) }
                if let m = jsonBody["model"] as? String { exec("UPDATE user_preferences SET ai_model = ?, updated_at = ? WHERE user_id = ?", [m, nowIso(), userId]) }
                if let k = jsonBody["api_key"] as? String, !k.trimmingCharacters(in: .whitespaces).isEmpty {
                    exec("UPDATE user_preferences SET ai_api_key = ?, updated_at = ? WHERE user_id = ?", [k.trimmingCharacters(in: .whitespaces), nowIso(), userId])
                }
            } else if method == "DELETE" {
                exec("UPDATE user_preferences SET ai_provider = 'auto', ai_model = NULL, ai_api_key = NULL, updated_at = ? WHERE user_id = ?", [nowIso(), userId])
            }
            return assistantConfig(userId)
        }
        if sub == "/assistant/config/test" && method == "POST" {
            return testAssistantConfig(userId: userId, body: jsonBody)
        }
        if sub == "/assistant/conversations" && method == "GET" {
            let rows = query("SELECT id, title, created_at, updated_at FROM ai_conversations WHERE user_id = ? ORDER BY updated_at DESC LIMIT 30", [userId])
            return json(200, rows)
        }
        if sub.hasPrefix("/assistant/conversations/") {
            let rest = String(sub.dropFirst("/assistant/conversations/".count))
            if rest.hasSuffix("/messages") && method == "GET" {
                let cid = String(rest.dropLast("/messages".count))
                let msgs = query("SELECT id, conversation_id, role, content, created_at FROM ai_messages WHERE conversation_id = ? ORDER BY created_at ASC", [cid]).map { r -> [String: Any] in
                    ["id": r["id"] ?? "", "conversation_id": r["conversation_id"] ?? cid, "role": r["role"] ?? "assistant", "content": r["content"] ?? "", "created_at": r["created_at"] ?? ""]
                }
                return json(200, msgs)
            }
            let cid = rest
            if method == "DELETE" {
                exec("DELETE FROM ai_messages WHERE conversation_id = ?", [cid])
                exec("DELETE FROM ai_conversations WHERE id = ? AND user_id = ?", [cid, userId])
                return json(200, ["deleted": true])
            }
            if (method == "PATCH" || method == "PUT"), let t = jsonBody["title"] as? String {
                exec("UPDATE ai_conversations SET title = ?, updated_at = ? WHERE id = ? AND user_id = ?", [t, nowIso(), cid, userId])
            }
            if let conv = query("SELECT id, title, created_at, updated_at FROM ai_conversations WHERE id = ? AND user_id = ?", [cid, userId]).first {
                let msgs = query("SELECT id, role, content, created_at FROM ai_messages WHERE conversation_id = ? ORDER BY created_at ASC", [cid])
                return json(200, ["id": conv["id"] ?? "", "title": conv["title"] ?? "", "created_at": conv["created_at"] ?? "", "updated_at": conv["updated_at"] ?? "", "messages": msgs])
            }
            return errorJson(404, "Conversation not found")
        }
        if sub == "/assistant/chat" && method == "POST" {
            return assistantChat(userId: userId, body: jsonBody)
        }
        if sub == "/system/backup/status" && method == "GET" {
            return backupStatusResponse()
        }
        if sub == "/system/backup/download" && method == "GET" {
            return backupDownloadResponse()
        }
        if sub == "/system/backup/restore" && method == "POST" {
            return backupRestoreResponse(bodyData: bodyData)
        }

        return errorJson(404, "Route not found")
    }

    // MARK: Auth & Settings
    private func register(_ body: [String: Any]) -> HttpResponse {
        let name = (body["name"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let email = (body["email"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let pass = body["password"] as? String ?? ""
        let cur = (body["currency"] as? String ?? "INR").isEmpty ? "INR" : (body["currency"] as? String ?? "INR")
        guard !name.isEmpty, !email.isEmpty, pass.count >= 6 else {
            return errorJson(400, "Enter name, valid email, and password (min 6 characters).")
        }
        if !query("SELECT id FROM users WHERE lower(email) = ?", [email]).isEmpty {
            return errorJson(409, "Account already exists for this email.")
        }
        let id = UUID().uuidString
        let now = nowIso()
        exec("INSERT INTO users (id, name, email, password_hash, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)",
             [id, name, email, FinaiosCrypto.hashPassword(pass), now])
        exec("INSERT INTO user_preferences (id, user_id, currency, updated_at) VALUES (?, ?, ?, ?)",
             [UUID().uuidString, id, cur, now])
        exec("INSERT INTO notifications (id, user_id, type, title, message, is_read, created_at) VALUES (?, ?, 'system', 'Welcome to FinAIOS', 'Your private offline financial ledger is ready on iOS.', 0, ?)",
             [UUID().uuidString, id, now])

        let access = FinaiosCrypto.createJwt(userId: id, email: email, secret: jwtSecret)
        let refresh = FinaiosCrypto.createJwt(userId: id, email: email, secret: jwtSecret, ttl: 60 * 60 * 24 * 90)
        return json(201, [
            "success": true,
            "user": ["id": id, "name": name, "email": email, "is_active": true, "is_verified": false, "created_at": now],
            "tokens": ["access_token": access, "refresh_token": refresh, "token_type": "bearer"],
        ])
    }

    private func login(_ body: [String: Any]) -> HttpResponse {
        let email = (body["email"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let pass = body["password"] as? String ?? ""
        guard let u = query("SELECT id, name, email, password_hash, is_active, created_at FROM users WHERE lower(email) = ?", [email]).first,
              let hash = u["password_hash"] as? String,
              FinaiosCrypto.verifyPassword(pass, stored: hash) else {
            return errorJson(401, "Invalid email or password.")
        }
        let id = u["id"] as? String ?? ""
        let mail = u["email"] as? String ?? email
        let access = FinaiosCrypto.createJwt(userId: id, email: mail, secret: jwtSecret)
        let refresh = FinaiosCrypto.createJwt(userId: id, email: mail, secret: jwtSecret, ttl: 60 * 60 * 24 * 90)
        return json(200, [
            "success": true,
            "user": ["id": id, "name": u["name"] ?? "", "email": mail, "is_active": true, "is_verified": false, "created_at": u["created_at"] ?? ""],
            "tokens": ["access_token": access, "refresh_token": refresh, "token_type": "bearer"],
        ])
    }

    private func getSettings(_ userId: String) -> HttpResponse {
        if query("SELECT id FROM user_preferences WHERE user_id = ?", [userId]).isEmpty {
            exec("INSERT INTO user_preferences (id, user_id, currency, updated_at) VALUES (?, ?, 'INR', ?)", [UUID().uuidString, userId, nowIso()])
        }
        let p = query("SELECT id, user_id, currency, date_format, language, theme, notification_preferences, updated_at FROM user_preferences WHERE user_id = ?", [userId]).first ?? [:]
        let npRaw = (p["notification_preferences"] as? String ?? "{}").data(using: .utf8) ?? Data()
        let npObj = (try? JSONSerialization.jsonObject(with: npRaw) as? [String: Any]) ?? [:]
        return json(200, [
            "id": p["id"] ?? "",
            "user_id": userId,
            "currency": p["currency"] ?? "INR",
            "date_format": p["date_format"] ?? "YYYY-MM-DD",
            "language": p["language"] ?? "en",
            "theme": p["theme"] ?? "system",
            "notification_preferences": npObj,
            "created_at": p["updated_at"] ?? nowIso(),
            "updated_at": p["updated_at"] ?? nowIso(),
        ])
    }

    // MARK: Transactions / Dashboard / Reports
    private func typedTransactions(userId: String, type: String, sub: String, method: String, q: [String: String], body: [String: Any]) -> HttpResponse {
        if (sub.isEmpty || sub == "/") && method == "GET" { return listTransactions(userId: userId, forcedType: type, q: q) }
        if (sub.isEmpty || sub == "/") && method == "POST" { return createTransaction(userId: userId, forcedType: type, body: body) }
        if sub == "/summary" && method == "GET" {
            let total = scalarDouble("SELECT coalesce(SUM(amount),0) FROM transactions WHERE user_id = ? AND type = ? AND is_deleted = 0", [userId, type])
            let ym = String(todayIso().prefix(7))
            let thisMonth = scalarDouble("SELECT coalesce(SUM(amount),0) FROM transactions WHERE user_id = ? AND type = ? AND is_deleted = 0 AND transaction_date LIKE ?", [userId, type, "\(ym)%"])
            return json(200, ["total": total, "this_month": thisMonth, "average_monthly": total, "month_over_month_change_pct": 0.0])
        }
        if sub == "/by-category" && method == "GET" {
            return json(200, categoryBreakdown(userId: userId, type: type))
        }
        if sub == "/trends" && method == "GET" {
            let rows = query("SELECT substr(transaction_date,1,7) as ym, SUM(amount) as total_amt FROM transactions WHERE user_id = ? AND type = ? AND is_deleted = 0 GROUP BY ym ORDER BY ym ASC LIMIT 12", [userId, type])
            let payload: [[String: Any]] = rows.map { r in
                let ym = (r["ym"] as? String) ?? ""
                let amt = (r["total_amt"] as? Double) ?? 0.0
                return ["month": ym, "label": ym, "amount": amt, "total": amt]
            }
            return json(200, payload)
        }
        return errorJson(404, "Not found")
    }

    private func listTransactions(userId: String, forcedType: String?, q: [String: String]) -> HttpResponse {
        var whereSql = "t.user_id = ? AND t.is_deleted = 0"
        var args: [Any?] = [userId]
        if let t = forcedType ?? q["type"], !t.isEmpty { whereSql += " AND t.type = ?"; args.append(t) }
        if let cid = q["category_id"], !cid.isEmpty { whereSql += " AND t.category_id = ?"; args.append(cid) }
        if let s = q["search"], !s.isEmpty { whereSql += " AND lower(t.description) LIKE ?"; args.append("%\(s.lowercased())%") }
        let rows = query("SELECT t.*, c.name as category_name, c.color as category_color FROM transactions t LEFT JOIN categories c ON t.category_id = c.id WHERE \(whereSql) ORDER BY t.transaction_date DESC, t.created_at DESC LIMIT 100", args)
        let items = rows.map { mapTx($0) }
        return json(200, ["items": items, "total": items.count, "page": 1, "page_size": 100, "total_pages": 1])
    }

    private func createTransaction(userId: String, forcedType: String?, body: [String: Any]) -> HttpResponse {
        let amt = (body["amount"] as? Double) ?? Double("\(body["amount"] ?? 0)") ?? 0.0
        let desc = (body["description"] as? String ?? "").trimmingCharacters(in: .whitespaces)
        guard amt > 0, !desc.isEmpty else { return errorJson(400, "Amount > 0 and description are required.") }
        let id = UUID().uuidString
        let type = (forcedType ?? (body["type"] as? String ?? "expense")).lowercased()
        let date = (body["transaction_date"] as? String ?? "").isEmpty ? todayIso() : (body["transaction_date"] as? String ?? todayIso())
        let cur = (body["currency"] as? String ?? userCurrency(userId))
        let catId = body["category_id"] as? String
        exec("""
            INSERT INTO transactions (id, user_id, category_id, type, amount, currency, description, transaction_date, payment_method, reference, notes, is_deleted, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
            """, [id, userId, catId, type, amt, cur, desc, date, body["payment_method"] as? String ?? "bank_transfer", body["reference"] as? String, body["notes"] as? String, nowIso()])
        if let tx = query("SELECT t.*, c.name as category_name, c.color as category_color FROM transactions t LEFT JOIN categories c ON t.category_id = c.id WHERE t.id = ?", [id]).first {
            return json(201, mapTx(tx))
        }
        return json(201, ["id": id])
    }

    private func updateTransaction(userId: String, id: String, body: [String: Any]) {
        if let d = body["description"] as? String { exec("UPDATE transactions SET description = ? WHERE id = ? AND user_id = ?", [d, id, userId]) }
        if let a = body["amount"] as? Double { exec("UPDATE transactions SET amount = ? WHERE id = ? AND user_id = ?", [a, id, userId]) }
        if let t = body["type"] as? String { exec("UPDATE transactions SET type = ? WHERE id = ? AND user_id = ?", [t, id, userId]) }
        if let dt = body["transaction_date"] as? String { exec("UPDATE transactions SET transaction_date = ? WHERE id = ? AND user_id = ?", [dt, id, userId]) }
    }

    private func mapTx(_ r: [String: Any?]) -> [String: Any] {
        [
            "id": r["id"] ?? "",
            "user_id": r["user_id"] ?? "",
            "category_id": r["category_id"] ?? NSNull(),
            "category_name": r["category_name"] ?? "Uncategorized",
            "category_color": r["category_color"] ?? "#94a3b8",
            "type": r["type"] ?? "expense",
            "amount": r["amount"] as? Double ?? 0.0,
            "currency": r["currency"] ?? "INR",
            "description": r["description"] ?? "",
            "transaction_date": r["transaction_date"] ?? todayIso(),
            "payment_method": r["payment_method"] ?? "bank_transfer",
            "reference": r["reference"] ?? "",
            "notes": r["notes"] ?? "",
            "created_at": r["created_at"] ?? "",
        ]
    }

    private func handleParties(table: String, base: String, sub: String, method: String, userId: String, q: [String: String], body: [String: Any]) -> HttpResponse {
        if sub == base {
            if method == "GET" {
                let rows = query("SELECT * FROM \(table) WHERE user_id = ? ORDER BY name ASC", [userId]).map { r -> [String: Any] in
                    ["id": r["id"] ?? "", "user_id": r["user_id"] ?? "", "name": r["name"] ?? "", "email": r["email"] ?? "", "phone": r["phone"] ?? "", "company": r["company"] ?? "", "address": r["address"] ?? "", "tax_number": r["tax_number"] ?? "", "notes": r["notes"] ?? "", "created_at": r["created_at"] ?? ""]
                }
                return json(200, ["items": rows, "total": rows.count, "page": 1, "page_size": 100, "total_pages": 1])
            }
            if method == "POST" {
                let name = (body["name"] as? String ?? "").trimmingCharacters(in: .whitespaces)
                guard !name.isEmpty else { return errorJson(400, "Name required") }
                let id = UUID().uuidString
                let now = nowIso()
                exec("INSERT INTO \(table) (id, user_id, name, email, phone, company, address, tax_number, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                     [id, userId, name, body["email"] as? String, body["phone"] as? String, body["company"] as? String, body["address"] as? String, body["tax_number"] as? String, body["notes"] as? String, now])
                return json(201, ["id": id, "user_id": userId, "name": name, "created_at": now])
            }
        }
        let id = String(sub.dropFirst((base + "/").count))
        if method == "DELETE" {
            exec("DELETE FROM \(table) WHERE id = ? AND user_id = ?", [id, userId])
            return json(200, ["deleted": true])
        }
        if method == "PUT" || method == "PATCH" {
            if let name = body["name"] as? String { exec("UPDATE \(table) SET name = ? WHERE id = ? AND user_id = ?", [name, id, userId]) }
        }
        if let r = query("SELECT * FROM \(table) WHERE id = ? AND user_id = ?", [id, userId]).first {
            return json(200, ["id": r["id"] ?? "", "name": r["name"] ?? "", "email": r["email"] ?? "", "phone": r["phone"] ?? "", "company": r["company"] ?? ""])
        }
        return errorJson(404, "Not found")
    }

    private func handleInvoices(sub: String, method: String, userId: String, q: [String: String], body: [String: Any]) -> HttpResponse {
        if sub == "/invoices" {
            if method == "GET" {
                let rows = query("SELECT i.*, coalesce(c.name,'Customer') as customer_name FROM invoices i LEFT JOIN customers c ON i.customer_id = c.id WHERE i.user_id = ? ORDER BY i.created_at DESC", [userId]).map { mapInvoice($0) }
                return json(200, ["items": rows, "total": rows.count, "page": 1, "page_size": 100, "total_pages": 1])
            }
            if method == "POST" {
                guard let cid = body["customer_id"] as? String, !cid.isEmpty else { return errorJson(400, "Customer required") }
                let items = body["items"] as? [[String: Any]] ?? []
                guard !items.isEmpty else { return errorJson(400, "Line items required") }
                let id = UUID().uuidString
                let now = nowIso()
                let invNum = "INV-\(todayIso().replacingOccurrences(of: "-", with: ""))-\(UUID().uuidString.prefix(4).uppercased())"
                var subTotal = 0.0
                var taxTotal = 0.0
                for it in items {
                    let qty = it["quantity"] as? Double ?? 1.0
                    let price = it["unit_price"] as? Double ?? 0.0
                    let rate = it["tax_rate"] as? Double ?? 0.0
                    let base = qty * price
                    let tax = base * (rate / 100.0)
                    subTotal += base
                    taxTotal += tax
                    exec("INSERT INTO invoice_items (id, invoice_id, description, quantity, unit_price, tax_rate, line_total) VALUES (?, ?, ?, ?, ?, ?, ?)",
                         [UUID().uuidString, id, it["description"] as? String ?? "Item", qty, price, rate, base + tax])
                }
                let total = max(0.0, subTotal + taxTotal)
                let cur = body["currency"] as? String ?? userCurrency(userId)
                exec("""
                    INSERT INTO invoices (id, user_id, customer_id, invoice_number, issue_date, due_date, status, currency, subtotal, tax_total, discount_total, total_amount, amount_paid, balance_due, notes, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, 'Draft', ?, ?, ?, 0, ?, 0, ?, ?, ?)
                    """, [id, userId, cid, invNum, body["issue_date"] as? String ?? todayIso(), body["due_date"] as? String ?? todayIso(), cur, subTotal, taxTotal, total, total, body["notes"] as? String, now])
                if let inv = query("SELECT i.*, coalesce(c.name,'Customer') as customer_name FROM invoices i LEFT JOIN customers c ON i.customer_id = c.id WHERE i.id = ?", [id]).first {
                    return json(201, mapInvoice(inv))
                }
                return json(201, ["id": id])
            }
        }
        let rest = String(sub.dropFirst("/invoices/".count))
        let parts = rest.split(separator: "/").map(String.init)
        let id = parts[0]
        let action = parts.count > 1 ? parts[1] : nil
        if action == "send" && method == "POST" {
            exec("UPDATE invoices SET status = 'Sent' WHERE id = ? AND user_id = ?", [id, userId])
        } else if action == "cancel" && method == "POST" {
            exec("UPDATE invoices SET status = 'Cancelled' WHERE id = ? AND user_id = ?", [id, userId])
        } else if action == "payments" && method == "POST" {
            let amt = body["amount"] as? Double ?? 0.0
            guard amt > 0 else { return errorJson(400, "Amount > 0 required") }
            exec("INSERT INTO payments (id, user_id, invoice_id, amount, payment_date, payment_method, reference, notes, is_reversed, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)",
                 [UUID().uuidString, userId, id, amt, body["payment_date"] as? String ?? todayIso(), body["payment_method"] as? String ?? "bank_transfer", body["reference"] as? String, body["notes"] as? String, nowIso()])
            if let inv = query("SELECT total_amount, amount_paid FROM invoices WHERE id = ? AND user_id = ?", [id, userId]).first {
                let tot = inv["total_amount"] as? Double ?? 0.0
                let paid = (inv["amount_paid"] as? Double ?? 0.0) + amt
                let bal = max(0.0, tot - paid)
                let status = bal <= 0.01 ? "Paid" : "Partial"
                exec("UPDATE invoices SET amount_paid = ?, balance_due = ?, status = ? WHERE id = ?", [paid, bal, status, id])
            }
        } else if action == "pdf" && method == "GET" {
            if let inv = query("SELECT i.*, coalesce(c.name,'Customer') as customer_name FROM invoices i LEFT JOIN customers c ON i.customer_id = c.id WHERE i.id = ? AND i.user_id = ?", [id, userId]).first {
                let pdf = FinaiosCrypto.buildSimplePdf(title: "FinAIOS Invoice", lines: [
                    "Invoice: \(inv["invoice_number"] as? String ?? "")",
                    "Customer: \(inv["customer_name"] as? String ?? "")",
                    "Status: \(inv["status"] as? String ?? "")",
                    String(format: "Total: %.2f", inv["total_amount"] as? Double ?? 0.0),
                    String(format: "Balance Due: %.2f", inv["balance_due"] as? Double ?? 0.0),
                ])
                return HttpResponse(status: 200, contentType: "application/pdf", body: pdf)
            }
            return errorJson(404, "Invoice not found")
        } else if action == nil && method == "DELETE" {
            exec("DELETE FROM invoice_items WHERE invoice_id = ?", [id])
            exec("DELETE FROM invoices WHERE id = ? AND user_id = ?", [id, userId])
            return json(200, ["deleted": true])
        }
        if let inv = query("SELECT i.*, coalesce(c.name,'Customer') as customer_name FROM invoices i LEFT JOIN customers c ON i.customer_id = c.id WHERE i.id = ? AND i.user_id = ?", [id, userId]).first {
            return json(200, mapInvoice(inv))
        }
        return errorJson(404, "Invoice not found")
    }

    private func mapInvoice(_ r: [String: Any?]) -> [String: Any] {
        let id = r["id"] as? String ?? ""
        let items = query("SELECT * FROM invoice_items WHERE invoice_id = ?", [id]).map { it -> [String: Any] in
            ["id": it["id"] ?? "", "description": it["description"] ?? "", "quantity": it["quantity"] ?? 1.0, "unit_price": it["unit_price"] ?? 0.0, "tax_rate": it["tax_rate"] ?? 0.0, "line_total": it["line_total"] ?? 0.0]
        }
        return [
            "id": id,
            "user_id": r["user_id"] ?? "",
            "customer_id": r["customer_id"] ?? "",
            "customer_name": r["customer_name"] ?? "Customer",
            "invoice_number": r["invoice_number"] ?? "",
            "issue_date": r["issue_date"] ?? "",
            "due_date": r["due_date"] ?? "",
            "status": r["status"] ?? "Draft",
            "currency": r["currency"] ?? "INR",
            "subtotal": r["subtotal"] ?? 0.0,
            "tax_total": r["tax_total"] ?? 0.0,
            "discount_total": r["discount_total"] ?? 0.0,
            "total_amount": r["total_amount"] ?? 0.0,
            "amount_paid": r["amount_paid"] ?? 0.0,
            "balance_due": r["balance_due"] ?? 0.0,
            "notes": r["notes"] ?? "",
            "created_at": r["created_at"] ?? "",
            "items": items,
        ]
    }

    private func dashboardSummary(_ userId: String) -> HttpResponse {
        let income = scalarDouble("SELECT coalesce(SUM(amount),0) FROM transactions WHERE user_id = ? AND type = 'income' AND is_deleted = 0", [userId])
        let expense = scalarDouble("SELECT coalesce(SUM(amount),0) FROM transactions WHERE user_id = ? AND type = 'expense' AND is_deleted = 0", [userId])
        let outstanding = scalarDouble("SELECT coalesce(SUM(balance_due),0) FROM invoices WHERE user_id = ? AND status NOT IN ('Paid','Cancelled')", [userId])
        let recentTx = query("SELECT t.*, c.name as category_name, c.color as category_color FROM transactions t LEFT JOIN categories c ON t.category_id = c.id WHERE t.user_id = ? AND t.is_deleted = 0 ORDER BY t.transaction_date DESC LIMIT 8", [userId]).map { mapTx($0) }
        let recentInv = query("SELECT i.*, coalesce(c.name,'Customer') as customer_name FROM invoices i LEFT JOIN customers c ON i.customer_id = c.id WHERE i.user_id = ? ORDER BY i.created_at DESC LIMIT 6", [userId]).map { mapInvoice($0) }
        let monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
        let activeYear = String(todayIso().prefix(4))
        var incBuckets = Array(repeating: 0.0, count: 12)
        var expBuckets = Array(repeating: 0.0, count: 12)
        for row in query("SELECT substr(transaction_date, 6, 2) as mm, type, amount FROM transactions WHERE user_id = ? AND is_deleted = 0 AND transaction_date LIKE ?", [userId, "\(activeYear)%"]) {
            if let mm = row["mm"] as? String, let idx = Int(mm), idx >= 1 && idx <= 12 {
                let amt = row["amount"] as? Double ?? Double(row["amount"] as? Int64 ?? 0)
                if (row["type"] as? String) == "income" { incBuckets[idx - 1] += amt } else { expBuckets[idx - 1] += amt }
            }
        }
        let cashFlow: [[String: Any]] = (0..<12).map { i in
            let inc = incBuckets[i]
            let exp = expBuckets[i]
            return ["month": i + 1, "month_name": monthNames[i], "income": inc, "expense": exp, "net_cashflow": inc - exp]
        }
        return json(200, [
            "total_balance": income - expense,
            "total_income": income,
            "total_expenses": expense,
            "net_cash_flow": income - expense,
            "outstanding_invoices_amount": outstanding,
            "recent_transactions": recentTx,
            "recent_invoices": recentInv,
            "monthly_cash_flow": cashFlow,
            "expense_breakdown": categoryBreakdown(userId: userId, type: "expense"),
            "income_breakdown": categoryBreakdown(userId: userId, type: "income"),
        ])
    }

    private func categoryBreakdown(userId: String, type: String) -> [[String: Any]] {
        let total = scalarDouble("SELECT coalesce(SUM(amount),0) FROM transactions WHERE user_id = ? AND type = ? AND is_deleted = 0", [userId, type])
        let rows = query("SELECT coalesce(c.name,'Uncategorized') as cname, coalesce(c.color,'#94a3b8') as ccolor, SUM(t.amount) as amt, COUNT(*) as cnt FROM transactions t LEFT JOIN categories c ON t.category_id = c.id WHERE t.user_id = ? AND t.type = ? AND t.is_deleted = 0 GROUP BY cname, ccolor ORDER BY amt DESC", [userId, type])
        return rows.map { r in
            let amt = r["amt"] as? Double ?? 0.0
            return [
                "category_name": r["cname"] ?? "Uncategorized",
                "category_color": r["ccolor"] ?? "#94a3b8",
                "amount": amt,
                "percentage": total > 0 ? (amt / total) * 100.0 : 0.0,
                "transaction_count": r["cnt"] as? Int64 ?? 0,
            ]
        }
    }

    private func handleReport(userId: String, reportType: String, q: [String: String]) -> HttpResponse {
        let format = (q["format"] ?? "json").lowercased()
        let income = scalarDouble("SELECT coalesce(SUM(amount),0) FROM transactions WHERE user_id = ? AND type='income' AND is_deleted=0", [userId])
        let expense = scalarDouble("SELECT coalesce(SUM(amount),0) FROM transactions WHERE user_id = ? AND type='expense' AND is_deleted=0", [userId])
        let cur = userCurrency(userId)

        if format == "csv" {
            var csv = "Date,Type,Description,Amount,Currency\n"
            for r in query("SELECT transaction_date, type, description, amount, currency FROM transactions WHERE user_id = ? AND is_deleted = 0 ORDER BY transaction_date DESC", [userId]) {
                csv += "\(FinaiosCrypto.sanitizeCsvCell(r["transaction_date"] as? String)),\(FinaiosCrypto.sanitizeCsvCell(r["type"] as? String)),\(FinaiosCrypto.sanitizeCsvCell(r["description"] as? String)),\(r["amount"] as? Double ?? 0.0),\(FinaiosCrypto.sanitizeCsvCell(r["currency"] as? String))\n"
            }
            return HttpResponse(status: 200, contentType: "text/csv; charset=utf-8", body: Data(csv.utf8))
        }
        if format == "pdf" {
            let pdf = FinaiosCrypto.buildSimplePdf(title: "FinAIOS Report: \(reportType)", lines: [
                String(format: "Income: %@ %.2f", cur, income),
                String(format: "Expenses: %@ %.2f", cur, expense),
                String(format: "Net Balance: %@ %.2f", cur, income - expense),
            ])
            return HttpResponse(status: 200, contentType: "application/pdf", body: pdf)
        }
        return json(200, ["report_type": reportType, "currency": cur, "total_income": income, "total_expenses": expense, "net_profit": income - expense])
    }

    // MARK: AI Assistant
    private func assistantConfig(_ userId: String) -> HttpResponse {
        let p = query("SELECT ai_provider, ai_model, ai_api_key FROM user_preferences WHERE user_id = ?", [userId]).first ?? [:]
        let provider = p["ai_provider"] as? String ?? "auto"
        let model = p["ai_model"] as? String ?? ""
        let key = p["ai_api_key"] as? String ?? ""
        let eff = (key.hasPrefix("AIza") || key.hasPrefix("AQ.")) ? "gemini" : (key.hasPrefix("sk-") ? "openai" : ((provider != "auto" && !key.isEmpty) ? provider : "local"))
        let configured = !key.isEmpty
        let modelVal: Any = model.isEmpty ? NSNull() : model
        let maskedVal: Any = FinaiosCrypto.maskApiKey(key) ?? NSNull()
        return json(200, [
            "configured": configured,
            "provider": eff,
            "preferred_provider": provider,
            "model": modelVal,
            "masked_key": maskedVal,
            "source": configured ? "user" : "none",
            "free_tokens_used": 0,
            "free_tokens_limit": 0,
            "free_tokens_remaining": 0,
            "trial_exhausted": false,
        ])
    }

    private func testAssistantConfig(userId: String, body: [String: Any]) -> HttpResponse {
        let p = query("SELECT ai_provider, ai_model, ai_api_key FROM user_preferences WHERE user_id = ?", [userId]).first ?? [:]
        let key = ((body["api_key"] as? String ?? "").isEmpty ? (p["ai_api_key"] as? String ?? "") : (body["api_key"] as? String ?? "")).trimmingCharacters(in: .whitespaces)
        if key.isEmpty {
            return json(200, ["ok": true, "provider": "local", "detail": "Offline FinAIOS Assistant active."])
        }
        let reqProv = body["provider"] as? String ?? p["ai_provider"] as? String ?? "auto"
        let resolved = (reqProv == "gemini" || (reqProv == "auto" && (key.hasPrefix("AIza") || key.hasPrefix("AQ.")))) ? "gemini" : "openai"
        let rawModel = (body["model"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let normalizedModel: String
        switch rawModel.lowercased() {
        case "", "gemini-lite", "gemini lite", "flash-lite", "gemini-3.5-flash-lite":
            normalizedModel = resolved == "gemini" ? "gemini-2.5-flash-lite" : "gpt-4o-mini"
        default:
            normalizedModel = rawModel
        }
        let candidates = resolved == "gemini"
            ? Array(NSOrderedSet(array: [normalizedModel, "gemini-2.5-flash-lite", "gemini-2.5-flash", "gemini-2.0-flash-lite", "gemini-2.0-flash"])) as! [String]
            : [normalizedModel]
        var workingModel = normalizedModel
        var finalRes: Result<String, Error> = .failure(NSError(domain: "FinAIOS", code: -1, userInfo: [NSLocalizedDescriptionKey: "Connection failed"]))
        for cand in candidates {
            finalRes = callExternalLlm(provider: resolved, model: cand, apiKey: key, system: "Reply with OK.", user: "Ping")
            if case .success = finalRes {
                workingModel = cand
                break
            }
        }
        switch finalRes {
        case .success:
            return json(200, ["ok": true, "provider": resolved, "model": workingModel, "detail": "Connected cleanly to \(resolved.uppercased()) (\(workingModel))."])
        case .failure(let err):
            return json(200, ["ok": false, "provider": resolved, "model": normalizedModel, "detail": err.localizedDescription])
        }
    }

    private func assistantChat(userId: String, body: [String: Any]) -> HttpResponse {
        let msg = (body["message"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !msg.isEmpty else { return errorJson(400, "Message is required.") }
        let now = nowIso()
        let convId = (body["conversation_id"] as? String ?? "").isEmpty ? UUID().uuidString : (body["conversation_id"] as? String ?? UUID().uuidString)
        if query("SELECT id FROM ai_conversations WHERE id = ? AND user_id = ?", [convId, userId]).isEmpty {
            exec("INSERT INTO ai_conversations (id, user_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
                 [convId, userId, String(msg.prefix(48)), now, now])
        }
        exec("INSERT INTO ai_messages (id, conversation_id, role, content, created_at) VALUES (?, ?, 'user', ?, ?)",
             [UUID().uuidString, convId, msg, now])

        let cur = userCurrency(userId)
        let inc = scalarDouble("SELECT coalesce(SUM(amount),0) FROM transactions WHERE user_id = ? AND type='income' AND is_deleted=0", [userId])
        let exp = scalarDouble("SELECT coalesce(SUM(amount),0) FROM transactions WHERE user_id = ? AND type='expense' AND is_deleted=0", [userId])
        let due = scalarDouble("SELECT coalesce(SUM(balance_due),0) FROM invoices WHERE user_id = ? AND status NOT IN ('Paid','Cancelled')", [userId])

        let p = query("SELECT ai_provider, ai_model, ai_api_key FROM user_preferences WHERE user_id = ?", [userId]).first ?? [:]
        let key = p["ai_api_key"] as? String ?? ""
        let prov = p["ai_provider"] as? String ?? "auto"
        var usedProv = "local"
        var reply = ""

        if !key.isEmpty {
            let eff = (key.hasPrefix("AIza") || key.hasPrefix("AQ.")) ? "gemini" : (key.hasPrefix("sk-") ? "openai" : (prov == "auto" ? "gemini" : prov))
            let mdl = (p["ai_model"] as? String ?? "").isEmpty ? (eff == "gemini" ? "gemini-2.5-flash" : "gpt-4o-mini") : (p["ai_model"] as? String ?? "gpt-4o-mini")
            let sysPrompt = String(format: "FinAIOS iOS Ledger (%@): Income %.2f, Expenses %.2f, Net %.2f, Unpaid Invoices %.2f.", cur, inc, exp, inc - exp, due)
            if case .success(let text) = callExternalLlm(provider: eff, model: mdl, apiKey: key, system: sysPrompt, user: msg) {
                usedProv = eff; reply = text
            }
        }
        if reply.isEmpty {
            reply = String(format: "FinAIOS Ledger Summary (%@): Income %.2f | Expenses %.2f | Net %.2f | Unpaid Invoices %.2f.", cur, inc, exp, inc - exp, due)
        }
        exec("INSERT INTO ai_messages (id, conversation_id, role, content, created_at) VALUES (?, ?, 'assistant', ?, ?)",
             [UUID().uuidString, convId, reply, nowIso()])
        return json(200, [
            "conversation_id": convId,
            "message": reply,
            "tools_called": [Any](),
            "provider_used": usedProv,
            "key_source": usedProv == "local" ? "none" : "user",
            "free_tokens_used": 0,
            "free_tokens_limit": 0,
            "free_tokens_remaining": 0,
            "trial_exhausted": false,
            "created_at": nowIso(),
        ])
    }

    private func callExternalLlm(provider: String, model: String, apiKey: String, system: String, user: String) -> Result<String, Error> {
        let urlStr = provider == "gemini"
            ? "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
            : "https://api.openai.com/v1/chat/completions"
        guard let url = URL(string: urlStr) else {
            return .failure(NSError(domain: "FinAIOS", code: -1, userInfo: [NSLocalizedDescriptionKey: "Invalid endpoint"]))
        }
        var req = URLRequest(url: url, timeoutInterval: 20)
        req.httpMethod = "POST"
        req.setValue("application/json; charset=utf-8", forHTTPHeaderField: "Content-Type")
        req.setValue("Bearer \(apiKey)", forHTTPHeaderField: "Authorization")
        let body: [String: Any] = ["model": model, "messages": [["role": "system", "content": system], ["role": "user", "content": user]]]
        req.httpBody = try? JSONSerialization.data(withJSONObject: body)

        let sem = DispatchSemaphore(value: 0)
        var out: Result<String, Error> = .failure(NSError(domain: "FinAIOS", code: -1, userInfo: [NSLocalizedDescriptionKey: "Request failed"]))
        URLSession.shared.dataTask(with: req) { data, resp, err in
            defer { sem.signal() }
            if let err = err { out = .failure(err); return }
            let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
            guard let data = data else { return }
            if code >= 200 && code < 300,
               let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
               let choices = obj["choices"] as? [[String: Any]],
               let msg = choices.first?["message"] as? [String: Any],
               let content = msg["content"] as? String {
                out = .success(content)
            } else {
                let errTxt = String(data: data, encoding: .utf8) ?? "HTTP \(code)"
                out = .failure(NSError(domain: "FinAIOS", code: code, userInfo: [NSLocalizedDescriptionKey: String(errTxt.prefix(160))]))
            }
        }.resume()
        sem.wait()
        return out
    }

    // MARK: Helpers & SQLite
    private func resolveUserId(_ headers: [String: String]) -> String? {
        guard let auth = headers.first(where: { $0.key.lowercased() == "authorization" })?.value,
              auth.lowercased().hasPrefix("bearer ") else { return nil }
        return FinaiosCrypto.verifyJwtSubject(String(auth.dropFirst(7)).trimmingCharacters(in: .whitespaces), secret: jwtSecret)
    }

    private func userCurrency(_ userId: String) -> String {
        query("SELECT currency FROM user_preferences WHERE user_id = ?", [userId]).first?["currency"] as? String ?? "INR"
    }

    private func scalarDouble(_ sql: String, _ args: [Any?]) -> Double {
        let r = query(sql, args).first
        return r?.values.first as? Double ?? Double(r?.values.first as? Int64 ?? 0)
    }

    @discardableResult
    private func exec(_ sql: String, _ args: [Any?] = []) -> Bool {
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else { return false }
        defer { sqlite3_finalize(stmt) }
        bind(stmt, args)
        return sqlite3_step(stmt) == SQLITE_DONE
    }

    private func query(_ sql: String, _ args: [Any?] = []) -> [[String: Any?]] {
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else { return [] }
        defer { sqlite3_finalize(stmt) }
        bind(stmt, args)
        var rows: [[String: Any?]] = []
        let cols = sqlite3_column_count(stmt)
        while sqlite3_step(stmt) == SQLITE_ROW {
            var row: [String: Any?] = [:]
            for i in 0..<cols {
                let name = String(cString: sqlite3_column_name(stmt, i))
                switch sqlite3_column_type(stmt, i) {
                case SQLITE_INTEGER: row[name] = sqlite3_column_int64(stmt, i)
                case SQLITE_FLOAT: row[name] = sqlite3_column_double(stmt, i)
                case SQLITE_TEXT: row[name] = String(cString: sqlite3_column_text(stmt, i))
                default: row[name] = nil
                }
            }
            rows.append(row)
        }
        return rows
    }

    private func bind(_ stmt: OpaquePointer?, _ args: [Any?]) {
        for (idx, val) in args.enumerated() {
            let pos = Int32(idx + 1)
            if val == nil || val is NSNull {
                sqlite3_bind_null(stmt, pos)
            } else if let s = val as? String {
                sqlite3_bind_text(stmt, pos, (s as NSString).utf8String, -1, nil)
            } else if let d = val as? Double {
                sqlite3_bind_double(stmt, pos, d)
            } else if let i = val as? Int {
                sqlite3_bind_int64(stmt, pos, Int64(i))
            } else if let i64 = val as? Int64 {
                sqlite3_bind_int64(stmt, pos, i64)
            }
        }
    }

    private func json(_ status: Int, _ obj: Any) -> HttpResponse {
        let data = (try? JSONSerialization.data(withJSONObject: obj)) ?? Data("{}".utf8)
        return HttpResponse(status: status, contentType: "application/json; charset=utf-8", body: data)
    }

    private func errorJson(_ status: Int, _ detail: String) -> HttpResponse {
        json(status, ["detail": detail])
    }

    private func parseQuery(_ q: String) -> [String: String] {
        var out: [String: String] = [:]
        for pair in q.split(separator: "&") {
            let parts = pair.split(separator: "=", maxSplits: 1)
            if parts.count == 2 {
                out[String(parts[0]).removingPercentEncoding ?? String(parts[0])] = String(parts[1]).removingPercentEncoding ?? String(parts[1])
            }
        }
        return out
    }

    private func nowIso() -> String { ISO8601DateFormatter().string(from: Date()) }
    private func todayIso() -> String { String(ISO8601DateFormatter().string(from: Date()).prefix(10)) }

    private func dbFileUrl() -> URL {
        let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first!
        return docs.appendingPathComponent("finaios_mobile.db")
    }

    private func backupFileUrl() -> URL {
        let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first!
        let dir = docs.appendingPathComponent("FinAIOS Backups", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent("finaios_auto_backup.db")
    }

    private func mirrorIosBackup() {
        let src = dbFileUrl()
        let dst = backupFileUrl()
        guard FileManager.default.fileExists(atPath: src.path) else { return }
        try? FileManager.default.removeItem(at: dst)
        try? FileManager.default.copyItem(at: src, to: dst)
    }

    private func backupStatusResponse() -> HttpResponse {
        mirrorIosBackup()
        let src = dbFileUrl()
        let dst = backupFileUrl()
        let uCnt = (query("SELECT COUNT(*) as c FROM users").first?["c"] as? Int64) ?? 0
        let txCnt = (query("SELECT COUNT(*) as c FROM transactions WHERE is_deleted = 0").first?["c"] as? Int64) ?? 0
        let size = ((try? FileManager.default.attributesOfItem(atPath: src.path)[.size] as? NSNumber)?.intValue) ?? 0
        let bSize = ((try? FileManager.default.attributesOfItem(atPath: dst.path)[.size] as? NSNumber)?.intValue) ?? 0
        return json(200, [
            "db_path": src.path,
            "backup_path": dst.path,
            "db_size_bytes": size,
            "backup_exists": FileManager.default.fileExists(atPath: dst.path),
            "backup_size_bytes": bSize,
            "backup_updated_at": nowIso(),
            "users_count": uCnt,
            "transactions_count": txCnt,
            "auto_restore_supported": true,
        ])
    }

    private func backupDownloadResponse() -> HttpResponse {
        mirrorIosBackup()
        guard let data = try? Data(contentsOf: dbFileUrl()) else {
            return errorJson(404, "Local database not found.")
        }
        return HttpResponse(
            status: 200,
            contentType: "application/x-sqlite3",
            body: data,
            extraHeaders: ["Content-Disposition": "attachment; filename=\"FinAIOS-Database-Backup.db\""]
        )
    }

    private func backupRestoreResponse(bodyData: Data) -> HttpResponse {
        let magic = Data("SQLite format 3\0".utf8)
        guard let startRange = bodyData.range(of: magic) else {
            return errorJson(400, "Invalid SQLite database backup (.db) file.")
        }
        var slice = bodyData.subdata(in: startRange.lowerBound..<bodyData.count)
        let boundary = Data("\r\n--".utf8)
        if slice.count > 100, let endRange = slice.range(of: boundary, in: 100..<slice.count) {
            slice = slice.subdata(in: 0..<endRange.lowerBound)
        }
        let tmpUrl = FileManager.default.temporaryDirectory.appendingPathComponent("finaios_restore_\(UUID().uuidString).db")
        do {
            try slice.write(to: tmpUrl)
            var testDb: OpaquePointer?
            guard sqlite3_open_v2(tmpUrl.path, &testDb, SQLITE_OPEN_READONLY, nil) == SQLITE_OK else {
                try? FileManager.default.removeItem(at: tmpUrl)
                return errorJson(400, "Unable to open uploaded SQLite database.")
            }
            var stmt: OpaquePointer?
            var valid = false
            if sqlite3_prepare_v2(testDb, "SELECT COUNT(*) FROM users", -1, &stmt, nil) == SQLITE_OK {
                if sqlite3_step(stmt) == SQLITE_ROW { valid = true }
            }
            sqlite3_finalize(stmt)
            sqlite3_close(testDb)
            guard valid else {
                try? FileManager.default.removeItem(at: tmpUrl)
                return errorJson(400, "Uploaded file is not a FinAIOS database backup.")
            }

            if db != nil {
                sqlite3_close(db)
                db = nil
            }
            let target = dbFileUrl()
            try? FileManager.default.removeItem(at: target)
            try FileManager.default.copyItem(at: tmpUrl, to: target)
            try? FileManager.default.removeItem(at: tmpUrl)
            if sqlite3_open(target.path, &db) == SQLITE_OK {
                createTables()
            }
            mirrorIosBackup()
            let uCnt = (query("SELECT COUNT(*) as c FROM users").first?["c"] as? Int64) ?? 0
            let txCnt = (query("SELECT COUNT(*) as c FROM transactions WHERE is_deleted = 0").first?["c"] as? Int64) ?? 0
            return json(200, [
                "restored": true,
                "users_count": uCnt,
                "transactions_count": txCnt,
                "message": "Database restored cleanly (\(uCnt) account(s), \(txCnt) transaction(s)).",
            ])
        } catch {
            try? FileManager.default.removeItem(at: tmpUrl)
            return errorJson(400, "Database restore failed.")
        }
    }
}

final class LocalHttpServer {
    private let engine: FinaiosApiEngine
    private var listener: NWListener?
    private let netQueue = DispatchQueue(label: "in.finaios.http.server", attributes: .concurrent)
    private(set) var port: UInt16 = 0

    init(engine: FinaiosApiEngine) {
        self.engine = engine
    }

    func start(completion: @escaping (UInt16) -> Void) {
        do {
            let params = NWParameters.tcp
            let listener = try NWListener(using: params, on: .any)
            self.listener = listener
            listener.stateUpdateHandler = { [weak self] state in
                if case .ready = state, let actualPort = self?.listener?.port?.rawValue {
                    self?.port = actualPort
                    completion(actualPort)
                }
            }
            listener.newConnectionHandler = { [weak self] conn in
                self?.handleConnection(conn)
            }
            listener.start(queue: netQueue)
        } catch {
            completion(0)
        }
    }

    func stop() {
        listener?.cancel()
        listener = nil
    }

    private func handleConnection(_ conn: NWConnection) {
        conn.start(queue: netQueue)
        receiveFullRequest(conn: conn, buffer: Data())
    }

    private func receiveFullRequest(conn: NWConnection, buffer: Data) {
        conn.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [weak self] data, _, isComplete, error in
            guard let self = self else { conn.cancel(); return }
            var acc = buffer
            if let d = data { acc.append(d) }
            let marker = Data("\r\n\r\n".utf8)
            if let range = acc.range(of: marker) {
                let headerData = acc.subdata(in: 0..<range.lowerBound)
                let bodyStart = range.upperBound
                let headerStr = String(data: headerData, encoding: .utf8) ?? ""
                let lines = headerStr.components(separatedBy: "\r\n")
                var contentLength = 0
                for line in lines.dropFirst() {
                    if let colon = line.firstIndex(of: ":") {
                        let k = line[..<colon].trimmingCharacters(in: .whitespaces).lowercased()
                        let v = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)
                        if k == "content-length", let len = Int(v) { contentLength = len }
                    }
                }
                if acc.count - bodyStart >= contentLength || isComplete || error != nil {
                    let bodyEnd = min(acc.count, bodyStart + contentLength)
                    let bodyData = contentLength > 0 && bodyEnd > bodyStart ? acc.subdata(in: bodyStart..<bodyEnd) : Data()
                    self.processRequest(headerLines: lines, bodyData: bodyData, conn: conn)
                    return
                }
            }
            if isComplete || error != nil { conn.cancel(); return }
            self.receiveFullRequest(conn: conn, buffer: acc)
        }
    }

    private func processRequest(headerLines: [String], bodyData: Data, conn: NWConnection) {
        let reqParts = (headerLines.first ?? "GET / HTTP/1.1").split(separator: " ")
        let method = reqParts.count > 0 ? String(reqParts[0]) : "GET"
        let fullTarget = reqParts.count > 1 ? String(reqParts[1]) : "/"
        let qParts = fullTarget.split(separator: "?", maxSplits: 1)
        let path = String(qParts[0])
        let query = qParts.count > 1 ? String(qParts[1]) : ""

        var headers: [String: String] = [:]
        for line in headerLines.dropFirst() {
            if let idx = line.firstIndex(of: ":") {
                headers[line[..<idx].trimmingCharacters(in: .whitespaces)] = line[line.index(after: idx)...].trimmingCharacters(in: .whitespaces)
            }
        }

        let resp: HttpResponse
        if path.hasPrefix("/api/") || path == "/health" || path == "/ready" {
            resp = engine.handle(method: method, path: path, query: query, headers: headers, body: bodyData)
        } else {
            resp = serveAsset(path: path)
        }

        var head = "HTTP/1.1 \(resp.status) OK\r\n"
        head += "Content-Type: \(resp.contentType)\r\n"
        head += "Content-Length: \(resp.body.count)\r\n"
        head += "Access-Control-Allow-Origin: *\r\n"
        for (k, v) in resp.extraHeaders {
            head += "\(k): \(v)\r\n"
        }
        head += "Connection: close\r\n\r\n"
        var out = Data(head.utf8)
        out.append(resp.body)
        conn.send(content: out, completion: .contentProcessed { _ in conn.cancel() })
    }

    private func serveAsset(path: String) -> HttpResponse {
        guard let distUrl = Bundle.main.url(forResource: "dist", withExtension: nil) else {
            return HttpResponse(status: 500, contentType: "text/plain", body: Data("Missing bundled web assets".utf8))
        }
        let rel = path.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        let target = rel.isEmpty ? distUrl.appendingPathComponent("index.html") : distUrl.appendingPathComponent(rel)
        let fileUrl = FileManager.default.fileExists(atPath: target.path) && !target.hasDirectoryPath
            ? target
            : distUrl.appendingPathComponent("index.html")
        guard let data = try? Data(contentsOf: fileUrl) else {
            return HttpResponse(status: 404, contentType: "text/plain", body: Data("Not Found".utf8))
        }
        return HttpResponse(status: 200, contentType: mimeType(fileUrl.pathExtension), body: data)
    }

    private func mimeType(_ ext: String) -> String {
        switch ext.lowercased() {
        case "html": return "text/html; charset=utf-8"
        case "js", "mjs": return "application/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "json": return "application/json; charset=utf-8"
        case "svg": return "image/svg+xml"
        case "png": return "image/png"
        case "ico": return "image/x-icon"
        default: return "application/octet-stream"
        }
    }
}
