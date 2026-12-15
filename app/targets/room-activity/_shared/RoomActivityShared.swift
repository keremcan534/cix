// Shared by the app and the Live Activity extension (@bacons/apple-targets compiles _shared into both).
// The same attributes are declared in modules/similar-room-activity (the app's module that starts the activity):
// ActivityKit matches them by name, so the two must stay field for field the same.
import ActivityKit
import AppIntents
import Foundation

struct RoomActivityAttributes: ActivityAttributes {
  public struct ContentState: Codable, Hashable {
    /// The room's name.
    var title: String
    /// My mic: "on" (sending), "off" (on a mic, closed) or "none" (listening).
    var mic: String
  }

  var roomId: String
}

/// The activity's "Çık" (iOS 17): runs in the app, which leaves the room the same way as its own ×
/// (modules/similar-room-activity hears it). With no app to hear it, the activity just ends.
@available(iOS 17.0, *)
struct LeaveRoomIntent: LiveActivityIntent {
  static let title: LocalizedStringResource = "Odadan çık"

  init() {}

  func perform() async throws -> some IntentResult {
    await MainActor.run {
      NotificationCenter.default.post(name: Notification.Name("SimilarRoomActivityLeave"), object: nil)
    }
    for activity in Activity<RoomActivityAttributes>.activities {
      await activity.end(nil, dismissalPolicy: .immediate)
    }
    return .result()
  }
}
