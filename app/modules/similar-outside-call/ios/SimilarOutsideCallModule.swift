import CallKit
import ExpoModulesCore

/// Reads iPhone's list of calls (the phone's own, FaceTime, and every app that rings through CallKit: WhatsApp,
/// Telegram…). It needs no permission and gives no number or name, only that a call is there.
private final class CallList: NSObject, CXCallObserverDelegate {
  private let observer = CXCallObserver()
  private let tell: (Bool) -> Void

  init(_ tell: @escaping (Bool) -> Void) {
    self.tell = tell
    super.init()
    observer.setDelegate(self, queue: .main)
  }

  /// Answered and not over: one on hold under another counts, one that only rings doesn't.
  var talking: Bool { observer.calls.contains { $0.hasConnected && !$0.hasEnded } }

  func callObserver(_ callObserver: CXCallObserver, callChanged call: CXCall) {
    tell(talking)
  }
}

/// JS: watch(on) while a room is open; onCall { on } on every change and on look() (lib/outside-call).
/// trace(on) while the app is away with my mic on; onSound { at, what } on every change of the phone's sound (lib/sound-trace).
public class SimilarOutsideCallModule: Module {
  // Only touched on the main thread.
  private var list: CallList?
  private var sound: SoundTrace?

  public func definition() -> ModuleDefinition {
    Name("SimilarOutsideCall")

    Events("onCall", "onSound")

    Function("watch") { (on: Bool) in
      DispatchQueue.main.async {
        if !on {
          self.list = nil
          return
        }
        if self.list == nil {
          self.list = CallList { [weak self] talking in self?.sendEvent("onCall", ["on": talking]) }
        }
        self.look()
      }
    }

    Function("look") {
      DispatchQueue.main.async { self.look() }
    }

    Function("trace") { (on: Bool) in
      DispatchQueue.main.async {
        self.sound?.stop()
        self.sound = on ? SoundTrace { [weak self] at, what in self?.sendEvent("onSound", ["at": at, "what": what]) } : nil
      }
    }

    OnDestroy {
      DispatchQueue.main.async {
        self.list = nil
        self.sound?.stop()
        self.sound = nil
      }
    }
  }

  private func look() {
    guard let list else { return }
    sendEvent("onCall", ["on": list.talking])
  }
}
