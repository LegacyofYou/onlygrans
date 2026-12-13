import AVFoundation
import Capacitor
import SwiftUI

/// Personal Voice — consent flow (built) + guided recording flow (STUB).
///
/// What is BUILT in this pass:
/// - `requestPersonalVoice` — asks the system for Personal Voice
///   authorization (AVSpeechSynthesizer.requestPersonalVoiceAuthorization)
///   and reports the status, so the web app can show an honest state.
/// - `presentConsent` — shows the native plain-words consent screen
///   (PersonalVoiceConsentView) as a sheet, with Gran's choice returned
///   to the web app.
/// - `speakWithPersonalVoice` — reads kept words back in Gran's own
///   Personal Voice, when one exists on this phone and she has said yes.
///   It only ever speaks words Gran actually wrote and kept — it never
///   invents new ones. Playback only: apps cannot record the synthesized
///   audio to a file.
///
/// What is STUBBED (see PERSONAL-VOICE-FLOW.md in ios/):
/// - The full 15-minute guided recording flow. That flow lives in iOS
///   Settings (Accessibility → Personal Voice), not inside this app, and
///   it needs on-device testing plus careful consent UX with Gran before
///   anyone is asked to sit through it. This pass only links Gran to the
///   right Settings page (`openPersonalVoiceSettings`) and says so plainly.
///
/// Honest limits, stated in the consent screen too:
/// - The voice lives on Gran's own devices and syncs via HER iCloud.
///   Family cannot pull it onto their phones after she is gone.
/// - Apple frames Personal Voice as an assistive-communication (AAC)
///   feature. A memoir use with clear, explicit consent is defensible,
///   but expect App Review to look at it closely.
/// - No Personal Voice on this phone yet = Rosie reads in the normal
///   voice, and the app says so instead of pretending otherwise.
@objc(PersonalVoicePlugin)
public class PersonalVoicePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PersonalVoicePlugin"
    public let jsName = "PersonalVoice"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "requestPersonalVoice", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getPersonalVoiceStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "presentConsent", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openPersonalVoiceSettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "speakWithPersonalVoice", returnType: CAPPluginReturnPromise),
    ]

    private var synthesizer: AVSpeechSynthesizer?

    /// Returns { status: "authorized" | "denied" | "unsupported" }.
    /// "unsupported" also covers "no Personal Voice created on this phone".
    @objc func requestPersonalVoice(_ call: CAPPluginCall) {
        AVSpeechSynthesizer.requestPersonalVoiceAuthorization { status in
            let value = Self.string(for: status)
            UserDefaults.standard.set(value, forKey: "onlygrans.personalVoiceStatus")
            call.resolve(["status": value])
        }
    }

    /// Reports the current authorization without asking again.
    /// Note: iOS has no read-only status query for Personal Voice, so
    /// this returns the last status this app recorded, or "unknown".
    /// The web app treats "unknown" as "not asked yet".
    @objc func getPersonalVoiceStatus(_ call: CAPPluginCall) {
        let stored = UserDefaults.standard.string(forKey: "onlygrans.personalVoiceStatus") ?? "unknown"
        let hasVoice = AVSpeechSynthesisVoice.speechVoices().contains { $0.isPersonalVoice }
        call.resolve(["status": stored, "hasPersonalVoice": hasVoice])
    }

    /// Shows the native plain-words consent screen. Resolves with
    /// { choice: "allowed" | "declined" } — Gran's tap, not a default.
    @objc func presentConsent(_ call: CAPPluginCall) {
        guard let viewController = bridge?.viewController else {
            call.reject("No view controller to present from")
            return
        }
        let view = PersonalVoiceConsentView { choice in
            viewController.dismiss(animated: true) {
                call.resolve(["choice": choice])
            }
        }
        let hosting = UIHostingController(rootView: view)
        viewController.present(hosting, animated: true)
    }

    /// Opens iOS Settings at Accessibility → Personal Voice, where Gran
    /// creates her voice. The 15-minute guided recording happens there,
    /// in Apple's own flow — see PERSONAL-VOICE-FLOW.md (STUB note).
    @objc func openPersonalVoiceSettings(_ call: CAPPluginCall) {
        guard let url = URL(string: UIApplication.openSettingsURLString),
              UIApplication.shared.canOpenURL(url) else {
            call.reject("Could not open Settings")
            return
        }
        UIApplication.shared.open(url)
        call.resolve()
    }

    /// Reads kept words back in Gran's Personal Voice.
    /// Input: { text: String }. Resolves { spoken: true } when the
    /// utterance is queued, { spoken: false, reason } when there is no
    /// Personal Voice on this phone or permission was not given.
    /// UNVERIFIED-AGAINST-SDK: authored without Xcode; the
    /// `isPersonalVoice` trait and requestPersonalVoiceAuthorization are
    /// documented iOS 17+ APIs, but this has not been compiled or run.
    @objc func speakWithPersonalVoice(_ call: CAPPluginCall) {
        guard let text = call.getString("text"), !text.isEmpty else {
            call.reject("speakWithPersonalVoice needs text")
            return
        }
        AVSpeechSynthesizer.requestPersonalVoiceAuthorization { status in
            guard status == .authorized else {
                call.resolve(["spoken": false, "reason": "not-authorized"])
                return
            }
            guard let voice = AVSpeechSynthesisVoice.speechVoices().first(where: { $0.isPersonalVoice }) else {
                call.resolve(["spoken": false, "reason": "no-personal-voice"])
                return
            }
            let utterance = AVSpeechUtterance(string: text)
            utterance.voice = voice
            utterance.rate = AVSpeechUtteranceDefaultSpeechRate
            let synth = AVSpeechSynthesizer()
            self.synthesizer = synth
            synth.speak(utterance)
            call.resolve(["spoken": true])
        }
    }

    private static func string(for status: AVSpeechSynthesizer.PersonalVoiceAuthorizationStatus) -> String {
        switch status {
        case .authorized: return "authorized"
        case .denied: return "denied"
        case .unsupported: return "unsupported"
        @unknown default: return "unsupported"
        }
    }
}
