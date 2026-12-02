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
 * on a freshly reset tablet. Then: lock task (only this app, Square and Google Maps can run), this app is the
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

    fun setup(act: Activity) {
        if (!isOwner(act)) return
        val dpm = dpm(act); val admin = admin(act)
        try {
            dpm.setLockTaskPackages(admin, allowList(act))
            if (Build.VERSION.SDK_INT >= 28) {
                // keep the status bar info + the system's "screen pinned" toasts quiet; no home/recents/notifications
                dpm.setLockTaskFeatures(admin, DevicePolicyManager.LOCK_TASK_FEATURE_SYSTEM_INFO)
            }
            val home = IntentFilter(Intent.ACTION_MAIN).apply { addCategory(Intent.CATEGORY_HOME); addCategory(Intent.CATEGORY_DEFAULT) }
            dpm.addPersistentPreferredActivity(admin, home, ComponentName(act, MainActivity::class.java))
            // stay awake on AC, USB and wireless power (1|2|4)
            dpm.setGlobalSetting(admin, Settings.Global.STAY_ON_WHILE_PLUGGED_IN, "7")
            dpm.setUninstallBlocked(admin, act.packageName, true)
            val perms = mutableListOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
            if (Build.VERSION.SDK_INT >= 33) perms.add(Manifest.permission.POST_NOTIFICATIONS)
            perms.forEach { dpm.setPermissionGrantState(admin, act.packageName, it, DevicePolicyManager.PERMISSION_GRANT_STATE_GRANTED) }
            // Square needs location for card readers; grant it too if Square is installed
            try { dpm.setPermissionGrantState(admin, Junk.SQUARE_PKG, Manifest.permission.ACCESS_FINE_LOCATION, DevicePolicyManager.PERMISSION_GRANT_STATE_GRANTED) } catch (e: Exception) {}
        } catch (e: Exception) { Log.w(TAG, "owner setup: ${e.message}") }
        try { act.startLockTask() } catch (e: Exception) { Log.w(TAG, "lock task: ${e.message}") }
    }
}
