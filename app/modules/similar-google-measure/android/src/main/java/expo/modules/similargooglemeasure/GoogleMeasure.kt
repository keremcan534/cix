package expo.modules.similargooglemeasure

import android.app.Application
import android.content.Context
import android.os.Build
import android.os.Bundle
import com.google.firebase.FirebaseApp
import com.google.firebase.analytics.FirebaseAnalytics
import com.google.firebase.analytics.FirebaseAnalytics.ConsentStatus
import com.google.firebase.analytics.FirebaseAnalytics.ConsentType

/**
 * Google Analytics for Firebase, held to the names below; the only parameter is whether a gift was paid or free: no user ID,
 * no value, no room (docs/GOOGLE_OLCUMU.md). Off in the manifest; on only after the person's yes, and then never for personalised ads.
 *
 * Google Play's own sales are measured by the SDK itself (in_app_purchase). No purchase is ever sent from here, so the same
 * sale can't be counted twice.
 */
internal object GoogleMeasure {
  private const val APP_ID = "com.similarclub.app"
  private val EVENTS = setOf("sign_up", "room_join", "room_10min", "gift_sent", "coin_store_view", "begin_checkout", "sc_first_paid_topup")

  private val KINDS = setOf("paid", "free")

  @Volatile private var on = false

  fun ready(context: Context): Boolean = try {
    val mainProcess = Build.VERSION.SDK_INT < Build.VERSION_CODES.P || Application.getProcessName() == context.packageName
    context.packageName == APP_ID && mainProcess && FirebaseApp.getApps(context).isNotEmpty()
  } catch (e: Throwable) {
    false
  }

  /** The SDK keeps the answer over restarts; the app says it again at every start all the same. */
  @Synchronized
  fun allow(context: Context, yes: Boolean): Boolean {
    if (!ready(context)) return false
    return try {
      val analytics = FirebaseAnalytics.getInstance(context)
      val status = if (yes) ConsentStatus.GRANTED else ConsentStatus.DENIED
      on = yes
      analytics.setConsent(
        mapOf(
          ConsentType.ANALYTICS_STORAGE to status,
          ConsentType.AD_STORAGE to status,
          ConsentType.AD_USER_DATA to status,
          ConsentType.AD_PERSONALIZATION to ConsentStatus.DENIED,
        ),
      )
      analytics.setAnalyticsCollectionEnabled(yes)
      // What waits on the phone and its app instance ID go too.
      if (!yes) analytics.resetAnalyticsData()
      yes
    } catch (e: Throwable) {
      on = false
      false
    }
  }

  fun log(context: Context, name: String, kind: String?): Boolean {
    if (!on || name !in EVENTS) return false
    return try {
      FirebaseAnalytics.getInstance(context).logEvent(name, if (kind in KINDS) Bundle().apply { putString("gift_kind", kind) } else null)
      true
    } catch (e: Throwable) {
      false
    }
  }
}
