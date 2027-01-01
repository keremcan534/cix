package expo.modules.similarbeauty;

import android.util.Log;

import com.oney.WebRTCModule.videoEffects.ProcessorProvider;
import com.oney.WebRTCModule.videoEffects.VideoFrameProcessor;

import livekit.org.webrtc.SurfaceTextureHelper;
import livekit.org.webrtc.VideoFrame;
import livekit.org.webrtc.YuvConverter;

/**
 * Güzellik ve filtre on my camera: a video effect of the WebRTC library, named NAME, that the app turns on for its
 * track (one of these per camera). BeautyEngine makes the picture; with nothing chosen, or when it can't, the frame
 * passes as it came (or only nearer: zoomed), held once more because the library's chain releases what it gets back
 * (VideoEffectProcessor; the mask after this one owns it, see MaskEffect).
 */
public final class BeautyEffect implements VideoFrameProcessor {
  static final String NAME = "similar-beauty";
  private static boolean registered = false;

  private static volatile float zoom = 1;

  private YuvConverter converter;

  private BeautyEffect() {}

  /** Makes the effect known to the WebRTC library (once). True when it is. */
  public static synchronized boolean register() {
    if (!registered && BeautyEngine.available()) {
      try {
        ProcessorProvider.addProcessor(NAME, BeautyEffect::new);
        registered = true;
      } catch (Throwable t) {
        Log.w("SimilarBeauty", "beauty effect not registered: " + t);
      }
    }
    return registered;
  }

  static void setZoom(float times) {
    zoom = Math.max(1, Math.min(3, times));
  }

  /**
   * The frame's middle, `zoom` times nearer, in the frame's own size (the encoder never starts anew): on the camera's
   * texture only its matrix changes, nothing is drawn. A new frame to release, or the same one when there is no zoom.
   */
  private static VideoFrame zoomed(VideoFrame frame) {
    final float z = zoom;
    if (z <= 1) return frame;
    final VideoFrame.Buffer b = frame.getBuffer();
    final int w = b.getWidth(), h = b.getHeight();
    // Even numbers: the colours of a plain buffer are kept for every second point.
    final int cw = Math.max(2, Math.round(w / z) & ~1), ch = Math.max(2, Math.round(h / z) & ~1);
    return new VideoFrame(b.cropAndScale(((w - cw) / 2) & ~1, ((h - ch) / 2) & ~1, cw, ch, w, h), frame.getRotation(), frame.getTimestampNs());
  }

  @Override
  public VideoFrame process(VideoFrame camera, SurfaceTextureHelper helper) {
    final VideoFrame frame = zoomed(camera);
    if (BeautyEngine.on()) {
      // For whoever asks for our picture's bytes (the mask, a software encoder); its GL parts live in the camera's context.
      if (converter == null) converter = new YuvConverter();
      VideoFrame out = BeautyEngine.process(frame, helper, this, converter);
      if (out != null) {
        if (frame != camera) frame.release();
        return out;
      }
    }
    if (frame == camera) frame.retain();
    return frame;
  }
}
