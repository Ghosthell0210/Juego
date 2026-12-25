package com.evorace.bet.data

import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.util.concurrent.TimeUnit

class EvoRaceClient(
    private val listener: Listener
) {
    interface Listener {
        fun onOpen()
        fun onMessage(json: JSONObject)
        fun onClosed(reason: String)
        fun onFailure(error: String)
    }

    private val httpClient = OkHttpClient.Builder()
        .connectTimeout(7, TimeUnit.SECONDS)
        .readTimeout(10, TimeUnit.SECONDS)
        .pingInterval(20, TimeUnit.SECONDS)
        .build()

    @Volatile
    private var activeSocket: WebSocket? = null

    fun probeHealth(baseUrl: String): HealthCheckResult {
        val clean = ServerConfigStore.normalizeBaseUrl(baseUrl)
            ?: return HealthCheckResult(false, 0L, "URL inválida (usa http:// o https://)")
        val req = Request.Builder()
            .url("$clean/api/health")
            .get()
            .build()
        val startNs = System.nanoTime()
        return try {
            httpClient.newCall(req).execute().use { resp ->
                val elapsedMs = (System.nanoTime() - startNs) / 1_000_000L
                if (resp.isSuccessful) {
                    val body = resp.body?.string().orEmpty()
                    val okStatus = body.contains("\"status\":\"ok\"") || body.contains("\"ok\"")
                    if (okStatus) {
                        HealthCheckResult(true, elapsedMs, "Servidor activo (${elapsedMs} ms)")
                    } else {
                        HealthCheckResult(false, elapsedMs, "Respuesta inesperada (HTTP ${resp.code})")
                    }
                } else {
                    HealthCheckResult(false, elapsedMs, "El servidor respondió HTTP ${resp.code}")
                }
            }
        } catch (err: Exception) {
            val elapsedMs = (System.nanoTime() - startNs) / 1_000_000L
            HealthCheckResult(false, elapsedMs, err.localizedMessage ?: "No se pudo conectar")
        }
    }

    fun fetchPublicSummary(baseUrl: String): Result<PublicSummaryData> {
        val clean = ServerConfigStore.normalizeBaseUrl(baseUrl)
            ?: return Result.failure(IllegalArgumentException("URL de servidor inválida"))
        val req = Request.Builder()
            .url("$clean/api/public/summary")
            .get()
            .build()
        return runCatching {
            httpClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) {
                    error("HTTP ${resp.code} al leer resumen")
                }
                val body = resp.body?.string().orEmpty()
                ArenaProtocolDecoder.decodePublicSummary(JSONObject(body))
            }
        }
    }

    fun connect(baseUrl: String) {
        disconnect()
        val wsUrl = ServerConfigStore.deriveWsUrl(baseUrl)
        val req = Request.Builder().url(wsUrl).build()
        activeSocket = httpClient.newWebSocket(req, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                if (webSocket !== activeSocket) return
                listener.onOpen()
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                if (webSocket !== activeSocket) return
                try {
                    listener.onMessage(JSONObject(text))
                } catch (_: Exception) {
                    // Ignore malformed frame
                }
            }

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                webSocket.close(code, reason)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                if (webSocket !== activeSocket) return
                listener.onClosed(reason.ifBlank { "Conexión cerrada ($code)" })
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                if (webSocket !== activeSocket) return
                val msg = if (response != null) {
                    "HTTP ${response.code}: ${t.localizedMessage ?: "fallo WebSocket"}"
                } else {
                    t.localizedMessage ?: "Error de conexión"
                }
                listener.onFailure(msg)
            }
        })
    }

    fun send(payload: JSONObject): Boolean {
        val sock = activeSocket ?: return false
        return sock.send(payload.toString())
    }

    fun disconnect() {
        activeSocket?.cancel()
        activeSocket = null
    }
}
