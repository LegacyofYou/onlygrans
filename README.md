# OnlyGrans — web app (Apple-path step 1)

Static Vite + React single-page app. A rebuild of the `onlygrans` Space
prototype as a deployable web build. **NOT deployed — Jason's go is required
before any deploy.**

## What it is

Ellen Bancroft's page: her stories, her recipes, and her wisdom, gathered by
her family, in her own voice. Family-only. No ads, no paywall, no prices, no
streaks, no scores.

- **Persistence:** localStorage only (key `onlygrans-v1`), per device. Server
  sync comes later with the deployed backend — not in this pass.
- **Fonts:** system serif stack (Georgia, 'Times New Roman', serif). No
  Google Fonts fetch at runtime.
- **Voice:** "Press and talk" uses browser SpeechRecognition (`en-CA`) where
  supported, with a typed fallback. "Hear Gran's voice" is a labelled
  placeholder — no audio is recorded or played.
- **Feedback notes** are stored locally in this build. They do **not** reach
  Jason yet — delivery comes with the backend. The app says so in Settings →
  Support.
- **Legacy sync is NOT wired in.** The agreed one-way OnlyGrans-into-Legacy
  draft sync (words as text, voice stays here, nothing files until Keep is
  tapped in Legacy) is stated as not-yet-built in Settings → My page.
- **Rosie (the helper) is fictional.** Her face is a generated illustration,
  never Bobbin, never Ellen's likeness. Rosie drafts only after explicit
  third-party AI consent naming xAI; the choice is revocable in Settings.
- **QR code** on the book page is a drawn placeholder, not scannable, until a
  real voice clip exists.
- **Ellen's page carries only her 3 verified facts** (name; Jason's
  grandmother; reason Legacy of You exists) plus exactly one badged SAMPLE
  story, one SAMPLE recipe, and one SAMPLE wisdom answer. Nothing invented.

## Build & serve (local only)

```bash
cd app
npm install
npm run build        # produces dist/
npm run preview      # serves dist/ locally, e.g. http://localhost:4173
```

## Capacitor shell (iOS) — authored, not yet compiled

`capacitor.config.ts` wraps `dist/` as bundle ID `ca.onlygrans.app`.
Native source lives in `ios/` — AppDelegate/Info.plist (purpose
strings), privacy manifest, entitlements, the Rosie's-question widget,
a SpeechAnalyzer plugin (live + file transcription), and the Personal
Voice consent flow. The 15-minute guided recording flow is SPEC-ONLY
(see `ios/PERSONAL-VOICE-FLOW.md`). Full notes: `ios/README.md`.
CI: `.github/workflows/ios-testflight.yml` — **BLOCKED** on the .p8 key
fix (Jason's hands) and the 90% call. This VM has no Xcode; nothing
here has compiled or run on a device.

## Deploy (LATER — Jason's go required, do NOT run yet)

1. `npm run build`
2. Deploy `dist/` to Vercel (static). `vercel.json` is already in place
   (SPA rewrite to `index.html`). Or: `vercel --prod` from `app/`.
3. Domain is optional for the app itself (Vercel URL works). A domain only
   becomes required later for Universal Links.
4. After the web deploy: Capacitor shell (`ca.onlygrans.app`), then
   TestFlight, then App Store — per
   `../files/ONLYGRANS-APPLE-PATH.md`. Blockers that still need Jason:
   the .p8 key fix (shared with Legacy) and his phone tap-through + 90% word.

## Still open (not in this build)

- Deploy to Vercel (needs Jason's go).
- Backend: server sync, feedback-note delivery to Jason, real invite links.
- Passkey / Face ID sign-in (needs a real domain + auth).
- Native shell features (widget, SpeechAnalyzer, Personal Voice) — at
  Capacitor wrap time, per the Apple-path spec.
- App Store items: privacy labels, PrivacyInfo.xcprivacy, age rating,
  reviewer demo account, purpose strings.
