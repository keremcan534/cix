import AVFoundation

/// Writes down how the phone's sound changes while the app is away with my mic on (lib/sound-trace): iPhone never says that
/// another app records, and this is how we look for a sign of it. Only reads; never the sound itself, no device's name.
final class SoundTrace {
  /// A sign may last a moment only, as the other app opens the microphone.
  private static let every = DispatchTimeInterval.milliseconds(250)

  private let queue = DispatchQueue(label: "similar.sound-trace", qos: .utility)
  private let tell: (Double, String) -> Void
  // Only touched on `queue`.
  private var timer: DispatchSourceTimer?
  private var last: [String: String] = [:]
  private var observers: [NSObjectProtocol] = []

  init(_ tell: @escaping (Double, String) -> Void) {
    self.tell = tell
    let center = NotificationCenter.default
    let number = { (n: Notification, key: String) in (n.userInfo?[key] as? NSNumber)?.stringValue ?? "x" }
    observe(center, AVAudioSession.interruptionNotification) {
      "interrupt" + number($0, AVAudioSessionInterruptionTypeKey) + "r" + number($0, AVAudioSessionInterruptionReasonKey)
    }
    observe(center, AVAudioSession.routeChangeNotification) { "route" + number($0, AVAudioSessionRouteChangeReasonKey) }
    observe(center, AVAudioSession.silenceSecondaryAudioHintNotification) { "hintnote" + number($0, AVAudioSessionSilenceSecondaryAudioHintTypeKey) }
    observe(center, AVAudioSession.mediaServicesWereResetNotification) { _ in "reset" }
    observe(center, .AVAudioEngineConfigurationChange) { _ in "engine" }
    let t = DispatchSource.makeTimerSource(queue: queue)
    t.schedule(deadline: .now(), repeating: SoundTrace.every)
    t.setEventHandler { [weak self] in self?.look() }
    timer = t
    t.resume()
  }

  func stop() {
    observers.forEach { NotificationCenter.default.removeObserver($0) }
    observers = []
    timer?.cancel()
    timer = nil
  }

  private func observe(_ center: NotificationCenter, _ name: Notification.Name, _ word: @escaping (Notification) -> String) {
    observers.append(center.addObserver(forName: name, object: nil, queue: nil) { [weak self] n in
      let at = Date().timeIntervalSince1970 * 1000
      let what = word(n)
      self?.queue.async { self?.tell(at, what) }
    })
  }

  /// Everything the first time, then only what changed.
  private func look() {
    let s = AVAudioSession.sharedInstance()
    let route = s.currentRoute
    let now: [(String, String)] = [
      ("other", s.isOtherAudioPlaying ? "1" : "0"),
      ("hint", s.secondaryAudioShouldBeSilencedHint ? "1" : "0"),
      ("in", route.inputs.map { $0.portType.rawValue }.joined(separator: "-")),
      ("out", route.outputs.map { $0.portType.rawValue }.joined(separator: "-")),
      ("rate", String(format: "%.0f", s.sampleRate)),
      ("buf", String(format: "%.0f", s.ioBufferDuration * 1000)),
      ("ch", String(s.inputNumberOfChannels)),
      ("gain", String(format: "%.0f", s.inputGain * 100)),
      ("mix", s.categoryOptions.contains(.mixWithOthers) ? "1" : "0"),
      ("mode", s.mode.rawValue.replacingOccurrences(of: "AVAudioSessionMode", with: "")),
    ]
    let changed = now.filter { last[$0.0] != $0.1 }
    if changed.isEmpty { return }
    for (key, value) in changed { last[key] = value }
    tell(Date().timeIntervalSince1970 * 1000, changed.map { $0.0 + $0.1 }.joined(separator: " "))
  }
}
