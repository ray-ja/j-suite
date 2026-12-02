package com.obxjunkco.crew

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.Looper
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * "Truck tracking on": a foreground location service that runs ONLY while the picked crew member is clocked in.
 * GPS + network fixes (the TB301FU may have no GPS chip; accuracy is sent as reported), buffered to a file so
 * nothing is lost without signal, posted to /api/junk/track every 60 s. The server answers 409 once that person
 * has clocked out, and the service stops itself. Survives the screen turning off.
 */
class TrackService : Service(), LocationListener {
    companion object {
        private const val TAG = "JunkTrack"
        private const val CH = "track"
        private const val SEND_MS = 60_000L
        private const val MAX_BUFFER = 5000
        const val EXTRA_PERSON = "person"

        fun start(ctx: Context, personId: String) {
            val i = Intent(ctx, TrackService::class.java).putExtra(EXTRA_PERSON, personId)
            if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i) else ctx.startService(i)
        }
        fun stop(ctx: Context) { ctx.stopService(Intent(ctx, TrackService::class.java)) }
    }

    private lateinit var lm: LocationManager
    private lateinit var worker: Handler
    private var thread: HandlerThread? = null
    private var person: String = ""
    private val buffer = JSONArray()
    private val bufFile by lazy { File(filesDir, "track-buffer.json") }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        lm = getSystemService(Context.LOCATION_SERVICE) as LocationManager
        thread = HandlerThread("junk-track").also { it.start() }
        worker = Handler(thread!!.looper)
        loadBuffer()
    }

    @SuppressLint("MissingPermission")
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val p = intent?.getStringExtra(EXTRA_PERSON) ?: Junk.prefs(this).getString("trackPerson", "") ?: ""
        if (p.isEmpty()) { stopSelf(); return START_NOT_STICKY }
        person = p
        Junk.prefs(this).edit().putString("trackPerson", p).apply()
        goForeground()
        try { lm.removeUpdates(this) } catch (e: Exception) {}
        for (prov in listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER)) {
            try { if (lm.isProviderEnabled(prov)) lm.requestLocationUpdates(prov, 15_000L, 10f, this, Looper.getMainLooper()) }
            catch (e: Exception) { Log.w(TAG, "$prov: ${e.message}") }
        }
        worker.removeCallbacksAndMessages(null)
        worker.postDelayed(sender, SEND_MS)
        return START_STICKY   // restarted with the saved person if Android kills it
    }

    private fun goForeground() {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CH) == null)
            nm.createNotificationChannel(NotificationChannel(CH, "Truck tracking", NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val n: Notification = (if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CH) else @Suppress("DEPRECATION") Notification.Builder(this))
            .setContentTitle("Truck tracking on")
            .setContentText("Location is saved while you're clocked in.")
            .setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setOngoing(true).setContentIntent(open).build()
        if (Build.VERSION.SDK_INT >= 29) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION) else startForeground(1, n)
    }

    override fun onLocationChanged(l: Location) {
        val o = JSONObject().put("lat", l.latitude).put("lng", l.longitude).put("at", l.time)
        if (l.hasAccuracy()) o.put("acc", l.accuracy.toDouble())
        if (l.hasSpeed()) o.put("speed", l.speed.toDouble())
        worker.post {
            synchronized(buffer) {
                buffer.put(o)
                while (buffer.length() > MAX_BUFFER) buffer.remove(0)
            }
            saveBuffer()
        }
    }
    @Deprecated("old API") override fun onStatusChanged(p: String?, s: Int, b: Bundle?) {}
    override fun onProviderEnabled(p: String) {}
    override fun onProviderDisabled(p: String) {}

    private val sender = object : Runnable {
        override fun run() {
            flush()
            worker.postDelayed(this, SEND_MS)
        }
    }

    /** send up to 600 buffered points; keep them if there's no signal */
    private fun flush() {
        val batch = JSONArray()
        synchronized(buffer) { for (i in 0 until minOf(600, buffer.length())) batch.put(buffer.get(i)) }
        if (batch.length() == 0) return
        val tok = Junk.deviceToken(this)
        if (tok.isEmpty()) return
        try {
            val r = Junk.http("POST", "/api/junk/track", JSONObject().put("points", batch).toString(), tok, person)
            when {
                r.code == 200 || r.code == 400 -> { drop(batch.length()) }
                r.code == 409 -> { drop(buffer.length()); stopTracking() }    // clocked out
                r.code == 403 -> { stopTracking() }                            // unpaired / person no longer on the crew
                else -> Log.w(TAG, "track ${r.code}")
            }
        } catch (e: Exception) { Log.i(TAG, "no signal, keeping ${batch.length()} points") }
    }
    private fun drop(n: Int) { synchronized(buffer) { repeat(minOf(n, buffer.length())) { buffer.remove(0) } }; saveBuffer() }

    private fun stopTracking() {
        Junk.prefs(this).edit().remove("trackPerson").apply()
        android.os.Handler(Looper.getMainLooper()).post { stopSelf() }
    }

    private fun loadBuffer() {
        try { if (bufFile.exists()) { val a = JSONArray(bufFile.readText()); for (i in 0 until a.length()) buffer.put(a.get(i)) } } catch (e: Exception) {}
    }
    private fun saveBuffer() {
        try { synchronized(buffer) { bufFile.writeText(buffer.toString()) } } catch (e: Exception) {}
    }

    override fun onDestroy() {
        try { lm.removeUpdates(this) } catch (e: Exception) {}
        worker.removeCallbacksAndMessages(null)
        // last try to send what's left, then stop the thread
        worker.post { flush(); thread?.quitSafely() }
        super.onDestroy()
    }
}
