package expo.modules.similarrecover

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import java.io.File
import java.util.Locale
import java.util.TimeZone

/**
 * What the user sees after an error that ended the app (Recover): the app's own ground while it opens again, or, when
 * it has just been opened again once, what happened and a button. Plain Android views: React Native isn't here.
 */
class RecoverActivity : Activity() {
  private val main = Handler(Looper.getMainLooper())

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    window.decorView.setBackgroundColor(GROUND)
    show()
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    show()
  }

  private fun show() {
    if (intent.getBooleanExtra(BY_ITSELF, false)) {
      setContentView(column(ProgressBar(this)))
      whenGone { open() }
    } else {
      setContentView(message())
      whenGone {}
    }
  }

  // The old process may still be writing its report, or be held by the system's "keeps stopping" window, which closes
  // when it ends. The app opened too early would come up in it and hang.
  private fun whenGone(then: () -> Unit) {
    main.removeCallbacksAndMessages(null)
    look(intent.getIntExtra(PID, 0), 0, then)
  }

  private fun look(pid: Int, waited: Long, then: () -> Unit) {
    if (gone(pid)) return then()
    if (waited >= WAIT_MS) Process.killProcess(pid)
    if (waited >= WAIT_MS + STEP_MS * 10) return then()
    main.postDelayed({ look(pid, waited + STEP_MS, then) }, STEP_MS)
  }

  private fun open() {
    packageManager.getLaunchIntentForPackage(packageName)?.let {
      startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK))
    }
    finish()
  }

  // Asked of the kernel (signal 0 does nothing but tell). Android's list of running apps leaves out a process that is
  // crashing but still there, held by the system's own "keeps stopping" window, and /proc hides a release build's.
  private fun gone(pid: Int): Boolean {
    if (pid <= 0) return true
    return try {
      Os.kill(pid, 0)
      false
    } catch (e: ErrnoException) {
      // Nobody has that number any more, or another app does.
      e.errno == OsConstants.ESRCH || e.errno == OsConstants.EPERM
    }
  }

  private fun message(): View {
    val button = Button(this).apply {
      text = pick("Yeniden aç", "Open again", "Yenidən aç")
      isAllCaps = false
      typeface = Typeface.DEFAULT_BOLD
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
      setTextColor(GROUND)
      stateListAnimator = null
      background = GradientDrawable().apply {
        cornerRadius = dp(24).toFloat()
        setColor(ACCENT)
      }
      setPadding(dp(32), 0, dp(32), 0)
      setOnClickListener {
        isEnabled = false
        whenGone { open() }
      }
    }
    return column(
      words(pick("Bir sorun oluştu", "Something went wrong", "Bir problem yarandı"), 20f, Color.WHITE).apply {
        typeface = Typeface.DEFAULT_BOLD
      },
      words(
        pick(
          "Uygulama bir hata yüzünden kapandı. Yeniden açıp devam edebilirsin.",
          "The app closed because of an error. You can open it again and carry on.",
          "Tətbiq xəta səbəbindən bağlandı. Yenidən açıb davam edə bilərsən.",
        ),
        15f,
        TEXT_DIM,
      ),
      button,
    )
  }

  private fun words(what: String, size: Float, color: Int) = TextView(this).apply {
    text = what
    gravity = Gravity.CENTER
    setTextSize(TypedValue.COMPLEX_UNIT_SP, size)
    setTextColor(color)
  }

  private fun column(vararg views: View) = LinearLayout(this).apply {
    orientation = LinearLayout.VERTICAL
    gravity = Gravity.CENTER
    setPadding(dp(32), dp(32), dp(32), dp(32))
    for ((i, view) in views.withIndex()) {
      addView(view, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply { topMargin = if (i == 0) 0 else dp(if (i == 1) 10 else 24) })
    }
  }

  private fun dp(n: Int) = (n * resources.displayMetrics.density).toInt()

  // The app's language, as modules/similar-room-service's RoomWords finds it.
  private val lang: String by lazy {
    val chosen = try {
      File(filesDir, "dil.txt").takeIf { it.exists() }?.readText()?.trim()?.takeIf { it in LANGS }
    } catch (e: Exception) {
      null
    }
    chosen ?: ofPhone()
  }

  private fun ofPhone(): String {
    val locales = resources.configuration.locales
    val all = (0 until locales.size()).map { locales[it] }
    val countries = all.map { it.country.uppercase(Locale.ROOT) }
    val zone = TimeZone.getDefault().id
    return when {
      zone in TURKEY || "TR" in countries -> "tr"
      zone == "Asia/Baku" || "AZ" in countries -> "az"
      else -> all.map { it.language }.firstOrNull { it in LANGS } ?: "en"
    }
  }

  private fun pick(tr: String, en: String, az: String) = when (lang) {
    "tr" -> tr
    "az" -> az
    else -> en
  }

  override fun onDestroy() {
    main.removeCallbacksAndMessages(null)
    super.onDestroy()
  }

  internal companion object {
    const val PID = "pid"
    const val BY_ITSELF = "byItself"
    private const val STEP_MS = 100L
    // Longer than a report takes to be written; a process still there after that is ended.
    private const val WAIT_MS = 2_000L
    private val GROUND = Color.parseColor("#010E29")
    private val ACCENT = Color.parseColor("#13D9DF")
    private val TEXT_DIM = Color.parseColor("#B8C4DA")
    private val LANGS = setOf("tr", "en", "az")
    private val TURKEY = setOf("Europe/Istanbul", "Asia/Istanbul", "Turkey")
  }
}
