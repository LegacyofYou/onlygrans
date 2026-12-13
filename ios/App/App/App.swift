import SwiftUI
import Capacitor

/// OnlyGrans — SwiftUI entry point.
///
/// The web app (dist/, wrapped by Capacitor) is the whole screen.
/// Deep links (onlygrans://ask from the widget) arrive here via
/// .onOpenURL and are handed to Capacitor's scene proxy, which forwards
/// them into the web view.
@main
struct CapacitorApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) var appDelegate

    var body: some Scene {
        WindowGroup {
            CapacitorView()
                .ignoresSafeArea()
                .onOpenURL { url in
                    SceneDelegateProxy.shared.handle(openURL: url)
                }
                .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
                    SceneDelegateProxy.shared.handle(userActivity: activity)
                }
        }
    }
}
