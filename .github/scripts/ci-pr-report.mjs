// Posts this CI run's results to the PR as ONE comment, edited in place.
//
// Why: the fix-agent daemon (ops/durable-agents) gates and repairs its PRs on
// CI, but its GitHub App has no Checks / Commit statuses / Actions permission
// and the daemon is reachable only over Tailscale, so it can neither read CI
// nor be called by CI. It CAN read PR comments, so CI relays its results here.
//
// Contract with ops/durable-agents/src/github.ts (`readCi`) — keep in sync:
//   - author: github-actions[bot]
//   - body starts with CI_REPORT_MARKER
//   - the next line is `<!-- data:<base64 JSON> -->`, JSON =
//     { version: 1, sha, runId, runAttempt, checks: [{ name, outcome, url, output }] }
//     where `sha` is the PR HEAD sha (not the merge commit) and `outcome` is
//     the job conclusion (success, failure, skipped, cancelled, timed_out, …).
// Everything after that is for humans.

const MARKER = '<!-- ship-fast-ci-report -->'
const AUTHOR = 'github-actions[bot]'
const OUTPUT_MAX_CHARS = 3000
const LOG_TAIL_LINES = 80
const OK = new Set(['success', 'neutral', 'skipped'])

const env = (name) => {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`${name} is not set`)
  return value
}

const token = env('GITHUB_TOKEN')
const repo = env('GITHUB_REPOSITORY')
const runId = env('GITHUB_RUN_ID')
const runAttempt = Number(env('GITHUB_RUN_ATTEMPT'))
const prNumber = env('PR_NUMBER')
const sha = env('HEAD_SHA')
const selfName = env('REPORT_JOB_NAME')
const serverUrl = process.env.GITHUB_SERVER_URL || 'https://github.com'

async function api(method, path, body) {
  const response = await fetch(`https://api.github.com${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!response.ok)
    throw new Error(
      `GitHub ${method} ${path}: HTTP ${response.status} ${(await response.text()).slice(0, 300)}`,
    )
  return response
}

/** The last lines of a failed job's log, timestamps stripped. Never throws. */
async function logTail(jobId) {
  try {
    const text = await (
      await api('GET', `/repos/${repo}/actions/jobs/${jobId}/logs`)
    ).text()
    const tail = text
      .split('\n')
      .slice(-LOG_TAIL_LINES)
      .map((line) => line.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z /, ''))
      .join('\n')
      .trim()
    return tail.length > OUTPUT_MAX_CHARS
      ? `…${tail.slice(-OUTPUT_MAX_CHARS)}`
      : tail
  } catch (error) {
    return `(log unavailable: ${String(error).slice(0, 200)})`
  }
}

// `filter=latest` = the latest attempt of each job, so "re-run failed jobs"
// reports the re-run result next to the jobs it reused.
const jobs = []
for (let page = 1; page <= 5; page++) {
  const body = await (
    await api(
      'GET',
      `/repos/${repo}/actions/runs/${runId}/jobs?filter=latest&per_page=100&page=${page}`,
    )
  ).json()
  jobs.push(...body.jobs)
  if (page * 100 >= body.total_count) break
}

const checks = []
for (const job of jobs) {
  if (job.name === selfName) continue
  const outcome =
    job.status === 'completed' ? (job.conclusion ?? 'unknown') : job.status
  checks.push({
    name: job.name,
    outcome,
    url: job.html_url ?? '',
    output: OK.has(outcome) ? '' : await logTail(job.id),
  })
}

const passed = checks.length > 0 && checks.every((c) => OK.has(c.outcome))
const data = Buffer.from(
  JSON.stringify({ version: 1, sha, runId: Number(runId), runAttempt, checks }),
).toString('base64')
const runUrl = `${serverUrl}/${repo}/actions/runs/${runId}/attempts/${runAttempt}`
const body = [
  MARKER,
  `<!-- data:${data} -->`,
  `**CI report** for \`${sha.slice(0, 7)}\`: ${passed ? '✅ passed' : '❌ failed'} ([run](${runUrl}))`,
  '',
  '| Check | Result |',
  '| --- | --- |',
  ...checks.map((c) => `| [${c.name}](${c.url}) | ${c.outcome} |`),
  '',
  '<sub>Read by the fix-agent pipeline (ops/durable-agents). Updated in place on every CI run.</sub>',
].join('\n')

let existing = null
for (let page = 1; page <= 10 && !existing; page++) {
  const comments = await (
    await api(
      'GET',
      `/repos/${repo}/issues/${prNumber}/comments?per_page=100&page=${page}`,
    )
  ).json()
  existing = comments.find(
    (c) => c.user?.login === AUTHOR && c.body?.startsWith(MARKER),
  )
  if (comments.length < 100) break
}

if (existing) {
  await api('PATCH', `/repos/${repo}/issues/comments/${existing.id}`, { body })
  console.log(`updated CI report comment ${existing.id} for ${sha}`)
} else {
  await api('POST', `/repos/${repo}/issues/${prNumber}/comments`, { body })
  console.log(`posted CI report comment for ${sha}`)
}
