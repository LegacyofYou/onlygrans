import AVFoundation
import Capacitor
import Speech

/// SpeechAnalyzer — long, on-device, offline transcription of Gran's stories.
///
/// UNVERIFIED-AGAINST-SDK: this file was authored on Linux with no Xcode
/// installed, so it has NOT been compiled against the iOS 26 SDK. The
/// file-based path (analyzeSequence) mirrors Legacy's SpeechAnalyzerPlugin,
/// which follows Apple's documented iOS 26 shape. The LIVE path below —
/// AVAudioEngine tap feeding `SpeechAnalyzer.addAudio(_:)` — is written
/// against the documented iOS 26 API and is the call most likely to need
/// a one-line fix on the first macOS compile. Do not claim this compiled
/// until Xcode 26 says so.
///
/// What it does, in plain words:
/// - Live: Gran talks, words appear under the recording as she speaks
///   (partial results), with no 60-second limit. The audio never leaves
///   the phone. Nothing is filed until Gran taps yes in the web app —
///   dictation always lands for review.
/// - File: a recorded clip can be transcribed after the fact.
/// - Web fallback: when the native plugin is absent (browser / PWA),
///   src/native-bridge.js uses browser SpeechRecognition instead.
///   That fallback is foreground-only and browser-grade; the native
///   path is the real one.
@objc(SpeechAnalyzerPlugin)
public class SpeechAnalyzerPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SpeechAnalyzerPlugin"
    public let jsName = "SpeechAnalyzer"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "startTranscription", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopTranscription", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "transcribeAudio", returnType: CAPPluginReturnPromise),
    ]

    private var audioEngine: AVAudioEngine?
    private var analyzer: SpeechAnalyzer?
    private var resultsTask: Task<Void, Never>?
    private var isRunning = false
    private var finalText = ""

    /// Starts live transcription. Resolves { started: true } once the
    /// microphone is live. Partial results arrive as events:
    ///   SpeechAnalyzer.addListener("partialResult", ...)
    /// with { text, isFinal }.
    @objc func startTranscription(_ call: CAPPluginCall) {
        guard !isRunning else {
            call.resolve(["started": true])
            return
        }
        Task {
            do {
                try await Self.ensurePermissions()
                try await self.beginLiveTranscription()
                self.isRunning = true
                call.resolve(["started": true])
            } catch {
                call.reject("Could not start transcription", nil, error)
            }
        }
    }

    /// Stops the microphone and finishes the transcription. Resolves
    /// { text } with the full final transcript (also already delivered
    /// as a final partialResult event).
    @objc func stopTranscription(_ call: CAPPluginCall) {
        Task {
            let text = await self.endLiveTranscription()
            self.isRunning = false
            call.resolve(["text": text])
        }
    }

    /// Input: { url: "file:///..." } — Output: { text: "..." }.
    /// Transcribes a whole recorded clip on-device (no 60-second limit).
    @objc func transcribeAudio(_ call: CAPPluginCall) {
        guard let urlString = call.getString("url"), let url = URL(string: urlString) else {
            call.reject("transcribeAudio needs a file url")
            return
        }
        Task {
            do {
                let text: String
                if #available(iOS 26.0, *) {
                    text = try await Self.transcribeWithSpeechAnalyzer(url: url)
                } else {
                    text = try await Self.transcribeWithLegacyRecognizer(url: url)
                }
                call.resolve(["text": text])
            } catch {
                call.reject("Transcription failed", nil, error)
            }
        }
    }

    // MARK: - Live path (iOS 26+)

    private static func ensurePermissions() async throws {
        let micStatus = await withCheckedContinuation { continuation in
            AVAudioApplication.requestRecordPermission { granted in
                continuation.resume(returning: granted)
            }
        }
        guard micStatus else {
            throw NSError(domain: "OnlyGransSpeech", code: 1,
                          userInfo: [NSLocalizedDescriptionKey: "Microphone permission was not given"])
        }
        let speechStatus = await withCheckedContinuation { continuation in
            SFSpeechRecognizer.requestAuthorization { continuation.resume(returning: $0) }
        }
        guard speechStatus == .authorized else {
            throw NSError(domain: "OnlyGransSpeech", code: 2,
                          userInfo: [NSLocalizedDescriptionKey: "Speech recognition was not authorized"])
        }
    }

    @available(iOS 26.0, *)
    private func beginLiveTranscription() async throws {
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.record, mode: .measurement, options: .duckOthers)
        try session.setActive(true, options: .notifyOthersOnDeactivation)

        let locale = Locale(identifier: "en-CA")
        let transcriber = SpeechTranscriber(locale: locale, preset: .transcription)
        if let request = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
            try await request.downloadAndInstall()
        }
        let analyzer = SpeechAnalyzer(modules: [transcriber])
        self.analyzer = analyzer
        self.finalText = ""

        // Stream final + partial results to the web app as they arrive.
        resultsTask = Task { [weak self] in
            do {
                for try await result in transcriber.results {
                    let text = String(result.text.characters)
                    if result.isFinal {
                        self?.finalText += text + " "
                    }
                    self?.notifyListeners("partialResult", data: [
                        "text": text,
                        "isFinal": result.isFinal,
                    ])
                }
            } catch {
                // The results stream ends when the analyzer finishes.
            }
        }

        let engine = AVAudioEngine()
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        // UNVERIFIED-AGAINST-SDK: addAudio(_:) is the documented iOS 26
        // way to feed live buffers into SpeechAnalyzer. Confirm the exact
        // signature on the first Xcode 26 compile.
        input.installTap(onBus: 0, bufferSize: 4096, format: format) { [weak self] buffer, _ in
            guard let analyzer = self?.analyzer else { return }
            Task {
                try? await analyzer.addAudio(buffer)
            }
        }
        engine.prepare()
        try engine.start()
        self.audioEngine = engine
    }

    private func endLiveTranscription() async -> String {
        audioEngine?.stop()
        audioEngine?.inputNode.removeTap(onBus: 0)
        audioEngine = nil
        if #available(iOS 26.0, *) {
            try? await analyzer?.finalizeAndFinishThroughEndOfInput()
        }
        analyzer = nil
        // Give the results stream a moment to deliver its final result.
        try? await Task.sleep(nanoseconds: 300_000_000)
        resultsTask?.cancel()
        resultsTask = nil
        return finalText.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    // MARK: - File path (iOS 26+)

    @available(iOS 26.0, *)
    private static func transcribeWithSpeechAnalyzer(url: URL) async throws -> String {
        let locale = Locale(identifier: "en-CA")
        let transcriber = SpeechTranscriber(locale: locale, preset: .transcription)
        if let request = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
            try await request.downloadAndInstall()
        }
        let analyzer = SpeechAnalyzer(modules: [transcriber])
        var text = ""
        let resultsTask = Task {
            for try await result in transcriber.results {
                if result.isFinal {
                    text += String(result.text.characters) + " "
                }
            }
        }
        try await analyzer.analyzeSequence(from: url)
        try await analyzer.finalizeAndFinishThroughEndOfInput()
        try await resultsTask.value
        return text.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private static func transcribeWithLegacyRecognizer(url: URL) async throws -> String {
        let status = await withCheckedContinuation { continuation in
            SFSpeechRecognizer.requestAuthorization { continuation.resume(returning: $0) }
        }
        guard status == .authorized else {
            throw NSError(domain: "OnlyGransSpeech", code: 3,
                          userInfo: [NSLocalizedDescriptionKey: "Speech recognition not authorized"])
        }
        guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: "en-CA")) else {
            throw NSError(domain: "OnlyGransSpeech", code: 4,
                          userInfo: [NSLocalizedDescriptionKey: "Speech recognition unavailable"])
        }
        let request = SFSpeechURLRecognitionRequest(url: url)
        request.requiresOnDeviceRecognition = recognizer.supportsOnDeviceRecognition
        request.shouldReportPartialResults = false
        return try await withCheckedThrowingContinuation { continuation in
            var resumed = false
            recognizer.recognitionTask(with: request) { result, error in
                guard !resumed else { return }
                if let error {
                    resumed = true
                    continuation.resume(throwing: error)
                } else if let result, result.isFinal {
                    resumed = true
                    continuation.resume(returning: result.bestTranscription.formattedString)
                }
            }
        }
    }
}
