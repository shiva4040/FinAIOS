package `in`.finaios.app

import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import javax.crypto.Mac
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

object FinaiosSecurity {
    private val rng = SecureRandom()

    fun hashPassword(password: String): String {
        val salt = ByteArray(16)
        rng.nextBytes(salt)
        val hash = pbkdf2(password, salt)
        val enc = Base64.getEncoder()
        return "${enc.encodeToString(salt)}:${enc.encodeToString(hash)}"
    }

    fun verifyPassword(password: String, stored: String): Boolean {
        val parts = stored.split(":")
        if (parts.size != 2) return false
        return try {
            val dec = Base64.getDecoder()
            val salt = dec.decode(parts[0])
            val expected = dec.decode(parts[1])
            val actual = pbkdf2(password, salt)
            MessageDigest.isEqual(expected, actual)
        } catch (_: Exception) {
            false
        }
    }

    private fun pbkdf2(password: String, salt: ByteArray): ByteArray {
        val spec = PBEKeySpec(password.toCharArray(), salt, 65_536, 256)
        val factory = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
        return factory.generateSecret(spec).encoded
    }

    fun createJwt(userId: String, email: String, secret: String, ttlSeconds: Long = 60L * 60L * 24L * 30L): String {
        val now = System.currentTimeMillis() / 1000L
        val exp = now + ttlSeconds
        val headerJson = """{"alg":"HS256","typ":"JWT"}"""
        val safeEmail = email.replace("\\", "\\\\").replace("\"", "\\\"")
        val safeId = userId.replace("\\", "\\\\").replace("\"", "\\\"")
        val payloadJson = """{"sub":"$safeId","email":"$safeEmail","iat":$now,"exp":$exp}"""

        val urlEnc = Base64.getUrlEncoder().withoutPadding()
        val headerB64 = urlEnc.encodeToString(headerJson.toByteArray(StandardCharsets.UTF_8))
        val payloadB64 = urlEnc.encodeToString(payloadJson.toByteArray(StandardCharsets.UTF_8))
        val signingInput = "$headerB64.$payloadB64"
        val sig = hmacSha256(signingInput.toByteArray(StandardCharsets.UTF_8), secret.toByteArray(StandardCharsets.UTF_8))
        val sigB64 = urlEnc.encodeToString(sig)
        return "$signingInput.$sigB64"
    }

    fun verifyJwtSubject(token: String, secret: String): String? {
        val parts = token.split(".")
        if (parts.size != 3) return null
        return try {
            val signingInput = "${parts[0]}.${parts[1]}"
            val expectedSig = hmacSha256(signingInput.toByteArray(StandardCharsets.UTF_8), secret.toByteArray(StandardCharsets.UTF_8))
            val actualSig = Base64.getUrlDecoder().decode(parts[2])
            if (!MessageDigest.isEqual(expectedSig, actualSig)) return null

            val payloadStr = String(Base64.getUrlDecoder().decode(parts[1]), StandardCharsets.UTF_8)
            val expMatch = Regex(""""exp"\s*:\s*(\d+)""").find(payloadStr)
            if (expMatch != null) {
                val exp = expMatch.groupValues[1].toLongOrNull() ?: 0L
                if (System.currentTimeMillis() / 1000L > exp) return null
            }
            val subMatch = Regex(""""sub"\s*:\s*"([^"]+)"""").find(payloadStr)
            subMatch?.groupValues?.get(1)
        } catch (_: Exception) {
            null
        }
    }

    private fun hmacSha256(data: ByteArray, key: ByteArray): ByteArray {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(key, "HmacSHA256"))
        return mac.doFinal(data)
    }

    fun maskApiKey(rawKey: String?): String? {
        if (rawKey.isNullOrBlank()) return null
        val trimmed = rawKey.trim()
        if (trimmed.length <= 8) return "*".repeat(trimmed.length)
        return "${trimmed.take(4)}****${trimmed.takeLast(4)}"
    }

    fun sanitizeCsvCell(value: String?): String {
        val raw = value ?: ""
        val escaped = if (raw.isNotEmpty() && raw[0] in charArrayOf('=', '+', '-', '@', '\t', '\r')) {
            "'$raw"
        } else {
            raw
        }
        val quoted = escaped.replace("\"", "\"\"")
        return "\"$quoted\""
    }

    fun buildSimplePdf(title: String, lines: List<String>): ByteArray {
        fun esc(s: String): String = s
            .replace("\\", "\\\\")
            .replace("(", "\\(")
            .replace(")", "\\)")
            .replace(Regex("[^\\x20-\\x7E]"), " ")

        val content = StringBuilder()
        content.append("BT\n/F1 15 Tf\n48 750 Td\n(${esc(title)}) Tj\n/F1 10 Tf\n0 -24 Td\n")
        for (line in lines.take(44)) {
            content.append("(${esc(line)}) Tj\n0 -15 Td\n")
        }
        content.append("ET\n")
        val streamBytes = content.toString().toByteArray(StandardCharsets.US_ASCII)

        val objs = listOf(
            "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
            "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
            "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n",
            "4 0 obj << /Length ${streamBytes.size} >> stream\n${content}endstream\nendobj\n",
            "5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
        )

        val out = StringBuilder("%PDF-1.4\n")
        val offsets = mutableListOf<Int>()
        for (obj in objs) {
            offsets.add(out.toString().toByteArray(StandardCharsets.US_ASCII).size)
            out.append(obj)
        }
        val xrefPos = out.toString().toByteArray(StandardCharsets.US_ASCII).size
        out.append("xref\n0 ${objs.size + 1}\n")
        out.append("0000000000 65535 f \n")
        for (off in offsets) {
            out.append(String.format("%010d 00000 n \n", off))
        }
        out.append("trailer << /Size ${objs.size + 1} /Root 1 0 R >>\nstartxref\n$xrefPos\n%%EOF\n")
        return out.toString().toByteArray(StandardCharsets.US_ASCII)
    }
}
