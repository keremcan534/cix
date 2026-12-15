import ActivityKit
import ExpoModulesCore
import UIKit

// The same attributes as targets/room-activity/_shared (ActivityKit matches them by name): field for field the same.
// Internal on purpose, so the app's own copy is the only one it sees.
struct RoomActivityAttributes: ActivityAttributes {
  public struct ContentState: Codable, Hashable {
    var title: String
    var mic: String
  }

  var roomId: String
}

/// JS: update(on, title, mic, roomId) starts, changes or ends the room's Live Activity (lib/room-bubble);
/// enabled() whether the user allows Live Activities; openSettings(); the activity's "Çık" comes back as onActivity.
public class SimilarRoomActivityModule: Module {
  private var leaveObserver: NSObjectProtocol?

  public func definition() -> ModuleDefinition {
    Name("SimilarRoomActivity")

    Events("onActivity")

    OnCreate {
      self.leaveObserver = NotificationCenter.default.addObserver(
        forName: Notification.Name("SimilarRoomActivityLeave"), object: nil, queue: .main
      ) { [weak self] _ in
        self?.sendEvent("onActivity", ["action": "leave"])
      }
      // One left by an earlier run (the app was ended while in a room): its room is gone, so is it. A room still open
      // starts it again (lib/room-bubble).
      Self.endAll()
    }

    OnDestroy {
      if let observer = self.leaveObserver {
        NotificationCenter.default.removeObserver(observer)
      }
      self.leaveObserver = nil
    }

    Function("update") { (on: Bool, title: String, mic: String, roomId: String) -> Bool in
      Self.update(on: on, title: title, mic: mic, roomId: roomId)
    }

    Function("enabled") { () -> Bool in
      ActivityAuthorizationInfo().areActivitiesEnabled
    }

    Function("openSettings") { () -> Bool in
      DispatchQueue.main.async {
        if let url = URL(string: UIApplication.openSettingsURLString) {
          UIApplication.shared.open(url)
        }
      }
      return true
    }
  }

  private static func update(on: Bool, title: String, mic: String, roomId: String) -> Bool {
    guard on, !roomId.isEmpty else {
      endAll()
      return true
    }
    let content = ActivityContent(state: RoomActivityAttributes.ContentState(title: title, mic: mic), staleDate: nil)
    let mine = Activity<RoomActivityAttributes>.activities.first { $0.attributes.roomId == roomId && $0.activityState == .active }
    if let activity = mine {
      // Another room's (switched rooms) goes; this one is brought up to date.
      for other in Activity<RoomActivityAttributes>.activities where other.id != activity.id {
        Task { await other.end(nil, dismissalPolicy: .immediate) }
      }
      Task { await activity.update(content) }
      return true
    }
    endAll()
    guard ActivityAuthorizationInfo().areActivitiesEnabled else { return false }
    do {
      // Only while the app is on screen (iOS refuses a start from the background): the room is opened from the screen.
      _ = try Activity.request(attributes: RoomActivityAttributes(roomId: roomId), content: content, pushType: nil)
      return true
    } catch {
      return false
    }
  }

  private static func endAll() {
    for activity in Activity<RoomActivityAttributes>.activities {
      Task { await activity.end(nil, dismissalPolicy: .immediate) }
    }
  }
}
