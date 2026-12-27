package expo.modules.similarbeauty;

import android.content.Context;
import android.content.res.AssetManager;
import android.graphics.Bitmap;
import android.graphics.Matrix;
import android.opengl.EGL14;
import android.opengl.EGLConfig;
import android.opengl.EGLContext;
import android.opengl.EGLDisplay;
import android.opengl.EGLSurface;
import android.opengl.GLES30;
import android.os.Build;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Base64;
import android.util.Log;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

import livekit.org.webrtc.RendererCommon;
import livekit.org.webrtc.SurfaceTextureHelper;
import livekit.org.webrtc.TextureBufferImpl;
import livekit.org.webrtc.VideoFrame;
import livekit.org.webrtc.YuvConverter;

/**
 * Güzellik ve filtre on Android (docs/GUZELLIK.md): the shared engine (../cpp) with an OpenGL ES 3 context of its own,
 * in the camera's share group, so a frame goes camera texture → our texture → video encoder without leaving the GPU.
 * One for the whole app; it is made at the first frame that asks for an effect and taken down after ten idle seconds.
 * A phone or a frame it can't handle leaves the camera's own picture going out.
 */
final class BeautyEngine {
  private static final String TAG = "SimilarBeauty";
  private static final long IDLE_MS = 10_000;
  /** Pictures on their way at once: the encoder and the previews hold two or three. */
  private static final int MAX_SLOTS = 6;
  private static final int MAX_FAILURES = 30;
  /** The long side of what "Karşılaştır" shows. */
  private static final int ORIGINAL_SIDE = 960;

  static {
    boolean ok = false;
    try {
      System.loadLibrary("similarbeauty");
      ok = true;
    } catch (Throwable t) {
      Log.e(TAG, "the native library didn't load", t);
    }
    LOADED = ok;
  }

  private static final boolean LOADED;

  /** What the panel asks for; replaced whole, never changed. */
  private static final class Settings {
    final float[] values, look;
    final float strength;
    final boolean on;

    Settings(float[] values, float[] look, float strength) {
      this.values = values;
      this.look = look;
      this.strength = strength;
      boolean any = look.length > 0 && strength > 0;
      for (float v : values) any |= v != 0;
      on = any;
    }
  }

  /** One of our output textures, busy while anybody still holds the frame made of it. */
  private static final class Slot {
    int texture, width, height;
    final AtomicBoolean busy = new AtomicBoolean(false);
  }

  private static volatile Settings settings = new Settings(new float[0], new float[0], 0);
  private static volatile Context context;
  private static volatile boolean broken = false;

  // Everything below is LOCK's.
  private static final Object LOCK = new Object();
  private static AssetManager assets;
  private static long handle = 0;
  private static Settings sent;
  private static EGLDisplay display;
  private static EGLContext egl;
  private static EGLSurface surface;
  private static final List<Slot> slots = new ArrayList<>();
  private static Object owner;
  private static int failures = 0;
  private static long lastFrame = 0, lastHeat = 0;
  private static int heat = 0, width = 0, height = 0, rotation = 0;
  private static ScheduledThreadPoolExecutor sweeper;
  // The camera thread's own context, given back after each use of ours.
  private static EGLDisplay prevDisplay;
  private static EGLContext prevContext;
  private static EGLSurface prevDraw, prevRead;

  /** Our picture's first row is its top; WebRTC's matrices speak of pictures whose v goes up. */
  private static final Matrix TURN_OVER = new Matrix();

  static {
    TURN_OVER.setValues(new float[] {1, 0, 0, 0, -1, 1, 0, 0, 1});
  }

  private static final float[] PLAIN = {1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1};

  private BeautyEngine() {}

  static void init(Context c) {
    if (c != null) context = c.getApplicationContext();
  }

  static boolean available() {
    return LOADED && !broken;
  }

  static void configure(float[] values, float[] look, float strength) {
    settings = new Settings(values, look, strength);
  }

  static boolean on() {
    return settings.on && LOADED && !broken;
  }

  /**
   * The frame with its effects, a new one the caller releases; null when the camera's own should go on. On the camera's
   * thread. `camera`: whose frame it is, so another camera's faces aren't taken for this one's.
   */
  static VideoFrame process(VideoFrame frame, SurfaceTextureHelper helper, Object camera, YuvConverter converter) {
    Settings s = settings;
    if (!s.on || broken || context == null) return null;
    synchronized (LOCK) {
      VideoFrame.I420Buffer planes = null;
      boolean current = false;
      try {
        EGLContext shared = EGL14.eglGetCurrentContext();
        if (shared == null || shared.equals(EGL14.EGL_NO_CONTEXT)) return null;
        if (egl == null && !openEgl(shared)) return give(null, true);
        if (!enter()) return give(null, true);
        current = true;
        if (handle == 0) {
          assets = context.getAssets();
          handle = nativeOpen(assets);
          sent = null;
          if (handle == 0) {
            Log.w(TAG, "this phone's OpenGL can't draw the effects: the camera goes on as it is");
            broken = true;
            return null;
          }
          Log.i(TAG, "the beauty engine is on");
        }
        if (sent != s) {
          nativeSet(handle, s.values, s.look, s.strength);
          sent = s;
        }
        if (owner != camera) {
          if (owner != null) nativeReset(handle);
          owner = camera;
        }
        VideoFrame.Buffer buffer = frame.getBuffer();
        int w = buffer.getWidth(), h = buffer.getHeight();
        Slot slot = slot(w, h);
        if (slot == null) return null;

        int texture;
        boolean external = false;
        float[] matrix = PLAIN;
        if (buffer instanceof VideoFrame.TextureBuffer) {
          VideoFrame.TextureBuffer t = (VideoFrame.TextureBuffer) buffer;
          texture = t.getTextureId();
          external = t.getType() == VideoFrame.TextureBuffer.Type.OES;
          matrix = RendererCommon.convertMatrixFromAndroidGraphicsMatrix(t.getTransformMatrix());
        } else {
          planes = buffer.toI420();
          if (planes == null) return null;
          texture =
              nativePlanes(
                  handle,
                  planes.getDataY(), planes.getStrideY(),
                  planes.getDataU(), planes.getStrideU(),
                  planes.getDataV(), planes.getStrideV(),
                  w, h);
          if (texture == 0) return give(null, true);
        }
        int r = nativeFrame(handle, texture, external, matrix, w, h, frame.getRotation(), heat(), slot.texture);
        lastFrame = SystemClock.elapsedRealtime();
        sweep();
        if (r < 0) return give(null, true);
        if (r == 0) return null;
        width = w;
        height = h;
        rotation = frame.getRotation();
        slot.busy.set(true);
        TextureBufferImpl out =
            new TextureBufferImpl(
                w, h, VideoFrame.TextureBuffer.Type.RGB, slot.texture, TURN_OVER, helper.getHandler(), converter,
                () -> slot.busy.set(false));
        return give(new VideoFrame(out, frame.getRotation(), frame.getTimestampNs()), false);
      } catch (Throwable t) {
        if (failures == 0) Log.e(TAG, "a beauty frame failed", t);
        return give(null, true);
      } finally {
        if (planes != null) planes.release();
        if (current) leave();
      }
    }
  }

  /** Counts the failures in a row: after enough of them the effects are off until the app starts again. */
  private static VideoFrame give(VideoFrame frame, boolean failed) {
    if (!failed) {
      failures = 0;
    } else if (++failures > MAX_FAILURES) {
      broken = true;
      Log.e(TAG, "the beauty engine is off for this run");
    }
    return frame;
  }

  /** The camera's picture before the effects, upright, as a JPEG data address; null when no camera is running. */
  static String original() {
    int w, h;
    ByteBuffer px;
    synchronized (LOCK) {
      if (handle == 0 || width == 0 || SystemClock.elapsedRealtime() - lastFrame > 1000) return null;
      boolean turned = rotation % 180 != 0;
      w = turned ? height : width;
      h = turned ? width : height;
      float k = Math.min(1f, ORIGINAL_SIDE / (float) Math.max(w, h));
      w = Math.max(2, Math.round(w * k));
      h = Math.max(2, Math.round(h * k));
      px = ByteBuffer.allocateDirect(w * h * 4).order(ByteOrder.nativeOrder());
      if (!enter()) return null;
      try {
        if (!nativeOriginal(handle, w, h, rotation, px)) return null;
      } finally {
        leave();
      }
    }
    Bitmap b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
    b.copyPixelsFromBuffer(px);
    ByteArrayOutputStream out = new ByteArrayOutputStream(64 * 1024);
    b.compress(Bitmap.CompressFormat.JPEG, 82, out);
    b.recycle();
    return "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
  }

  static float[] stats() {
    synchronized (LOCK) {
      return handle == 0 ? null : nativeStats(handle);
    }
  }

  // --------------------------------------------------------------------------------------------- the GL context

  private static boolean openEgl(EGLContext shared) {
    display = EGL14.eglGetCurrentDisplay();
    int[] want = {
      EGL14.EGL_RED_SIZE, 8, EGL14.EGL_GREEN_SIZE, 8, EGL14.EGL_BLUE_SIZE, 8,
      EGL14.EGL_RENDERABLE_TYPE, 0x40 /* EGL_OPENGL_ES3_BIT */, EGL14.EGL_SURFACE_TYPE, EGL14.EGL_PBUFFER_BIT, EGL14.EGL_NONE
    };
    EGLConfig[] configs = new EGLConfig[1];
    int[] n = new int[1];
    if (!EGL14.eglChooseConfig(display, want, 0, configs, 0, 1, n, 0) || n[0] < 1) return false;
    EGLContext c = EGL14.eglCreateContext(display, configs[0], shared, new int[] {EGL14.EGL_CONTEXT_CLIENT_VERSION, 3, EGL14.EGL_NONE}, 0);
    if (c == null || c.equals(EGL14.EGL_NO_CONTEXT)) return false;
    EGLSurface p = EGL14.eglCreatePbufferSurface(display, configs[0], new int[] {EGL14.EGL_WIDTH, 1, EGL14.EGL_HEIGHT, 1, EGL14.EGL_NONE}, 0);
    if (p == null || p.equals(EGL14.EGL_NO_SURFACE)) {
      EGL14.eglDestroyContext(display, c);
      return false;
    }
    egl = c;
    surface = p;
    return true;
  }

  private static boolean enter() {
    prevDisplay = EGL14.eglGetCurrentDisplay();
    prevContext = EGL14.eglGetCurrentContext();
    prevDraw = EGL14.eglGetCurrentSurface(EGL14.EGL_DRAW);
    prevRead = EGL14.eglGetCurrentSurface(EGL14.EGL_READ);
    return EGL14.eglMakeCurrent(display, surface, surface, egl);
  }

  private static void leave() {
    if (prevContext == null || prevContext.equals(EGL14.EGL_NO_CONTEXT)) {
      EGL14.eglMakeCurrent(display, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_CONTEXT);
    } else {
      EGL14.eglMakeCurrent(prevDisplay, prevDraw, prevRead, prevContext);
    }
    prevContext = null;
  }

  /** A free picture of this size; null while the others still hold them all (that frame goes as the camera gave it). */
  private static Slot slot(int w, int h) {
    Slot free = null;
    for (Iterator<Slot> i = slots.iterator(); i.hasNext(); ) {
      Slot s = i.next();
      if (s.busy.get()) continue;
      if (s.width == w && s.height == h) {
        if (free == null) free = s;
      } else {
        GLES30.glDeleteTextures(1, new int[] {s.texture}, 0);
        i.remove();
      }
    }
    if (free != null) return free;
    if (slots.size() >= MAX_SLOTS) return null;
    int[] t = new int[1];
    GLES30.glGenTextures(1, t, 0);
    GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, t[0]);
    GLES30.glTexStorage2D(GLES30.GL_TEXTURE_2D, 1, GLES30.GL_RGBA8, w, h);
    GLES30.glTexParameteri(GLES30.GL_TEXTURE_2D, GLES30.GL_TEXTURE_MIN_FILTER, GLES30.GL_LINEAR);
    GLES30.glTexParameteri(GLES30.GL_TEXTURE_2D, GLES30.GL_TEXTURE_MAG_FILTER, GLES30.GL_LINEAR);
    GLES30.glTexParameteri(GLES30.GL_TEXTURE_2D, GLES30.GL_TEXTURE_WRAP_S, GLES30.GL_CLAMP_TO_EDGE);
    GLES30.glTexParameteri(GLES30.GL_TEXTURE_2D, GLES30.GL_TEXTURE_WRAP_T, GLES30.GL_CLAMP_TO_EDGE);
    GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, 0);
    Slot s = new Slot();
    s.texture = t[0];
    s.width = w;
    s.height = h;
    slots.add(s);
    return s;
  }

  /** How hot the phone says it is: 0 cool, 1 light, 2 warm, 3 hot. Asked every two seconds. */
  private static int heat() {
    long now = SystemClock.elapsedRealtime();
    if (Build.VERSION.SDK_INT >= 29 && now - lastHeat > 2000) {
      lastHeat = now;
      PowerManager p = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
      if (p != null) heat = Math.min(3, p.getCurrentThermalStatus());
    }
    return heat;
  }

  // ------------------------------------------------------------------------------------------------- the end

  /** Watches for the last frame: ten seconds after it the engine, its networks and its pictures go. */
  private static void sweep() {
    if (sweeper != null) return;
    final ScheduledThreadPoolExecutor s =
        new ScheduledThreadPoolExecutor(
            1,
            r -> {
              Thread t = new Thread(r, "SimilarBeautySweep");
              t.setDaemon(true);
              return t;
            });
    sweeper = s;
    s.scheduleWithFixedDelay(
        () -> {
          synchronized (LOCK) {
            if (SystemClock.elapsedRealtime() - lastFrame < IDLE_MS) return;
            for (Slot x : slots) if (x.busy.get()) return;
            close();
            sweeper = null;
            s.shutdown();
          }
        },
        IDLE_MS,
        3000,
        TimeUnit.MILLISECONDS);
  }

  private static void close() {
    if (egl == null) return;
    boolean in = enter();
    for (Slot x : slots) GLES30.glDeleteTextures(1, new int[] {x.texture}, 0);
    slots.clear();
    if (handle != 0) nativeClose(handle);
    handle = 0;
    assets = null;
    owner = null;
    width = height = 0;
    if (in) leave();
    EGL14.eglDestroySurface(display, surface);
    EGL14.eglDestroyContext(display, egl);
    egl = null;
    surface = null;
    Log.i(TAG, "the beauty engine is off");
  }

  private static native long nativeOpen(AssetManager assets);

  private static native void nativeClose(long handle);

  private static native void nativeSet(long handle, float[] values, float[] look, float strength);

  private static native void nativeReset(long handle);

  private static native int nativeFrame(
      long handle, int texture, boolean external, float[] matrix, int width, int height, int rotation, int heat, int target);

  private static native int nativePlanes(
      long handle, ByteBuffer y, int strideY, ByteBuffer u, int strideU, ByteBuffer v, int strideV, int width, int height);

  private static native boolean nativeOriginal(long handle, int width, int height, int rotation, ByteBuffer out);

  private static native float[] nativeStats(long handle);
}
