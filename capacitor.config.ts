import type { CapacitorConfig } from '@capacitor/cli'

/**
 * OnlyGrans — Capacitor config.
 *
 * Bundle ID ca.onlygrans.app (Apple does not check domain ownership for a
 * bundle ID — the taken onlygrans.ca / onlygrans.com does not block this).
 * The web app is bundled locally from dist/ (no server URL, no cleartext).
 * Background cream #f7f0e3 matches the web app's theme colour.
 */
const config: CapacitorConfig = {
  appId: 'ca.onlygrans.app',
  appName: 'OnlyGrans',
  webDir: 'dist',
  backgroundColor: '#f7f0e3',
  server: {
    cleartext: false,
  },
  ios: {
    // Portrait-first. Landscape is allowed for the book preview, never forced.
    contentInset: 'automatic',
  },
}

export default config
