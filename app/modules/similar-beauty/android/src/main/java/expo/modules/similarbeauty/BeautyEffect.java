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
 * passes as it came, held once more because the library's chain releases what it gets back (VideoEffectProcessor; the
 * mask after this one owns it, see MaskEffect).
 */
public final class BeautyEffect implements VideoFrameProcessor {
  static final String NAME = "similar-beauty";
  private static boolean registered = false;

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

  @Override
  public VideoFrame process(VideoFrame frame, SurfaceTextureHelper helper) {
    if (BeautyEngine.on()) {
      // For whoever asks for our picture's bytes (the mask, a software encoder); its GL parts live in the camera's context.
      if (converter == null) converter = new YuvConverter();
      VideoFrame out = BeautyEngine.process(frame, helper, this, converter);
      if (out != null) return out;
    }
    frame.retain();
    return frame;
  }
}
