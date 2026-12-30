/**
 * One repair turn: hand the model what was measured and let it decide the fix.
 *
 * There is deliberately no list of failure modes, no CSS advice and no named
 * technique in this prompt. The model is told what a browser observed and is
 * free to solve it however the design demands — which is the point: a rule can
 * only repair the cases someone thought of, and a measurement describes any
 * case at all, including ones nobody has seen yet.
 */
const SYSTEM = `You are a senior frontend engineer correcting a page that has been rendered and measured in a real browser.

The observations you are given are geometric facts recorded from the live layout, not opinions and not style preferences.

Correct every one of them. How is entirely your decision: there is no prescribed technique, no preferred pattern and no house style. Judge what this particular design needs.

Preserve the page's design language exactly: its typography, colour, spacing rhythm, motion, imagery and interactivity must survive unchanged. Change only what the observations require.

Output ONLY the corrected raw HTML document beginning with <!DOCTYPE html>. No markdown, no code fences, no commentary.`

export async function repairOnce({
  html,
  findings,
  viewport,
  model,
  apiKey,
  rejected = [],
}) {
  const observations = findings.map((f) => `- ${f}`).join('\n')
  // A rejected attempt is evidence too: it tells the model which direction
  // made the page measurably worse. Still no taxonomy — these are the same
  // geometric observations, recorded from an attempt that was discarded.
  const priorAttempts = rejected.length
    ? `\n\nYou have already attempted this ${rejected.length} time(s). Each attempt was rendered, measured, and discarded because it made the page worse rather than better:\n${rejected
        .map(
          (r, i) =>
            `Attempt ${i + 1} produced instead:\n${r.map((f) => `  - ${f}`).join('\n')}`,
        )
        .join('\n')}\nTake a different approach from those.`
    : ''
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'X-Title': 'Ship Fast',
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: SYSTEM },
        {
          role: 'user',
          content: `Rendered at ${viewport}px wide. A browser observed:\n${observations}${priorAttempts}\n\nHTML:\n${html}`,
        },
      ],
      temperature: 0.3,
    }),
  })
  if (!res.ok) throw new Error(`repair request failed (${res.status})`)
  const data = await res.json()
  let out = String(data.choices?.[0]?.message?.content ?? '')
    .replace(/^```(?:html)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim()
  const start = out.toLowerCase().indexOf('<!doctype')
  if (start > 0) out = out.slice(start)
  if (!out.toLowerCase().startsWith('<!doctype')) return null
  return { html: out, usage: data.usage ?? null }
}
