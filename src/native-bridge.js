/**
 * native-bridge.js — the JS side of OnlyGrans' native iOS features.
 *
 * When the web app runs inside the Capacitor shell, these calls reach the
 * Swift plugins in ios/App/App/Plugins/. On the plain web (browser, PWA)
 * every call falls back to a safe no-op or the browser equivalent, so the
 * web app never branches on "am I in the app?" outside this file.
 *
 * Shared widget contract (also in WidgetDataPlugin.swift and
 * RosieQuestionWidget.swift):
 * - App Group: group.ca.onlygrans.app
 * - Shared key: onlygrans.todayQuestion
 * Note: @capacitor/preferences writes to the app's own UserDefaults,
 * which the widget extension cannot read — the widget value is written
 * through WidgetDataPlugin instead. Preferences is used for in-app
 * settings persistence only.
 *
 * Product rules that hold here:
 * - Rosie drafts, Gran decides — a transcript always lands for review;
 *   nothing is filed until Gran taps yes.
 * - No prices, no paywall, no streaks. No Jason voice anywhere.
 */
import { Capacitor, registerPlugin } from '@capacitor/core'
import { App as CapApp } from '@capacitor/app'
import { Directory, Filesystem } from '@capacitor/filesystem'

const SpeechAnalyzer = registerPlugin('SpeechAnalyzer', {
  web: () => import('./plugins/speech-analyzer-web.js').then((m) => new m.SpeechAnalyzerWeb()),
})
const PersonalVoice = registerPlugin('PersonalVoice')
const WidgetData = registerPlugin('WidgetData')

/** True when running inside the native shell (iOS app), false on the web. */
export function isNative() {
  return Capacitor.isNativePlatform()
}

/**
 * Deep links from the widget (onlygrans://ask). Returns an unsubscribe
 * function. No-op on the web.
 */
export function onAppUrlOpen(cb) {
  if (!isNative()) return () => {}
  let handle = null
  CapApp.addListener('appUrlOpen', (e) => cb(e.url || '')).then((h) => {
    handle = h
  })
  return () => {
    if (handle) handle.remove()
  }
}

/**
 * Feed the "Today's question" Home Screen widget. No-op on the web.
 * Call whenever the web app has a fresh question for Gran.
 */
export async function setWidgetData(question) {
  if (!isNative() || !question) return
  try {
    await WidgetData.setWidgetData({ question })
  } catch {
    // Widget feeding is best-effort — never block Gran on it.
  }
}

/**
 * Live on-device transcription (iOS 26 SpeechAnalyzer, no 60-second
 * limit, offline). onPartial receives { text, isFinal } as Gran speaks.
 * Returns a stop function. On the web, falls back to browser
 * SpeechRecognition (foreground-only, browser-grade) — see
 * plugins/speech-analyzer-web.js.
 */
export async function startLiveTranscription(onPartial) {
  if (!isNative()) {
    return startWebTranscription(onPartial)
  }
  const listener = await SpeechAnalyzer.addListener('partialResult', (e) => {
    onPartial({ text: e.text || '', isFinal: !!e.isFinal })
  })
  try {
    await SpeechAnalyzer.startTranscription()
  } catch (err) {
    await listener.remove()
    throw err
  }
  let stopped = false
  return async () => {
    if (stopped) return ''
    stopped = true
    try {
      const r = await SpeechAnalyzer.stopTranscription()
      return r.text || ''
    } finally {
      await listener.remove()
    }
  }
}

/** Browser fallback for live transcription (web only). */
function startWebTranscription(onPartial) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition
  if (!SR) return Promise.resolve(null)
  const rec = new SR()
  rec.lang = 'en-CA'
  rec.interimResults = true
  rec.continuous = true
  let finalText = ''
  rec.onresult = (e) => {
    let interim = ''
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const t = e.results[i][0].transcript
      if (e.results[i].isFinal) finalText += t + ' '
      else interim += t
    }
    onPartial({ text: (finalText + interim).trim(), isFinal: false })
  }
  rec.start()
  let stopped = false
  return Promise.resolve(async () => {
    if (stopped) return finalText.trim()
    stopped = true
    try {
      rec.stop()
    } catch {}
    return finalText.trim()
  })
}

/**
 * Transcribe a recorded audio file on-device. Returns null on the web
 * or on any failure — callers keep whatever words the live ear heard.
 */
export async function transcribeAudioFile(blob) {
  if (!isNative()) return null
  const ext = (blob.type || '').includes('wav')
    ? 'wav'
    : (blob.type || '').includes('mp3')
      ? 'mp3'
      : 'm4a'
  const path = `story-clip.${ext}`
  try {
    const data = await blobToBase64(blob)
    await Filesystem.writeFile({ path, data, directory: Directory.Cache })
    const { uri } = await Filesystem.getUri({ path, directory: Directory.Cache })
    const r = await SpeechAnalyzer.transcribeAudio({ url: uri })
    const words = (r.text || '').trim()
    return words ? words : null
  } catch {
    return null
  } finally {
    try {
      await Filesystem.deleteFile({ path, directory: Directory.Cache })
    } catch {
      // Best effort — a leftover temp file in the cache is harmless.
    }
  }
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result ?? '')
      resolve(result.slice(result.indexOf(',') + 1))
    }
    reader.onerror = () => reject(reader.error ?? new Error('read failed'))
    reader.readAsDataURL(blob)
  })
}

/**
 * Personal Voice. Returns "authorized" | "denied" | "unsupported" |
 * "unknown" (unknown = not asked yet; "unsupported" also covers "no
 * Personal Voice created on this phone"). On the web: "unsupported".
 * The full 15-minute guided recording flow is STUB / SPEC-ONLY —
 * see ios/PERSONAL-VOICE-FLOW.md.
 */
export async function getPersonalVoiceStatus() {
  if (!isNative()) return { status: 'unsupported', hasPersonalVoice: false }
  try {
    return await PersonalVoice.getPersonalVoiceStatus()
  } catch {
    return { status: 'unknown', hasPersonalVoice: false }
  }
}

export async function requestPersonalVoice() {
  if (!isNative()) return 'unsupported'
  try {
    const r = await PersonalVoice.requestPersonalVoice()
    return r.status
  } catch {
    return 'unsupported'
  }
}

/** Shows the native plain-words Personal Voice consent screen. */
export async function presentPersonalVoiceConsent() {
  if (!isNative()) return 'declined'
  try {
    const r = await PersonalVoice.presentConsent()
    return r.choice
  } catch {
    return 'declined'
  }
}

/** Opens iOS Settings at Accessibility → Personal Voice. */
export async function openPersonalVoiceSettings() {
  if (!isNative()) return
  try {
    await PersonalVoice.openPersonalVoiceSettings()
  } catch {
    // Nothing to fall back to on the web.
  }
}

/**
 * Read kept words back in Gran's Personal Voice, when one exists on
 * this phone and she has said yes. Playback only — the spoken words
 * cannot be saved as a recording. Returns true when speech started.
 */
export async function speakWithPersonalVoice(text) {
  if (!isNative() || !text) return false
  try {
    const r = await PersonalVoice.speakWithPersonalVoice({ text })
    return !!r.spoken
  } catch {
    return false
  }
}
