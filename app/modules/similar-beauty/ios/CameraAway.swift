import AVFoundation
import AVKit
import ExpoModulesCore
import UIKit
import livekit_react_native_webrtc

/// What the phone says about my room camera while the app is away (../index.ts CameraAway).
struct AwayState: Equatable {
  /// none: no window; open; closed: the person closed it; refused: the app went away and iOS opened none.
  var window = "none"
  /// The phone is locked (known only on phones with a passcode).
  var locked = false
  /// iOS holds the camera back: another app has it, the window is pushed aside, the phone is too hot…
  var taken = false
}

/// The room's camera behind the app (docs/KAMERA_ARKA_PLAN_IPHONE.md). iOS lets a camera go on there only with a Picture in
/// Picture window of a video call, which shows my own camera as the others see it, after beauty and zoom. Armed while the
/// room camera is on: the window opens by itself when the app goes away, and never without the camera.
@available(iOS 18.0, *)
@MainActor
final class CameraAway: NSObject, AVPictureInPictureControllerDelegate {
  /// By Apple's rule: linked against iOS 18 or later with "voip" in UIBackgroundModes. Asked of the phone itself.
  nonisolated static let supported = AVPictureInPictureController.isPictureInPictureSupported() && AVCaptureSession().isMultitaskingCameraAccessSupported

  private static let refusedAfterNs: UInt64 = 2_000_000_000

  private let tell: (AwayState) -> Void
  private let source = UIView()
  private let content = AVPictureInPictureVideoCallViewController()
  private let picture = PictureView()
  private var controller: AVPictureInPictureController?
  private var state = AwayState()
  private var refusal: Task<Void, Never>?
  private var away = false
  private var returning = false

  init?(tell: @escaping (AwayState) -> Void) {
    self.tell = tell
    super.init()
    let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap { $0.windows }
    guard let window = windows.first(where: { $0.isKeyWindow }) ?? windows.first else { return nil }

    // Behind everything the app draws: only the place the window grows out of and goes back to.
    source.frame = window.bounds
    source.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    source.isUserInteractionEnabled = false
    source.backgroundColor = .clear
    window.insertSubview(source, at: 0)

    content.preferredContentSize = CGSize(width: 720, height: 1280)
    content.view.backgroundColor = .black
    picture.frame = content.view.bounds
    picture.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    content.view.addSubview(picture)

    let pip = AVPictureInPictureController(
      contentSource: .init(activeVideoCallSourceView: source, contentViewController: content))
    pip.canStartPictureInPictureAutomaticallyFromInline = true
    pip.delegate = self
    controller = pip
    SBBeauty.shared.setArmed(true)

    let n = NotificationCenter.default
    n.addObserver(self, selector: #selector(wentAway), name: UIApplication.didEnterBackgroundNotification, object: nil)
    n.addObserver(self, selector: #selector(comesBack), name: UIApplication.willEnterForegroundNotification, object: nil)
    n.addObserver(self, selector: #selector(isBack), name: UIApplication.didBecomeActiveNotification, object: nil)
    n.addObserver(self, selector: #selector(wasLocked), name: UIApplication.protectedDataWillBecomeUnavailableNotification, object: nil)
    n.addObserver(self, selector: #selector(wasUnlocked), name: UIApplication.protectedDataDidBecomeAvailableNotification, object: nil)
    // These three come from the camera's own thread.
    n.addObserver(self, selector: #selector(interrupted), name: AVCaptureSession.wasInterruptedNotification, object: nil)
    n.addObserver(self, selector: #selector(given), name: AVCaptureSession.interruptionEndedNotification, object: nil)
    n.addObserver(self, selector: #selector(given), name: AVCaptureSession.didStartRunningNotification, object: nil)
  }

  /// The room camera went off: no window, now or later.
  func end() {
    NotificationCenter.default.removeObserver(self)
    refusal?.cancel()
    SBBeauty.shared.onPicture = nil
    SBBeauty.shared.setArmed(false)
    controller?.delegate = nil
    controller?.canStartPictureInPictureAutomaticallyFromInline = false
    controller?.stopPictureInPicture()
    // Without its source a controller can't open a window by mistake (Apple's own advice).
    controller?.contentSource = nil
    controller = nil
    source.removeFromSuperview()
  }

  private func set(_ change: (inout AwayState) -> Void) {
    var next = state
    change(&next)
    guard next != state else { return }
    state = next
    tell(next)
  }

  // MARK: The app goes and comes

  @objc private func wentAway() {
    away = true
    returning = false
    guard state.window != "open" else { return }
    refusal = Task { [weak self] in
      try? await Task.sleep(nanoseconds: Self.refusedAfterNs)
      guard let self, !Task.isCancelled, self.away, self.state.window == "none" else { return }
      self.set { $0.window = "refused" }
    }
  }

  @objc private func comesBack() {
    away = false
    returning = true
    refusal?.cancel()
  }

  @objc private func isBack() {
    away = false
    refusal?.cancel()
    // A pulled-down notification centre comes by here too: then no window is open and nothing changes.
    if controller?.isPictureInPictureActive == true { controller?.stopPictureInPicture() } else { set { $0.window = "none" } }
    set { $0.locked = false }
  }

  @objc private func wasLocked() { set { $0.locked = true } }
  @objc private func wasUnlocked() { set { $0.locked = false } }

  // MARK: iOS takes the camera and gives it back

  @objc nonisolated private func interrupted(_ note: Notification) {
    DispatchQueue.main.async { [weak self] in
      guard let self, self.controller != nil else { return }
      // A still picture would look as if I were there.
      self.picture.clear()
      self.set { $0.taken = true }
    }
  }

  @objc nonisolated private func given(_ note: Notification) {
    if let session = note.object as? AVCaptureSession, session.isInterrupted { return }
    DispatchQueue.main.async { [weak self] in
      guard let self, self.controller != nil else { return }
      self.set { $0.taken = false }
    }
  }

  // MARK: The window

  func pictureInPictureControllerWillStartPictureInPicture(_ controller: AVPictureInPictureController) {
    refusal?.cancel()
    SBBeauty.shared.setShown(true)
    let picture = self.picture
    SBBeauty.shared.onPicture = { @Sendable buffer, rotation, front in
      picture.show(buffer, rotation: Int(rotation), front: front)
    }
    set { $0.window = "open" }
  }

  func pictureInPictureController(_ controller: AVPictureInPictureController, failedToStartPictureInPictureWithError error: Error) {
    NSLog("CameraAway: no window: %@", error.localizedDescription)
    hidden()
    set { $0.window = away ? "refused" : "none" }
  }

  func pictureInPictureController(
    _ controller: AVPictureInPictureController,
    restoreUserInterfaceForPictureInPictureStopWithCompletionHandler completionHandler: @escaping (Bool) -> Void
  ) {
    returning = true
    completionHandler(true)
  }

  func pictureInPictureControllerDidStopPictureInPicture(_ controller: AVPictureInPictureController) {
    hidden()
    // Gone while the app stays away: its ✕ (or the phone itself, which iOS doesn't tell apart). Else I am on my way back.
    set { $0.window = away && !returning ? "closed" : "none" }
  }

  private func hidden() {
    SBBeauty.shared.onPicture = nil
    SBBeauty.shared.setShown(false)
    picture.clear()
  }
}

/// The camera's pictures in the window: upright by their turn, my face as in a mirror.
@available(iOS 18.0, *)
private final class PictureView: UIView {
  private let screen = AVSampleBufferDisplayLayer()
  private var turn = 0
  private var front = false
  // One picture on its way to the main thread at a time: a busy phone shows fewer, never late ones.
  private nonisolated let lock = NSLock()
  private nonisolated(unsafe) var waiting = false

  override init(frame: CGRect) {
    super.init(frame: frame)
    clipsToBounds = true
    screen.videoGravity = .resizeAspectFill
    layer.addSublayer(screen)
  }

  required init?(coder: NSCoder) { nil }

  override func layoutSubviews() {
    super.layoutSubviews()
    place()
  }

  private func place() {
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    let side = turn % 180 != 0
    screen.setAffineTransform(.identity)
    screen.bounds = CGRect(x: 0, y: 0, width: side ? bounds.height : bounds.width, height: side ? bounds.width : bounds.height)
    screen.position = CGPoint(x: bounds.midX, y: bounds.midY)
    let upright = CGAffineTransform(rotationAngle: CGFloat(turn) * .pi / 180)
    screen.setAffineTransform(front ? upright.concatenating(CGAffineTransform(scaleX: -1, y: 1)) : upright)
    CATransaction.commit()
  }

  /// From the camera's thread.
  nonisolated func show(_ buffer: CVPixelBuffer, rotation: Int, front: Bool) {
    lock.lock()
    let busy = waiting
    waiting = true
    lock.unlock()
    if busy { return }
    let sample = Self.sample(of: buffer)
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      self.lock.lock()
      self.waiting = false
      self.lock.unlock()
      guard let sample else { return }
      if rotation != self.turn || front != self.front {
        self.turn = rotation
        self.front = front
        self.place()
      }
      let out = self.screen.sampleBufferRenderer
      if out.status == .failed || out.requiresFlushToResumeDecoding { out.flush() }
      if out.isReadyForMoreMediaData { out.enqueue(sample) }
    }
  }

  func clear() {
    screen.sampleBufferRenderer.flush(removingDisplayedImage: true, completionHandler: nil)
  }

  private nonisolated static func sample(of buffer: CVPixelBuffer) -> CMSampleBuffer? {
    var format: CMVideoFormatDescription?
    CMVideoFormatDescriptionCreateForImageBuffer(allocator: nil, imageBuffer: buffer, formatDescriptionOut: &format)
    guard let format else { return nil }
    var timing = CMSampleTimingInfo(
      duration: .invalid, presentationTimeStamp: CMClockGetTime(CMClockGetHostTimeClock()), decodeTimeStamp: .invalid)
    var sample: CMSampleBuffer?
    CMSampleBufferCreateReadyWithImageBuffer(
      allocator: nil, imageBuffer: buffer, formatDescription: format, sampleTiming: &timing, sampleBufferOut: &sample)
    guard let sample else { return nil }
    let marks = CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: true) as? [NSMutableDictionary]
    marks?.first?[kCMSampleAttachmentKey_DisplayImmediately] = true
    return sample
  }
}

/// JS (../index.ts): supported(); allow(on) before a camera opens: whether it may go on behind the app (the room's only);
/// arm(on): the room camera is on; onChange { window, locked, taken }.
public class CameraAwayModule: Module {
  // Only touched on the main thread.
  private var held: AnyObject?
  private var wanted = false

  public func definition() -> ModuleDefinition {
    Name("SimilarCameraAway")

    Events("onChange")

    Function("supported") { () -> Bool in
      if #available(iOS 18.0, *) { return CameraAway.supported }
      return false
    }

    Function("allow") { (on: Bool) in
      WebRTCModuleOptions.sharedInstance().enableMultitaskingCameraAccess = on
    }

    Function("arm") { (on: Bool) in
      DispatchQueue.main.async { self.arm(on) }
    }

    OnDestroy {
      DispatchQueue.main.async { self.arm(false) }
    }
  }

  @MainActor
  private func arm(_ on: Bool) {
    guard #available(iOS 18.0, *), CameraAway.supported, on != wanted else { return }
    wanted = on
    (held as? CameraAway)?.end()
    held = on ? CameraAway { [weak self] s in
      self?.sendEvent("onChange", ["window": s.window, "locked": s.locked, "taken": s.taken])
    } : nil
  }
}
