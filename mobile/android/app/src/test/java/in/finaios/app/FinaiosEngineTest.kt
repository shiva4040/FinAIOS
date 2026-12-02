package `in`.finaios.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.charset.StandardCharsets

class FinaiosEngineTest {

    @Test
    fun passwordHashAndVerificationRoundTrip() {
        val hash = FinaiosSecurity.hashPassword("FinAIOS#2026")
        assertTrue(hash.contains(":"))
        assertTrue(FinaiosSecurity.verifyPassword("FinAIOS#2026", hash))
        assertFalse(FinaiosSecurity.verifyPassword("wrong-pass", hash))
    }

    @Test
    fun jwtSignAndVerify() {
        val secret = "unit-test-secret-key-finaios-mobile-123456"
        val token = FinaiosSecurity.createJwt("user-42", "founder@finaios.in", secret, 3600L)
        assertEquals("user-42", FinaiosSecurity.verifyJwtSubject(token, secret))
        assertNull(FinaiosSecurity.verifyJwtSubject("${token}tampered", secret))
        assertNull(FinaiosSecurity.verifyJwtSubject(token, "wrong-secret"))
    }

    @Test
    fun apiKeyMaskingHidesSecret() {
        assertEquals("AIza****1234", FinaiosSecurity.maskApiKey("AIzaSyDummyKey1234"))
        assertNull(FinaiosSecurity.maskApiKey("   "))
    }

    @Test
    fun csvFormulaNeutralization() {
        assertEquals("\"'=CMD()\"", FinaiosSecurity.sanitizeCsvCell("=CMD()"))
        assertEquals("\"'+SUM(A1)\"", FinaiosSecurity.sanitizeCsvCell("+SUM(A1)"))
        assertEquals("\"'-100\"", FinaiosSecurity.sanitizeCsvCell("-100"))
        assertEquals("\"'@eval\"", FinaiosSecurity.sanitizeCsvCell("@eval"))
        assertEquals("\"Office Rent\"", FinaiosSecurity.sanitizeCsvCell("Office Rent"))
    }

    @Test
    fun simplePdfHeaderIsValid() {
        val bytes = FinaiosSecurity.buildSimplePdf("FinAIOS Test", listOf("Line 1", "Line 2"))
        val text = String(bytes, StandardCharsets.US_ASCII)
        assertNotNull(text)
        assertTrue(text.startsWith("%PDF-1.4"))
        assertTrue(text.contains("FinAIOS Test"))
        assertTrue(text.trim().endsWith("%%EOF"))
    }
}
