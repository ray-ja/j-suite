package com.obxjunkco.crew

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.MediaStore
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File

/**
 * OBX Junk Co. crew app. The screens are the j-Suite crew web app (/junk) in a WebView, so they update without a
 * reinstall. This shell adds what a web page can't do: the tablet's device credential (no passwords), location
 * from GPS + network, background tracking while clocked in, Square with the amount filled in, the camera, and the
 * device-owner kiosk. The JS side is js/junk/native.js.
 */
class MainActivity : Activity() {
    companion object {
        private const val REQ_SQUARE = 41
        private const val REQ_PHOTO = 42
        private const val REQ_PERMS = 43
        private const val IDLE_ASK_MS = 10 * 60 * 1000L
    }

    private lateinit var web: WebView
    private val main = Handler(Looper.getMainLooper())
    private var pausedAt = 0L
    private var squareCb: String? = null
    private var fileCb: ValueCallback<Array<Uri>>? = null
    private var photoFile: File? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        web = WebView(this)
        setContentView(web)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = true
            allowFileAccess = false
            setGeolocationEnabled(false)   // location comes through the bridge, not the web API
        }
        web.addJavascriptInterface(Bridge(), "JunkNative")
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, req: WebResourceRequest): Boolean {
                val u = req.url
                if (u.scheme == "https" && Junk.BASE.contains(u.host ?: "\u0000")) return false
                openExternal(u); return true
            }
            override fun onReceivedError(v: WebView, req: WebResourceRequest, err: WebResourceError) {
                if (req.isForMainFrame) v.loadDataWithBaseURL(null, offlineHtml(), "text/html", "utf-8", null)
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(v: WebView, cb: ValueCallback<Array<Uri>>, p: FileChooserParams): Boolean {
                fileCb?.onReceiveValue(null); fileCb = cb
                return takePhoto()
            }
        }
        askPermissions()
        Kiosk.setup(this)
        web.loadUrl(Junk.BASE + "/junk")
        Updater.maybeCheck(this, force = true)
    }

    override fun onResume() {
        super.onResume()
        Kiosk.setup(this)
        // back after 10+ minutes away: ask who's working again
        if (pausedAt > 0 && SystemClock.elapsedRealtime() - pausedAt >= IDLE_ASK_MS) js("window.jkForcePick&&window.jkForcePick()")
        pausedAt = 0
        Updater.maybeCheck(this)
    }
    override fun onPause() { super.onPause(); pausedAt = SystemClock.elapsedRealtime() }

    @Deprecated("system back")
    override fun onBackPressed() { if (web.canGoBack()) web.goBack() else if (!Kiosk.isOwner(this)) @Suppress("DEPRECATION") super.onBackPressed() }

    private fun js(code: String) { main.post { web.evaluateJavascript(code, null) } }
    private fun reply(id: String, json: JSONObject?): Unit = js("window.jkNativeCb&&window.jkNativeCb(" + JSONObject.quote(id) + "," + JSONObject.quote(json?.toString() ?: "null") + ")")

    private fun askPermissions() {
        val need = mutableListOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
        if (Build.VERSION.SDK_INT >= 33) need.add(Manifest.permission.POST_NOTIFICATIONS)
        val missing = need.filter { checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED }
        if (missing.isNotEmpty()) requestPermissions(missing.toTypedArray(), REQ_PERMS)
    }

    private fun openExternal(u: Uri) {
        try {
            val i = if (u.scheme == "intent") Intent.parseUri(u.toString(), Intent.URI_INTENT_SCHEME) else Intent(Intent.ACTION_VIEW, u)
            if (u.host?.contains("google.com") == true && u.path?.startsWith("/maps") == true) i.setPackage(Junk.MAPS_PKG)
            startActivity(i)
        } catch (e: Exception) {
            try { startActivity(Intent(Intent.ACTION_VIEW, u)) } catch (e2: Exception) {}
        }
    }

    /** camera for the photo checklist (the web page's <input type=file capture>) */
    private fun takePhoto(): Boolean {
        return try {
            val dir = File(cacheDir, "photos").apply { mkdirs() }
            dir.listFiles()?.filter { System.currentTimeMillis() - it.lastModified() > 86_400_000 }?.forEach { it.delete() }
            val f = File(dir, "p${System.currentTimeMillis()}.jpg"); photoFile = f
            val uri = FileProvider.getUriForFile(this, "com.obxjunkco.crew.files", f)
            val i = Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, uri)
                .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            startActivityForResult(i, REQ_PHOTO); true
        } catch (e: Exception) { fileCb?.onReceiveValue(null); fileCb = null; false }
    }

    @Deprecated("activity results")
    override fun onActivityResult(req: Int, res: Int, data: Intent?) {
        @Suppress("DEPRECATION") super.onActivityResult(req, res, data)
        if (req == REQ_PHOTO) {
            val f = photoFile
            val out = if (res == RESULT_OK && f != null && f.length() > 0) arrayOf(FileProvider.getUriForFile(this, "com.obxjunkco.crew.files", f)) else null
            fileCb?.onReceiveValue(out); fileCb = null
        } else if (req == REQ_SQUARE) {
            val id = squareCb ?: return; squareCb = null
            val o = JSONObject()
            if (res == RESULT_OK && data != null) {
                o.put("ok", true)
                o.put("txId", data.getStringExtra("com.squareup.pos.SERVER_TRANSACTION_ID") ?: data.getStringExtra("com.squareup.pos.CLIENT_TRANSACTION_ID") ?: "")
            } else {
                o.put("ok", false)
                o.put("code", data?.getStringExtra("com.squareup.pos.ERROR_CODE") ?: "canceled")
                o.put("error", data?.getStringExtra("com.squareup.pos.ERROR_DESCRIPTION") ?: "Canceled in Square")
            }
            reply(id, o)
        }
    }

    private fun offlineHtml() = """<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head>
        <body style="background:#14161a;color:#fff;font-family:sans-serif;padding:32px;text-align:center">
        <h1>No signal</h1><p>Check the hotspot is on, then tap Try again.</p>
        <button style="font-size:22px;padding:16px 28px" onclick="location.href='${Junk.BASE}/junk'">Try again</button></body></html>"""

    /** window.JunkNative: everything here is called from js/junk/native.js */
    inner class Bridge {
        @JavascriptInterface fun getDeviceToken(): String = Junk.deviceToken(this@MainActivity)
        @JavascriptInterface fun setDeviceToken(t: String) { Junk.setDeviceToken(this@MainActivity, if (t.startsWith("jkd_")) t else "") }
        @JavascriptInterface fun getPerson(): String = ""   // never remembered: asked every time
        @JavascriptInterface fun setPerson(json: String) { /* kept in the page only; the tracking service gets its own copy */ }
        @JavascriptInterface fun appVersion(): String = BuildConfig.VERSION_NAME + " (" + BuildConfig.VERSION_CODE + ")"
        @JavascriptInterface fun setTracking(on: String, personId: String) {
            main.post {
                if (on == "1" && personId.isNotEmpty()) TrackService.start(this@MainActivity, personId)
                else TrackService.stop(this@MainActivity)
            }
        }
        @JavascriptInterface fun getLocation(id: String) { main.post { oneFix(id) } }
        @JavascriptInterface fun openSquareCharge(cents: Int, note: String, id: String) { main.post { square(cents, note, id) } }
    }

    /** one location fix: GPS and network race for 10 s; a fix under a minute old wins immediately */
    @SuppressLint("MissingPermission")
    private fun oneFix(id: String) {
        val lm = getSystemService(LOCATION_SERVICE) as LocationManager
        var done = false
        val listeners = mutableListOf<LocationListener>()
        fun finish(l: Location?) {
            if (done) return; done = true
            listeners.forEach { try { lm.removeUpdates(it) } catch (e: Exception) {} }
            reply(id, l?.let { JSONObject().put("lat", it.latitude).put("lng", it.longitude).put("acc", if (it.hasAccuracy()) it.accuracy.toDouble() else JSONObject.NULL).put("at", it.time) })
        }
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED &&
            checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) return finish(null)
        val fresh = listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER).mapNotNull { p -> try { lm.getLastKnownLocation(p) } catch (e: Exception) { null } }
            .filter { System.currentTimeMillis() - it.time < 60_000 }.minByOrNull { if (it.hasAccuracy()) it.accuracy else 9999f }
        if (fresh != null) return finish(fresh)
        for (p in listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER)) {
            try {
                if (!lm.isProviderEnabled(p)) continue
                val l = object : LocationListener {
                    override fun onLocationChanged(loc: Location) { finish(loc) }
                    @Deprecated("old API") override fun onStatusChanged(a: String?, b: Int, c: Bundle?) {}
                    override fun onProviderEnabled(a: String) {}
                    override fun onProviderDisabled(a: String) {}
                }
                listeners.add(l); lm.requestLocationUpdates(p, 0L, 0f, l, Looper.getMainLooper())
            } catch (e: Exception) {}
        }
        if (listeners.isEmpty()) return finish(null)
        main.postDelayed({ finish(null) }, 10_000)
    }

    /** Square Point of Sale API (card only, amount filled in). No client id yet → just open Square. */
    private fun square(cents: Int, note: String, id: String) {
        if (packageManager.getLaunchIntentForPackage(Junk.SQUARE_PKG) == null) return reply(id, JSONObject().put("ok", false).put("error", "The Square app isn't installed"))
        if (BuildConfig.SQUARE_CLIENT_ID.isEmpty() || cents <= 0) {
            startActivity(packageManager.getLaunchIntentForPackage(Junk.SQUARE_PKG))
            return reply(id, JSONObject().put("launched", true))
        }
        val i = Intent("com.squareup.pos.action.CHARGE").setPackage(Junk.SQUARE_PKG)
            .putExtra("com.squareup.pos.CLIENT_ID", BuildConfig.SQUARE_CLIENT_ID)
            .putExtra("com.squareup.pos.API_VERSION", "v2.0")
            .putExtra("com.squareup.pos.TOTAL_AMOUNT", cents)
            .putExtra("com.squareup.pos.CURRENCY_CODE", "USD")
            .putExtra("com.squareup.pos.NOTE", note)
            .putStringArrayListExtra("com.squareup.pos.TENDER_TYPES", arrayListOf("com.squareup.pos.TENDER_CARD"))
            .putExtra("com.squareup.pos.AUTO_RETURN_TIMEOUT_MS", 3200L)
        try { squareCb = id; @Suppress("DEPRECATION") startActivityForResult(i, REQ_SQUARE) }
        catch (e: ActivityNotFoundException) { squareCb = null; reply(id, JSONObject().put("ok", false).put("error", "Square couldn't open the charge screen")) }
    }
}
