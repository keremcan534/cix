import AVFoundation
import ExpoModulesCore

/// JS (Telefon sesi, lib/phone-sound), the same as Android's: available() on iOS 27.2 and newer (PhoneCapture says why);
/// start(texts) shows iOS's own screen-sharing sheet and answers "on", "refused" (the user said no), "mic" (no
/// microphone permission) or "error"; stop(); set(volume, voice); say(title, text); status(); onStop { why } when it ends by itself
/// ("user", "system", "error"). The texts are Android's notification's: iOS shows its own sign.
public class SimilarPhoneSoundModule: Module {
  // PhoneCapture, where there is one. Main thread only.
  private var capture: AnyObject?
  private let lock = NSLock()
  private var on = false

  public func definition() -> ModuleDefinition {
    Name("SimilarPhoneSound")

    Events("onStop")

    // New screens (the app's language changed) start with my voice on, whatever the ones before had.
    OnCreate {
      DispatchQueue.main.async { SPPhoneMix.shared.setVolume(1, voice: true) }
    }

    Function("available") { () -> Bool in
      Self.supported
    }

    AsyncFunction("start") { (_: [String: String], promise: Promise) in
      self.start { promise.resolve($0) }
    }.runOnQueue(.main)

    AsyncFunction("stop") { () -> Void in
      self.stop()
    }.runOnQueue(.main)

    Function("set") { (volume: Double, voice: Bool) -> Bool in
      DispatchQueue.main.async { SPPhoneMix.shared.setVolume(Float(volume), voice: voice) }
      return true
    }

    // Android's notification's words (paused, going on again): nothing to change here.
    Function("say") { (_: String, _: String) -> Bool in
      true
    }

    Function("status") { () -> [String: Any] in
      ["on": self.lock.withLock { self.on }, "level": Double(SPPhoneMix.shared.takePeak())]
    }

    // The app's screens are gone: nobody could stop it from the app any more.
    OnDestroy {
      DispatchQueue.main.async { self.stop() }
    }
  }

  private static var supported: Bool {
    #if canImport(ScreenCaptureKit) && !targetEnvironment(simulator)
    if #available(iOS 27.2, *) { return true }
    #endif
    return false
  }

  private func tell(_ now: Bool) {
    lock.withLock { on = now }
  }

  private func start(_ done: @escaping (String) -> Void) {
    #if canImport(ScreenCaptureKit) && !targetEnvironment(simulator)
    if #available(iOS 27.2, *) {
      guard AVAudioSession.sharedInstance().recordPermission == .granted else { return done("mic") }
      let c =
        capture as? PhoneCapture
        ?? PhoneCapture { [weak self] why in
          self?.tell(false)
          self?.sendEvent("onStop", ["why": why])
        }
      capture = c
      c.start { [weak self] result in
        self?.tell(c.running)
        done(result)
      }
      return
    }
    #endif
    done("error")
  }

  private func stop() {
    #if canImport(ScreenCaptureKit) && !targetEnvironment(simulator)
    if #available(iOS 27.2, *) { (capture as? PhoneCapture)?.stop() }
    #endif
    tell(false)
  }
}
