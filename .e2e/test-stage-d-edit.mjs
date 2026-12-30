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
  browserWSEndpoint: `ws://100.94.97.42:3000/?token=${BROWSERLESS_TOKEN}&timeout=1800000`,
  defaultViewport: { width: 1440, height: 900 },
})
const page = await browser.newPage()
const apiLog = []
page.on('response', async (res) => {
  const u = res.url()
  if (/section-edit|inline-edit/i.test(u)) {
    apiLog.push(
      res.status() + ' ' + u.slice(u.indexOf('/api'), u.indexOf('/api') + 80),
    )
  }
})
const shot = async (name) => {
  await page.screenshot({ path: `${PROOF_DIR}${name}.png` })
  console.log(`SHOT ${name}.png`)
}

// ticket sign-in
const users = await clerk(`/users?email_address=e2e-live@ship-fast.ai&limit=1`)
const user = (Array.isArray(users) ? users : users.data)[0]
const sit = await clerk('/sign_in_tokens', {
  method: 'POST',
  body: JSON.stringify({ user_id: user.id, expires_in_seconds: 3600 }),
})
await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 })
await new Promise((r) => setTimeout(r, 6000))
await page.evaluate((tk) => (window.__tk = tk), sit.token)
await page.evaluate(async () => {
  const c = window.Clerk
  const si = await c.client.signIn.create({
    strategy: 'ticket',
    ticket: window.__tk,
  })
  if (si.createdSessionId) await c.setActive({ session: si.createdSessionId })
})
await new Promise((r) => setTimeout(r, 2000))

await page.goto(`${BASE}/generate/${SESSION}/`, {
  waitUntil: 'domcontentloaded',
  timeout: 30000,
})
await new Promise((r) => setTimeout(r, 8000))
await shot('90-session-v2-edited-headline')

// open composer
const editBtn = await page.evaluate(() => {
  const el = [...document.querySelectorAll('button, a, [role=button]')].find(
    (n) => /edit with ai/i.test(n.textContent ?? '') && !n.closest('iframe'),
  )
  if (!el) return null
  const r = el.getBoundingClientRect()
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
})
if (!editBtn) {
  await shot('91-no-edit-btn')
  throw new Error('edit button not found')
}
await page.mouse.click(editBtn.x, editBtn.y)
await sleep(3500)
await shot('91-edit-panel-open')

const editable = await page.evaluate(() => {
  const all = [
    ...document.querySelectorAll('textarea, input, [contenteditable=true]'),
  ]
  const visible = all.filter((n) => {
    const r = n.getBoundingClientRect()
    return r.width > 100 && r.height > 10 && r.y > 700
  })
  if (!visible.length) return null
  visible[0].focus()
  const r = visible[0].getBoundingClientRect()
  return {
    x: r.x + Math.min(200, r.width / 2),
    y: r.y + r.height / 2,
    tag: visible[0].tagName,
  }
})
console.log('EDITABLE=' + JSON.stringify(editable))
if (!editable) {
  await shot('92-no-editable')
  throw new Error('no editable input found in composer')
}
await page.mouse.click(editable.x, editable.y)
await sleep(800)
await page.keyboard.type(
  'Make the hero headline say "Oslo Dog Treats — Fresh from the Oven"',
  { delay: 12 },
)
await sleep(600)
await shot('92-instruction-typed')

const applyBtn = await page.evaluate(() => {
  const el = [...document.querySelectorAll('button')].find((n) =>
    /apply change/i.test(n.textContent ?? ''),
  )
  if (!el) return null
  const r = el.getBoundingClientRect()
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
})
if (!applyBtn) throw new Error('apply button not found')
await page.mouse.click(applyBtn.x, applyBtn.y)
console.log('APPLY_CLICKED')
await sleep(10000)
await shot('93-applying')

let done = null
for (let i = 0; i < 24; i++) {
  await sleep(5000)
  const st = await page.evaluate(() => ({
    body: document.body.innerText,
    applying: !!document.body.innerText.match(
      /applying|editing|working on it/i,
    ),
  }))
  const hasNew = st.body.includes('Fresh from the Oven')
  console.log(`WAIT i=${i} applying=${st.applying} hasNewHeadline=${hasNew}`)
  if (hasNew && !st.applying) {
    done = 'HEADLINE_APPLIED'
    break
  }
  if (!st.applying && i > 2 && apiLog.length) {
    done = 'SETTLED'
    break
  }
}
await sleep(3000)
await shot('94-edit-final')
console.log('EDIT_FINAL=' + (done ?? 'timeout'))
console.log('API_CALLS=' + apiLog.length)
if (apiLog.length) console.log(apiLog.slice(0, 8).join('\n'))
await browser.disconnect()
console.log('DONE stageD')
