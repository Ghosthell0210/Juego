package com.evorace.bet.data

import android.content.Context

/**
 * Minimal persistence abstraction for OfflineArenaEngine so simulation logic can be
 * tested on the JVM without android.content.Context or SharedPreferences.
 */
interface OfflineArenaStore {
    fun getInt(key: String, defaultValue: Int): Int
    fun putInt(key: String, value: Int)
    fun getString(key: String, defaultValue: String): String
    fun putString(key: String, value: String)
}

/**
 * Production Android implementation backed by the existing isolated preferences file
 * ("evorace_offline_prefs") preserving all keys and defaults.
 */
class SharedPrefsOfflineArenaStore(context: Context) : OfflineArenaStore {
    private val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    override fun getInt(key: String, defaultValue: Int): Int = prefs.getInt(key, defaultValue)

    override fun putInt(key: String, value: Int) {
        prefs.edit().putInt(key, value).apply()
    }

    override fun getString(key: String, defaultValue: String): String =
        prefs.getString(key, defaultValue) ?: defaultValue

    override fun putString(key: String, value: String) {
        prefs.edit().putString(key, value).apply()
    }

    companion object {
        const val PREFS_NAME = "evorace_offline_prefs"
    }
}

/**
 * Pure JVM in-memory implementation for deterministic unit tests.
 */
class InMemoryOfflineArenaStore(
    initialInts: Map<String, Int> = emptyMap(),
    initialStrings: Map<String, String> = emptyMap()
) : OfflineArenaStore {
    private val ints = HashMap(initialInts)
    private val strings = HashMap(initialStrings)

    override fun getInt(key: String, defaultValue: Int): Int = ints[key] ?: defaultValue

    override fun putInt(key: String, value: Int) {
        ints[key] = value
    }

    override fun getString(key: String, defaultValue: String): String = strings[key] ?: defaultValue

    override fun putString(key: String, value: String) {
        strings[key] = value
    }
}
