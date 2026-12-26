package com.evorace.bet.data

import android.content.Context
import com.evorace.bet.BuildConfig
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

enum class GraphicsQuality(val id: String, val labelEs: String) {
    MEDIUM("medium", "MEDIO"),
    HIGH("high", "ALTO"),
    ULTRA("ultra", "ULTRA");

    fun next(): GraphicsQuality = when (this) {
        MEDIUM -> HIGH
        HIGH -> ULTRA
        ULTRA -> MEDIUM
    }

    companion object {
        fun fromId(raw: String?): GraphicsQuality =
            entries.find { it.id.equals(raw, ignoreCase = true) } ?: HIGH
    }
}

class ServerConfigStore(context: Context) {
    private val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    val defaultServerUrl: String
        get() = normalizeBaseUrl(BuildConfig.DEFAULT_SERVER_URL)
            ?: "https://ais-pre-tr5igytpn6fedlizrqkjhg-919118380785.us-east1.run.app"

    fun getCustomServerUrl(): String? {
        val saved = prefs.getString(KEY_CUSTOM_SERVER_URL, null)?.trim()
        return if (saved.isNullOrEmpty()) null else normalizeBaseUrl(saved)
    }

    fun getActiveServerUrl(): String = getCustomServerUrl() ?: defaultServerUrl

    fun saveCustomServerUrl(raw: String): Result<String> {
        val normalized = normalizeBaseUrl(raw)
            ?: return Result.failure(
                IllegalArgumentException("Introduce una URL válida con http:// o https://")
            )
        prefs.edit().putString(KEY_CUSTOM_SERVER_URL, normalized).apply()
        return Result.success(normalized)
    }

    fun resetToDefault(): String {
        prefs.edit().remove(KEY_CUSTOM_SERVER_URL).apply()
        return defaultServerUrl
    }

    fun getGuestSessionId(): String? = prefs.getString(KEY_GUEST_SESSION_ID, null)

    fun saveGuestSessionId(sessionId: String) {
        if (sessionId.isNotBlank()) {
            prefs.edit().putString(KEY_GUEST_SESSION_ID, sessionId).apply()
        }
    }

    fun getGuestNickname(): String =
        prefs.getString(KEY_GUEST_NICKNAME, null)?.takeIf { it.isNotBlank() } ?: "Operador"

    fun saveGuestNickname(name: String) {
        val clean = name.trim().take(24)
        if (clean.isNotEmpty()) {
            prefs.edit().putString(KEY_GUEST_NICKNAME, clean).apply()
        }
    }

    fun getGraphicsQuality(): GraphicsQuality =
        GraphicsQuality.fromId(prefs.getString(KEY_GRAPHICS_QUALITY, GraphicsQuality.HIGH.id))

    fun saveGraphicsQuality(quality: GraphicsQuality) {
        prefs.edit().putString(KEY_GRAPHICS_QUALITY, quality.id).apply()
    }

    fun getPending3dInit(): String? = prefs.getString(KEY_PENDING_3D_INIT, null)

    fun setPending3dInit(backend: String?) {
        val editor = prefs.edit()
        if (backend.isNullOrBlank()) {
            editor.remove(KEY_PENDING_3D_INIT)
        } else {
            editor.putString(KEY_PENDING_3D_INIT, backend)
        }
        // commit() writes synchronously so the marker survives a native SIGABRT crash
        editor.commit()
    }

    fun is3dBackendBlocked(backend: String): Boolean =
        prefs.getBoolean(KEY_BLOCKED_3D_PREFIX + backend, false)

    fun mark3dBackendBlocked(backend: String) {
        prefs.edit().putBoolean(KEY_BLOCKED_3D_PREFIX + backend, true).commit()
    }

    companion object {
        private const val PREFS_NAME = "evorace_native_prefs"
        private const val KEY_CUSTOM_SERVER_URL = "custom_server_url"
        private const val KEY_GUEST_SESSION_ID = "guest_session_id"
        private const val KEY_GUEST_NICKNAME = "guest_nickname"
        private const val KEY_GRAPHICS_QUALITY = "graphics_quality"
        private const val KEY_PENDING_3D_INIT = "pending_3d_init"
        private const val KEY_BLOCKED_3D_PREFIX = "blocked_3d_"

        /**
         * Validates strictly that the URL uses http:// or https:// with a real host
         * and returns only the canonical origin (scheme://host[:port]).
         */
        fun normalizeBaseUrl(raw: String): String? {
            val trimmed = raw.trim()
            if (trimmed.isEmpty()) return null
            val lower = trimmed.lowercase()
            if (!lower.startsWith("https://") && !lower.startsWith("http://")) {
                return null
            }
            val parsed = trimmed.toHttpUrlOrNull() ?: return null
            if (parsed.host.isBlank()) return null
            val defaultPort = if (parsed.scheme == "https") 443 else 80
            val portSuffix = if (parsed.port == defaultPort) "" else ":${parsed.port}"
            return "${parsed.scheme}://${parsed.host}$portSuffix"
        }

        fun deriveWsUrl(baseUrl: String): String {
            val clean = normalizeBaseUrl(baseUrl) ?: baseUrl.trim().trimEnd('/')
            val wsBase = when {
                clean.startsWith("https://", ignoreCase = true) -> "wss://" + clean.substring(8)
                clean.startsWith("http://", ignoreCase = true) -> "ws://" + clean.substring(7)
                else -> clean
            }
            return "$wsBase/ws"
        }
    }
}
