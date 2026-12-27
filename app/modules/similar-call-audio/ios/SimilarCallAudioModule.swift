import AVFoundation
import ExpoModulesCore
import UIKit

/// JS: route() where the call sounds now; darkAtEar(on) the screen dark with the phone at the ear (lib/call-output).
/// The output itself is set through LiveKit's audio session (lib/webrtc-globals): this only reads it.
public class SimilarCallAudioModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SimilarCallAudio")

    Function("route") { () -> String in
      guard let port = AVAudioSession.sharedInstance().currentRoute.outputs.first?.portType else { return "" }
      switch port {
      case .builtInReceiver: return "earpiece"
      case .builtInSpeaker: return "speaker"
      case .bluetoothA2DP, .bluetoothHFP, .bluetoothLE: return "bluetooth"
      default: return "headset"
      }
    }

    Function("darkAtEar") { (on: Bool) in
      DispatchQueue.main.async {
        if UIDevice.current.isProximityMonitoringEnabled != on { UIDevice.current.isProximityMonitoringEnabled = on }
      }
    }

    OnDestroy {
      DispatchQueue.main.async { UIDevice.current.isProximityMonitoringEnabled = false }
    }
  }
}
