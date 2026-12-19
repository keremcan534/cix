// The open room on the lock screen and in Dynamic Island: its name, my mic, a tap back into the room and "Çık".
import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

private let pink = Color(red: 1.0, green: 0.31, blue: 0.64)
private let green = Color(red: 0.13, green: 0.77, blue: 0.37)
private let navy = Color(red: 0.004, green: 0.055, blue: 0.16)

/// Opens the app on the room (app/+native-intent: lib/room-bubble activityRoomOfPath).
private func roomURL(_ roomId: String) -> URL? {
  URL(string: "similarclub://oda-balon/\(roomId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? "")")
}

/// The phone's language as the app picks it (lib/i18n-core langOf): the country's (always Turkish in Türkiye), else the phone's own, else English.
private func words(_ tr: String, _ en: String, _ az: String) -> String {
  let all = Locale.preferredLanguages.map { $0.lowercased().split(separator: "-").map(String.init) }
  let known = ["tr", "en", "az"]
  let countries = all.compactMap { $0.dropFirst().last } + [(Locale.current as NSLocale).countryCode?.lowercased() ?? ""]
  let zone = TimeZone.current.identifier
  let lang: String
  if ["Europe/Istanbul", "Asia/Istanbul", "Turkey"].contains(zone) || countries.contains("tr") {
    lang = "tr"
  } else if zone == "Asia/Baku" || countries.contains("az") {
    lang = "az"
  } else {
    lang = all.compactMap { $0.first }.first { known.contains($0) } ?? "en"
  }
  return lang == "tr" ? tr : lang == "az" ? az : en
}

private func statusText(_ mic: String) -> String {
  switch mic {
  case "on": return words("Mikrofonun açık", "Your mic is on", "Mikrofonun açıqdır")
  case "off": return words("Mikrofonun kapalı", "Your mic is off", "Mikrofonun bağlıdır")
  default: return words("Dinliyorsun", "Listening", "Dinləyirsən")
  }
}

private struct MicMark: View {
  let mic: String
  var body: some View {
    if mic == "none" {
      Image(systemName: "headphones").foregroundColor(.white.opacity(0.8))
    } else {
      Image(systemName: mic == "on" ? "mic.fill" : "mic.slash.fill").foregroundColor(mic == "on" ? green : .gray)
    }
  }
}

private struct LeaveButton: View {
  var body: some View {
    if #available(iOS 17.0, *) {
      Button(intent: LeaveRoomIntent()) {
        Label(words("Çık", "Leave", "Çıx"), systemImage: "xmark")
          .font(.caption.weight(.semibold))
      }
      .tint(Color(red: 0.94, green: 0.27, blue: 0.27))
    }
  }
}

private struct LockScreenView: View {
  let context: ActivityViewContext<RoomActivityAttributes>
  var body: some View {
    HStack(spacing: 12) {
      ZStack {
        Circle().fill(pink.opacity(0.25))
        Image(systemName: "waveform").font(.title3.weight(.semibold)).foregroundColor(pink)
      }
      .frame(width: 44, height: 44)
      VStack(alignment: .leading, spacing: 3) {
        Text(context.state.title).font(.headline).foregroundColor(.white).lineLimit(1)
        HStack(spacing: 4) {
          MicMark(mic: context.state.mic).font(.caption)
          Text(statusText(context.state.mic)).font(.caption).foregroundColor(.white.opacity(0.75)).lineLimit(1)
        }
      }
      Spacer(minLength: 8)
      LeaveButton()
    }
    .padding(14)
  }
}

struct RoomActivityWidget: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: RoomActivityAttributes.self) { context in
      LockScreenView(context: context)
        .activityBackgroundTint(navy)
        .activitySystemActionForegroundColor(.white)
        .widgetURL(roomURL(context.attributes.roomId))
    } dynamicIsland: { context in
      DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          Image(systemName: "waveform").font(.title2.weight(.semibold)).foregroundColor(pink).padding(.leading, 4)
        }
        DynamicIslandExpandedRegion(.trailing) {
          MicMark(mic: context.state.mic).font(.title3).padding(.trailing, 4)
        }
        DynamicIslandExpandedRegion(.center) {
          Text(context.state.title).font(.headline).lineLimit(1)
        }
        DynamicIslandExpandedRegion(.bottom) {
          HStack {
            Text(statusText(context.state.mic)).font(.caption).foregroundColor(.secondary)
            Spacer()
            LeaveButton()
          }
          .padding(.horizontal, 4)
        }
      } compactLeading: {
        Image(systemName: "waveform").foregroundColor(pink)
      } compactTrailing: {
        MicMark(mic: context.state.mic)
      } minimal: {
        Image(systemName: "waveform").foregroundColor(pink)
      }
      .widgetURL(roomURL(context.attributes.roomId))
      .keylineTint(pink)
    }
  }
}
