package com.obxjunkco.crew

import android.Manifest
import android.app.Activity
import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import android.provider.Settings
import android.util.Log

/**
 * Device-owner kiosk. Only does anything when the app was provisioned with
 *   adb shell dpm set-device-owner com.obxjunkco.crew/.AdminReceiver
 * on a freshly reset tablet. Kiosk lock is opt-in (KioskReceiver, adb only); when on: lock task (only this app, Square and Google Maps can run), this app is the
 * HOME screen (so it starts on boot and can't be left), the screen stays on while plugged in, location and
 * notification permissions are pre-granted, and the app can't be uninstalled.
 */
object Kiosk {
    private const val TAG = "JunkKiosk"
    fun admin(ctx: Context) = ComponentName(ctx, AdminReceiver::class.java)
    fun dpm(ctx: Context) = ctx.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
    fun isOwner(ctx: Context) = dpm(ctx).isDeviceOwnerApp(ctx.packageName)

    /** This app, Square, whichever Google Maps flavor is installed (full Maps, or Maps Go + Navigation Go on Go-edition
     *  tablets), and every camera app that answers the photo intent, since photos break in lock task without one. */
    fun allowList(ctx: Context): Array<String> {
        val pk = mutableSetOf(ctx.packageName, Junk.SQUARE_PKG)
        val pm = ctx.packageManager
        Junk.MAPS_PKGS.forEach { p -> try { pm.getPackageInfo(p, 0); pk.add(p) } catch (e: Exception) {} }
        try { pm.queryIntentActivities(Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE), 0).forEach { pk.add(it.activityInfo.packageName) } } catch (e: Exception) {}
        return pk.toTypedArray()
    }

    /** Kiosk lock is OFF by default (Ray 2026-12-03: the crew is trusted and needs the landscaping app, camera, etc.).
     *  Flip it with adb only, via KioskReceiver. The device-owner perks below apply either way. */
    private const val PREFS = "kiosk"
    fun locked(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean("locked", false)
    fun setLocked(ctx: Context, on: Boolean) { ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean("locked", on).commit() }

    /** Leave kiosk: empty lock-task list (drops the device out of lock task) + stop pinning this app as HOME. */
    fun release(ctx: Context) {
        if (!isOwner(ctx)) return
        val dpm = dpm(ctx); val admin = admin(ctx)
        try { dpm.setLockTaskPackages(admin, emptyArray()) } catch (e: Exception) { Log.w(TAG, "release lock: ${e.message}") }
        try { dpm.clearPackagePersistentPreferredActivities(admin, ctx.packageName) } catch (e: Exception) { Log.w(TAG, "release home: ${e.message}") }
        homeAlias(ctx, false)
    }

    /** The HOME intent filter lives on the .KioskHome alias, enabled only while the kiosk lock is on. */
    private fun homeAlias(ctx: Context, on: Boolean) {
        try {
            ctx.packageManager.setComponentEnabledSetting(ComponentName(ctx, ctx.packageName + ".KioskHome"),
                if (on) android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_ENABLED else android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                android.content.pm.PackageManager.DONT_KILL_APP)
        } catch (e: Exception) { Log.w(TAG, "home alias: ${e.message}") }
    }

    /** Device-owner perks, always on: location/notification permissions pre-granted (us + Square), screen awake while
     *  plugged in, uninstall blocked. */
    private fun perks(ctx: Context) {
        val dpm = dpm(ctx); val admin = admin(ctx)
        try {
            // stay awake on AC, USB and wireless power (1|2|4)
            dpm.setGlobalSetting(admin, Settings.Global.STAY_ON_WHILE_PLUGGED_IN, "7")
            dpm.setUninstallBlocked(admin, ctx.packageName, true)
            val perms = mutableListOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
            if (Build.VERSION.SDK_INT >= 33) perms.add(Manifest.permission.POST_NOTIFICATIONS)
            perms.forEach { dpm.setPermissionGrantState(admin, ctx.packageName, it, DevicePolicyManager.PERMISSION_GRANT_STATE_GRANTED) }
            // Square needs location for card readers; grant it too if Square is installed
            try { dpm.setPermissionGrantState(admin, Junk.SQUARE_PKG, Manifest.permission.ACCESS_FINE_LOCATION, DevicePolicyManager.PERMISSION_GRANT_STATE_GRANTED) } catch (e: Exception) {}
        } catch (e: Exception) { Log.w(TAG, "owner perks: ${e.message}") }
    }

    /** Runs on every onCreate/onResume, so allowList() is recomputed each time (Square joins once it's installed). */
    fun setup(act: Activity) {
        if (!isOwner(act)) return
        perks(act)
        if (!locked(act)) { release(act); return }
        val dpm = dpm(act); val admin = admin(act)
        try {
            dpm.setLockTaskPackages(admin, allowList(act))
            if (Build.VERSION.SDK_INT >= 28) {
                // keep the status bar info + the system's "screen pinned" toasts quiet; no home/recents/notifications
                dpm.setLockTaskFeatures(admin, DevicePolicyManager.LOCK_TASK_FEATURE_SYSTEM_INFO)
            }
            val home = IntentFilter(Intent.ACTION_MAIN).apply { addCategory(Intent.CATEGORY_HOME); addCategory(Intent.CATEGORY_DEFAULT) }
            homeAlias(act, true)
            dpm.addPersistentPreferredActivity(admin, home, ComponentName(act, act.packageName + ".KioskHome"))
        } catch (e: Exception) { Log.w(TAG, "kiosk setup: ${e.message}") }
        try { act.startLockTask() } catch (e: Exception) { Log.w(TAG, "lock task: ${e.message}") }
    }
}
