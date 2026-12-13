import SwiftUI

/// Personal Voice consent screen — plain words, big type, no legal fog.
///
/// Gran is asked one question: may Rosie read her kept words back in her
/// own Personal Voice? The screen states the honest limits before she
/// answers:
/// - The voice lives on Gran's own devices and syncs via her iCloud.
///   Family cannot pull it onto their phones.
/// - Rosie only reads words Gran actually wrote and kept — nothing new.
/// - Audio cannot be recorded to a file; this is playback only.
/// - Saying no changes nothing else. Rosie reads in the normal voice,
///   and Gran can change her mind later in Settings.
///
/// The full 15-minute guided recording flow is STUB / SPEC-ONLY in this
/// pass (see ios/PERSONAL-VOICE-FLOW.md). This screen does not start a
/// recording; it only records consent and, if Gran wants a voice, points
/// her to Settings → Accessibility → Personal Voice, where Apple runs
/// the recording in its own guided flow.
struct PersonalVoiceConsentView: View {
    /// Called exactly once with Gran's tap: "allowed" or "declined".
    var onChoice: (String) -> Void

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("Hear it in Gran's own voice?")
                    .font(.title2)
                    .fontWeight(.bold)

                Text("Rosie can read Gran's kept words back in Gran's own voice — the voice she makes on this phone.")
                    .font(.body)

                VStack(alignment: .leading, spacing: 8) {
                    Text("Before you say yes, please know:")
                        .font(.headline)
                    Text("• The voice lives on Gran's own phone and tablet, and travels between them through her own iCloud. Family cannot copy it onto their phones.")
                    Text("• Rosie only reads words Gran actually wrote and kept. She never makes up new words in Gran's voice.")
                    Text("• The spoken words cannot be saved as a recording. This is for listening, in the moment.")
                    Text("• Making the voice takes about 15 minutes of reading out loud, with breaks. It happens in the iPhone's own Settings, not in this app.")
                    Text("• Saying no changes nothing else. Rosie will read in the normal voice instead.")
                }
                .font(.body)

                Button("Yes — let Rosie use my voice") {
                    onChoice("allowed")
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)

                Button("Not now") {
                    onChoice("declined")
                }
                .buttonStyle(.bordered)
                .controlSize(.large)

                Text("You can change your mind any time in Settings.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            .padding(24)
        }
        .background(Color(red: 0.97, green: 0.94, blue: 0.89))
    }
}
