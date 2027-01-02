package expo.modules.similaralphavideo

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.SurfaceTexture
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.Surface
import android.view.TextureView
import android.view.View
import android.view.ViewGroup
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView

/**
 * A transparent video: a TextureView (not opaque) the GL renderer draws the combined picture into, and a
 * MediaPlayer decoding the stacked MP4 into the renderer's SurfaceTexture. Everything here runs on the main
 * thread, except the clean-up at the end (cleanUp); the renderer has its own GL thread. The player never asks for audio focus, so a voice room's audio is
 * not interrupted, and it is muted (volume 0) unless muted=false.
 *
 * Lifecycle: the TextureView's surface appears → renderer (EGL + OES texture + video Surface) → player. The
 * surface going away (detach) or release() (unmount) frees the player first, then the renderer.
 */
@SuppressLint("ViewConstructor")
class AlphaVideoView(context: Context, appContext: AppContext) :
  ExpoView(context, appContext), TextureView.SurfaceTextureListener {

  private val onReady by EventDispatcher<Map<String, Any>>()
  private val onEnd by EventDispatcher<Map<String, Any>>()
  private val onError by EventDispatcher<Map<String, Any>>()

  var source: String? = null
  var loop = false
  var paused = false
  var muted = true
  var restartKey = 0

  /** The picture fades out round an oval (a gift over a seat): the renderer does it. */
  var soft = false
    set(value) {
      field = value
      renderer?.setSoft(value)
    }

  /** A loop that follows music (the app's Dans Pisti): its speed (0: not set, plays as it is) and where it should be. */
  var speed = 0.0
  var syncPos = 0.0
  var syncAt = 0.0
  private var appliedSyncAt = 0.0
  private var appliedRate = 0f

  private val main = Handler(Looper.getMainLooper())
  private val textureView = TextureView(context)
  private var renderer: AlphaVideoRenderer? = null
  private var videoSurface: Surface? = null
  private var player: MediaPlayer? = null
  private var playerSource: String? = null
  private var prepared = false
  private var ended = false
  private var appliedRestartKey = 0
  private var released = false
  private var cleaning: Thread? = null

  init {
    textureView.isOpaque = false
    textureView.surfaceTextureListener = this
    addView(textureView, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
  }

  // React Native sets this view's frame; the TextureView simply fills it.
  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    val w = r - l
    val h = b - t
    textureView.measure(
      View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY),
      View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY)
    )
    textureView.layout(0, 0, w, h)
  }

  /** Called after each batch of props. */
  fun applyProps() {
    if (released) return
    if (source != playerSource) {
      releasePlayer()
      maybeCreatePlayer()
    }
    val mp = player ?: return
    // Volume and looping can't be set while preparing; onPrepared applies them.
    if (!prepared) return
    val volume = if (muted) 0f else 1f
    mp.setVolume(volume, volume)
    mp.isLooping = loop
    if (restartKey != appliedRestartKey) {
      appliedRestartKey = restartKey
      ended = false
      mp.seekTo(0)
    }
    if (paused) {
      if (mp.isPlaying) mp.pause()
    } else if (!mp.isPlaying && !ended) {
      // After the end (no loop) only a new restartKey plays it again.
      mp.start()
      appliedRate = 0f
    }
    follow(mp)
  }

  /**
   * Keeps the loop where the music is: it should be at `syncPos` seconds of itself at `syncAt` (epoch ms), running at
   * `speed`. Far off it jumps there; a little off it runs a bit faster or slower for a moment, which nobody sees.
   */
  private fun follow(mp: MediaPlayer) {
    if (speed <= 0.0 || paused || !prepared || mp !== player) return
    val length = mp.duration.toDouble()
    if (length <= 0) return
    if (syncAt <= 0.0 || syncAt == appliedSyncAt) {
      if (appliedRate == 0f) setRate(mp, speed)
      return
    }
    appliedSyncAt = syncAt
    main.removeCallbacks(steady)
    val target = wrap(syncPos * 1000 + (System.currentTimeMillis() - syncAt) * speed, length)
    var off = wrap(mp.currentPosition - target, length)
    if (off > length / 2) off -= length
    if (Math.abs(off) > JUMP_MS) {
      setRate(mp, speed)
      try {
        // The seek itself takes a moment; it lands where the music will be by then.
        val to = wrap(target + SEEK_MS * speed, length).toLong()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) mp.seekTo(to, MediaPlayer.SEEK_CLOSEST) else mp.seekTo(to.toInt())
      } catch (e: IllegalStateException) {
        // Not playing any more.
      }
    } else if (Math.abs(off) > STEADY_MS) {
      setRate(mp, speed * (1 - (off / CATCH_UP_MS).coerceIn(-MOST_NUDGE, MOST_NUDGE)))
      main.postDelayed(steady, CATCH_UP_MS.toLong())
    } else {
      setRate(mp, speed)
    }
  }

  private val steady = Runnable { player?.let { if (prepared && !paused) setRate(it, speed) } }

  private fun setRate(mp: MediaPlayer, rate: Double) {
    val r = rate.toFloat()
    // Setting a speed on a stopped player would start it.
    if (r == appliedRate || !mp.isPlaying) return
    appliedRate = r
    try {
      mp.playbackParams = mp.playbackParams.setSpeed(r)
    } catch (e: Exception) {
      // A phone whose player can't change its speed plays the loop as it is.
    }
  }

  private fun wrap(ms: Double, length: Double) = ((ms % length) + length) % length

  /** Unmount: frees the player, the GL thread, its textures and EGL. Safe to call more than once. */
  fun release() {
    released = true
    // The TextureView keeps its listener: its SurfaceTexture is freed after the clean-up, in onSurfaceTextureDestroyed.
    cleanUp(null)
  }

  /**
   * Frees the player, the renderer and (when given) the output's SurfaceTexture, in that order, off the main thread:
   * stopping a decoder and waiting for GL takes tens of milliseconds, and a gift ends while the room is moving.
   * After an earlier clean-up of the same view it waits for that one, so the output outlives everything drawing on it.
   */
  private fun cleanUp(output: SurfaceTexture?) {
    val mp = detachPlayer()
    val r = renderer
    renderer = null
    videoSurface = null
    val before = cleaning
    if (mp == null && r == null && output == null) return
    cleaning = Thread({
      try {
        before?.join()
        mp?.release()
        r?.release()
      } catch (e: Exception) {
        // Already gone.
      }
      output?.release()
    }, "AlphaVideoEnd").apply { start() }
  }

  // --- TextureView.SurfaceTextureListener -------------------------------------------------------------------

  override fun onSurfaceTextureAvailable(surface: SurfaceTexture, width: Int, height: Int) {
    if (released) return
    cleanUp(null)
    capBuffer(surface, width, height)
    val created = AlphaVideoRenderer(surface)
    renderer = created
    created.setSoft(soft)
    created.start(
      onVideoSurface = { s -> main.post { if (!released && renderer === created) onVideoSurface(s) } },
      onFailure = { message -> main.post { if (!released && renderer === created) fail(message) } }
    )
  }

  override fun onSurfaceTextureSizeChanged(surface: SurfaceTexture, width: Int, height: Int) {
    // The TextureView has just set it back to its own size.
    capBuffer(surface, width, height)
    renderer?.redraw()
  }

  /**
   * The video is 540 pixels wide: drawing it at a phone's 1080 or 1440 is four times the work for the same picture,
   * and the TextureView stretches the smaller one with the same smoothing.
   */
  private fun capBuffer(surface: SurfaceTexture, width: Int, height: Int) {
    val short = minOf(width, height)
    if (short <= MOST_PIXELS) return
    val k = MOST_PIXELS.toFloat() / short
    surface.setDefaultBufferSize(Math.round(width * k), Math.round(height * k))
  }

  override fun onSurfaceTextureDestroyed(surface: SurfaceTexture): Boolean {
    // The output is going away (view detached): the player stops writing first, then GL lets go of it, then we free
    // the SurfaceTexture ourselves (false: the TextureView doesn't).
    cleanUp(surface)
    return false
  }

  override fun onSurfaceTextureUpdated(surface: SurfaceTexture) = Unit

  // --- Player -----------------------------------------------------------------------------------------------

  private fun onVideoSurface(surface: Surface) {
    videoSurface = surface
    maybeCreatePlayer()
  }

  private fun maybeCreatePlayer() {
    val src = source
    val surface = videoSurface
    if (released || player != null || src.isNullOrEmpty() || surface == null) {
      if (player == null) playerSource = null
      return
    }
    val mp = MediaPlayer()
    player = mp
    playerSource = src
    prepared = false
    ended = false
    appliedRestartKey = restartKey
    try {
      mp.setSurface(surface)
      mp.setOnVideoSizeChangedListener { _, w, h -> renderer?.setVideoSize(w, h) }
      mp.setOnPreparedListener { p -> onPrepared(p) }
      mp.setOnCompletionListener { p ->
        if (p === player && !p.isLooping) {
          ended = true
          onEnd(mapOf("at" to System.currentTimeMillis().toDouble()))
        }
      }
      mp.setOnErrorListener { p, what, extra ->
        if (p === player) fail("MediaPlayer error $what/$extra")
        true
      }
      setDataSource(mp, src)
      mp.prepareAsync()
    } catch (e: Exception) {
      fail(e.message ?: e.javaClass.simpleName)
    }
  }

  private fun onPrepared(mp: MediaPlayer) {
    if (mp !== player || released) return
    prepared = true
    val volume = if (muted) 0f else 1f
    mp.setVolume(volume, volume)
    mp.isLooping = loop
    appliedRestartKey = restartKey
    val w = mp.videoWidth
    val h = mp.videoHeight
    renderer?.setVideoSize(w, h)
    onReady(
      mapOf(
        "duration" to mp.duration / 1000.0,
        "width" to w,
        // The visible picture is the top half of the encoded frame.
        "height" to h / 2,
        "encodedHeight" to h
      )
    )
    if (paused) mp.seekTo(0) else mp.start()
    appliedRate = 0f
    appliedSyncAt = 0.0
    follow(mp)
  }

  /**
   * file:// paths, content:// and android.resource:// URIs, http(s) (the dev server in development builds) and a
   * bare name: a video bundled into a release build (React Native puts it in res/raw under that name).
   */
  private fun setDataSource(mp: MediaPlayer, src: String) {
    val uri = Uri.parse(src)
    when (uri.scheme) {
      null, "" -> {
        val id = context.resources.getIdentifier(src, "raw", context.packageName)
        require(id != 0) { "Bundled video not found: $src" }
        val afd = context.resources.openRawResourceFd(id)
        try {
          mp.setDataSource(afd.fileDescriptor, afd.startOffset, afd.length)
        } finally {
          afd.close()
        }
      }
      "file" -> mp.setDataSource(uri.path)
      else -> mp.setDataSource(context, uri)
    }
  }

  private fun fail(message: String) {
    releasePlayer()
    // Keeps the same source from being retried on every prop batch; a new source tries again.
    playerSource = source
    onError(mapOf("message" to message))
  }

  /** Frees the player here and now: a new one is about to use the same video surface. */
  private fun releasePlayer() {
    detachPlayer()?.release()
  }

  /** Lets go of the player: silent from here on, and still to be released. */
  private fun detachPlayer(): MediaPlayer? {
    main.removeCallbacks(steady)
    val mp = player ?: return null
    player = null
    prepared = false
    playerSource = null
    try {
      mp.setOnPreparedListener(null)
      mp.setOnCompletionListener(null)
      mp.setOnErrorListener(null)
      mp.setOnVideoSizeChangedListener(null)
    } catch (e: Exception) {
      // Already in an error state; release() still frees it.
    }
    return mp
  }

  private companion object {
    /** The drawing's shorter side, at most. */
    const val MOST_PIXELS = 720

    /** Further off than this the loop jumps; nearer it drifts back over CATCH_UP_MS; under STEADY_MS it is there. */
    const val JUMP_MS = 350.0
    const val STEADY_MS = 45.0
    const val CATCH_UP_MS = 1500.0
    const val MOST_NUDGE = 0.2
    const val SEEK_MS = 60.0
  }
}
