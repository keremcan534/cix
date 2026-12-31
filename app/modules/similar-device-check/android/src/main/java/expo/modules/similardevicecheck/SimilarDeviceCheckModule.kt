package expo.modules.similardevicecheck

import android.content.Context
import android.content.pm.PackageManager
import android.hardware.Sensor
import android.hardware.SensorManager
import android.media.MediaDrm
import android.os.Build
import android.util.Base64
import com.google.android.play.core.integrity.IntegrityManagerFactory
import com.google.android.play.core.integrity.IntegrityServiceException
import com.google.android.play.core.integrity.IntegrityTokenRequest
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.security.MessageDigest
import java.util.UUID

/**
 * JS: signs() → the emulator signs this device shows (short codes, lib/device-check); the server decides which of them
 * refuse a sign-in (server/api/device-env.mjs STRONG), the rest are only noted. integrityToken(nonceSource) → a Play
 * Integrity token ({ token }) whose nonce is the SHA-256 of nonceSource, or { error } when Play can't give one.
 * drmId() → the SHA-256 (hex) of the phone's media DRM id, which a factory reset leaves (docs/BANLI_TELEFON.md), or null.
 */
class SimilarDeviceCheckModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("SimilarDeviceCheck")

    Function("signs") {
      val context = appContext.reactContext ?: return@Function emptyList<String>()
      DeviceCheck.signs(context)
    }

    AsyncFunction("drmId") { DeviceCheck.drmId() }

    AsyncFunction("integrityToken") { nonceSource: String, promise: Promise ->
      val context = appContext.reactContext
      if (context == null) {
        promise.resolve(mapOf("error" to "no_context"))
        return@AsyncFunction
      }
      try {
        val digest = MessageDigest.getInstance("SHA-256").digest(nonceSource.toByteArray(Charsets.UTF_8))
        val nonce = Base64.encodeToString(digest, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
        IntegrityManagerFactory.create(context.applicationContext)
          .requestIntegrityToken(IntegrityTokenRequest.builder().setNonce(nonce).build())
          .addOnSuccessListener { promise.resolve(mapOf("token" to it.token())) }
          .addOnFailureListener { e ->
            val code = (e as? IntegrityServiceException)?.errorCode?.toString() ?: "failed"
            promise.resolve(mapOf("error" to code))
          }
      } catch (e: Throwable) {
        promise.resolve(mapOf("error" to "failed"))
      }
    }
  }
}

/**
 * Emulator signs, read once per call. Every check is wrapped: a phone that hides a property or refuses a file look
 * simply shows no sign. Strong signs (server/api/device-env.mjs) are things a real phone never has; weak ones
 * (x86, no_sensors) are only noted for staff.
 */
object DeviceCheck {
  private val EMULATOR_HARDWARE = setOf("goldfish", "ranchu", "vbox86", "nox", "ttvm_x86", "android_x86", "ldplayer")
  private val EMULATOR_PRODUCTS = setOf("sdk", "google_sdk", "sdk_x86", "sdk_x86_64", "vbox86p", "emulator", "simulator")
  private val FILES = listOf(
    // Android Studio / QEMU
    "/dev/qemu_pipe", "/dev/socket/qemud", "/dev/goldfish_pipe", "/system/lib/libc_malloc_debug_qemu.so", "/sys/qemu_trace", "/system/bin/qemu-props",
    // Genymotion
    "/dev/socket/genyd", "/dev/socket/baseband_genyd",
    // BlueStacks
    "/system/bin/bstshutdown", "/sys/module/bstinput", "/sys/module/bstsensor", "/boot/bstmods", "/data/.bluestacks.prop", "/system/xbin/bstk/su",
    // Nox
    "/system/bin/nox-prop", "/system/bin/noxd", "/system/lib/libnoxspeedup.so", "/fstab.nox", "/init.nox.rc", "/ueventd.nox.rc",
    // LDPlayer
    "/system/bin/ldinit", "/system/bin/ldmountsf", "/system/lib/libldutils.so",
    // MEmu
    "/system/bin/microvirt-prop", "/system/bin/microvirtd", "/system/lib/libdroid4x.so", "/init.vbox86.rc", "/ueventd.vbox86.rc",
    // MuMu
    "/system/bin/nemuVM-prop", "/system/lib/libnemuVMprop.so",
  )
  // The same list as AndroidManifest.xml's <queries>.
  private val PACKAGES = listOf(
    "com.bluestacks.home", "com.bluestacks.launcher", "com.bluestacks.appmart", "com.bluestacks.settings",
    "com.bignox.app", "com.bignox.launcher", "com.vphone.launcher",
    "com.microvirt.launcher", "com.microvirt.launcher2", "com.microvirt.tools",
    "com.android.ld.appstore", "com.ldmnq.launcher3",
    "com.mumu.launcher", "com.netease.mumu.cloner",
    "com.genymotion.superuser", "com.genymotion.genyd",
  )

  @Volatile private var cached: List<String>? = null

  /** Read once per app run (a device doesn't change while it runs), so a sign-in never waits on it twice. */
  fun signs(context: Context): List<String> = cached ?: read(context).also { cached = it }

  private val WIDEVINE = UUID.fromString("edef8ba9-79d6-4ace-a3c8-27dcd51d21ed")

  /** Hashed here: the id itself never leaves the phone. Null on a phone without Widevine or one that won't tell. */
  fun drmId(): String? =
    try {
      val drm = MediaDrm(WIDEVINE)
      try {
        val id = drm.getPropertyByteArray(MediaDrm.PROPERTY_DEVICE_UNIQUE_ID)
        // An empty or all-zero id is no id: every such phone would look like the same one.
        if (id.isEmpty() || id.all { it == 0.toByte() }) null
        else MessageDigest.getInstance("SHA-256").digest(id).joinToString("") { "%02x".format(it) }
      } finally {
        if (Build.VERSION.SDK_INT >= 28) drm.close()
        else {
          @Suppress("DEPRECATION")
          drm.release()
        }
      }
    } catch (e: Throwable) {
      null
    }

  private fun read(context: Context): List<String> {
    val out = linkedSetOf<String>()
    safe { if (prop("ro.kernel.qemu") == "1" || prop("ro.boot.qemu") == "1") out.add("qemu") }
    safe {
      val hw = listOf(Build.HARDWARE, prop("ro.hardware"), prop("ro.product.board"), Build.BOARD).map { it.lowercase() }
      if (hw.any { it in EMULATOR_HARDWARE }) out.add("hardware")
    }
    safe { if (buildLooksEmulated()) out.add("build") }
    safe { if (FILES.any { File(it).exists() }) out.add("files") }
    safe { if (PACKAGES.any { installed(context, it) }) out.add("packages") }
    // Google Play Games on PC (Windows) says so with this feature.
    safe { if (context.packageManager.hasSystemFeature("com.google.android.play.feature.HPE_EXPERIENCE")) out.add("pc_games") }
    safe { if (Build.SUPPORTED_ABIS.firstOrNull()?.startsWith("x86") == true) out.add("x86") }
    safe {
      val sm = context.getSystemService(Context.SENSOR_SERVICE) as? SensorManager
      if (sm != null && sm.getDefaultSensor(Sensor.TYPE_ACCELEROMETER) == null) out.add("no_sensors")
    }
    return out.toList()
  }

  private fun buildLooksEmulated(): Boolean {
    val fp = Build.FINGERPRINT.lowercase()
    val model = Build.MODEL.lowercase()
    val product = Build.PRODUCT.lowercase()
    val maker = Build.MANUFACTURER.lowercase()
    return fp.startsWith("generic") || fp.startsWith("unknown") || fp.contains("emulator") || fp.contains("sdk_gphone") ||
      model.contains("google_sdk") || model.contains("emulator") || model.contains("android sdk built for") || model.contains("sdk_gphone") ||
      model.contains("subsystem for android") ||
      maker.contains("genymotion") ||
      product in EMULATOR_PRODUCTS || product.startsWith("sdk_gphone") ||
      (Build.BRAND.lowercase().startsWith("generic") && Build.DEVICE.lowercase().startsWith("generic"))
  }

  private fun installed(context: Context, name: String): Boolean =
    try {
      @Suppress("DEPRECATION")
      context.packageManager.getPackageInfo(name, 0)
      true
    } catch (e: PackageManager.NameNotFoundException) {
      false
    }

  // The system properties, read once from `getprop` (no hidden API): "[ro.kernel.qemu]: [1]" lines.
  private val props: Map<String, String> by lazy {
    try {
      val p = ProcessBuilder("getprop").redirectErrorStream(true).start()
      val out = p.inputStream.bufferedReader().use { it.readText() }
      p.waitFor()
      Regex("""^\[([^\]]+)\]: \[([^\]]*)\]$""", RegexOption.MULTILINE).findAll(out).associate { it.groupValues[1] to it.groupValues[2] }
    } catch (e: Throwable) {
      emptyMap()
    }
  }

  private fun prop(name: String): String = props[name] ?: ""

  private inline fun safe(block: () -> Unit) {
    try {
      block()
    } catch (e: Throwable) {
      // A check that fails shows no sign.
    }
  }
}
