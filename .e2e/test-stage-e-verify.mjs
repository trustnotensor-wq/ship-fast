// Browserless v1 needs the puppeteer 2.0 client from its own node_modules —
// point PUPPETEER_PATH at it (e.g. <browserless-src>/node_modules/puppeteer/index.js)
const puppeteer = (await import(process.env.PUPPETEER_PATH ?? 'puppeteer'))
  .default
const PROOF_DIR = new URL('../.e2e-proof/', import.meta.url).pathname
const BASE = process.env.E2E_BASE ?? 'http://100.94.97.42:3001'
const SESSION = process.env.E2E_SESSION ?? ''
const CLERK_API = 'https://api.clerk.com/v1'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const clerk = async (path, init) => {
  const response = await fetch(`${CLERK_API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}`,
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  })
  const body = await response.json().catch(() => null)
  if (!response.ok) throw new Error(`clerk ${path} ${response.status}`)
  return body
}
const BROWSERLESS_TOKEN = process.env.BROWSERLESS_TOKEN
if (!BROWSERLESS_TOKEN) throw new Error('BROWSERLESS_TOKEN env var is required')
const browser = await puppeteer.connect({
  browserWSEndpoint: `ws://100.94.97.42:3000/?token=${BROWSERLESS_TOKEN}&timeout=600000`,
  defaultViewport: { width: 1440, height: 900 },
})
const page = await browser.newPage()
const users = await clerk(`/users?email_address=e2e-live@ship-fast.ai&limit=1`)
const user = (Array.isArray(users) ? users : users.data)[0]
const sit = await clerk('/sign_in_tokens', {
  method: 'POST',
  body: JSON.stringify({ user_id: user.id, expires_in_seconds: 3600 }),
})
await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 })
await sleep(6000)
await page.evaluate((tk) => (window.__tk = tk), sit.token)
await page.evaluate(async () => {
  const c = window.Clerk
  const si = await c.client.signIn.create({
    strategy: 'ticket',
    ticket: window.__tk,
  })
  if (si.createdSessionId) await c.setActive({ session: si.createdSessionId })
})
await sleep(2000)
await page.goto(`${BASE}/generate/${SESSION}/`, {
  waitUntil: 'domcontentloaded',
  timeout: 30000,
})
await sleep(9000)

const state = await page.evaluate(() => {
  const frames = [...document.querySelectorAll('iframe')]
  const out = {
    url: location.href,
    frames: frames.length,
    headlines: [],
    bodySnippet: document.body.innerText.slice(0, 400),
  }
  for (const f of frames) {
    try {
      const doc = f.contentDocument
      if (!doc) continue
      const h1 = doc.querySelector('h1')
      out.headlines.push({
        src: (f.src || '').slice(-60),
        h1: h1 ? h1.textContent.trim().slice(0, 120) : null,
      })
    } catch (e) {
      out.headlines.push({ error: String(e).slice(0, 80) })
    }
  }
  return out
})
console.log('STATE=' + JSON.stringify(state, null, 1).slice(0, 1500))
await page.screenshot({ path: `${PROOF_DIR}95-verify-final.png` })
console.log('SHOT 95-verify-final.png')
await browser.disconnect()
