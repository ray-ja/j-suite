package com.obxjunkco.crew

import android.app.admin.DeviceAdminReceiver
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.util.Log

/** Device admin hook (required for device owner / kiosk). */
class AdminReceiver : DeviceAdminReceiver()

/** Truck power on → open the app (as device owner it is also the HOME screen, so this is a backup). */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) try {   // updated: clear the "update ready"/"allow updates" notices
            val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as android.app.NotificationManager; nm.cancel(2); nm.cancel(3)
        } catch (e: Exception) {}
        try {
            ctx.startActivity(Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (e: Exception) { Log.w("JunkBoot", "start: ${e.message}") }
    }
}

/** Result of a silent self-update install. As device owner no prompt is shown; otherwise the system asks. */
class InstallReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, -999)
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            @Suppress("DEPRECATION")
            val confirm = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
            if (confirm != null) {
                confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                // the notification works even when the app is in the background (Android 10+ blocks starting the prompt from here)
                Updater.notify(ctx, 3, "OBX Junk Co. update ready", "Tap to install the new version.", android.app.PendingIntent.getActivity(ctx, 3, confirm, android.app.PendingIntent.FLAG_IMMUTABLE or android.app.PendingIntent.FLAG_UPDATE_CURRENT))
                try { ctx.startActivity(confirm) } catch (e: Exception) { Log.i("JunkUpdate", "prompt deferred to the notification: ${e.message}") }
            }
        } else {
            if (status == PackageInstaller.STATUS_SUCCESS) try { (ctx.getSystemService(Context.NOTIFICATION_SERVICE) as android.app.NotificationManager).cancel(3) } catch (e: Exception) {}
            Log.i("JunkUpdate", "install status $status ${intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: ""}")
        }
    }
}

/**
 * Kiosk lock switch, adb only: the manifest guards this receiver with WRITE_SECURE_SETTINGS, which the adb shell holds
 * and normal apps can't get. Default is OFF (crew can leave the app); the choice persists in prefs.
 *   adb shell am broadcast -a com.obxjunkco.crew.KIOSK_ON  -n com.obxjunkco.crew/.KioskReceiver
 *   adb shell am broadcast -a com.obxjunkco.crew.KIOSK_OFF -n com.obxjunkco.crew/.KioskReceiver
 * After KIOSK_OFF on Android 13+ the HOME role may still point at this app; hand it back with
 *   adb shell cmd role add-role-holder android.app.role.HOME <launcher package>
 */
class KioskReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        when (intent.action) {
            "com.obxjunkco.crew.KIOSK_OFF" -> { Kiosk.setLocked(ctx, false); Kiosk.release(ctx); Log.i("JunkKiosk", "kiosk OFF") }
            "com.obxjunkco.crew.KIOSK_ON" -> {
                Kiosk.setLocked(ctx, true); Log.i("JunkKiosk", "kiosk ON")
                // relaunch: MainActivity.onCreate/onResume re-runs Kiosk.setup (fresh allowList, HOME pin, lock task)
                try { ctx.startActivity(Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)) }
                catch (e: Exception) { Log.w("JunkKiosk", "relaunch: ${e.message}") }
            }
        }
    }
}
