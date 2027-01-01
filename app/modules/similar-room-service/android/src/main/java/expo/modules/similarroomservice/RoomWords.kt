package expo.modules.similarroomservice

import android.content.Context
import java.io.File
import java.util.Locale
import java.util.TimeZone

/**
 * The few words Android shows for the room without the app's screens, in the app's language: the one chosen in
 * Ayarlar › Dil (the file of lib/i18n-device), else the country's, else the phone's, else English (lib/i18n-core langOf).
 */
internal class RoomWords(context: Context) {
  private val lang: String = chosen(context) ?: ofPhone(context)

  private fun pick(tr: String, en: String, az: String) = when (lang) {
    "tr" -> tr
    "az" -> az
    else -> en
  }

  val inRoom get() = pick("Odadasın", "You're in a room", "Otaqdasan")
  val channel get() = pick("Açık oda", "Open room", "Açıq otaq")
  val channelAbout get() = pick(
    "Uygulama arka plandayken odanın sesi ve mikrofonun açık kalır",
    "Keeps the room's sound and your mic on while the app is in the background",
    "Tətbiq arxa planda olanda otağın səsi və mikrofonun açıq qalır",
  )
  val leave get() = pick("Odadan çık", "Leave room", "Otaqdan çıx")
  val cameraOn get() = pick("Kameran açık, oda seni görüyor", "Your camera is on, the room can see you", "Kameran açıqdır, otaq səni görür")
  val cameraOff get() = pick("Kamerayı kapat", "Turn camera off", "Kameranı bağla")
  val cameraChannel get() = pick("Açık kamera", "Camera on", "Açıq kamera")
  val cameraChannelAbout get() = pick(
    "Uygulama arka plandayken kameranın açık olduğunu söyler, oradan kapatabilirsin",
    "Tells you your camera is on while the app is in the background, and lets you turn it off",
    "Tətbiq arxa planda olanda kameranın açıq olduğunu bildirir, oradan bağlaya bilərsən",
  )
  fun liveRoom(title: String) = pick("Canlı oda: $title", "Live room: $title", "Canlı otaq: $title")

  private companion object {
    val LANGS = setOf("tr", "en", "az")
    val TURKEY = setOf("Europe/Istanbul", "Asia/Istanbul", "Turkey")

    fun chosen(context: Context): String? = try {
      File(context.filesDir, "dil.txt").takeIf { it.exists() }?.readText()?.trim()?.takeIf { it in LANGS }
    } catch (e: Exception) {
      null
    }

    fun ofPhone(context: Context): String {
      val locales = context.resources.configuration.locales
      val all: List<Locale> = (0 until locales.size()).map { locales[it] }
      val countries = all.map { it.country.uppercase(Locale.ROOT) }
      val zone = TimeZone.getDefault().id
      return when {
        zone in TURKEY || "TR" in countries -> "tr"
        zone == "Asia/Baku" || "AZ" in countries -> "az"
        else -> all.map { it.language }.firstOrNull { it in LANGS } ?: "en"
      }
    }
  }
}
