package com.obxjunkco.crew

import android.content.Context
import java.io.BufferedReader
import java.net.HttpURLConnection
import java.net.URL

/** Shared bits: the device token (app-private storage, never shown), the server address, and a tiny HTTP helper. */
object Junk {
    const val SQUARE_PKG = "com.squareup"
    const val MAPS_PKG = "com.google.android.apps.maps"
    val MAPS_PKGS = listOf(MAPS_PKG, "com.google.android.apps.mapslite", "com.google.android.apps.navlite")
    val BASE: String get() = BuildConfig.BASE_URL.trimEnd('/')
    private const val PREFS = "junk"

    fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    fun deviceToken(ctx: Context): String = prefs(ctx).getString("devTok", "") ?: ""
    fun setDeviceToken(ctx: Context, tok: String) { prefs(ctx).edit().putString("devTok", tok).apply() }

    data class Resp(val code: Int, val body: String)

    /** Blocking: call from a background thread only. */
    fun http(method: String, path: String, body: String?, token: String?, person: String?, timeoutMs: Int = 20000): Resp {
        val c = URL(BASE + path).openConnection() as HttpURLConnection
        try {
            c.requestMethod = method
            c.connectTimeout = timeoutMs; c.readTimeout = timeoutMs
            c.setRequestProperty("Content-Type", "application/json")
            if (!token.isNullOrEmpty()) c.setRequestProperty("Authorization", "Device $token")
            if (!person.isNullOrEmpty()) c.setRequestProperty("X-Junk-Person", person)
            if (body != null) { c.doOutput = true; c.outputStream.use { it.write(body.toByteArray()) } }
            val code = c.responseCode
            val stream = if (code in 200..299) c.inputStream else c.errorStream
            val text = stream?.bufferedReader()?.use(BufferedReader::readText) ?: ""
            return Resp(code, text)
        } finally { c.disconnect() }
    }
}
