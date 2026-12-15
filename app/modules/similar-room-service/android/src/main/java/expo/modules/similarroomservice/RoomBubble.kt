package expo.modules.similarroomservice

import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.RectF
import android.graphics.Shader
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.WindowManager
import android.view.animation.DecelerateInterpolator
import android.widget.FrameLayout
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * The room as a round bubble over every app (owners, Dec 2026: the room stays on screen when the app goes to the
 * background, like the room bubble of other voice apps). Drawn in a system overlay window (TYPE_APPLICATION_OVERLAY,
 * "Diğer uygulamaların üzerinde göster"), only while RoomAudioService runs, the app is in the background, the user left
 * the setting on and the permission is granted. Dragged with a finger, it sticks to the nearest side when let go and
 * keeps that place (SharedPreferences). Tap: the app opens on the room. ×: the room is left.
 * Every call is on the main thread.
 */
class RoomBubble(private val ctx: Context, private val onOpen: () -> Unit, private val onLeave: () -> Unit) {
  private val wm = ctx.getSystemService(Context.WINDOW_SERVICE) as WindowManager
  private val prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
  private val main = Handler(Looper.getMainLooper())
  private val density = ctx.resources.displayMetrics.density
  private fun dp(v: Float) = (v * density).toInt()

  private var root: FrameLayout? = null
  private var face: Face? = null
  private var params: WindowManager.LayoutParams? = null
  private var snap: ValueAnimator? = null

  private var title = ""
  private var mic = MIC_NONE
  private var coverUrl: String? = null
  private var cover: Bitmap? = null

  val shown: Boolean get() = root != null

  /** The room's name, its cover and the user's mic ("on", "off", or "none" when not on a mic). */
  fun update(title: String, coverUrl: String?, mic: String) {
    this.title = title
    this.mic = mic
    face?.contentDescription = "Canlı oda: $title"
    face?.invalidate()
    val url = coverUrl?.takeIf { it.startsWith("https://") || it.startsWith("http://") }
    if (url != this.coverUrl) {
      this.coverUrl = url
      cover = null
      if (url != null) load(url)
    }
  }

  private fun load(url: String) {
    thread(name = "room-bubble-cover", isDaemon = true) {
      val bmp = try {
        val c = URL(url).openConnection() as HttpURLConnection
        c.connectTimeout = 8000
        c.readTimeout = 8000
        try {
          // Small: the bubble is 56 dp; a large cover is sampled down while it is decoded.
          val bytes = c.inputStream.use { it.readBytes() }
          if (bytes.size > 4 * 1024 * 1024) null
          else {
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
            var sample = 1
            val want = dp(56f) * 2
            while (bounds.outWidth / (sample * 2) >= want && bounds.outHeight / (sample * 2) >= want) sample *= 2
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
          }
        } finally {
          c.disconnect()
        }
      } catch (e: Exception) {
        null
      }
      main.post {
        if (url == coverUrl && bmp != null) {
          cover = bmp
          face?.invalidate()
        }
      }
    }
  }

  fun allowed(): Boolean = Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(ctx)

  @SuppressLint("ClickableViewAccessibility")
  fun show() {
    if (root != null || !allowed()) return
    val size = dp(BUBBLE_DP)
    val frame = FrameLayout(ctx)
    val f = Face(ctx).apply { contentDescription = "Canlı oda: $title" }
    frame.addView(f, FrameLayout.LayoutParams(size, size, Gravity.BOTTOM or Gravity.START).apply { topMargin = dp(8f); marginEnd = dp(8f) })
    val close = Close(ctx).apply {
      contentDescription = "Odadan çık"
      setOnClickListener {
        hide()
        onLeave()
      }
    }
    frame.addView(close, FrameLayout.LayoutParams(dp(22f), dp(22f), Gravity.TOP or Gravity.END))

    val type =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
      else @Suppress("DEPRECATION") WindowManager.LayoutParams.TYPE_PHONE
    val screen = ctx.resources.displayMetrics
    val total = size + dp(8f)
    val lp = WindowManager.LayoutParams(
      WindowManager.LayoutParams.WRAP_CONTENT,
      WindowManager.LayoutParams.WRAP_CONTENT,
      type,
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
      PixelFormat.TRANSLUCENT,
    ).apply {
      gravity = Gravity.TOP or Gravity.START
      // The last place it was let go (a share of the screen, so a turned phone keeps it on its side); right, upper
      // third the first time.
      val right = prefs.getBoolean(KEY_RIGHT, true)
      x = if (right) screen.widthPixels - total else 0
      y = (prefs.getFloat(KEY_Y, 0.3f) * screen.heightPixels).toInt().coerceIn(0, max(0, screen.heightPixels - total))
    }

    val slop = ViewConfiguration.get(ctx).scaledTouchSlop
    var downX = 0f
    var downY = 0f
    var startX = 0
    var startY = 0
    var moved = false
    f.setOnTouchListener { _, e ->
      when (e.actionMasked) {
        MotionEvent.ACTION_DOWN -> {
          snap?.cancel()
          downX = e.rawX
          downY = e.rawY
          startX = lp.x
          startY = lp.y
          moved = false
          true
        }
        MotionEvent.ACTION_MOVE -> {
          val dx = e.rawX - downX
          val dy = e.rawY - downY
          if (!moved && (abs(dx) > slop || abs(dy) > slop)) moved = true
          if (moved) {
            lp.x = (startX + dx).toInt()
            lp.y = (startY + dy).toInt()
            relayout(lp)
          }
          true
        }
        MotionEvent.ACTION_UP -> {
          if (moved) stick(lp) else {
            f.performClick()
            onOpen()
          }
          true
        }
        MotionEvent.ACTION_CANCEL -> {
          if (moved) stick(lp)
          true
        }
        else -> false
      }
    }

    try {
      wm.addView(frame, lp)
    } catch (e: Exception) {
      // The permission was taken back meanwhile, or the phone refuses overlays (Android Go): no bubble, the room plays on.
      return
    }
    root = frame
    face = f
    params = lp
  }

  private fun relayout(lp: WindowManager.LayoutParams) {
    val r = root ?: return
    try {
      wm.updateViewLayout(r, lp)
    } catch (e: Exception) {
      // Removed meanwhile.
    }
  }

  /** Let go: it glides to the nearest side and keeps that place for the next time. */
  private fun stick(lp: WindowManager.LayoutParams) {
    val screen = ctx.resources.displayMetrics
    val total = dp(BUBBLE_DP) + dp(8f)
    val right = lp.x + total / 2 > screen.widthPixels / 2
    val toX = if (right) screen.widthPixels - total else 0
    lp.y = lp.y.coerceIn(0, max(0, screen.heightPixels - total))
    prefs.edit().putBoolean(KEY_RIGHT, right).putFloat(KEY_Y, lp.y.toFloat() / max(1, screen.heightPixels)).apply()
    snap?.cancel()
    snap = ValueAnimator.ofInt(lp.x, toX).apply {
      duration = 220
      interpolator = DecelerateInterpolator()
      addUpdateListener {
        lp.x = it.animatedValue as Int
        relayout(lp)
      }
      start()
    }
  }

  fun hide() {
    snap?.cancel()
    snap = null
    val r = root ?: return
    root = null
    face = null
    params = null
    try {
      wm.removeView(r)
    } catch (e: Exception) {
      // Already gone.
    }
  }

  /** The round face: the room's cover (or the app's dark pink), a dark veil with three sound bars, a mic ring. */
  private inner class Face(c: Context) : View(c) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val box = RectF()

    init {
      importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_YES
      isClickable = true
      elevation = dp(6f).toFloat()
      // A round shadow under the round face.
      outlineProvider = object : android.view.ViewOutlineProvider() {
        override fun getOutline(view: View, outline: android.graphics.Outline) {
          outline.setOval(0, 0, view.width, view.height)
        }
      }
    }

    override fun onDraw(canvas: Canvas) {
      val w = width.toFloat()
      val h = height.toFloat()
      val r = min(w, h) / 2f
      val cx = w / 2f
      val cy = h / 2f
      val ring = dp(3f).toFloat()
      // Ring: green while my mic sends, the app's pink otherwise.
      paint.shader = null
      paint.style = Paint.Style.FILL
      paint.color = if (mic == MIC_ON) Color.parseColor("#22C55E") else Color.parseColor("#FF4FA3")
      canvas.drawCircle(cx, cy, r, paint)
      val inner = r - ring
      val bmp = cover
      if (bmp != null) {
        val shader = BitmapShader(bmp, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP)
        val scale = max(inner * 2 / bmp.width, inner * 2 / bmp.height)
        val m = android.graphics.Matrix()
        m.setScale(scale, scale)
        m.postTranslate(cx - bmp.width * scale / 2f, cy - bmp.height * scale / 2f)
        shader.setLocalMatrix(m)
        paint.shader = shader
        canvas.drawCircle(cx, cy, inner, paint)
        paint.shader = null
        paint.color = Color.argb(110, 0, 0, 0)
        canvas.drawCircle(cx, cy, inner, paint)
      } else {
        paint.shader = LinearGradient(cx, cy - inner, cx, cy + inner, Color.parseColor("#2A0F3D"), Color.parseColor("#010E29"), Shader.TileMode.CLAMP)
        canvas.drawCircle(cx, cy, inner, paint)
        paint.shader = null
      }
      // Sound bars (the room is live).
      paint.color = Color.WHITE
      val bar = inner * 0.16f
      val gap = inner * 0.12f
      val heights = floatArrayOf(0.45f, 0.85f, 0.6f)
      var x = cx - (bar * 3 + gap * 2) / 2f
      for (k in heights) {
        val bh = inner * k
        box.set(x, cy - bh / 2f, x + bar, cy + bh / 2f)
        canvas.drawRoundRect(box, bar / 2f, bar / 2f, paint)
        x += bar + gap
      }
      // A small mic mark at the bottom while the user is on a mic: green on, grey off.
      if (mic != MIC_NONE) {
        val mr = inner * 0.26f
        val my = cy + inner - mr * 0.9f
        paint.color = if (mic == MIC_ON) Color.parseColor("#22C55E") else Color.parseColor("#475569")
        canvas.drawCircle(cx, my, mr, paint)
        paint.color = Color.WHITE
        box.set(cx - mr * 0.28f, my - mr * 0.6f, cx + mr * 0.28f, my + mr * 0.25f)
        canvas.drawRoundRect(box, mr * 0.28f, mr * 0.28f, paint)
        if (mic == MIC_OFF) {
          paint.strokeWidth = mr * 0.18f
          paint.style = Paint.Style.STROKE
          canvas.drawLine(cx - mr * 0.6f, my - mr * 0.6f, cx + mr * 0.6f, my + mr * 0.6f, paint)
          paint.style = Paint.Style.FILL
        }
      }
    }
  }

  /** The small × on the bubble's corner. */
  private inner class Close(c: Context) : View(c) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)

    init {
      importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_YES
      isClickable = true
      elevation = dp(7f).toFloat()
    }

    override fun onDraw(canvas: Canvas) {
      val r = min(width, height) / 2f
      paint.style = Paint.Style.FILL
      paint.color = Color.parseColor("#1E293B")
      canvas.drawCircle(width / 2f, height / 2f, r, paint)
      paint.style = Paint.Style.STROKE
      paint.color = Color.WHITE
      paint.strokeWidth = r * 0.18f
      paint.strokeCap = Paint.Cap.ROUND
      val d = r * 0.38f
      canvas.drawLine(width / 2f - d, height / 2f - d, width / 2f + d, height / 2f + d, paint)
      canvas.drawLine(width / 2f + d, height / 2f - d, width / 2f - d, height / 2f + d, paint)
    }
  }

  companion object {
    const val MIC_ON = "on"
    const val MIC_OFF = "off"
    const val MIC_NONE = "none"
    private const val BUBBLE_DP = 56f
    private const val PREFS = "similar_room_bubble"
    private const val KEY_RIGHT = "right"
    private const val KEY_Y = "y"
  }
}
