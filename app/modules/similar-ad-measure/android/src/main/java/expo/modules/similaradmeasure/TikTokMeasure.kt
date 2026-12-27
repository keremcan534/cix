package expo.modules.similaradmeasure

import android.app.Application
import android.content.Context
import android.content.pm.ApplicationInfo
import android.os.Build
import com.tiktok.TikTokBusinessSdk
import com.tiktok.appevents.base.EventName
import com.tiktok.iap.TTInAppPurchaseWrapper
import com.tiktok.iap.billing.GPBillVersions
import com.tiktok.iap.billing.client.IBillingProxy
import java.util.concurrent.atomic.AtomicBoolean

/**
 * TikTok's App Events SDK, held to two events: its own InstallApp and our Registration (docs/REKLAM_OLCUMU.md).
 *
 * Some of what the SDK collects by itself is switched by TikTok's server, not by its settings: what is on the screen and
 * what is tapped ("enhanced data postback"), a screenshot with an event, and Google Play purchases. The settings only ask
 * the server not to. So they are also closed here, on the phone:
 *  - the SDK gets [QuietApplication], which never tells it about the app's screens, so there is nothing to read or draw;
 *  - its purchase listener is replaced by [NoPurchases] before it starts.
 * If either can't be done (another SDK version), it does not start at all.
 */
internal object TikTokMeasure {
  private const val APP_ID = "com.similarclub.app"
  // Text everywhere: 19 digits don't fit a JavaScript number.
  private const val TIKTOK_APP_ID = "7724057122530541576"

  private var config: TikTokBusinessSdk.TTConfig? = null
  /** The SDK's own "may send" switch. Its public side only opens it. */
  private var network: AtomicBoolean? = null
  private var on = false
  private var app: Context? = null

  fun ready(context: Context): Boolean {
    val debuggable = context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0
    val mainProcess = Build.VERSION.SDK_INT < Build.VERSION_CODES.P || Application.getProcessName() == context.packageName
    return BuildConfig.TIKTOK_APP_SECRET.isNotEmpty() && context.packageName == APP_ID && !debuggable && mainProcess
  }

  fun freshInstall(context: Context): Boolean = try {
    val info = context.packageManager.getPackageInfo(context.packageName, 0)
    info.firstInstallTime == info.lastUpdateTime
  } catch (e: Throwable) {
    false
  }

  /** `install`: the SDK may send its InstallApp. Without it the SDK marks the install as seen and never sends one. */
  @Synchronized
  fun start(context: Context, install: Boolean): Boolean {
    if (on) return true
    if (!ready(context)) return false
    return try {
      val held = config
      if (held == null) {
        blockPurchases()
        val switch = networkField()
        val fresh = TikTokBusinessSdk.TTConfig(QuietApplication(context.applicationContext), BuildConfig.TIKTOK_APP_SECRET)
          .setAppId(APP_ID)
          .setTTAppId(TIKTOK_APP_ID)
          .setLogLevel(TikTokBusinessSdk.LogLevel.NONE)
          .disableLaunchLogging()
          .disableRetentionLogging()
          .disableAutoIapTrack()
          .disableAutoEnhancedDataPostbackEvent()
          .disableMonitor()
        if (!install) fresh.disableInstallLogging()
        app = context.applicationContext
        // Kept before the start, so that a start that fails halfway can still be stopped and is never tried twice.
        config = fresh
        TikTokBusinessSdk.initializeSdk(fresh)
        network = switch.get(null) as AtomicBoolean
      } else {
        // Allowed again in the same run: the SDK can't be started twice, so it is let go on.
        val gate = network ?: return false
        held.setTTAppId(TIKTOK_APP_ID)
        TikTokBusinessSdk.setSdkGlobalSwitch(true)
        gate.set(true)
      }
      on = true
      true
    } catch (e: Throwable) {
      halt()
      false
    }
  }

  @Synchronized
  fun registration(): Boolean {
    if (!on) return false
    return try {
      TikTokBusinessSdk.trackTTEvent(EventName.REGISTRATION)
      true
    } catch (e: Throwable) {
      false
    }
  }

  @Synchronized
  fun stop() = halt()

  /**
   * Nothing more leaves the phone. The SDK has no such call, and its listener lives on until the app closes, so: its
   * sending switch is shut, what waits is thrown away, and with an empty TikTok ID it no longer asks its server for its
   * settings either when the app comes back to the front (TTRequest.getBusinessSDKConfig).
   */
  private fun halt() {
    on = false
    val held = config ?: return
    try {
      network?.set(false)
      held.setTTAppId("")
      TikTokBusinessSdk.setSdkGlobalSwitch(false)
      TikTokBusinessSdk.clearAll()
      app?.let(::forget)
    } catch (e: Throwable) {
      // Whatever ran is shut; the next run doesn't start without permission.
    }
  }

  /** What the SDK wrote about this phone. The day it marked the install as seen stays, so a later yes isn't a new install. */
  private fun forget(context: Context) {
    context.deleteFile("tt_crash_log")
    context.getSharedPreferences("com.tiktok.sdk.ids", Context.MODE_PRIVATE).edit().clear().apply()
    context.getSharedPreferences("com.tiktok.sdk.keystore", Context.MODE_PRIVATE).edit().remove("com.tiktok.sdk.anonymousId").apply()
  }

  private fun networkField() = TikTokBusinessSdk::class.java.getDeclaredField("networkSwitch").apply {
    check(type == AtomicBoolean::class.java)
    isAccessible = true
  }

  private fun blockPurchases() {
    val field = TTInAppPurchaseWrapper::class.java.getDeclaredField("sBillingProxy")
    field.isAccessible = true
    field.set(null, NoPurchases)
    check(field.get(null) === NoPurchases)
  }

  private object NoPurchases : IBillingProxy {
    override fun getVersion() = GPBillVersions.GPBillingVer.NONE
    override fun init() = Unit
    override fun queryPurchaseHistory() = Unit
  }

  /** The app as the SDK sees it: its files, name and services, but never its screens. */
  private class QuietApplication(base: Context) : Application() {
    init {
      attachBaseContext(base)
    }

    override fun getApplicationContext(): Context = this
    override fun registerActivityLifecycleCallbacks(callback: ActivityLifecycleCallbacks?) = Unit
    override fun unregisterActivityLifecycleCallbacks(callback: ActivityLifecycleCallbacks?) = Unit
  }
}
