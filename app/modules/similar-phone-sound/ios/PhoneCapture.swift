#if canImport(ScreenCaptureKit) && !targetEnvironment(simulator)
import AVFoundation
import CoreMedia
import ScreenCaptureKit

/// Takes what other apps play on the iPhone and hands it to SPPhoneMix. iOS asks the user with its own screen-sharing
/// sheet every time and shows that it runs; only the sound is used. This app's own sounds (the room's voices, gifts,
/// games) are left out, or the room would hear itself. iOS 27.0 has that setting too, but there it did nothing; a
/// developer measured it working again in 27.2 beta 2 (Apple's developer forums, thread 842854; not in Apple's notes), so
/// nothing here runs before 27.2. Main thread only, but for the sound itself.
@available(iOS 27.2, *)
final class PhoneCapture: NSObject {
  private let ended: (String) -> Void
  private var answer: ((String) -> Void)?
  private var stream: SCStream?
  private var flowing = false
  private var listening = false
  private let queue = DispatchQueue(label: "similar-phone-sound", qos: .userInteractive)
  /// The queue's own.
  private var converter: AVAudioConverter?

  private static let format = AVAudioFormat(standardFormatWithSampleRate: 48_000, channels: 2)!
  /// iOS answers well within this; else the start failed.
  private static let startSeconds = 8.0

  init(ended: @escaping (String) -> Void) {
    self.ended = ended
  }

  var running: Bool { flowing }

  /// Asks the user and starts: "on", "refused" (the user said no) or "error".
  func start(_ done: @escaping (String) -> Void) {
    if flowing { return done("on") }
    // A second tap while the first question is still open.
    if answer != nil { return done("refused") }
    let picker = SCContentSharingPicker.shared
    // Not allowed on this iPhone (Screen Time, a company's rules).
    guard picker.isAvailable else { return done("error") }
    answer = done
    var options = SCContentSharingPickerConfiguration()
    // The room has my mic already.
    options.showsMicrophoneControl = false
    options.showsCameraControl = false
    picker.defaultConfiguration = options
    if !listening {
      listening = true
      picker.add(self)
    }
    picker.isActive = true
    picker.present()
  }

  /// By the app: nothing is told back.
  func stop() {
    let s = stream
    release()
    s?.stopCapture { _ in }
    reply("error")
  }

  private func begin(_ filter: SCContentFilter) {
    guard answer != nil, stream == nil else { return }
    let config = SCStreamConfiguration()
    config.capturesAudio = true
    config.excludesCurrentProcessAudio = true
    config.sampleRate = 48_000
    config.channelCount = 2
    // The stream always carries a picture: a speck of one that nobody could read, thrown away as it comes.
    config.width = 16
    config.height = 16
    let s = SCStream(filter: filter, configuration: config, delegate: self)
    do {
      try s.addStreamOutput(self, type: .audio, sampleHandlerQueue: queue)
      try s.addStreamOutput(self, type: .screen, sampleHandlerQueue: queue)
    } catch {
      NSLog("SimilarPhoneSound: no output, \(error)")
      return fail("error")
    }
    stream = s
    SPPhoneMix.shared.begin()
    s.startCapture { [weak self] error in
      DispatchQueue.main.async { self?.started(s, error) }
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.startSeconds) { [weak self] in
      guard let self, self.stream === s, !self.flowing else { return }
      self.fail("error")
      s.stopCapture { _ in }
    }
  }

  private func started(_ s: SCStream, _ error: Error?) {
    // Stopped, or given up on, while it was starting.
    guard stream === s else {
      if error == nil { s.stopCapture { _ in } }
      return
    }
    if let error {
      NSLog("SimilarPhoneSound: not started, \(error)")
      return fail(Self.code(error) == .userDeclined ? "refused" : "error")
    }
    flowing = true
    SPPhoneMix.shared.attach()
    reply("on")
  }

  private func fail(_ why: String) {
    release()
    reply(why)
  }

  private func reply(_ result: String) {
    let done = answer
    answer = nil
    done?(result)
  }

  private func release() {
    flowing = false
    stream = nil
    SPPhoneMix.shared.letGo()
    guard listening else { return }
    listening = false
    SCContentSharingPicker.shared.remove(self)
    SCContentSharingPicker.shared.isActive = false
  }

  private static func code(_ error: Error) -> SCStreamError.Code? {
    let e = error as NSError
    return e.domain == SCStreamErrorDomain ? SCStreamError.Code(rawValue: e.code) : nil
  }

  /// The queue: one piece of the phone's sound, made 48 kHz with each side apart where iOS gives another kind.
  private func give(_ sample: CMSampleBuffer) {
    guard sample.isValid, CMSampleBufferDataIsReady(sample), CMSampleBufferGetNumSamples(sample) > 0,
      let kind = sample.formatDescription
    else { return }
    let from = AVAudioFormat(cmAudioFormatDescription: kind)
    try? sample.withAudioBufferList { (list, _) -> Void in
      guard let pcm = AVAudioPCMBuffer(pcmFormat: from, bufferListNoCopy: list.unsafePointer),
        let ready = from == Self.format ? pcm : converted(pcm), let sides = ready.floatChannelData
      else { return }
      SPPhoneMix.shared.writeLeft(sides[0], right: sides[1], count: Int(ready.frameLength))
    }
  }

  private func converted(_ pcm: AVAudioPCMBuffer) -> AVAudioPCMBuffer? {
    if converter?.inputFormat != pcm.format { converter = AVAudioConverter(from: pcm.format, to: Self.format) }
    let room = AVAudioFrameCount(Double(pcm.frameLength) * Self.format.sampleRate / pcm.format.sampleRate) + 32
    guard let converter, let out = AVAudioPCMBuffer(pcmFormat: Self.format, frameCapacity: room) else { return nil }
    var given = false
    var error: NSError?
    converter.convert(to: out, error: &error) { _, status in
      status.pointee = given ? .noDataNow : .haveData
      defer { given = true }
      return given ? nil : pcm
    }
    return error == nil && out.frameLength > 0 ? out : nil
  }
}

@available(iOS 27.2, *)
extension PhoneCapture: SCContentSharingPickerObserver {
  func contentSharingPicker(_ picker: SCContentSharingPicker, didUpdateWith filter: SCContentFilter, for stream: SCStream?) {
    DispatchQueue.main.async { self.begin(filter) }
  }

  func contentSharingPicker(_ picker: SCContentSharingPicker, didCancelFor stream: SCStream?) {
    DispatchQueue.main.async {
      // The sheet opened over a sound that already goes changes nothing.
      guard self.answer != nil, self.stream == nil else { return }
      self.fail("refused")
    }
  }

  func contentSharingPickerStartDidFailWithError(_ error: any Error) {
    NSLog("SimilarPhoneSound: no question, \(error)")
    DispatchQueue.main.async {
      guard self.answer != nil, self.stream == nil else { return }
      self.fail("error")
    }
  }
}

@available(iOS 27.2, *)
extension PhoneCapture: SCStreamOutput, SCStreamDelegate {
  func stream(_ stream: SCStream, didOutputSampleBuffer sampleBuffer: CMSampleBuffer, of type: SCStreamOutputType) {
    if type == .audio { give(sampleBuffer) }
  }

  /// Over by itself: the user stopped it from iOS's own sign, or iOS did.
  func stream(_ stream: SCStream, didStopWithError error: any Error) {
    let code = Self.code(error)
    NSLog("SimilarPhoneSound: stopped, \(error)")
    DispatchQueue.main.async {
      guard self.stream === stream else { return }
      guard self.flowing else { return self.fail("error") }
      self.release()
      self.ended(code == .userStopped ? "user" : code == .systemStoppedStream ? "system" : "error")
    }
  }
}
#endif
