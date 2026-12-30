// Shared browser open — playwright connects to the browserless fleet
// (BROWSERLESS_HOST + BROWSERLESS_TOKEN); local chromium is the dev fallback.
import { chromium, type Browser } from 'playwright'

export const openBrowser = async (): Promise<Browser> => {
  const host = process.env.BROWSERLESS_HOST
  const token = process.env.BROWSERLESS_TOKEN
  if (host && token) {
    const scheme =
      host.startsWith('http') || host.includes('localhost')
        ? host
        : `wss://${host}`
    const ws = scheme.replace(/^http/, 'ws')
    // browserless playwright endpoint is /chromium/playwright (verified
    // locally); /playwright 404s and bare / is the raw-CDP route.
    // browserless kills sessions ~30s in — murders the 210-frame stitch
    // mid-capture. 30min covers the longest capture + render queue.
    return chromium.connect(
      `${ws}/chromium/playwright?token=${token}&timeout=1800000`,
    )
  }
  return chromium.launch({ headless: true })
}
