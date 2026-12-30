// agent — Jev drives the generated site like a user, over raw CDP.
// observe(): indexed element table (ported snapshot.js) → decide(): one Jev
// choice over action ids → act(): CDP input dispatch against the observed node.
// Console errors, exceptions, and failed requests stream in the whole time —
// the agent sees the app break exactly where a user would.
import type { CdpTarget } from './cdp.ts'
import { SNAPSHOT_SCRIPT } from './snapshot.ts'
import { choice, judge, noul, prob, pick } from './tsafe.ts'

export interface AgentAction {
  id: string
  kind: 'click' | 'fill' | 'select' | 'scroll' | 'wait'
  node?: number
  label: string
  value?: string
  delta?: number
}

export interface AgentObservation {
  url: string
  title: string
  text: string
  scroll: { y: number; height: number }
  actions: AgentAction[]
  marker: unknown
  page_key: unknown
  guards: Record<string, unknown>
  omitted_actions: number
}

export interface AgentStep {
  action: string
  note?: string
}

export interface AgentResult {
  findings: string[]
  steps: AgentStep[]
  consoleErrors: string[]
  pageErrors: string[]
  networkErrors: string[]
  actionsTaken: number
}

export class StalePage extends Error {}

// fresh(): verify the observed page hasn't changed under a pending decision —
// same guard scheme as jev-ultrafast (page marker for waits/scrolls, per-node
// guard for clicks/selects).
const GUARD_EXPR = (node: number) =>
  `(() => { const c=window.__jevFast; return c ? [c.pageKey(),c.guard(c.nodes.get(${node}))] : null; })()`
const MARKER_EXPR = `(() => { const state=${SNAPSHOT_SCRIPT}; return state?.marker ?? null; })()`

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

export const observe = async (page: CdpTarget): Promise<AgentObservation> => {
  const info = await page.evaluate<AgentObservation | null>(SNAPSHOT_SCRIPT)
  if (!info) throw new StalePage('Document is navigating')
  return info
}

const fresh = async (
  page: CdpTarget,
  obs: AgentObservation,
  action?: AgentAction,
): Promise<boolean> => {
  if (
    action &&
    (action.kind === 'click' || action.kind === 'select') &&
    action.node !== undefined
  ) {
    const current = await page
      .evaluate(GUARD_EXPR(action.node))
      .catch(() => null)
    return same(current, [obs.page_key, obs.guards[String(action.node)]])
  }
  const marker = await page.evaluate(MARKER_EXPR).catch(() => null)
  return same(marker, obs.marker)
}

const hitTest = (node: number, kind: string, value?: string) => `(() => {
  const action = ${JSON.stringify({ node, kind, value })};
  const e = window.__jevFast?.nodes.get(action.node);
  if (!e?.isConnected || e.matches(':disabled') || e.closest('[aria-disabled="true"],[inert]') ||
      !e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) return null;
  if (action.kind==='fill' && (e.readOnly || e.getAttribute('aria-readonly')==='true')) return null;
  const r=e.getBoundingClientRect(), x=r.x+r.width/2, y=r.y+r.height/2;
  if (!r.width || !r.height || x<0 || y<0 || x>=innerWidth || y>=innerHeight) return null;
  if (!e.contains(document.elementFromPoint(x,y))) return null;
  if (action.kind==='select') {
    if (e.tagName!=='SELECT' || ![...e.options].some(o=>o.value===action.value &&
        !o.disabled && !o.closest('optgroup[disabled]'))) return null;
    e.value=action.value;
    e.dispatchEvent(new Event('input',{bubbles:true}));
    e.dispatchEvent(new Event('change',{bubbles:true}));
  }
  return {x,y};
})()`

export const act = async (
  page: CdpTarget,
  obs: AgentObservation,
  action: AgentAction,
  text?: string,
): Promise<void> => {
  if (action.kind === 'wait') {
    await new Promise((r) => setTimeout(r, 100))
    return
  }
  if (action.kind === 'scroll') {
    await page.scrollBy(0, action.delta ?? 560)
    return
  }
  if (!(await fresh(page, obs, action)))
    throw new StalePage('Page changed since decision')
  if (action.node === undefined) throw new StalePage('Invalid observed node')
  const target = await page.evaluate<{ x: number; y: number } | null>(
    hitTest(action.node, action.kind, action.value),
  )
  if (target === null) throw new StalePage('Target changed or is covered')
  if (action.kind !== 'select') {
    await page.click(target.x, target.y)
    if (action.kind === 'fill' && text) {
      await page.selectAll()
      await page.type(text)
    }
  }
}

export interface AgentHooks {
  onConsole: (line: string) => void
  onPageError: (line: string) => void
  onNetworkError: (line: string) => void
}

// Wire CDP event streams → hook callbacks. Runtime.exceptionThrown covers
// uncaught errors; consoleAPICalled type error/warning covers console.error;
// Network.loadingFailed covers dead asset/api requests.
export const attachErrorStreams = (
  page: CdpTarget,
  hooks: AgentHooks,
): void => {
  page.on('Runtime.consoleAPICalled', (p) => {
    const t = String(p.type ?? '')
    if (t !== 'error' && t !== 'warning') return
    const args = (
      (p.args as Array<{ value?: unknown; description?: string }>) ?? []
    )
      .map((a) => a.value ?? a.description ?? '')
      .join(' ')
    hooks.onConsole(`${t}: ${args}`.slice(0, 300))
  })
  page.on('Runtime.exceptionThrown', (p) => {
    const d = p.exceptionDetails as
      | { text?: string; exception?: { description?: string } }
      | undefined
    hooks.onPageError(
      (d?.exception?.description ?? d?.text ?? 'exception').slice(0, 300),
    )
  })
  page.on('Network.loadingFailed', (p) => {
    hooks.onNetworkError(
      `${String(p.errorText ?? 'failed')} ${String(p.blockedReason ?? '')}`
        .trim()
        .slice(0, 200),
    )
  })
  page.on('Network.responseReceived', (p) => {
    const res = p.response as { status?: number; url?: string } | undefined
    if (res?.status && res.status >= 400)
      hooks.onNetworkError(`${res.status} ${res.url ?? ''}`.slice(0, 200))
  })
}

// decide — one Jev choice over the indexed action table. The goal keeps Jev
// oriented; the action list is semantic (labels, roles, kinds) so it picks
// like a user scanning a page, not a crawler enumerating DOM.
const decide = async (
  obs: AgentObservation,
  goal: string,
  history: AgentStep[],
): Promise<{ action: AgentAction | null; text?: string }> => {
  const options: Record<string, string> = {
    done: 'DONE — goal reached or site fully exercised',
    blocked: 'BLOCKED — cannot proceed',
    ...Object.fromEntries(
      obs.actions.map((a) => [a.id, `${a.kind} ${a.label}`.slice(0, 120)]),
    ),
  }
  const { answers } = await judge(
    {
      action: choice(
        'Pick the next action a curious user would take. Prefer unexplored controls; never repeat a scroll that found nothing.',
        options,
      ),
      text: noul(
        'Does the chosen action need generated text input (fill/typing)?',
      ),
    },
    {
      goal,
      url: obs.url,
      title: obs.title,
      visible_text: obs.text.slice(0, 3000),
      history: history.slice(-12).map((s) => s.action),
    },
  )
  const id = pick(answers.action)
  if (id === 'done' || id === 'blocked' || !id) return { action: null }
  const action = obs.actions.find((a) => a.id === id)
  if (!action) return { action: null }
  let text: string | undefined
  if (action.kind === 'fill' && prob(answers.text) > 0.5) {
    // content generation for TYPE_TEXT — small free-text call via judge noul
    // is wrong shape; reuse choice against generic inputs? Keep it simple:
    // derive text from the field's label/context deterministically.
    text = fillTextFor(action, obs)
  }
  return { action, text }
}

// Deterministic fill text — the agent needs plausible input, not prose.
const fillTextFor = (action: AgentAction, obs: AgentObservation): string => {
  const l = action.label.toLowerCase()
  if (/email/.test(l)) return 'test@ship-fast.ai'
  if (/name/.test(l)) return 'Test User'
  if (/search|query|find/.test(l))
    return obs.title.split(/[-–—|]/)[0]?.trim() || 'test'
  if (/phone|tel/.test(l)) return '+15555550100'
  if (
    /number|amount|qty|count|spin/.test(l) ||
    (action.value !== undefined && /^\d+$/.test(action.value))
  )
    return '3'
  if (/url|link|website/.test(l)) return 'https://ship-fast.ai'
  return 'test'
}

// runAgent — the loop. Jev exercises the site like a user for `steps`
// decisions; every console error, page exception, and failed request is
// collected while it acts. Findings are facts the verifier can classify.
export const runAgent = async (
  page: CdpTarget,
  goal: string,
  opts: { steps?: number } = {},
): Promise<AgentResult> => {
  const steps = opts.steps ?? 12
  const consoleErrors: string[] = []
  const pageErrors: string[] = []
  const networkErrors: string[] = []
  const findings: string[] = []
  const history: AgentStep[] = []
  attachErrorStreams(page, {
    onConsole: (l) => consoleErrors.push(l),
    onPageError: (l) => pageErrors.push(l),
    onNetworkError: (l) => networkErrors.push(l),
  })

  let actionsTaken = 0
  let obs: AgentObservation
  try {
    obs = await observe(page)
  } catch {
    findings.push(
      'agent: initial observation failed — page may be navigating or broken',
    )
    return {
      findings,
      steps: history,
      consoleErrors,
      pageErrors,
      networkErrors,
      actionsTaken,
    }
  }

  for (let i = 0; i < steps; i++) {
    const { action, text } = await decide(obs, goal, history).catch(() => ({
      action: null,
      text: undefined,
    }))
    if (!action) break
    const errsBefore = pageErrors.length + consoleErrors.length
    // outerHTML catches attribute/style mutations innerHTML misses (e.g. a
    // theme toggle setting body.style); activeElement catches focus shifts.
    const domBefore = await page
      .evaluate<string>(
        'document.documentElement.outerHTML + "|" + document.activeElement?.tagName + "|" + scrollY',
      )
      .catch(() => '0')
    try {
      await act(page, obs, action, text)
      actionsTaken++
      history.push({ action: `${action.kind} ${action.label}` })
    } catch (e) {
      if (e instanceof StalePage) {
        history.push({
          action: `${action.kind} ${action.label}`,
          note: 'stale',
        })
        try {
          obs = await observe(page)
        } catch {
          break
        }
        continue
      }
      findings.push(
        `agent: ${action.kind} "${action.label}" threw ${String(e).slice(0, 120)}`,
      )
    }
    await new Promise((r) => setTimeout(r, 400))
    // dead-action fact: clicked, nothing changed, no new errors either —
    // that's a broken control a user would hit.
    const domAfter = await page
      .evaluate<string>(
        'document.documentElement.outerHTML + "|" + document.activeElement?.tagName + "|" + scrollY',
      )
      .catch(() => '0')
    const errsAfter = pageErrors.length + consoleErrors.length
    if (
      action.kind === 'click' &&
      domAfter === domBefore &&
      errsAfter === errsBefore
    )
      findings.push(
        `agent fault: "${action.label}" click produced no DOM change and no error — dead control`,
      )
    try {
      obs = await observe(page)
    } catch {
      break
    }
  }

  for (const e of pageErrors) findings.push(`runtime: ${e}`)
  for (const e of consoleErrors) findings.push(`console: ${e}`)
  for (const e of networkErrors.slice(0, 10)) findings.push(`network: ${e}`)
  return {
    findings,
    steps: history,
    consoleErrors,
    pageErrors,
    networkErrors,
    actionsTaken,
  }
}
