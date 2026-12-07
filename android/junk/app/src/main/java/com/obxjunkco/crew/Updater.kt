package com.obxjunkco.crew

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.provider.Settings
import android.os.Build
import android.util.Log
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/**
 * Self-update from the j-Suite server: /junk/app.json {versionCode, url}. Checked when the app starts and then at
 * most once a day. Installs through PackageInstaller: silent when the app is device owner, otherwise the system
 * shows its install prompt. Only ever installs an APK signed with the same key (Android enforces that).
 */
object Updater {
    private const val TAG = "JunkUpdate"
    private const val DAY_MS = 24L * 60 * 60 * 1000
    private val busy = java.util.concurrent.atomic.AtomicBoolean(false)

    fun maybeCheck(ctx: Context, force: Boolean = false) {
        val p = Junk.prefs(ctx)
        val now = System.currentTimeMillis()
        val pending = p.getInt("updLatest", 0) > BuildConfig.VERSION_CODE   // a known newer build: retry every time the app is opened
        if (!force && !pending && now - p.getLong("updCheckedAt", 0) < DAY_MS) return
        p.edit().putLong("updCheckedAt", now).apply()
        if (!busy.compareAndSet(false, true)) return   // onCreate and onResume both ask; one check at a time
        Thread { try { check(ctx.applicationContext) } catch (e: Exception) { Log.w(TAG, "check: ${e.message}") } finally { busy.set(false) } }.start()
    }

    private fun check(ctx: Context) {
        val r = Junk.http("GET", "/junk/app.json", null, null, null)
        if (r.code != 200) return
        val j = JSONObject(r.body)
        val latest = j.optInt("versionCode", 0)
        Junk.prefs(ctx).edit().putInt("updLatest", latest).apply()
        if (latest <= BuildConfig.VERSION_CODE) return
        // a phone (not the device-owner tablet) needs "Install unknown apps" allowed for us once, or the install can't run
        if (Build.VERSION.SDK_INT >= 26 && !Kiosk.isOwner(ctx) && !ctx.packageManager.canRequestPackageInstalls()) {
            val s = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + ctx.packageName)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            notify(ctx, 2, "Let OBX Junk Co. update itself", "Tap, turn on \"Allow from this source\", then open the app again.", PendingIntent.getActivity(ctx, 2, s, PendingIntent.FLAG_IMMUTABLE))
            return
        }
        val url = j.optString("url", "/junk/app.apk").let { if (it.startsWith("http")) it else Junk.BASE + it }
        if (!url.startsWith(Junk.BASE)) return   // only from our own server
        val dir = File(ctx.cacheDir, "updates").apply { mkdirs() }
        val apk = File(dir, "app-$latest.apk")
        val c = URL(url).openConnection() as HttpURLConnection
        try {
            c.connectTimeout = 30000; c.readTimeout = 120000
            if (c.responseCode != 200) return
            c.inputStream.use { inp -> apk.outputStream().use { inp.copyTo(it) } }
        } finally { c.disconnect() }
        install(ctx, apk)
    }

    /** "Updates" notifications: the way back in when the app isn't on screen (Android blocks background activity starts). */
    fun notify(ctx: Context, id: Int, title: String, text: String, tap: PendingIntent) {
        try {
            val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CH) == null)
                nm.createNotificationChannel(NotificationChannel(CH, "App updates", NotificationManager.IMPORTANCE_DEFAULT))
            val n: Notification = (if (Build.VERSION.SDK_INT >= 26) Notification.Builder(ctx, CH) else @Suppress("DEPRECATION") Notification.Builder(ctx))
                .setContentTitle(title).setContentText(text).setStyle(Notification.BigTextStyle().bigText(text))
                .setSmallIcon(android.R.drawable.stat_sys_download_done).setAutoCancel(true).setContentIntent(tap).build()
            nm.notify(id, n)
        } catch (e: Exception) { Log.w(TAG, "notify: ${e.message}") }
    }
    private const val CH = "updates"

    private fun install(ctx: Context, apk: File) {
        val pi = ctx.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        params.setAppPackageName(ctx.packageName)
        if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        val id = pi.createSession(params)
        pi.openSession(id).use { s ->
            s.openWrite("app.apk", 0, apk.length()).use { out -> apk.inputStream().use { it.copyTo(out) }; s.fsync(out) }
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
            val cb = PendingIntent.getBroadcast(ctx, id, Intent(ctx, InstallReceiver::class.java), flags)
            s.commit(cb.intentSender)
        }
        Log.i(TAG, "installing ${apk.name}")
    }
}
