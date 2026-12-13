/**
 * native-bridge.d.ts — TypeScript definitions for OnlyGrans' native
 * Capacitor plugins (Swift side in ios/App/App/Plugins/).
 *
 * These are definitions only — the app itself is JavaScript and imports
 * src/native-bridge.js. The definitions exist so a future TypeScript
 * pass, and the macOS build, have one agreed shape to check against.
 */

export interface SpeechAnalyzerPlugin {
  /** Start live on-device transcription (iOS 26+). Partial results arrive as "partialResult" events. */
  startTranscription(): Promise<{ started: boolean }>
  /** Stop the microphone and finish. Returns the full final transcript. */
  stopTranscription(): Promise<{ text: string }>
  /** Transcribe a whole recorded clip on-device. */
  transcribeAudio(options: { url: string }): Promise<{ text: string }>
  addListener(
    eventName: 'partialResult',
    listener: (event: { text: string; isFinal: boolean }) => void,
  ): Promise<{ remove: () => Promise<void> }>
}

export type PersonalVoiceStatus = 'authorized' | 'denied' | 'unsupported' | 'unknown'

export interface PersonalVoicePlugin {
  requestPersonalVoice(): Promise<{ status: PersonalVoiceStatus }>
  getPersonalVoiceStatus(): Promise<{ status: PersonalVoiceStatus; hasPersonalVoice: boolean }>
  /** Show the native plain-words consent screen. Resolves with Gran's tap. */
  presentConsent(): Promise<{ choice: 'allowed' | 'declined' }>
  /** Open iOS Settings at Accessibility → Personal Voice. */
  openPersonalVoiceSettings(): Promise<void>
  /** Read kept words back in Gran's Personal Voice (playback only). */
  speakWithPersonalVoice(options: { text: string }): Promise<{ spoken: boolean; reason?: string }>
}

export interface WidgetDataPlugin {
  /**
   * Write Rosie's question for today into the shared App Group defaults
   * (key: onlygrans.todayQuestion) and reload the widget timelines.
   */
  setWidgetData(options: { question?: string }): Promise<void>
}
