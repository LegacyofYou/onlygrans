/**
 * speech-analyzer-web.js — web fallback for the SpeechAnalyzer plugin.
 *
 * Capacitor's registerPlugin web fallback: when the native plugin is
 * absent (browser / PWA), calls land here instead of failing. The web
 * has no long-form on-device transcription, so:
 * - startTranscription / stopTranscription: the web app does not use
 *   these — src/native-bridge.js routes web listeners through browser
 *   SpeechRecognition directly (startWebTranscription).
 * - transcribeAudio: not available on the web; returns an empty
 *   transcript so callers fall back to whatever words the live ear heard.
 */
export class SpeechAnalyzerWeb {
  async startTranscription() {
    return { started: false }
  }

  async stopTranscription() {
    return { text: '' }
  }

  async transcribeAudio() {
    return { text: '' }
  }
}
