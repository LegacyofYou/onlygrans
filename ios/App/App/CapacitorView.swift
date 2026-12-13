import SwiftUI
import Capacitor

/// Hosts the Capacitor web view inside SwiftUI.
public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        OnlyGransBridgeViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}
