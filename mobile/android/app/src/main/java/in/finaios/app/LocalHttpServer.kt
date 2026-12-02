package `in`.finaios.app

import android.content.Context
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

data class HttpResponseData(
    val status: Int = 200,
    val contentType: String = "application/json; charset=utf-8",
    val body: ByteArray = ByteArray(0),
    val extraHeaders: Map<String, String> = emptyMap(),
)

/**
 * Pure-Kotlin loopback HTTP/1.1 server on 127.0.0.1 serving bundled React dist/
 * assets cleanly alongside the native SQLite REST API engine.
 */
class LocalHttpServer(
    private val context: Context,
    private val apiEngine: FinaiosApiEngine,
) {
    private val running = AtomicBoolean(false)
    private var serverSocket: ServerSocket? = null
    private val executor = Executors.newCachedThreadPool()

    var port: Int = 0
        private set

    fun start(): Int {
        val ss = ServerSocket(0, 64, InetAddress.getByName("127.0.0.1"))
        serverSocket = ss
        port = ss.localPort
        running.set(true)

        Thread({
            while (running.get() && !ss.isClosed) {
                try {
                    val client = ss.accept()
                    executor.execute { handleClient(client) }
                } catch (_: Exception) {
                    if (!running.get()) break
                }
            }
        }, "finaios-httpd").apply {
            isDaemon = true
            start()
        }
        return port
    }

    fun stop() {
        running.set(false)
        try {
            serverSocket?.close()
        } catch (_: Exception) {
        }
        executor.shutdownNow()
    }

    private fun handleClient(socket: Socket) {
        socket.use { sock ->
            sock.soTimeout = 15000
            val input = BufferedInputStream(sock.getInputStream())
            val requestLine = readLineAscii(input) ?: return
            val parts = requestLine.split(" ")
            if (parts.size < 2) return

            val method = parts[0].uppercase()
            val rawTarget = parts[1]
            val path = rawTarget.substringBefore("?")
            val query = rawTarget.substringAfter("?", "")

            val headers = HashMap<String, String>()
            while (true) {
                val line = readLineAscii(input) ?: break
                if (line.isEmpty()) break
                val idx = line.indexOf(":")
                if (idx > 0) {
                    headers[line.substring(0, idx).trim().lowercase()] =
                        line.substring(idx + 1).trim()
                }
            }

            val contentLength = headers["content-length"]?.toIntOrNull() ?: 0
            val bodyBytes = if (contentLength > 0) readExactBytes(input, contentLength) else ByteArray(0)

            val response = try {
                when {
                    path == "/health" || path == "/ready" || path.startsWith("/api/v1") ->
                        apiEngine.handle(method, path, query, headers, bodyBytes)
                    else -> serveAssetOrSpa(path)
                }
            } catch (e: Exception) {
                val errJson = """{"detail":"${escapeJson(e.message ?: "Internal error")}"}"""
                HttpResponseData(status = 500, body = errJson.toByteArray(Charsets.UTF_8))
            }

            writeHttpResponse(sock, response)
        }
    }

    private fun serveAssetOrSpa(rawPath: String): HttpResponseData {
        val normalized = rawPath.trimStart('/').ifEmpty { "index.html" }
        val candidates = if (normalized.contains(".")) {
            listOf("dist/$normalized")
        } else {
            listOf("dist/$normalized", "dist/index.html")
        }
        for (assetPath in candidates) {
            try {
                context.assets.open(assetPath).use { stream ->
                    return HttpResponseData(
                        status = 200,
                        contentType = mimeTypeFor(assetPath),
                        body = stream.readBytes(),
                    )
                }
            } catch (_: Exception) {
            }
        }
        return HttpResponseData(
            status = 404,
            contentType = "text/plain; charset=utf-8",
            body = "Not found".toByteArray(Charsets.UTF_8),
        )
    }

    private fun writeHttpResponse(socket: Socket, res: HttpResponseData) {
        val statusText = when (res.status) {
            200 -> "OK"
            201 -> "Created"
            400 -> "Bad Request"
            401 -> "Unauthorized"
            403 -> "Forbidden"
            404 -> "Not Found"
            409 -> "Conflict"
            422 -> "Unprocessable Entity"
            else -> "Internal Server Error"
        }
        val sb = StringBuilder()
        sb.append("HTTP/1.1 ${res.status} $statusText\r\n")
        sb.append("Content-Type: ${res.contentType}\r\n")
        sb.append("Content-Length: ${res.body.size}\r\n")
        sb.append("Cache-Control: no-store\r\n")
        sb.append("Connection: close\r\n")
        for ((k, v) in res.extraHeaders) {
            sb.append("$k: $v\r\n")
        }
        sb.append("\r\n")
        val out = socket.getOutputStream()
        out.write(sb.toString().toByteArray(Charsets.US_ASCII))
        out.write(res.body)
        out.flush()
    }

    private fun readLineAscii(input: InputStream): String? {
        val baos = ByteArrayOutputStream()
        var prev = -1
        while (true) {
            val b = input.read()
            if (b == -1) {
                return if (baos.size() == 0) null else baos.toString("ISO_8859_1")
            }
            if (b == '\n'.code) {
                val bytes = baos.toByteArray()
                val len = if (prev == '\r'.code && bytes.isNotEmpty()) bytes.size - 1 else bytes.size
                return String(bytes, 0, len, Charsets.ISO_8859_1)
            }
            baos.write(b)
            prev = b
        }
    }

    private fun readExactBytes(input: InputStream, count: Int): ByteArray {
        val buf = ByteArray(count)
        var offset = 0
        while (offset < count) {
            val read = input.read(buf, offset, count - offset)
            if (read <= 0) break
            offset += read
        }
        return if (offset == count) buf else buf.copyOf(offset)
    }

    private fun mimeTypeFor(path: String): String = when {
        path.endsWith(".html") -> "text/html; charset=utf-8"
        path.endsWith(".js") -> "application/javascript; charset=utf-8"
        path.endsWith(".css") -> "text/css; charset=utf-8"
        path.endsWith(".svg") -> "image/svg+xml"
        path.endsWith(".png") -> "image/png"
        path.endsWith(".json") -> "application/json; charset=utf-8"
        path.endsWith(".woff2") -> "font/woff2"
        else -> "application/octet-stream"
    }

    private fun escapeJson(s: String): String =
        s.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", " ")
}
