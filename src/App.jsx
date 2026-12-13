import { useEffect, useMemo, useRef, useState } from 'react'
import {
  getPersonalVoiceStatus,
  isNative,
  onAppUrlOpen,
  presentPersonalVoiceConsent,
  setWidgetData,
  startLiveTranscription,
} from './native-bridge.js'

/* Store v2 — one store, one gran per page.
   Every granny has her own account on this device: her own page, her own
   walkie-talkie, her own link to Legacy of You. Accounts live in
   localStorage on this device only (see the build note) — the backend
   accounts stage is next, not this build. */
const STORE_KEY = 'onlygrans-v1'
const PENDING_LOGIN_KEY = 'onlygrans-pending-login'
const SAMPLE_DATE = 'December 7, 2026'
// The live Legacy of You web app — verified live Dec 13, 2026. Sign-in and
// account creation both happen here ("Tap to enter" on the entry page).
const LEGACY_URL = 'https://legacyofyou.ca/'
const ELLEN_EMAIL = 'grandmaellen.bancroft@gmail.com'

/* --- Legacy sign-in handoff ("Log in with Legacy of You") ---
   One login, no second login: a gran signs in once on Legacy of You and
   that same login opens her page here. The OnlyGrans side is fully built
   below (startLegacyLogin + the return handler in the App effect). The
   Legacy side is NOT built yet — Legacy must issue the handoff token
   (endpoint, token shape and rules are specced in
   files/ONLYGRANS-MULTI-GRAN-BUILD-NOTE.md). Until it ships,
   LEGACY_SSO_READY stays false and the button shows the honest state
   instead of redirecting. Nothing here pretends a tap already logs her
   into Legacy. */
const LEGACY_SSO_READY = false
// TODO (Legacy track): set the real login path here when Legacy ships the
// handoff — the login entry that accepts return_to + state and returns a
// legacy_token. Do not guess it; the build note specs what Legacy must do.
const LEGACY_LOGIN_URL = LEGACY_URL

const QUEST_QUESTIONS = [
  'What is your earliest memory?',
  'What was your childhood home like?',
  'What was your favourite childhood meal?',
  'Who taught you to cook?',
  'What was your first job?',
  'What were your childhood summers like?',
  'What is the best advice you ever got?',
  'What are you proudest of?',
  'What should your grandchildren remember about you?',
  'What advice would you give your younger self?',
]

/* One gran's page content (stories, recipes, wisdom, and the rest). */
function seedPage() {
  return {
    stories: [
      {
        id: 'sample-story',
        title: 'Sample story — a real one takes this spot',
        body: "This is sample text, here only to show how a story sits on Gran's page. When Gran answers a family question, her real story is filed right here, in her own words.",
        date: SAMPLE_DATE,
        sample: true,
      },
    ],
    recipes: [
      {
        id: 'sample-recipe',
        name: 'Sample recipe card',
        text: 'Sample transcription. When a family member photographs one of Gran\u2019s handwritten cards, the words from the card are typed out here, word for word, beside the photo of the original.',
        photo: null,
        date: SAMPLE_DATE,
        sample: true,
        pings: [],
      },
    ],
    wisdom: [
      {
        id: 'sample-wisdom',
        question: 'Sample question — what would you ask Gran?',
        answer: "Sample answer. Gran's real answers will be short and in her own words. This one is only here to show the shape of the wisdom shelf.",
        date: SAMPLE_DATE,
        sample: true,
        questIndex: null,
      },
    ],
    questions: [],
    drafts: [],
    invites: [],
    feedback: [],
    reports: [],
    blocked: [],
    consent: null, // 'allowed' | 'declined' | null
    legacyLink: null, // { linked: true, email, date } once the family confirms the Legacy account
    legacySyncedIds: [], // ids of items already sent to Legacy (empty until the key is connected)
    legacySession: null, // { token, email, lifeId, expiresAt, obtainedAt } once the Legacy handoff returns
  }
}

/* A brand-new granny's page: empty. No sample rows — only Ellen is seeded. */
function emptyPage() {
  return {
    stories: [],
    recipes: [],
    wisdom: [],
    questions: [],
    drafts: [],
    invites: [],
    feedback: [],
    reports: [],
    blocked: [],
    consent: null,
    legacyLink: null,
    legacySyncedIds: [],
    legacySession: null,
  }
}

/* Ellen Bancroft — the first and only seeded gran. Her page carries exactly
   the three facts Jason allows: her name, she is his grandmother, and she
   is why Legacy of You exists. Nothing else about her is invented. */
function ellenGran() {
  return {
    id: 'ellen-bancroft',
    name: 'Ellen Bancroft',
    pin: null, // the family sets her 4-digit entry code; until then her page opens straight from the door
    legacyEmail: ELLEN_EMAIL,
    created: SAMPLE_DATE,
    ...seedPage(),
  }
}

function seedStore() {
  return { version: 2, grans: [ellenGran()], activeGranId: null }
}

function load() {
  try {
    const raw = localStorage.getItem(STORE_KEY)
    if (!raw) return seedStore()
    const parsed = JSON.parse(raw)
    // Already v2: one store, one gran per page.
    if (parsed && Array.isArray(parsed.grans)) {
      return {
        version: 2,
        grans: parsed.grans
          .filter((g) => g && g.id && g.name)
          .map((g) => ({ ...emptyPage(), ...g })),
        activeGranId: parsed.activeGranId || null,
      }
    }
    // v1 flat store (Ellen only): wrap her page into a gran, unchanged.
    if (parsed && Array.isArray(parsed.stories)) {
      const ellen = {
        id: 'ellen-bancroft',
        name: 'Ellen Bancroft',
        pin: null,
        legacyEmail: ELLEN_EMAIL,
        created: SAMPLE_DATE,
        ...seedPage(),
        ...parsed,
      }
      return { version: 2, grans: [ellen], activeGranId: null }
    }
    return seedStore()
  } catch {
    return seedStore()
  }
}

/* Stable empty page for the door views, so every hook below can run
   unconditionally even when no granny is open. */
const EMPTY_PAGE = emptyPage()

function firstName(gran) {
  return (gran.name || 'Gran').split(' ')[0]
}

function todayStr() {
  return new Date().toLocaleDateString('en-CA', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
}

function nowStr() {
  return new Date().toLocaleString('en-CA', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

function uid() {
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8)
}

function token() {
  return Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10)
}

function sessionValid(gran) {
  return !!(
    gran &&
    gran.legacySession &&
    gran.legacySession.token &&
    gran.legacySession.expiresAt &&
    gran.legacySession.expiresAt > Date.now()
  )
}

/* Drawn placeholder QR — a fixed pattern of squares, not a scannable code. */
function PlaceholderQR() {
  const cells = []
  const on = (r, c) => ((r * 7 + c * 11 + ((r * c) % 5)) % 3 !== 0)
  for (let r = 0; r < 21; r++) {
    for (let c = 0; c < 21; c++) {
      const inFinder =
        (r < 7 && c < 7) || (r < 7 && c > 13) || (r > 13 && c < 7)
      if (inFinder) continue
      if (on(r, c)) cells.push(<rect key={r + '-' + c} x={c * 10} y={r * 10} width="10" height="10" fill="#3a2e22" />)
    }
  }
  const finder = (x, y) => (
    <g key={x + '-' + y}>
      <rect x={x} y={y} width="70" height="70" fill="#3a2e22" />
      <rect x={x + 10} y={y + 10} width="50" height="50" fill="#fff" />
      <rect x={x + 20} y={y + 20} width="30" height="30" fill="#3a2e22" />
    </g>
  )
  return (
    <svg width="210" height="210" viewBox="0 0 210 210" role="img" aria-label="Placeholder QR code — scanning does nothing in this prototype">
      <rect width="210" height="210" fill="#fff" />
      {cells}
      {finder(0, 0)}
      {finder(140, 0)}
      {finder(0, 140)}
    </svg>
  )
}

function ReportButton({ reported, onReport }) {
  if (reported) return <p className="muted small">Reported — Jason will see this.</p>
  return (
    <button type="button" className="btn quiet" onClick={onReport}>
      Report
    </button>
  )
}

/* ---------- Legacy of You sync link (per gran) ---------- */
/* One-way only (Jason's pick, Dec 7): OnlyGrans → Legacy, drafts only.
   The bubble lives on every view of a gran's page; the panel explains the
   link in plain words. Nothing here claims a sync has happened — items
   only leave the waiting list once the Legacy key is connected and the
   send step marks them sent. Until then the queue is honest: "waiting". */
function SyncBubble({ linked, waiting, onOpen }) {
  return (
    <button
      type="button"
      className="sync-bubble"
      onClick={onOpen}
      aria-label="Sync your account with Legacy of You"
    >
      <span className={linked ? 'sync-dot linked' : 'sync-dot'} aria-hidden="true" />
      Sync your account with Legacy of You!
      {linked && waiting > 0 && <span className="sync-count">{waiting} waiting</span>}
      {linked && waiting === 0 && <span className="sync-count">Linked</span>}
    </button>
  )
}

function SyncPanel({
  open,
  onClose,
  gran,
  linked,
  link,
  byKind,
  emailDraft,
  setEmailDraft,
  emailError,
  onConfirm,
  onDisconnect,
  disconnectArmed,
  setDisconnectArmed,
}) {
  if (!open) return null
  const total = byKind('story') + byKind('recipe') + byKind('wisdom') + byKind('ping')
  const name = firstName(gran)
  return (
    <div className="sync-backdrop" onClick={onClose}>
      <div
        className="sync-sheet"
        role="dialog"
        aria-label="Sync with Legacy of You"
        onClick={(e) => e.stopPropagation()}
      >
        <h2>Sync with Legacy of You</h2>
        <p>
          OnlyGrans is the walkie-talkie. Legacy of You is the main book
          where {name}’s life is kept. This link lets her stories, recipes and
          wisdom travel there — as drafts.
        </p>
        <h3>What travels</h3>
        <ul className="sync-list">
          <li>Stories travel as memory drafts.</li>
          <li>Recipes travel as memory drafts, with the story behind the dish.</li>
          <li>Wisdom travels as journal drafts.</li>
          <li>“I cooked this” pings travel as dated life log drafts.</li>
        </ul>
        <p>
          Nothing files in Legacy until someone taps Keep inside Legacy.
          Her voice stays here on OnlyGrans — only the words travel.
        </p>
        {sessionValid(gran) && (
          <p className="success">
            Signed in with Legacy as {gran.legacySession.email} — one login
            opens her page here and her Legacy book.
          </p>
        )}

        {!linked && (
          <div>
            <p>
              <strong>Not linked yet.</strong> First, open Legacy of You and
              sign in — or make a new account there if you do not have one.
              Then come back here and tap the button below.
            </p>
            <a className="btn" href={LEGACY_URL} target="_blank" rel="noopener noreferrer">
              Open Legacy of You
            </a>
            <label htmlFor="sync-email">Her Legacy of You email</label>
            <input
              id="sync-email"
              type="text"
              value={emailDraft}
              onChange={(e) => setEmailDraft(e.target.value)}
              placeholder="The email on her Legacy of You account"
            />
            {emailError && <p className="error">{emailError}</p>}
            <button type="button" className="btn secondary" onClick={onConfirm}>
              I’ve set up my Legacy account
            </button>
            <p className="muted small">
              One gran, one link. You can take the link back any time — it
              stops anything new from travelling and never deletes what is
              already in Legacy.
            </p>
          </div>
        )}

        {linked && (
          <div>
            <p>
              <strong>Linked — {gran.name}’s Legacy life</strong>
              <br />
              {link.email} · linked {link.date}
            </p>
            <h3>Waiting to travel</h3>
            {total === 0 ? (
              <p>Nothing waiting right now.</p>
            ) : (
              <ul className="sync-list">
                <li>
                  {byKind('story')} {byKind('story') === 1 ? 'story' : 'stories'} → memory drafts
                </li>
                <li>
                  {byKind('recipe')} {byKind('recipe') === 1 ? 'recipe' : 'recipes'} → memory drafts
                </li>
                <li>{byKind('wisdom')} wisdom → journal drafts</li>
                <li>
                  {byKind('ping')} {byKind('ping') === 1 ? 'cook ping' : 'cook pings'} → dated life log drafts
                </li>
              </ul>
            )}
            <p className="muted">
              Nothing has been sent yet. The sending step needs the Legacy
              key — made in {name}’s Legacy settings, under “Connect your
              Muse”, with both boxes ticked. Once Jason connects it,
              everything waiting travels as drafts, a few at a time.
            </p>
            {!disconnectArmed ? (
              <button type="button" className="btn secondary" onClick={() => setDisconnectArmed(true)}>
                Disconnect
              </button>
            ) : (
              <div className="consent-box">
                <p>
                  <strong>Take the link back?</strong> Nothing new will
                  travel to Legacy. Nothing already in Legacy is touched or
                  deleted.
                </p>
                <button type="button" className="btn" onClick={onDisconnect}>
                  Yes, disconnect
                </button>
                <button type="button" className="btn secondary" onClick={() => setDisconnectArmed(false)}>
                  Keep the link
                </button>
              </div>
            )}
            <p className="muted small">
              Taking the link back stops future sync — it never deletes
              anything already filed.
            </p>
          </div>
        )}

        <p>
          <button type="button" className="btn secondary" onClick={onClose}>
            Close
          </button>
        </p>
      </div>
    </div>
  )
}

/* ---------- The 4-digit family code (interim login) ---------- */
/* Gran never remembers a password. The family sets a 4-digit code once —
   written down, or kept in the family chat — and Gran taps those 4
   numbers to open her page. This is the login until "Log in with Legacy
   of You" goes live; then the Legacy sign-in takes its place. */
function PinPad({ value, onChange, onComplete, disabled }) {
  const press = (d) => {
    if (disabled) return
    const next = (value + d).slice(0, 4)
    onChange(next)
    if (next.length === 4) onComplete(next)
  }
  return (
    <div>
      <div className="pin-dots" aria-label={'Code entered: ' + value.length + ' of 4 digits'}>
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={i < value.length ? 'pin-dot filled' : 'pin-dot'} aria-hidden="true" />
        ))}
      </div>
      <div className="pin-keys">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'].map((d) => (
          <button key={d} type="button" className="pin-key" disabled={disabled} onClick={() => press(d)}>
            {d}
          </button>
        ))}
        <button type="button" className="pin-key wide" disabled={disabled} onClick={() => onChange('')}>
          Clear
        </button>
      </div>
    </div>
  )
}

/* ---------- "Log in with Legacy of You" — honest coming state ---------- */
/* One login, no second login: she signs in once on Legacy of You and that
   same login opens her page here. The Legacy side of the handoff is not
   built yet, so this box says so plainly — it never pretends the tap
   already signed her into Legacy. */
function SsoComingBox({ onContinue }) {
  return (
    <div className="consent-box" role="status">
      <h3>Log in with Legacy of You — coming soon</h3>
      <p>
        One login, no second login: she will sign in once on Legacy of You
        and that same login will open her page here — no re-typing, no
        second password.
      </p>
      <p>
        The Legacy side of this sign-in is not built yet, so it does not
        work today. For now, her login stays on this device — the 4-digit
        family code below.
      </p>
      {onContinue && (
        <button type="button" className="btn secondary" onClick={onContinue}>
          Continue on this device for now
        </button>
      )}
    </div>
  )
}

export default function App() {
  const [store, setStore] = useState(load)
  const [view, setView] = useState(store.activeGranId ? 'home' : 'door') // 'door' | 'add-gran' | 'home' | 'book' | 'settings'
  const [bookRecipeId, setBookRecipeId] = useState(null)
  const [settingsTab, setSettingsTab] = useState('privacy')
  const [deleteArmed, setDeleteArmed] = useState(false)
  const [removeArmed, setRemoveArmed] = useState(false)
  const [voiceNote, setVoiceNote] = useState({})
  // Personal Voice (native iOS only) — 'unknown' until the native side is asked.
  const [personalVoice, setPersonalVoice] = useState({ status: 'unknown', hasPersonalVoice: false })
  // Door / entry state
  const [entryGranId, setEntryGranId] = useState(null)
  const [pinDigits, setPinDigits] = useState('')
  const [pinError, setPinError] = useState('')
  const [ssoInfo, setSsoInfo] = useState(false)
  const [doorNotice, setDoorNotice] = useState('')
  const [pinBannerDismissed, setPinBannerDismissed] = useState(false)

  const gran = store.grans.find((g) => g.id === store.activeGranId) || null
  const data = gran || EMPTY_PAGE

  useEffect(() => {
    // Ask the native shell once, on the web this stays 'unsupported'.
    getPersonalVoiceStatus().then(setPersonalVoice).catch(() => {})
    // Widget tap (onlygrans://ask) lands on Gran's page, ready to answer.
    return onAppUrlOpen((url) => {
      if (url.includes('://ask')) setView('home')
    })
  }, [])

  /* --- Legacy sign-in handoff: the return leg ---
     Legacy redirects back here with ?legacy_token=…&state=… after Gran
     signs in (or makes an account) there. We check the state we stored
     before sending her off, save the session on HER gran only, and scrub
     the token out of the address bar. A bad state, a missing gran, or a
     Legacy error is a plain-words notice on the door — never a silent
     sign-in, never a faked one. Until Legacy ships its side, this never
     fires in practice; the code is real and waiting, not a demo. */
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const err = params.get('legacy_error')
    const tok = params.get('legacy_token')
    if (!err && !tok) return
    const cleanUrl = () => {
      try {
        window.history.replaceState({}, '', window.location.pathname)
      } catch {}
    }
    if (err) {
      setDoorNotice('Legacy sign-in didn’t finish — please try again.')
      setView('door')
      cleanUrl()
      return
    }
    let pending = null
    try {
      pending = JSON.parse(sessionStorage.getItem(PENDING_LOGIN_KEY) || 'null')
    } catch {}
    const state = params.get('state')
    const granId = params.get('gran') || (pending && pending.granId)
    const target = store.grans.find((g) => g.id === granId)
    if (!pending || !state || pending.state !== state || !target) {
      setDoorNotice('That sign-in didn’t come back right — please try again.')
      setView('door')
      cleanUrl()
      return
    }
    const session = {
      token: tok,
      email: params.get('legacy_email') || target.legacyEmail || '',
      lifeId: params.get('legacy_life') || null,
      expiresAt: Date.now() + 30 * 24 * 60 * 60 * 1000,
      obtainedAt: nowStr(),
    }
    try {
      sessionStorage.removeItem(PENDING_LOGIN_KEY)
    } catch {}
    setStore((s) => ({
      ...s,
      grans: s.grans.map((g) => (g.id === granId ? { ...g, legacySession: session } : g)),
      activeGranId: granId,
    }))
    setEntryGranId(null)
    setSsoInfo(false)
    setView('home')
    cleanUrl()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(store))
    } catch {
      /* storage full (e.g. large recipe photos) — keep the page working */
    }
  }, [store])

  /* Apply fn to the open gran's page; a no-op when no gran is open. */
  const update = (fn) =>
    setStore((s) => ({
      ...s,
      grans: s.grans.map((g) => (g.id === s.activeGranId ? fn(g) : g)),
    }))
  const isReported = (kind, targetId) =>
    data.reports.some((r) => r.kind === kind && r.targetId === targetId)
  const addReport = (kind, targetId) =>
    update((d) => ({ ...d, reports: [...d.reports, { id: uid(), kind, targetId, date: nowStr() }] }))

  const answeredQuest = useMemo(() => {
    const set = new Set()
    data.wisdom.forEach((w) => {
      if (w.questIndex !== null && w.questIndex !== undefined) set.add(w.questIndex)
    })
    return set
  }, [data.wisdom])
  const nextQuestIndex = QUEST_QUESTIONS.findIndex((_, i) => !answeredQuest.has(i))
  const nextQuest =
    nextQuestIndex >= 0 ? QUEST_QUESTIONS[nextQuestIndex] : null

  // Feed the Home Screen widget (native iOS only; no-op on the web).
  // The widget shows Rosie's question for today; tapping it opens the app.
  useEffect(() => {
    if (nextQuest) setWidgetData(nextQuest)
  }, [nextQuest])

  const latestRealStory = [...data.stories].reverse().find((s) => !s.sample)

  /* ---------- Opening a gran's page ---------- */
  const enterGran = (g) => {
    setStore((s) => ({ ...s, activeGranId: g.id }))
    setEntryGranId(null)
    setPinDigits('')
    setPinError('')
    setSsoInfo(false)
    setDoorNotice('')
    setPinBannerDismissed(false)
    setView('home')
  }

  const openGran = (g) => {
    setPinDigits('')
    setPinError('')
    setSsoInfo(false)
    setDoorNotice('')
    // Already signed in with Legacy? One tap and she's in — that's the login.
    if (sessionValid(g)) {
      enterGran(g)
      return
    }
    // A family code stands guard on her page — ask for it first.
    if (g.pin) {
      setEntryGranId(g.id)
      setView('door')
      return
    }
    // No code set yet (Ellen, until the family sets one) — straight in,
    // and her page will gently ask the family to set one.
    enterGran(g)
  }

  const switchGran = () => {
    setStore((s) => ({ ...s, activeGranId: null }))
    setEntryGranId(null)
    setPinDigits('')
    setPinError('')
    setSsoInfo(false)
    setView('door')
  }

  const tryPin = (code) => {
    const g = store.grans.find((x) => x.id === entryGranId)
    if (!g) return
    if (code === g.pin) {
      enterGran(g)
    } else {
      setPinError('That code doesn’t match — try again, or ask the family.')
      setPinDigits('')
    }
  }

  /* ---------- "Log in with Legacy of You" ----------
     Stores the pending login, then — once LEGACY_SSO_READY is true —
     sends Gran to the Legacy login with a return URL. Until the Legacy
     side ships, the flag is false and we show the honest coming state
     instead of redirecting anywhere. */
  const startLegacyLogin = (g) => {
    const state = token()
    try {
      sessionStorage.setItem(
        PENDING_LOGIN_KEY,
        JSON.stringify({ state, granId: g.id, at: Date.now() })
      )
    } catch {}
    if (!LEGACY_SSO_READY) {
      setSsoInfo(true)
      return
    }
    const returnTo =
      window.location.origin + window.location.pathname + '?legacy_auth=1'
    window.location.href =
      LEGACY_LOGIN_URL +
      '?return_to=' +
      encodeURIComponent(returnTo) +
      '&state=' +
      state +
      '&gran=' +
      encodeURIComponent(g.id)
  }

  const signOutLegacy = () => {
    update((d) => ({ ...d, legacySession: null }))
  }

  /* ---------- Add a granny (family-side) ---------- */
  const [addName, setAddName] = useState('')
  const [addEmail, setAddEmail] = useState('')
  const [addCode, setAddCode] = useState('')
  const [addCode2, setAddCode2] = useState('')
  const [addError, setAddError] = useState('')

  const createGran = (e) => {
    e.preventDefault()
    setAddError('')
    if (!addName.trim()) {
      setAddError('Give her a name first — that’s what her page is called.')
      return
    }
    if (!/^\d{4}$/.test(addCode)) {
      setAddError('Her entry code needs to be 4 numbers.')
      return
    }
    if (addCode !== addCode2) {
      setAddError('The two codes don’t match — type the same 4 numbers twice.')
      return
    }
    if (addEmail.trim() && !addEmail.includes('@')) {
      setAddError('That Legacy email doesn’t look right — it needs an @ in it.')
      return
    }
    const g = {
      ...emptyPage(),
      id: uid(),
      name: addName.trim(),
      pin: addCode,
      legacyEmail: addEmail.trim(),
      legacySession: null,
      created: todayStr(),
    }
    setStore((s) => ({ ...s, grans: [...s.grans, g], activeGranId: g.id }))
    setAddName('')
    setAddEmail('')
    setAddCode('')
    setAddCode2('')
    setEntryGranId(null)
    setView('home')
  }

  const removeGran = (id) => {
    setStore((s) => ({
      ...s,
      grans: s.grans.filter((g) => g.id !== id),
      activeGranId: s.activeGranId === id ? null : s.activeGranId,
    }))
    setRemoveArmed(false)
    setDeleteArmed(false)
    setView('door')
  }

  /* ---------- For Gran (press and talk) ---------- */
  const [granTitle, setGranTitle] = useState('')
  const [granWords, setGranWords] = useState('')
  const [granQuestionId, setGranQuestionId] = useState('')
  const [granError, setGranError] = useState('')
  const [granSuccess, setGranSuccess] = useState('')
  const [listening, setListening] = useState(false)
  const [micNote, setMicNote] = useState('')
  const recogRef = useRef(null)
  const nativeStopRef = useRef(null)

  const stopListening = () => {
    if (nativeStopRef.current) {
      const stop = nativeStopRef.current
      nativeStopRef.current = null
      // Final segments already arrived as partialResult events; the
      // stop call only ends the microphone, its return is not appended.
      stop().catch(() => {})
    }
    try {
      recogRef.current && recogRef.current.stop()
    } catch {}
    setListening(false)
  }

  const startListening = async () => {
    // Native first: on-device SpeechAnalyzer in the iOS app — long
    // stories, no 60-second limit, works offline. Falls back to the
    // browser's SpeechRecognition where the native plugin is absent.
    if (isNative()) {
      try {
        // Native partials arrive segment by segment: final segments are
        // kept, interim ones are shown until the next final lands.
        const base = granWords
        let heard = ''
        const stop = await startLiveTranscription(({ text, isFinal }) => {
          if (!text) return
          if (isFinal) {
            heard += text + ' '
            setGranWords((base ? base + ' ' : '') + heard.trim())
          } else {
            setGranWords((base ? base + ' ' : '') + heard + text)
          }
        })
        if (stop) {
          nativeStopRef.current = stop
          setListening(true)
          setMicNote('')
          return
        }
      } catch {
        // Fall through to the browser path below.
      }
    }
    const SR =
      window.SpeechRecognition || window.webkitSpeechRecognition
    if (!SR) {
      setMicNote(
        'Talking is not available in this browser — type what Gran said below, it files just the same.'
      )
      return
    }
    try {
      const rec = new SR()
      recogRef.current = rec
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
        setGranWords((prev) => {
          const base = prev.replace(/ \[listening…\]$/, '')
          return (base ? base + ' ' : '') + finalText + interim
        })
        finalText = ''
      }
      rec.onerror = () => {
        setListening(false)
        setMicNote(
          'The microphone did not pick that up — type what Gran said below, it files just the same.'
        )
      }
      rec.onend = () => setListening(false)
      rec.start()
      setListening(true)
      setMicNote('')
    } catch {
      setListening(false)
      setMicNote(
        'The microphone did not start — type what Gran said below, it files just the same.'
      )
    }
  }

  const fileGranStory = (e) => {
    e.preventDefault()
    setGranError('')
    setGranSuccess('')
    if (!granTitle.trim()) {
      setGranError('Give the story a short title first.')
      return
    }
    if (!granWords.trim()) {
      setGranError('Press the big button and talk, or type what Gran said.')
      return
    }
    const story = {
      id: uid(),
      title: granTitle.trim(),
      body: granWords.trim(),
      date: todayStr(),
      sample: false,
      questionId: granQuestionId || null,
    }
    update((d) => ({
      ...d,
      stories: [...d.stories, story],
      questions: granQuestionId
        ? d.questions.filter((q) => q.id !== granQuestionId)
        : d.questions,
    }))
    setGranTitle('')
    setGranWords('')
    setGranQuestionId('')
    setGranSuccess('Filed on your page below.')
  }

  /* ---------- Rosie ---------- */
  const [rosieKind, setRosieKind] = useState('story')
  const [rosieTitle, setRosieTitle] = useState('')
  const [rosieWords, setRosieWords] = useState('')
  const [rosieError, setRosieError] = useState('')
  const [rosieSuccess, setRosieSuccess] = useState('')
  const [consentOpen, setConsentOpen] = useState(false)

  const makeDraft = (e) => {
    e.preventDefault()
    setRosieError('')
    setRosieSuccess('')
    if (data.consent !== 'allowed') {
      setConsentOpen(true)
      return
    }
    if (!rosieTitle.trim() || !rosieWords.trim()) {
      setRosieError(
        rosieKind === 'story'
          ? 'Give Rosie a title and what Gran said, so she can draft it.'
          : 'Give Rosie the question and what Gran said, so she can draft it.'
      )
      return
    }
    const draft = {
      id: uid(),
      kind: rosieKind,
      title: rosieTitle.trim(),
      body: rosieWords.trim(),
      date: todayStr(),
      questIndex:
        rosieKind === 'wisdom' && nextQuest && rosieTitle.trim() === nextQuest
          ? nextQuestIndex
          : null,
    }
    update((d) => ({ ...d, drafts: [...d.drafts, draft] }))
    setRosieTitle('')
    setRosieWords('')
    setRosieSuccess('Draft made — it is waiting for Gran\u2019s yes below.')
  }

  const fileDraft = (draft) => {
    update((d) => {
      if (draft.kind === 'story') {
        return {
          ...d,
          drafts: d.drafts.filter((x) => x.id !== draft.id),
          stories: [
            ...d.stories,
            { id: uid(), title: draft.title, body: draft.body, date: todayStr(), sample: false },
          ],
        }
      }
      return {
        ...d,
        drafts: d.drafts.filter((x) => x.id !== draft.id),
        wisdom: [
          ...d.wisdom,
          {
            id: uid(),
            question: draft.title,
            answer: draft.body,
            date: todayStr(),
            sample: false,
            questIndex: draft.questIndex,
          },
        ],
      }
    })
  }

  const discardDraft = (id) =>
    update((d) => ({ ...d, drafts: d.drafts.filter((x) => x.id !== id) }))

  /* ---------- Ask Gran ---------- */
  const [askName, setAskName] = useState('')
  const [askQuestion, setAskQuestion] = useState('')
  const [askMode, setAskMode] = useState('typed')
  const [askError, setAskError] = useState('')
  const [askSuccess, setAskSuccess] = useState('')

  const sendQuestion = (e) => {
    e.preventDefault()
    setAskError('')
    setAskSuccess('')
    if (!askQuestion.trim()) {
      setAskError('Write your question first.')
      return
    }
    update((d) => ({
      ...d,
      questions: [
        ...d.questions,
        {
          id: uid(),
          asker: askName.trim() || 'Family',
          question: askQuestion.trim(),
          mode: askMode,
          date: todayStr(),
        },
      ],
    }))
    setAskQuestion('')
    setAskSuccess('Your question is waiting for Gran, in the list below.')
  }

  /* ---------- Wisdom quest ---------- */
  const [questAnswer, setQuestAnswer] = useState('')
  const [questError, setQuestError] = useState('')
  const [questSuccess, setQuestSuccess] = useState('')

  const fileQuestAnswer = (e) => {
    e.preventDefault()
    setQuestError('')
    setQuestSuccess('')
    if (!questAnswer.trim()) {
      setQuestError('Write Gran\u2019s answer first — short is perfect.')
      return
    }
    update((d) => ({
      ...d,
      wisdom: [
        ...d.wisdom,
        {
          id: uid(),
          question: nextQuest,
          answer: questAnswer.trim(),
          date: todayStr(),
          sample: false,
          questIndex: nextQuestIndex,
        },
      ],
    }))
    setQuestAnswer('')
    setQuestSuccess('Filed on the wisdom shelf.')
  }

  /* ---------- Recipes ---------- */
  const [recipeName, setRecipeName] = useState('')
  const [recipeText, setRecipeText] = useState('')
  const [recipePhoto, setRecipePhoto] = useState(null)
  const [recipeError, setRecipeError] = useState('')
  const [recipeSuccess, setRecipeSuccess] = useState('')
  const [pingName, setPingName] = useState('')
  const [pingDone, setPingDone] = useState({})

  const onRecipePhoto = (e) => {
    const file = e.target.files && e.target.files[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => setRecipePhoto(reader.result)
    reader.readAsDataURL(file)
  }

  const addRecipe = (e) => {
    e.preventDefault()
    setRecipeError('')
    setRecipeSuccess('')
    if (!recipeName.trim()) {
      setRecipeError('Give the recipe a name first.')
      return
    }
    update((d) => ({
      ...d,
      recipes: [
        ...d.recipes,
        {
          id: uid(),
          name: recipeName.trim(),
          text: recipeText.trim(),
          photo: recipePhoto,
          date: todayStr(),
          sample: false,
          pings: [],
        },
      ],
    }))
    setRecipeName('')
    setRecipeText('')
    setRecipePhoto(null)
    setRecipeSuccess('Recipe added to her page.')
  }

  const cookPing = (recipeId) => {
    const name = (pingName || 'Family').trim() || 'Family'
    update((d) => ({
      ...d,
      recipes: d.recipes.map((r) =>
        r.id === recipeId
          ? { ...r, pings: [...r.pings, { id: uid(), name, date: todayStr() }] }
          : r
      ),
    }))
    setPingDone((p) => ({ ...p, [recipeId]: true }))
  }

  const allPings = data.recipes.flatMap((r) =>
    r.pings.map((p) => ({ ...p, recipe: r.name }))
  )

  /* ---------- Family circle ---------- */
  const [inviteFor, setInviteFor] = useState('')
  const [inviteSuccess, setInviteSuccess] = useState('')

  const makeInvite = (e) => {
    e.preventDefault()
    update((d) => ({
      ...d,
      invites: [
        ...d.invites,
        {
          id: uid(),
          forName: inviteFor.trim() || 'Family',
          token: token(),
          date: todayStr(),
          revoked: false,
        },
      ],
    }))
    setInviteFor('')
    setInviteSuccess('Invite link made — share it with family.')
  }

  const revokeInvite = (id) =>
    update((d) => ({
      ...d,
      invites: d.invites.map((i) => (i.id === id ? { ...i, revoked: true } : i)),
    }))

  const blockInvite = (id) =>
    update((d) => ({
      ...d,
      blocked: [...d.blocked, id],
      invites: d.invites.map((i) => (i.id === id ? { ...i, revoked: true } : i)),
    }))

  /* ---------- Export ---------- */
  const [exportSuccess, setExportSuccess] = useState('')
  const exportAll = () => {
    const bundle = {
      gran: gran.name,
      exported: nowStr(),
      stories: data.stories,
      recipes: data.recipes,
      wisdom: data.wisdom,
      questions: data.questions,
      invites: data.invites,
      feedback: data.feedback,
    }
    const blob = new Blob([JSON.stringify(bundle, null, 2)], {
      type: 'application/json',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download =
      'onlygrans-' + gran.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-export.json'
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
    setExportSuccess('Your copy is downloaded. Keep it somewhere safe.')
  }

  /* ---------- Feedback ---------- */
  const [fbName, setFbName] = useState('')
  const [fbNote, setFbNote] = useState('')
  const [fbError, setFbError] = useState('')
  const [fbSaved, setFbSaved] = useState(null)

  const sendFeedback = (e) => {
    e.preventDefault()
    setFbError('')
    if (!fbNote.trim()) {
      setFbError('Tell us what\u2019s wrong first.')
      return
    }
    const saved = nowStr()
    update((d) => ({
      ...d,
      feedback: [
        ...d.feedback,
        { id: uid(), name: fbName.trim(), note: fbNote.trim(), date: saved },
      ],
    }))
    setFbNote('')
    setFbSaved(saved)
  }

  /* ---------- Consent ---------- */
  const chooseConsent = (choice) => {
    update((d) => ({ ...d, consent: choice }))
    setConsentOpen(false)
    if (choice === 'allowed') {
      setRosieSuccess('Thank you — Rosie can draft now.')
    }
  }

  /* Wipe this gran's page content (stories, recipes, wisdom, questions,
     drafts, invites, feedback, Legacy link and sign-in) and start her page
     again. Ellen restarts with her sample page; a new granny restarts
     empty. The account itself — her name and her family code — stays. */
  const deletePage = () => {
    update((d) => {
      const fresh = d.id === 'ellen-bancroft' ? seedPage() : emptyPage()
      return { ...d, ...fresh }
    })
    setDeleteArmed(false)
    setView('home')
  }

  /* ---------- Legacy of You sync link (per gran) ---------- */
  const [syncOpen, setSyncOpen] = useState(false)
  const [disconnectArmed, setDisconnectArmed] = useState(false)
  const [syncEmail, setSyncEmail] = useState('')
  const [syncEmailError, setSyncEmailError] = useState('')

  // Everything real on Gran's page that has not travelled to Legacy yet.
  // Sample rows never travel. Nothing here claims a sync has happened —
  // items only leave this list once the Legacy key is connected and the
  // send step marks them sent.
  const syncQueue = useMemo(() => {
    const sent = new Set(data.legacySyncedIds || [])
    const items = []
    data.stories.forEach((s) => {
      if (!s.sample && !sent.has(s.id)) items.push({ kind: 'story', id: s.id, label: s.title })
    })
    data.recipes.forEach((r) => {
      if (!r.sample && !sent.has(r.id)) items.push({ kind: 'recipe', id: r.id, label: r.name })
    })
    data.wisdom.forEach((w) => {
      if (!w.sample && !sent.has(w.id)) items.push({ kind: 'wisdom', id: w.id, label: w.question })
    })
    data.recipes.forEach((r) => {
      r.pings.forEach((p) => {
        if (!sent.has(p.id)) items.push({ kind: 'ping', id: p.id, label: p.name + ' cooked ' + r.name })
      })
    })
    return items
  }, [data])
  const queueByKind = (kind) => syncQueue.filter((i) => i.kind === kind).length
  const legacyLinked = !!(data.legacyLink && data.legacyLink.linked)

  const openSync = () => {
    setSyncEmail(gran ? gran.legacyEmail || '' : '')
    setSyncEmailError('')
    setSyncOpen(true)
  }

  const confirmLegacyAccount = () => {
    const email = syncEmail.trim()
    if (!email || !email.includes('@')) {
      setSyncEmailError('Her Legacy of You email needs an @ in it.')
      return
    }
    setSyncEmailError('')
    update((d) => ({
      ...d,
      legacyEmail: email,
      legacyLink: { linked: true, email, date: todayStr() },
    }))
  }
  const disconnectLegacy = () => {
    update((d) => ({ ...d, legacyLink: null }))
    setDisconnectArmed(false)
  }

  const syncBubble = gran ? (
    <SyncBubble linked={legacyLinked} waiting={syncQueue.length} onOpen={openSync} />
  ) : null
  const syncPanel = gran ? (
    <SyncPanel
      open={syncOpen}
      onClose={() => setSyncOpen(false)}
      gran={gran}
      linked={legacyLinked}
      link={data.legacyLink || {}}
      byKind={queueByKind}
      emailDraft={syncEmail}
      setEmailDraft={setSyncEmail}
      emailError={syncEmailError}
      onConfirm={confirmLegacyAccount}
      onDisconnect={disconnectLegacy}
      disconnectArmed={disconnectArmed}
      setDisconnectArmed={setDisconnectArmed}
    />
  ) : null

  /* ---------- Entry-code change (family, in Settings) ---------- */
  const [codeCurrent, setCodeCurrent] = useState('')
  const [codeNew, setCodeNew] = useState('')
  const [codeNew2, setCodeNew2] = useState('')
  const [codeError, setCodeError] = useState('')
  const [codeSuccess, setCodeSuccess] = useState('')

  const saveCode = (e) => {
    e.preventDefault()
    setCodeError('')
    setCodeSuccess('')
    if (gran.pin && codeCurrent !== gran.pin) {
      setCodeError('That’s not her current code — ask the family.')
      return
    }
    if (!/^\d{4}$/.test(codeNew)) {
      setCodeNew('')
      setCodeNew2('')
      setCodeError('The new code needs to be 4 numbers.')
      return
    }
    if (codeNew !== codeNew2) {
      setCodeError('The two new codes don’t match — type the same 4 numbers twice.')
      return
    }
    update((d) => ({ ...d, pin: codeNew }))
    setCodeCurrent('')
    setCodeNew('')
    setCodeNew2('')
    setPinBannerDismissed(true)
    setCodeSuccess('Her family code is set. Write it down or keep it in the family chat.')
  }

  /* ---------- Front door ---------- */
  const entryGran = store.grans.find((g) => g.id === entryGranId) || null

  if (!gran) {
    if (view === 'add-gran') {
      return (
        <div className="page">
          <p className="eyebrow">OnlyGrans — every granny has her own page</p>
          <h1>Add a granny</h1>
          <p>
            The family makes her page. She is the boss of her own page — her
            stories, her recipes, her wisdom, her walkie-talkie, her link to
            Legacy of You.
          </p>
          <form onSubmit={createGran}>
            <label htmlFor="add-name">Her name</label>
            <input
              id="add-name"
              type="text"
              value={addName}
              onChange={(e) => setAddName(e.target.value)}
              placeholder="Gran’s name"
            />
            <label htmlFor="add-email">Her Legacy of You email (if she has one yet)</label>
            <input
              id="add-email"
              type="text"
              value={addEmail}
              onChange={(e) => setAddEmail(e.target.value)}
              placeholder="The email on her Legacy of You account"
            />
            <p className="muted small">
              No Legacy account yet? Leave this blank — she can make one when
              she signs in, and the link gets set from the sync bubble on her
              page.
            </p>
            <label htmlFor="add-code">Her 4-digit family code</label>
            <input
              id="add-code"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              maxLength={4}
              value={addCode}
              onChange={(e) => setAddCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="4 numbers"
            />
            <label htmlFor="add-code2">Same 4 numbers again</label>
            <input
              id="add-code2"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              maxLength={4}
              value={addCode2}
              onChange={(e) => setAddCode2(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="4 numbers again"
            />
            <p className="muted small">
              The family sets this code once — write it down or keep it in
              the family chat. Gran taps these 4 numbers to open her page.
              No password for her to remember. One day this code goes away
              and her Legacy of You sign-in opens her page instead.
            </p>
            {addError && <p className="error">{addError}</p>}
            <button type="submit" className="btn">Make her page</button>
            <button type="button" className="btn secondary" onClick={() => setView('door')}>
              Back to all grannies
            </button>
          </form>
          <p className="footer">Family-only, always. No ads, no paywall — just Gran’s page and the people who love her.</p>
        </div>
      )
    }

    return (
      <div className="page">
        <p className="eyebrow">OnlyGrans — every granny has her own page</p>
        <img className="hero-img" src="/hero-kitchen-table.webp" alt="A warm kitchen table with a teapot, cups, flowers, and a stack of recipe cards in morning light" />
        <h1>Who’s cooking today?</h1>
        <p>
          Every granny has her own page, her own walkie-talkie, and her own
          link to Legacy of You. Tap her name to open her page. Family-only,
          free forever.
        </p>
        {doorNotice && <p className="error">{doorNotice}</p>}

        {entryGran ? (
          <div>
            <h2>{entryGran.name}</h2>
            <p>
              {sessionValid(entryGran)
                ? 'Signed in with Legacy — one tap and she’s in.'
                : 'How does she open her page?'}
            </p>
            <button type="button" className="btn" onClick={() => startLegacyLogin(entryGran)}>
              Log in with Legacy of You
            </button>
            {ssoInfo && <SsoComingBox onContinue={() => setSsoInfo(false)} />}
            {!ssoInfo && entryGran.pin && (
              <div>
                <h3>Or use her 4-digit family code</h3>
                <p className="muted">Gran taps her 4 numbers — no password to remember.</p>
                <PinPad value={pinDigits} onChange={setPinDigits} onComplete={tryPin} disabled={false} />
                {pinError && <p className="error">{pinError}</p>}
              </div>
            )}
            {!ssoInfo && !entryGran.pin && (
              <div>
                <p>No family code set for {firstName(entryGran)} yet — her page opens straight from here.</p>
                <button type="button" className="btn" onClick={() => enterGran(entryGran)}>
                  Open {firstName(entryGran)}’s page
                </button>
              </div>
            )}
            <p>
              <button type="button" className="btn secondary" onClick={() => { setEntryGranId(null); setSsoInfo(false); setPinDigits(''); setPinError('') }}>
                Back to all grannies
              </button>
            </p>
          </div>
        ) : (
          <div>
            {store.grans.length === 0 ? (
              <p>No grannies yet — add the first one below.</p>
            ) : (
              <div className="gran-grid">
                {store.grans.map((g) => (
                  <div className="card gran-card" key={g.id}>
                    <h3>{g.name}</h3>
                    <p className="muted small">
                      {g.stories.filter((s) => !s.sample).length} stories ·{' '}
                      {g.recipes.filter((r) => !r.sample).length} recipes ·{' '}
                      {g.wisdom.filter((w) => !w.sample).length} wisdom
                    </p>
                    <p className="small">
                      {sessionValid(g) ? (
                        <span className="success">Signed in with Legacy</span>
                      ) : g.legacyLink && g.legacyLink.linked ? (
                        <span>Legacy linked — not signed in here yet</span>
                      ) : (
                        <span className="muted">Legacy not linked yet</span>
                      )}
                    </p>
                    <button type="button" className="btn" onClick={() => openGran(g)}>
                      Open {firstName(g)}’s page
                    </button>
                  </div>
                ))}
              </div>
            )}
            <p>
              <button type="button" className="btn secondary" onClick={() => setView('add-gran')}>
                Add a granny
              </button>
            </p>
            <p className="muted small">
              In this early build, granny accounts live on this device — the
              family sets them up here, and they don’t travel to another
              phone yet. Legacy sign-in (“Log in with Legacy of You”) is
              coming next.
            </p>
          </div>
        )}
        <p className="footer">Family-only, always. No ads, no paywall — just Gran’s page and the people who love her.</p>
      </div>
    )
  }

  /* ---------- Book preview view ---------- */
  if (view === 'book') {
    const bookRecipe =
      data.recipes.find((r) => r.id === bookRecipeId) || data.recipes[0]
    return (
      <div className="page">
        <p className="eyebrow">OnlyGrans — a page of her own</p>
        <h1>The printed cookbook — a peek</h1>
        <p>
          One day this page could sit in a printed book: the recipe, Gran’s
          card, and a code to scan and hear her voice tell it. This is a
          preview of the shape.
        </p>
        <button type="button" className="btn secondary" onClick={() => setView('home')}>
          Back to Gran’s page
        </button>
        {data.recipes.length > 1 && (
          <div>
            <label htmlFor="book-recipe">Choose a recipe for the book page</label>
            <select
              id="book-recipe"
              value={bookRecipe.id}
              onChange={(e) => setBookRecipeId(e.target.value)}
            >
              {data.recipes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="card">
          <h2 style={{ border: 'none', paddingTop: 0, marginTop: 0 }}>From Gran’s kitchen</h2>
          <h3>{bookRecipe.name}</h3>
          {bookRecipe.sample && <span className="badge">Sample</span>}
          {bookRecipe.photo && (
            <img className="recipe-photo" src={bookRecipe.photo} alt={'Photo of the handwritten card for ' + bookRecipe.name} />
          )}
          <p>{bookRecipe.text || 'No words typed out yet.'}</p>
          <div className="qr-box">
            <PlaceholderQR />
            <p className="small muted">Placeholder QR code — scanning does nothing in this prototype</p>
            <p><strong>Hear Gran tell it</strong></p>
            <p className="small muted">
              Placeholder code — in the real book, scanning this plays Gran’s
              voice telling the recipe. No audio in this prototype.
            </p>
          </div>
        </div>
        <p className="footer">Family-only, always. No ads, no paywall — just Gran’s page and the people who love her.</p>
        {syncBubble}
        {syncPanel}
      </div>
    )
  }

  /* ---------- Settings view ---------- */
  if (view === 'settings') {
    return (
      <div className="page">
        <p className="eyebrow">OnlyGrans — a page of her own</p>
        <h1>Settings</h1>
        <div className="toggle" role="tablist" aria-label="Settings sections">
          {[
            ['privacy', 'Privacy'],
            ['support', 'Support'],
            ['consent', 'AI consent'],
            ['account', 'My page'],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={settingsTab === key ? 'active' : ''}
              onClick={() => setSettingsTab(key)}
            >
              {label}
            </button>
          ))}
        </div>

        {settingsTab === 'privacy' && (
          <div>
            <h2>Privacy policy</h2>
            <p className="muted">Plain words, no legal fog. Last updated December 13, 2026.</p>
            <h3>What OnlyGrans collects</h3>
            <p>
              Only what your family puts on Gran’s page: stories, recipes,
              questions for Gran, photos of handwritten recipe cards, voice
              recordings and their transcripts, feedback notes, and
              counts-only numbers (how many stories, recipes, and pieces of
              wisdom are on the page). That is all.
            </p>
            <h3>Granny accounts</h3>
            <p>
              Every granny has her own account and her own page. The family
              sets up each account on this device, with a 4-digit family
              code Gran taps to open her page — no password for her to
              remember. In this early build, accounts live on this device
              only; they don’t travel to another phone yet. “Log in with
              Legacy of You” is coming next: one login that opens her page
              here and her Legacy of You account, with no second password.
            </p>
            <h3>Who receives it</h3>
            <p>
              Rosie’s drafting is helped by an AI provider — <strong>xAI</strong>.
              When Rosie drafts from what Gran said, those words go to xAI
              for drafting only. xAI does not get your page to keep, sell, or
              advertise against. Nothing else is shared with anyone outside
              the family circle.
            </p>
            <h3>Retention and deletion</h3>
            <p>
              Everything stays on this page until the family deletes it. Use
              “Delete my page” in the My page tab to remove this device’s
              copy of Gran’s page. In this early build your page lives on
              this device only; when the family backend arrives, deletion
              will cover the server copy too, and this policy will say so
              plainly.
            </p>
            <h3>No ads, no sale of data</h3>
            <p>
              No ads. No sale of your data. No third-party ad SDKs. No
              tracking for advertising.
            </p>
            <h3>Family-only</h3>
            <p>
              This page is family-only. Nothing here is public. Family joins
              by invite link, and a link can be taken back any time.
            </p>
          </div>
        )}

        {settingsTab === 'support' && (
          <div>
            <h2>Support</h2>
            <p>
              Need a hand? Write to Jason at{' '}
              <a href="mailto:jd_ozarko@hotmail.com">jd_ozarko@hotmail.com</a>.
            </p>
            <p>
              Or use the feedback door on Gran’s page — “Something’s wrong?” —
              and your note is saved for Jason to read. In this early build,
              feedback notes are saved on this device; the delivered-to-Jason
              step comes with the backend.
            </p>
            <h3>Add to Home Screen</h3>
            <p>
              On iPhone: open this page in Safari, tap Share, then “Add to
              Home Screen”. On Android: open the browser menu and tap “Add to
              Home screen” or “Install app”. OnlyGrans then opens like an app,
              with its own icon.
            </p>
          </div>
        )}

        {settingsTab === 'consent' && (
          <div>
            <h2>Rosie and AI — your choice</h2>
            <p>
              Rosie drafts from what Gran says. To draft, she sends Gran’s
              words to our AI provider, <strong>xAI</strong>, and xAI sends a
              draft back. Nothing is sent before you say yes.
            </p>
            <p>
              <strong>Current choice:{' '}
              {data.consent === 'allowed'
                ? 'Allowed — Rosie can draft.'
                : data.consent === 'declined'
                  ? 'Not now — Rosie will not draft.'
                  : 'Not chosen yet.'}</strong>
            </p>
            <p>
              You can change your mind any time. If you take permission back,
              Rosie stops drafting from then on. Anything already filed on
              Gran’s page stays filed — taking permission back does not unfile
              it.
            </p>
            <button type="button" className="btn" onClick={() => chooseConsent('allowed')}>
              Allow Rosie to draft
            </button>
            <button type="button" className="btn secondary" onClick={() => chooseConsent('declined')}>
              Not now
            </button>

            <h3>Hear it in Gran’s own voice</h3>
            <p>
              Rosie can read Gran’s kept words back in Gran’s own voice — the
              voice she makes on her own iPhone. The voice lives on Gran’s own
              devices and travels between them through her own iCloud. Family
              cannot copy it onto their phones. Rosie only reads words Gran
              actually wrote and kept, and the spoken words cannot be saved as
              a recording.
            </p>
            <p>
              <strong>Current state:{' '}
              {personalVoice.status === 'authorized'
                ? 'Allowed — Rosie may use Gran’s voice.'
                : personalVoice.status === 'denied'
                  ? 'Not allowed.'
                  : personalVoice.status === 'unsupported'
                    ? 'Not available on this device — on the web, or no Personal Voice made yet.'
                    : 'Not chosen yet.'}</strong>
              {personalVoice.hasPersonalVoice ? ' A Personal Voice is on this phone.' : ''}
            </p>
            {isNative() && (
              <button
                type="button"
                className="btn"
                onClick={async () => {
                  const choice = await presentPersonalVoiceConsent()
                  const status = await getPersonalVoiceStatus()
                  setPersonalVoice({ ...status, choice })
                }}
              >
                Hear it in Gran’s own voice?
              </button>
            )}
            {!isNative() && (
              <p className="muted">
                This choice lives in the iPhone app. Making the voice takes
                about 15 minutes of reading out loud in the iPhone’s own
                Settings, with breaks — the full guided flow is not built yet
                (see the app’s Personal Voice notes). Saying no changes
                nothing else.
              </p>
            )}
          </div>
        )}

        {settingsTab === 'account' && (
          <div>
            <h2>My page — {gran.name}</h2>
            <h3>Your login</h3>
            {sessionValid(gran) ? (
              <div>
                <p>
                  <strong>Signed in with Legacy as {gran.legacySession.email}.</strong>{' '}
                  One login opens this page and her Legacy book.
                </p>
                <button type="button" className="btn secondary" onClick={signOutLegacy}>
                  Log out of Legacy on this device
                </button>
              </div>
            ) : (
              <div>
                <p>
                  Not signed in with Legacy yet. “Log in with Legacy of You”
                  is coming — one login, no second password. For now, her
                  login stays on this device: the 4-digit family code below.
                </p>
                <button type="button" className="btn" onClick={() => startLegacyLogin(gran)}>
                  Log in with Legacy of You
                </button>
                {ssoInfo && <SsoComingBox />}
              </div>
            )}
            <h3>{gran.pin ? 'Change' : 'Set'} {firstName(gran)}’s 4-digit family code</h3>
            <p className="muted small">
              The family sets this code once — write it down or keep it in the
              family chat. Gran taps these 4 numbers to open her page. No
              password for her to remember. One day this code goes away and
              her Legacy of You sign-in opens her page instead.
            </p>
            <form onSubmit={saveCode}>
              {gran.pin && (
                <div>
                  <label htmlFor="code-current">Her current code</label>
                  <input
                    id="code-current"
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={4}
                    value={codeCurrent}
                    onChange={(e) => setCodeCurrent(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="4 numbers"
                  />
                </div>
              )}
              <label htmlFor="code-new">New code — 4 numbers</label>
              <input
                id="code-new"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                maxLength={4}
                value={codeNew}
                onChange={(e) => setCodeNew(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="4 numbers"
              />
              <label htmlFor="code-new2">Same 4 numbers again</label>
              <input
                id="code-new2"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                maxLength={4}
                value={codeNew2}
                onChange={(e) => setCodeNew2(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="4 numbers again"
              />
              {codeError && <p className="error">{codeError}</p>}
              {codeSuccess && <p className="success">{codeSuccess}</p>}
              <button type="submit" className="btn">
                {gran.pin ? 'Change the code' : 'Set the code'}
              </button>
            </form>
            <h3>Switch granny</h3>
            <p>Leave {firstName(gran)}’s page and go back to the front door, where the family picks who’s cooking today.</p>
            <button type="button" className="btn" onClick={switchGran}>
              Switch granny
            </button>
            <h3>Legacy sync</h3>
            <p>
              The link to Legacy of You lives in the small bubble at the
              bottom of Gran’s page — “Sync your account with Legacy of
              You!” One-way only: her stories, recipes and wisdom travel
              to Legacy as drafts, her voice stays here, and nothing files
              in Legacy until someone taps Keep there.
            </p>
            <p>
              <strong>Right now: </strong>
              {legacyLinked
                ? `Linked to ${gran.name}’s Legacy life (${data.legacyLink.email}). ${syncQueue.length} ${syncQueue.length === 1 ? 'thing' : 'things'} waiting to travel — nothing has been sent yet, the sending step still needs the Legacy key from ${firstName(gran)}’s Legacy settings.`
                : 'Not linked yet — tap the bubble to connect.'}
            </p>
            <p>
              <button type="button" className="btn" onClick={() => { setView('home'); openSync() }}>
                Open the sync bubble
              </button>
            </p>
            <h3>Delete my page</h3>
            <p>
              This removes everything on {firstName(gran)}’s page — stories,
              recipes, wisdom, questions, drafts, invites, and feedback
              notes — and the Legacy link and sign-in too. Her account
              itself stays, so the family can start her page again. It
              cannot be undone on this device.
            </p>
            {!deleteArmed ? (
              <button type="button" className="btn secondary" onClick={() => setDeleteArmed(true)}>
                Delete my page
              </button>
            ) : (
              <div className="consent-box">
                <p>
                  <strong>Are you sure?</strong> This deletes this device’s
                  copy of {firstName(gran)}’s page. Take the export first if you want to
                  keep anything.
                </p>
                <button type="button" className="btn" onClick={deletePage}>
                  Yes, delete my page
                </button>
                <button type="button" className="btn secondary" onClick={() => setDeleteArmed(false)}>
                  Keep my page
                </button>
              </div>
            )}
            <h3>Remove {firstName(gran)}’s account</h3>
            <p>
              This removes {firstName(gran)}’s whole account from this device —
              her page, her family code, her Legacy link and sign-in. Take
              the export first if you want to keep anything.
            </p>
            {!removeArmed ? (
              <button type="button" className="btn secondary" onClick={() => setRemoveArmed(true)}>
                Remove {firstName(gran)}’s account
              </button>
            ) : (
              <div className="consent-box">
                <p>
                  <strong>Remove {gran.name}’s account for good?</strong>{' '}
                  Her page and everything on it goes with it.
                </p>
                <button type="button" className="btn" onClick={() => removeGran(gran.id)}>
                  Yes, remove the account
                </button>
                <button type="button" className="btn secondary" onClick={() => setRemoveArmed(false)}>
                  Keep the account
                </button>
              </div>
            )}
          </div>
        )}

        <p>
          <button type="button" className="btn secondary" onClick={() => setView('home')}>
            Back to Gran’s page
          </button>
        </p>
        <p className="footer">Family-only, always. No ads, no paywall — just Gran’s page and the people who love her.</p>
        {syncBubble}
        {syncPanel}
      </div>
    )
  }

  /* ---------- Home view — one gran's page ---------- */
  const granIntro =
    gran.id === 'ellen-bancroft'
      ? 'Jason Ozarko’s grandmother — and the inspiration for Legacy of You. This is her page: her stories, her recipes, and her wisdom, gathered by her family, in her own voice.'
      : `${gran.name}’s page: her stories, her recipes, and her wisdom, gathered by her family, in her own voice.`
  return (
    <div className="page">
      <p className="eyebrow">OnlyGrans — a page of her own</p>
      <p>
        <button type="button" className="btn quiet" onClick={switchGran}>
          ← Switch granny
        </button>
      </p>
      <img className="hero-img" src="/hero-kitchen-table.webp" alt="A warm kitchen table with a teapot, cups, flowers, and a stack of recipe cards in morning light" />
      <h1>{gran.name}</h1>
      <p>{granIntro}</p>
      {!gran.pin && !pinBannerDismissed && (
        <div className="consent-box">
          <p>
            <strong>Set {firstName(gran)}’s 4-digit family code</strong> so
            only family opens her page. The family sets it once and writes
            it down — Gran just taps the 4 numbers.
          </p>
          <button type="button" className="btn" onClick={() => { setSettingsTab('account'); setView('settings') }}>
            Set the code
          </button>
          <button type="button" className="btn secondary" onClick={() => setPinBannerDismissed(true)}>
            Not now
          </button>
        </div>
      )}
      <div className="counters">
        <div className="counter"><b>{data.stories.length}</b><span>Stories</span></div>
        <div className="counter"><b>{data.recipes.length}</b><span>Recipes</span></div>
        <div className="counter"><b>{data.wisdom.length}</b><span>Wisdom</span></div>
      </div>

      {/* For Gran */}
      <h2>For Gran</h2>
      <p>One button. Press it, talk, and your words are kept as a story on your page.</p>
      <form onSubmit={fileGranStory}>
        <button
          type="button"
          className="btn big"
          onClick={listening ? stopListening : startListening}
        >
          {listening ? 'Listening… tap to stop' : 'Press and talk'}
        </button>
        {micNote && <p className="muted">{micNote}</p>}
        <label htmlFor="gran-words">Gran’s words</label>
        <textarea
          id="gran-words"
          value={granWords}
          onChange={(e) => setGranWords(e.target.value)}
          placeholder="What Gran said — by voice, or typed here. Typing files just the same."
        />
        <label htmlFor="gran-title">Story title</label>
        <input
          id="gran-title"
          type="text"
          value={granTitle}
          onChange={(e) => setGranTitle(e.target.value)}
          placeholder="A short title for the story"
        />
        {data.questions.length > 0 && (
          <div>
            <label htmlFor="gran-question">Answering a family question? (optional)</label>
            <select
              id="gran-question"
              value={granQuestionId}
              onChange={(e) => setGranQuestionId(e.target.value)}
            >
              <option value="">No — a story of my own</option>
              {data.questions.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.question} — {q.asker}
                </option>
              ))}
            </select>
          </div>
        )}
        {granError && <p className="error">{granError}</p>}
        {granSuccess && <p className="success">{granSuccess}</p>}
        <button type="submit" className="btn">File this story on my page</button>
      </form>

      {/* Rosie */}
      <h2>Rosie</h2>
      <div className="row">
        <img className="avatar avatar-64" src="/rosie-face.webp" alt="Rosie, the friendly helper on this page" />
        <p>
          Rosie asks the next question and drafts from what Gran says. Gran
          decides — nothing files on her page without her yes.
        </p>
      </div>
      <p>
        <strong>Next question for Gran: {nextQuest || 'All ten questions answered. What a shelf.'}</strong>
      </p>
      <form onSubmit={makeDraft}>
        <div className="toggle" role="group" aria-label="Draft kind">
          <button type="button" className={rosieKind === 'story' ? 'active' : ''} onClick={() => setRosieKind('story')}>A story</button>
          <button type="button" className={rosieKind === 'wisdom' ? 'active' : ''} onClick={() => setRosieKind('wisdom')}>A wisdom answer</button>
        </div>
        <label htmlFor="rosie-title">
          {rosieKind === 'story' ? 'A title for the story' : 'The question she is answering'}
        </label>
        <input
          id="rosie-title"
          type="text"
          value={rosieTitle}
          onChange={(e) => setRosieTitle(e.target.value)}
          placeholder={rosieKind === 'story' ? 'A title for the story' : nextQuest || 'The question she is answering'}
        />
        <label htmlFor="rosie-words">What Gran said</label>
        <textarea
          id="rosie-words"
          value={rosieWords}
          onChange={(e) => setRosieWords(e.target.value)}
          placeholder="What Gran said, in her own words"
        />
        {rosieError && <p className="error">{rosieError}</p>}
        {rosieSuccess && <p className="success">{rosieSuccess}</p>}
        <button type="submit" className="btn">Make a draft for Gran to check</button>
      </form>

      {consentOpen && (
        <div className="consent-box" role="dialog" aria-label="Permission for Rosie to draft">
          <h3>Before Rosie drafts — one question</h3>
          <p>
            Rosie drafts by sending Gran’s words to our AI provider,{' '}
            <strong>xAI</strong>, and bringing a draft back. Nothing is sent
            until you say yes. You can change this any time in Settings.
          </p>
          <button type="button" className="btn" onClick={() => chooseConsent('allowed')}>Allow</button>
          <button type="button" className="btn secondary" onClick={() => chooseConsent('declined')}>Not now</button>
        </div>
      )}

      {data.drafts.length > 0 && (
        <div>
          <h3>Rosie’s drafts — waiting for Gran’s yes</h3>
          {data.drafts.map((draft) => (
            <div className="card" key={draft.id}>
              <div className="row">
                <img className="avatar avatar-36" src="/rosie-face.webp" alt="Rosie, the friendly helper on this page" />
                <strong>{draft.kind === 'story' ? 'A story' : 'A wisdom answer'}</strong>
              </div>
              <p><strong>{draft.title}</strong></p>
              <p>{draft.body}</p>
              <p className="muted small">{draft.date}</p>
              <button type="button" className="btn" onClick={() => fileDraft(draft)}>Yes — file it</button>
              <button type="button" className="btn secondary" onClick={() => discardDraft(draft.id)}>Not quite</button>
            </div>
          ))}
        </div>
      )}

      {/* Ask Gran */}
      <h2>Ask Gran</h2>
      <div className="row">
        <img className="avatar avatar-44" src="/rosie-face.webp" alt="Rosie, the friendly helper on this page" />
        <p>
          Rosie keeps the questions in order for Gran. Ask by voice or by
          text — when Gran answers, her answer files itself as a story on
          this page.
        </p>
      </div>
      <form onSubmit={sendQuestion}>
        <label htmlFor="ask-name">Your name</label>
        <input id="ask-name" type="text" value={askName} onChange={(e) => setAskName(e.target.value)} placeholder="Your name" />
        <label htmlFor="ask-question">Your question for Gran</label>
        <textarea id="ask-question" value={askQuestion} onChange={(e) => setAskQuestion(e.target.value)} placeholder="What would you like to ask Gran?" />
        <div className="toggle" role="group" aria-label="How the question was asked">
          <button type="button" className={askMode === 'typed' ? 'active' : ''} onClick={() => setAskMode('typed')}>Typed it</button>
          <button type="button" className={askMode === 'said' ? 'active' : ''} onClick={() => setAskMode('said')}>Said it out loud</button>
        </div>
        {askError && <p className="error">{askError}</p>}
        {askSuccess && <p className="success">{askSuccess}</p>}
        <button type="submit" className="btn">Send to Gran</button>
      </form>

      {data.questions.length > 0 && (
        <div>
          <h3>Waiting for Gran</h3>
          <p className="muted">Gran answers with the big button at the top — her answer files itself as a story.</p>
          {data.questions.map((q) => (
            <div className="card" key={q.id}>
              <p><strong>{q.question}</strong></p>
              <p className="muted small">
                Asked by {q.asker} · {q.mode === 'typed' ? 'typed' : 'said out loud'} · {q.date}
              </p>
              <ReportButton reported={isReported('question', q.id)} onReport={() => addReport('question', q.id)} />
            </div>
          ))}
        </div>
      )}

      {/* Her stories */}
      <h2>Her stories</h2>
      {data.stories.length === 0 ? (
        <p>No stories yet. When Gran talks, they land here.</p>
      ) : (
        data.stories.map((s) => (
          <div className="card" key={s.id}>
            {s.sample && <span className="badge">Sample</span>}
            <h3>{s.title}</h3>
            <p>{s.body}</p>
            <p className="muted small">{s.date}</p>
            <button
              type="button"
              className="btn secondary"
              onClick={() => setVoiceNote((v) => ({ ...v, [s.id]: true }))}
            >
              Hear Gran’s voice
            </button>
            {voiceNote[s.id] && (
              <p className="muted">Voice playback is a placeholder in this prototype — no audio is recorded or played yet.</p>
            )}
            <ReportButton reported={isReported('story', s.id)} onReport={() => addReport('story', s.id)} />
          </div>
        ))
      )}

      {/* Remember when */}
      <h2>Remember when…</h2>
      {latestRealStory ? (
        <p>
          Remember when Gran told “{latestRealStory.title}”? — {latestRealStory.date}
        </p>
      ) : (
        <p>Nothing here yet — ask Gran a question to start.</p>
      )}

      {/* Her recipes */}
      <h2>Her recipes</h2>
      {data.recipes.map((r) => (
        <div className="card" key={r.id}>
          {r.sample && <span className="badge">Sample</span>}
          <h3>{r.name}</h3>
          {r.photo && (
            <img className="recipe-photo" src={r.photo} alt={'Photo of the handwritten card for ' + r.name} />
          )}
          <h3>The original card</h3>
          <p>{r.photo ? 'The original card, photographed by the family.' : 'No photo yet — add one below and the original card sits here, beside the words.'}</p>
          <h3>Typed out, word for word</h3>
          <p>{r.text || 'No words typed out yet.'}</p>
          <p className="muted small">{r.date}</p>
          <div>
            <label htmlFor={'ping-' + r.id}>Cooked this dish? Tell Gran</label>
            <input
              id={'ping-' + r.id}
              type="text"
              value={pingName}
              onChange={(e) => setPingName(e.target.value)}
              placeholder="Your name"
            />
            <button type="button" className="btn" onClick={() => cookPing(r.id)}>I cooked this!</button>
            {pingDone[r.id] && <p className="success">Gran will see this on her page.</p>}
          </div>
          <ReportButton reported={isReported('recipe', r.id)} onReport={() => addReport('recipe', r.id)} />
        </div>
      ))}

      {allPings.length > 0 && (
        <div>
          <h3>From the family’s kitchens</h3>
          {allPings.map((p) => (
            <p key={p.id} className="card small">
              {p.name} cooked {p.recipe} — {p.date}
            </p>
          ))}
        </div>
      )}

      <h3>Add a recipe card</h3>
      <p>Photograph Gran’s handwritten card, then type what it says. The photo and the words stay together.</p>
      <form onSubmit={addRecipe}>
        <label htmlFor="recipe-name">Recipe name</label>
        <input id="recipe-name" type="text" value={recipeName} onChange={(e) => setRecipeName(e.target.value)} placeholder="Recipe name" />
        <label htmlFor="recipe-photo">Photo of the handwritten card</label>
        <input id="recipe-photo" type="file" accept="image/*" onChange={onRecipePhoto} />
        {recipePhoto && (
          <img className="recipe-photo" src={recipePhoto} alt="Preview of the handwritten recipe card" />
        )}
        <label htmlFor="recipe-text">What the card says</label>
        <textarea id="recipe-text" value={recipeText} onChange={(e) => setRecipeText(e.target.value)} placeholder="Type what the card says, word for word" />
        {recipeError && <p className="error">{recipeError}</p>}
        {recipeSuccess && <p className="success">{recipeSuccess}</p>}
        <button type="submit" className="btn">Add this recipe</button>
      </form>

      {/* Wisdom shelf */}
      <h2>The wisdom shelf</h2>
      <p>Short answers, one question at a time.</p>
      {data.wisdom.map((w) => (
        <div className="card" key={w.id}>
          {w.sample && <span className="badge">Sample</span>}
          <p><strong>{w.question}</strong></p>
          <p>{w.answer}</p>
          <p className="muted small">{w.date}</p>
          <ReportButton reported={isReported('wisdom', w.id)} onReport={() => addReport('wisdom', w.id)} />
        </div>
      ))}

      <h3>Gran’s Life in 10 Questions</h3>
      <p>
        {answeredQuest.size} of 10 answered — one at a time, whenever Gran feels like it.
      </p>
      <div className="progress" role="progressbar" aria-valuenow={answeredQuest.size} aria-valuemin="0" aria-valuemax="10">
        <div style={{ width: (answeredQuest.size * 10) + '%' }} />
      </div>
      {nextQuest ? (
        <form onSubmit={fileQuestAnswer}>
          <p><strong>Next question: {nextQuest}</strong></p>
          <label htmlFor="quest-answer">Gran’s answer, in her words</label>
          <textarea id="quest-answer" value={questAnswer} onChange={(e) => setQuestAnswer(e.target.value)} placeholder="Gran’s answer, in her words" />
          {questError && <p className="error">{questError}</p>}
          {questSuccess && <p className="success">{questSuccess}</p>}
          <button type="submit" className="btn">File this answer</button>
        </form>
      ) : (
        <p>All ten questions answered. What a shelf.</p>
      )}

      {/* Cookbook preview */}
      <h2>Her cookbook, in print</h2>
      <p>See how a recipe page would look in a printed book — with a code that plays Gran’s voice.</p>
      <button type="button" className="btn" onClick={() => { setBookRecipeId(data.recipes[0].id); setView('book') }}>
        Preview the book page
      </button>

      {/* Family circle */}
      <h2>Family circle</h2>
      <p>This page is family-only. Nothing here is public. Invite family with a link, and take a link back any time.</p>
      <form onSubmit={makeInvite}>
        <label htmlFor="invite-for">Who is this invite for?</label>
        <input id="invite-for" type="text" value={inviteFor} onChange={(e) => setInviteFor(e.target.value)} placeholder="Who is this invite for?" />
        <button type="submit" className="btn">Make an invite link</button>
      </form>
      {inviteSuccess && <p className="success">{inviteSuccess}</p>}
      {data.invites.length === 0 ? (
        <p className="muted">No invite links yet. Make one above to bring family in.</p>
      ) : (
        data.invites.map((inv) => (
          <div className="card" key={inv.id}>
            <p><strong>For {inv.forName}</strong></p>
            <p className="small">onlygrans.example/join/{inv.token}</p>
            <p className="muted small">
              {inv.revoked ? 'No longer works' : 'Working · made ' + inv.date}
              {data.blocked.includes(inv.id) ? ' · Blocked' : ''}
            </p>
            {!inv.revoked && (
              <span>
                <button type="button" className="btn secondary" onClick={() => revokeInvite(inv.id)}>Revoke</button>
                <button type="button" className="btn secondary" onClick={() => blockInvite(inv.id)}>Block</button>
              </span>
            )}
          </div>
        ))
      )}
      <p className="muted small">Invite links are a mock in this prototype — they show the shape, but they don’t send anything to anyone.</p>

      {/* Export */}
      <h2>Hers, to keep</h2>
      <p>Everything on this page belongs to Gran and her family. Take a full copy any time — free, forever. Nothing here is locked in.</p>
      <button type="button" className="btn" onClick={exportAll}>Keep everything — download a copy</button>
      {exportSuccess && <p className="success">{exportSuccess}</p>}

      {/* Feedback */}
      <h2>Something’s wrong?</h2>
      <p>Tell us here. Your note is saved for Jason to read.</p>
      {fbSaved ? (
        <div>
          <p className="success">Got it — your note is saved.</p>
          <p>Saved {fbSaved}. Jason will see it. Thank you for saying something.</p>
          <button type="button" className="btn secondary" onClick={() => setFbSaved(null)}>Write another note</button>
        </div>
      ) : (
        <form onSubmit={sendFeedback}>
          <label htmlFor="fb-name">Your name (if you’d like)</label>
          <input id="fb-name" type="text" value={fbName} onChange={(e) => setFbName(e.target.value)} placeholder="Your name (if you’d like)" />
          <label htmlFor="fb-note">What’s wrong?</label>
          <textarea id="fb-note" value={fbNote} onChange={(e) => setFbNote(e.target.value)} placeholder="Anything at all — a button that doesn’t work, a word that feels off." />
          {fbError && <p className="error">{fbError}</p>}
          <button type="submit" className="btn">Send the note</button>
        </form>
      )}

      <p className="footer">
        Family-only, always. No ads, no paywall — just Gran’s page and the people who love her.
        <br />
        <button type="button" className="btn quiet" onClick={() => setView('settings')}>Settings</button>
        {' · '}
        <button type="button" className="btn quiet" onClick={switchGran}>Switch granny</button>
      </p>
      {syncBubble}
      {syncPanel}
    </div>
  )
}
