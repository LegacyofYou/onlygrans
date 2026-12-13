import Capacitor
import WidgetKit

/// Feeds the "Today's question" widget (RosieQuestionWidget).
///
/// The web app calls setWidgetData with Rosie's question for today; this
/// plugin writes it into the shared App Group defaults and asks WidgetKit
/// to redraw. The widget never talks to the network itself.
///
/// Shared contract (also in src/native-bridge.js and the widget source):
/// - App Group: group.ca.onlygrans.app
/// - Shared key: onlygrans.todayQuestion
/// - Updated-at key: onlygrans.todayQuestionUpdatedAt (unix seconds)
///
/// Why a plugin instead of @capacitor/preferences: Preferences writes to
/// the app's own UserDefaults, which the widget extension cannot read.
/// Only the App Group suite is shared between the app and the widget, so
/// the write has to happen here, in native code.
@objc(WidgetDataPlugin)
public class WidgetDataPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "WidgetDataPlugin"
    public let jsName = "WidgetData"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setWidgetData", returnType: CAPPluginReturnPromise)
    ]

    static let appGroup = "group.ca.onlygrans.app"
    static let todayQuestionKey = "onlygrans.todayQuestion"

    /// Input: { question: String }.
    @objc func setWidgetData(_ call: CAPPluginCall) {
        guard let defaults = UserDefaults(suiteName: Self.appGroup) else {
            call.reject("App Group unavailable")
            return
        }
        if let question = call.getString("question"), !question.isEmpty {
            defaults.set(question, forKey: Self.todayQuestionKey)
        }
        defaults.set(Date().timeIntervalSince1970, forKey: "onlygrans.todayQuestionUpdatedAt")
        WidgetCenter.shared.reloadAllTimelines()
        call.resolve()
    }
}
