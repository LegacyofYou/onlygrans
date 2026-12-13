import SwiftUI
import WidgetKit

/// "Today's question" — Rosie's question for today, on the Home Screen.
///
/// Data comes from the shared App Group defaults, written by the app
/// (WidgetDataPlugin) whenever the web app has a fresh question. The
/// widget never talks to the network itself.
///
/// Shared contract (also in WidgetDataPlugin.swift and src/native-bridge.js):
/// - App Group: group.ca.onlygrans.app
/// - Shared key: onlygrans.todayQuestion
///
/// Placeholder text is the generic question "What is your earliest
/// memory?" — the first question in the app's own wisdom quest. It is
/// NEVER an Ellen quote: Ellen's page holds only her 3 verified facts,
/// and no invented words about her appear anywhere, including here.
///
/// Tap → opens the app at onlygrans://ask, with Rosie's question ready.
struct RosieQuestionEntry: TimelineEntry {
    let date: Date
    let question: String
}

struct RosieQuestionProvider: TimelineProvider {
    static let appGroup = "group.ca.onlygrans.app"
    static let todayQuestionKey = "onlygrans.todayQuestion"
    /// Generic fallback only — never an Ellen quote.
    static let fallbackQuestion = "What is your earliest memory?"

    func placeholder(in context: Context) -> RosieQuestionEntry {
        RosieQuestionEntry(date: Date(), question: Self.fallbackQuestion)
    }

    func getSnapshot(in context: Context, completion: @escaping (RosieQuestionEntry) -> Void) {
        completion(entry())
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<RosieQuestionEntry>) -> Void) {
        // Refresh hourly; the app also forces a reload when new data lands.
        let next = Calendar.current.date(byAdding: .hour, value: 1, to: Date()) ?? Date()
        completion(Timeline(entries: [entry()], policy: .after(next)))
    }

    private func entry() -> RosieQuestionEntry {
        let defaults = UserDefaults(suiteName: Self.appGroup)
        let question = defaults?.string(forKey: Self.todayQuestionKey)
            ?? Self.fallbackQuestion
        return RosieQuestionEntry(date: Date(), question: question)
    }
}

struct RosieQuestionView: View {
    var entry: RosieQuestionEntry
    @Environment(\.widgetFamily) var family

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                Text("Rosie asks")
                    .font(.caption)
                    .fontWeight(.semibold)
                    .foregroundStyle(.secondary)
            }
            Text(entry.question)
                .font(family == .systemSmall ? .subheadline : .headline)
                .fontWeight(.semibold)
                .lineLimit(3)
            if family != .systemSmall {
                Text("Tap to answer Gran's question")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .padding(12)
        .widgetURL(URL(string: "onlygrans://ask"))
    }
}

struct RosieQuestionWidget: Widget {
    let kind: String = "RosieQuestionWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: RosieQuestionProvider()) { entry in
            RosieQuestionView(entry: entry)
                .containerBackground(Color(red: 0.97, green: 0.94, blue: 0.89), for: .widget)
        }
        .configurationDisplayName("Today's question")
        .description("Rosie's question for today, right on your Home Screen. Tap to answer it.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

@main
struct OnlyGransWidgets: WidgetBundle {
    var body: some Widget {
        RosieQuestionWidget()
    }
}
