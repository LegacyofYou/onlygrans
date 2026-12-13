# Personal Voice — guided recording flow (SPEC-ONLY in this pass)

**Status: STUB — not built.** What exists today is the consent flow only:
the native plain-words consent screen (`PersonalVoiceConsentView.swift`),
the authorization request (`PersonalVoicePlugin.requestPersonalVoice`),
and playback of kept words in Gran's voice when one already exists on
her phone (`speakWithPersonalVoice`). The 15-minute guided recording
flow below is a spec, written so the build can happen in one careful
pass later. Do not present it to Gran — or to App Review — as shipped.

## Why it is stubbed, not built

1. **It needs on-device testing.** The recording flow is Apple's own
   (Settings → Accessibility → Personal Voice), and the hand-off between
   our app, the Settings app, and back again can only be verified on a
   real iPhone with Xcode 26. This VM has no Xcode and no iPhone.
2. **It needs careful consent UX with Gran.** Fifteen minutes of reading
   out loud is a real ask of a grandparent. The flow must be patient,
   skippable in pieces, and honest about what happens afterwards — that
   design deserves a Gran test, not a first-draft ship.
3. **App Review looks closely.** Apple frames Personal Voice as an
   assistive-communication (AAC) feature. A memoir use with clear,
   explicit consent is defensible, but the consent wording and the
   "only reads words Gran actually kept" rule must be exactly right
   before review sees it.

## The flow, as specced (build later, in this order)

### Step 0 — The ask (built: consent screen)
Gran sees the native consent screen first, in plain words, before
anything is requested from the system. It states: the voice lives on
her own devices and syncs via her iCloud; family cannot pull it onto
their phones; Rosie only reads words Gran actually wrote and kept; the
spoken words cannot be saved as a recording; saying no changes nothing
else. Her tap ("Yes — let Rosie use my voice" / "Not now") is the
record. The choice is repeatable in Settings → Personal Voice.

### Step 1 — Check what is already there (built: status)
`getPersonalVoiceStatus` reports whether a Personal Voice already
exists on this phone and whether authorization was given. If one
exists, skip straight to Step 4. If not, offer Step 2 — never push it.

### Step 2 — Send Gran to Apple's own recording (built: Settings link)
`openPersonalVoiceSettings` opens iOS Settings at Accessibility →
Personal Voice. Apple runs the recording there: about 15 minutes of
prompted reading, in short lines, with breaks. Our app does not record,
does not prompt lines, and does not see the recordings. The spec for
our side of this step is only: a plain-words card that says what is
about to happen, how long it takes, that she can stop and come back
later, and that a family member can sit with her while she does it.

### Step 3 — Come back and confirm (NOT built — the stub)
After Gran returns from Settings, the app should:
- Re-check `getPersonalVoiceStatus` and show, in plain words, whether
  a voice is now on the phone ("Your voice is ready" / "Not finished
  yet — you can go back any time").
- Offer a short test: Rosie reads one kept sentence back in Gran's
  voice, so Gran hears what it sounds like before it is used anywhere.
- Record nothing about the voice itself — no audio, no voiceprint, no
  model data leaves the phone. The app only stores the yes/no choice.
- **Open question for the build pass:** how the app knows Gran came
  back from a finished session vs. an abandoned one. Apple's API does
  not broadcast completion; the honest shape is "check on return and
  say what you find", not a progress bar we cannot see.

### Step 4 — Use (built: playback, untested on device)
`speakWithPersonalVoice` reads kept words back in Gran's voice.
Rules that never change: only words Gran actually wrote and kept;
playback only (apps cannot record synthesized audio to a file); if
there is no voice on the phone, Rosie reads in the normal voice and
the app says so instead of pretending otherwise.

## Honest limits (repeat everywhere this is described)

- The voice lives on Gran's own devices and syncs via HER iCloud.
  Family cannot pull it onto their phones after she is gone — playback
  happens on her devices.
- Apps cannot record the synthesized audio to a file. There is no
  "save Gran's voice as a clip" — anyone promising that is wrong.
- Personal Voice needs iOS 17+ and a device that supports it. Older
  phones fall back to the normal voice, plainly stated.
- The voice is for reading Gran's own kept words. It is never used to
  make her "say" something new.

## What unblocks the build

1. A macOS run with Xcode 26 (compile + run on a real iPhone).
2. A Gran test of the Step 2 card wording and the Step 3 return check.
3. Jason's word that the consent wording is right.
