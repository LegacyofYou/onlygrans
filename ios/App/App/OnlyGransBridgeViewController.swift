import Capacitor

/// The app's web view, with OnlyGrans' native plugins registered.
///
/// The web app reaches them through the JS bridge in src/native-bridge.js;
/// on the plain web (no native shell) those calls no-op, so the web app
/// never branches on "am I in the app?" outside that one file.
class OnlyGransBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(SpeechAnalyzerPlugin())
        bridge?.registerPluginInstance(PersonalVoicePlugin())
        bridge?.registerPluginInstance(WidgetDataPlugin())
    }
}
