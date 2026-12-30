#!/usr/bin/env node
/**
 * logrocket.mjs — read LogRocket session replay data from the CLI.
 *
 * Talks to https://mcp.logrocket.com/mcp, a plain JSON-RPC-over-HTTP endpoint.
 * A script is used instead of registering an MCP server on purpose: an MCP
 * registration makes the agent client connect and load tool schemas at session
 * start (resident cost every session, used or not). Hitting the same endpoint
 * on demand costs nothing when idle.
 *
 * LogRocket exposes NO video API. `watch` is the programmatic equivalent of
 * viewing a replay: it analyses the recording and returns keyFrame screenshots
 * (1920x1080 PNG, downloadable) plus `videoTime` deep links into the replay.
 *
 * Auth: LOGROCKET_API_KEY, or ~/.config/logrocket/env  (LOGROCKET_API_KEY=...)
 * Zero dependencies. Node >= 18.
 */

import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const ENDPOINT = process.env.LOGROCKET_MCP_URL || 'https://mcp.logrocket.com/mcp';
const PROTOCOL = '2025-06-18';
const FRAME_ROOT = process.env.LOGROCKET_FRAME_DIR || join(homedir(), '.cache/logrocket-frames');

const ENVIRONMENTS = {
  staging: { secret: 'LOGROCKET_API_KEY_STAGING', project: 'ship-fast-staging', label: 'staging' },
  prod: { secret: 'LOGROCKET_API_KEY_PROD', project: 'ship-fast', label: 'production' },
  production: { secret: 'LOGROCKET_API_KEY_PROD', project: 'ship-fast', label: 'production' },
};
const DEFAULT_INFISICAL_ENV = process.env.LOGROCKET_INFISICAL_ENV || 'dev';

function die(msg, code = 1) {
  process.stderr.write(`logrocket: ${msg}\n`);
  process.exit(code);
}

let resolved = null;

function fromLocalFile(secretName) {
  try {
    const raw = readFileSync(join(homedir(), '.config/logrocket/env'), 'utf8');
    const m = raw.match(new RegExp(`^\\s*(?:export\\s+)?${secretName}\\s*=\\s*(.+)$`, 'm'));
    if (m?.[1]) return m[1].trim().replace(/^["']|["']$/g, '');
  } catch {}
  return null;
}

function findOnPath(bin) {
  return (process.env.PATH || '')
    .split(':')
    .map((d) => join(d, bin))
    .find((p) => {
      try {
        readFileSync(p);
        return true;
      } catch {
        return false;
      }
    });
}

function fromInfisical(secretName) {
  if (secretName in process.env) return process.env[secretName].trim() || null;
  const bin = findOnPath('infisical');
  if (!bin) return null;

  const args = ['run', `--env=${DEFAULT_INFISICAL_ENV}`, '--silent', '--', 'sh', '-c', `printf %s "$${secretName}"`];
  const domain = process.env.INFISICAL_DOMAIN;
  const projectId = process.env.INFISICAL_PROJECT_ID || readProjectId();
  if (domain) args.push(`--domain=${domain}`);
  if (projectId) args.push(`--projectId=${projectId}`);

  try {
    const out = execFileSync(bin, args, {
      encoding: 'utf8',
      timeout: 60000,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return out.trim() || null;
  } catch {
    return null;
  }
}

function readProjectId() {
  const candidates = [join(process.cwd(), '.infisical.json'), join(homedir(), '.infisical.json')];
  for (const f of candidates) {
    try {
      const j = JSON.parse(readFileSync(f, 'utf8'));
      return j.workspaceId || j.projectId || null;
    } catch {}
  }
  return null;
}

/**
 * Resolve the API key for a target environment. Order:
 *   1. already-injected env var (e.g. via `infisical run` or CI)
 *   2. Infisical, via the infisical CLI
 *   3. ~/.config/logrocket/env local fallback
 * The key is never stored in this repository.
 */
function apiKey(envName) {
  if (resolved) return resolved.key;
  const name = (envName || process.env.LOGROCKET_ENV || '').trim().toLowerCase();
  const target = ENVIRONMENTS[name];
  if (!target) {
    die(
      `which environment? pass --env staging|prod\n` +
        `  known: ${Object.keys(ENVIRONMENTS).join(', ')}\n` +
        `  or set LOGROCKET_ENV to pin a default.`,
    );
  }
  // Cheapest first, and Infisical last: `infisical run` can trigger an
  // interactive login, so it must only run when nothing else can answer.
  const fromEnv = process.env[target.secret]?.trim();
  const fromFile = !fromEnv ? fromLocalFile(target.secret) : null;
  const viaInfisical = !fromEnv && !fromFile ? fromInfisical(target.secret) : null;
  const key = fromEnv || fromFile || viaInfisical;
  const source = fromEnv ? 'process env' : fromFile ? 'local file' : 'infisical';
  if (process.env.LOGROCKET_DEBUG) {
    process.stderr.write(
      `[logrocket] env=${name} secret=${target.secret} source=${source} len=${key?.length ?? 0} prefix=${JSON.stringify(key?.slice(0, 14) ?? null)}\n`,
    );
  }
  if (!key) {
    die(
      `no ${target.secret} found.\n` +
        `  Ask a maintainer to add it in Infisical (project ${DEFAULT_INFISICAL_ENV}), then run:\n` +
        `    infisical login\n` +
        `  Local fallback for one-off use (never commit it):\n` +
        `    printf '${target.secret}=pat:...\\n' >> ~/.config/logrocket/env && chmod 600 ~/.config/logrocket/env`,
    );
  }
  resolved = { key, target, name, source };
  return key;
}

function envTarget(envName) {
  const name = (envName || process.env.LOGROCKET_ENV || '').trim().toLowerCase();
  return ENVIRONMENTS[name] || null;
}

let sessionId = null;

function headers() {
  const h = {
    Authorization: `Bearer ${apiKey()}`,
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  };
  if (sessionId) h['Mcp-Session-Id'] = sessionId;
  return h;
}

async function rpc(method, params) {
  const payload = JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method, params });
  const hdrs = headers();
  let res;
  try {
    res = await fetch(ENDPOINT, { method: 'POST', headers: hdrs, body: payload });
  } catch (e) {
    // Only genuine transport failures land here; credential/permission problems
    // are HTTP statuses handled below, so they must not be reported as network.
    if (e instanceof TypeError) die(`network failure reaching ${ENDPOINT}: ${e.message}`);
    throw e;
  }
  const sid = res.headers.get('mcp-session-id');
  if (sid) sessionId = sid;
  if (res.status === 401) die(`401 unauthorized on ${method} — the API key for "${resolved?.name}" is invalid or lacks access to this project`);
  if (res.status === 403) die(`403 forbidden on ${method} — the key is valid but not scoped to this project`);
  if (!res.ok) die(`HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);

  const frames = (await res.text())
    .split('\n')
    .filter((l) => l.startsWith('data:'))
    .map((l) => { try { return JSON.parse(l.slice(5).trim()); } catch { return null; } })
    .filter(Boolean);
  if (!frames.length) die('no JSON-RPC frames in response');
  return frames[0];
}

async function connect() {
  const init = await rpc('initialize', { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'logrocket-cli', version: '1.0.0' } });
  if (init.error) die(`initialize failed: ${JSON.stringify(init.error)}`);
  await fetch(ENDPOINT, { method: 'POST', headers: headers(), body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) });
  return init.result;
}

async function tool(name, args) {
  const r = await rpc('tools/call', { name, arguments: args });
  if (r.error) die(`${name}: ${JSON.stringify(r.error)}`);
  const text = (r.result.content || []).map((c) => c.text ?? '').join('\n');
  let parsed = null;
  try { parsed = JSON.parse(text); } catch {}
  if (r.result.isError && !parsed) die(`${name}: ${text}`);
  return { parsed, text };
}

function sessionRef(input, maybeId) {
  if (input && /\/s\//.test(input)) {
    const m = input.match(/\/s\/([^/?#]+)\/(\d+)/);
    if (!m) die(`could not parse session URL: ${input}`);
    return { recordingID: m[1], sessionID: Number(m[2]) };
  }
  if (!input || Number.isNaN(Number(maybeId))) {
    die('need a recordingID + sessionID, or a full session URL');
  }
  return { recordingID: input, sessionID: Number(maybeId) };
}

function replayUrl(recordingID, sessionID, videoTime) {
  const project = envTarget()?.project || 'ship-fast-staging';
  const t = videoTime ? `?t=${videoTime}` : '';
  return `https://app.logrocket.com/izp1ek/${project}/s/${recordingID}/${sessionID}${t}`;
}

function iso(ms) {
  return ms ? new Date(ms).toISOString().replace('T', ' ').slice(0, 19) + 'Z' : '?';
}

/** 'mobile' when the OS or device name says phone/tablet, else 'desktop'. */
function deviceClass(s) {
  const b = s.browserInfo || {};
  return /android|ios|iphone|ipad|mobile|tablet/i.test(`${b.os || ''} ${b.deviceName || ''} ${b.device || ''}`) ? 'mobile' : 'desktop';
}

function printSessions(list) {
  if (!list.length) return console.log('no sessions matched');
  for (const s of list) {
    const u = s.user || {};
    const b = s.browserInfo || {};
    const l = s.location || {};
    console.log(`${s.recordingID}/${s.sessionID}`);
    console.log(`  when   ${iso(s.date)}   dur ${s.durationMs ? Math.round(s.durationMs / 1000) + 's' : '?'}`);
    console.log(`  who    ${u.email || u.userID || 'anon'}${u.name ? ` (${u.name})` : ''}`);
    const form = b.deviceName || b.device || (deviceClass(s) === 'mobile' ? 'mobile (inferred from os)' : 'desktop');
    console.log(`  env    ${b.browser || '?'} ${b.browserVersion || ''} / ${b.os || '?'} / ${form}`);
    console.log(`  geo    ${[l.city, l.region, l.country].filter(Boolean).join(', ') || '?'}`);
    console.log(`  replay ${s.sessionURL}`);
    console.log('');
  }
}

async function fetchFrames(keyFrames, dir, ref) {
  mkdirSync(dir, { recursive: true });
  const manifest = [];
  for (const [i, kf] of keyFrames.entries()) {
    const entry = { index: i, timestamp: kf.timestamp, videoTime: kf.videoTime, description: kf.description, replayUrl: replayUrl(ref.recordingID, ref.sessionID, kf.videoTime) };
    try {
      const res = await fetch(kf.screenshotURL, { headers: { Authorization: `Bearer ${apiKey()}` }, redirect: 'follow' });
      if (!res.ok) { entry.error = `HTTP ${res.status}`; }
      else {
        const buf = Buffer.from(await res.arrayBuffer());
        const file = join(dir, `${String(i).padStart(2, '0')}-${kf.videoTime ?? i}.png`);
        writeFileSync(file, buf);
        entry.file = file;
        entry.bytes = buf.length;
      }
    } catch (e) { entry.error = e.message; }
    manifest.push(entry);
  }
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return manifest;
}

async function watchSessions(sessions, { maxMs = 20 * 60_000, pollMs = 5000, soft = false } = {}) {
  let { parsed, text } = await tool('watch_sessions', { sessions });
  let payload = parsed ?? { raw: text };
  const deadline = Date.now() + maxMs;
  while (payload.pendingResults?.length) {
    if (Date.now() > deadline) {
      const msg = `timed out after ${maxMs / 1000}s waiting for watch_sessions`;
      // `soft` lets a concurrent caller (sweep) keep its other batches alive.
      if (soft) throw new Error(msg);
      die(msg);
    }
    const fps = payload.pendingResults.map((p) => p.fingerprint).filter(Boolean);
    process.stderr.write(`  analysing ${fps.length} session(s)…\r`);
    if (!fps.length) break;
    await new Promise((r) => setTimeout(r, pollMs));
    ({ parsed, text } = await tool('watch_sessions', { pollForResults: true, fingerprints: fps }));
    payload = parsed ?? payload;
  }
  process.stderr.write(' '.repeat(60) + '\r');
  return payload;
}

function reportWatch(payload, { framesDir } = {}) {
  const done = payload.completedResults || [];
  if (!done.length) { console.log('no completed results'); return; }
  for (const r of done) {
    console.log(`\n${'='.repeat(74)}\n${r.recordingID}/${r.sessionID}   ok=${r.ok}`);
    if (r.error) console.log(`ERROR ${JSON.stringify(r.error)}`);
    if (r.content) console.log(`\n${r.content}`);
    const kfs = r.keyFrames || [];
    if (kfs.length) {
      console.log(`\nkeyFrames (${kfs.length}):`);
      for (const [i, k] of kfs.entries()) {
        console.log(`  [${i}] ${k.timestamp}  videoTime=${k.videoTime}`);
        console.log(`      ${k.description}`);
        console.log(`      ${replayUrl(r.recordingID, r.sessionID, k.videoTime)}`);
      }
    }
    if (framesDir && kfs.length) {
      console.log(`\n  downloading frames → ${framesDir} …`);
    }
  }
  const failed = done.filter((r) => !r.ok);
  if (failed.length) console.log(`\n${failed.length}/${done.length} session(s) could not be analysed.`);
}

async function findSessions(query, limit = 20) {
  const { parsed } = await tool('find_sessions', { query, limit });
  return { metricDefinition: parsed?.metricDefinition, sessions: parsed?.sessionDefinitions || [] };
}

/**
 * One watch_sessions call over `sessions`, optionally downloading every
 * keyFrame into `<outRoot>/<recordingID>-<sessionID>/`. Returns each completed
 * result with its frame manifest attached.
 */
async function watchBatch(sessions, { frames = false, outRoot = FRAME_ROOT, report = true, soft = false } = {}) {
  const payload = await watchSessions(sessions, { soft });
  const results = [];
  for (const r of payload.completedResults || []) {
    if (report) reportWatch({ completedResults: [r] });
    const entry = { result: r, dir: null, manifest: [] };
    if (frames && r.keyFrames?.length) {
      entry.dir = join(outRoot, `${r.recordingID}-${r.sessionID}`);
      entry.manifest = await fetchFrames(r.keyFrames, entry.dir, { recordingID: r.recordingID, sessionID: r.sessionID });
    }
    results.push(entry);
  }
  return results;
}

const SWEEP_QUESTION = [
  'Describe chronologically everything the user saw and did, screen by screen.',
  'For every screen state report:',
  '(1) the viewport width and whether the layout fits it, or is clipped, overflowing horizontally, pinch-zoomed, or rendered in desktop mode on a phone;',
  '(2) any overlapping, truncated or cut-off text or controls;',
  '(3) every modal, overlay, panel, toast, bottom bar or sign-up wall: exact heading text, whether several are stacked, and the percentage of the generated site / main content still visible behind them;',
  '(3b) every tap or click made while an overlay was open, with its location (on the overlay, on its buttons, or OUTSIDE it on the page behind) and whether anything closed or changed — a tap outside that closes nothing is a finding;',
  '(3c) how each overlay was finally removed (which control, or never), whether any overlay has no close control at all, and whether the user EVER saw the generated site unobstructed;',
  '(4) whether the user typed a prompt and submitted it, and the prompt text if legible;',
  '(5) any error, validation or toast text, quoted verbatim (e.g. a prompt rejected as random text);',
  '(6) whether a preview appeared, stayed blank, or stayed loading;',
  '(7) any control tapped or clicked repeatedly with no visible effect;',
  '(8) the exact point where the user gave up or left.',
  'Do not call striped regions a theme or redaction; describe them literally.',
].join(' ');

const SWEEP_USAGE = `usage: logrocket sweep --env <staging|prod> [--days N] [--out DIR]
                     [--exclude-email REGEX] [--exclude-city REGEX]
                     [--min-duration-ms 5000]

  Exhaustive replay sweep. Pools EVERY session in the window from several
  queries (all, last 24 h, mobile) at --limit 100 each, de-duplicates, drops
  bots (Headless browsers), internal users and too-short sessions, then watches
  ALL kept sessions with frames (batches of <=16, 3 concurrent).

  Writes:
    <out>/frames/<recordingID>-<sessionID>/   PNG keyFrames + manifest.json
    <out>/sheets/<recordingID>-<sessionID>.png contact sheet, 5 frames/row
                                              (needs ImageMagick montage;
                                              mobile = centred 600x1080 crop)
    <out>/index.json                          every kept session + prose
    <out>/summary.md                          table to work through

  Defaults: --days 7, --min-duration-ms 5000,
            --out ~/.cache/logrocket-frames/sweep-<env>-<timestamp>
  Then OPEN EVERY SHEET. The prose is a hypothesis; the frames are evidence.`;

const POOL_LIMIT = 100;
const BATCH_SIZE = 16;
const BATCH_CONCURRENCY = 3;

function compileRegex(flag, value) {
  if (value === undefined || value === true) return null;
  try { return new RegExp(String(value), 'i'); } catch (e) { die(`${flag}: invalid regex: ${e.message}`); }
}

async function mapPool(items, concurrency, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return out;
}

/** ImageMagick 6 ships `montage`; IM7-only installs expose it as `magick montage`. */
function montageCommand() {
  if (findOnPath('montage')) return { bin: 'montage', pre: [] };
  if (findOnPath('magick')) return { bin: 'magick', pre: ['montage'] };
  return null;
}

function buildSheet(im, manifest, device, file) {
  const frames = manifest.filter((m) => m.file);
  if (!frames.length) return null;
  const args = [...im.pre];
  for (const f of frames) {
    // `file[WxH+X+Y]` crops on read: the phone viewport sits centred in the
    // 1920x1080 replay canvas, so a mobile sheet keeps only that column.
    const src = device === 'mobile' ? `${f.file}[600x1080+660+0]` : f.file;
    args.push('-label', `${f.index} ${f.timestamp ?? ''}`, src);
  }
  args.push(
    '-tile', '5x',
    '-geometry', device === 'mobile' ? '300x540+4+4' : '480x270+4+4',
    '-pointsize', '14',
    '-background', '#202020',
    '-fill', '#f0f0f0',
    file,
  );
  try {
    execFileSync(im.bin, args, { stdio: ['ignore', 'ignore', 'pipe'], timeout: 120_000 });
    return file;
  } catch (e) {
    process.stderr.write(`  sheet failed for ${file}: ${String(e.stderr || e.message).slice(0, 200)}\n`);
    return null;
  }
}

const mdCell = (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();

function parseFlags(argv) {
  const flags = {};
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') { rest.push(...argv.slice(i + 1)); break; }
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) flags[key] = true;
      else { flags[key] = next; i++; }
    } else rest.push(a);
  }
  return { flags, rest };
}

const emit = (flags, obj, human) => {
  if (flags.json) console.log(JSON.stringify(obj, null, 2));
  else human();
};

const commands = {
  async doctor({ flags, rest }) {
    const envName = flags.env || rest[0];
    const target = envTarget(envName);
    const key = apiKey(envName);
    const info = await connect();
    const { parsed } = await tool('find_sessions', { query: 'any session at all', limit: 1 });
    const report = {
      environment: resolved.name,
      logrocketProject: resolved.target.project,
      secretName: resolved.target.secret,
      keyResolvedVia: resolved.source,
      keyFormat: key.slice(0, 12) + '…' + key.slice(-4),
      keyLength: key.length,
      endpoint: ENDPOINT,
      server: info.serverInfo,
      protocol: info.protocolVersion,
      apiReachable: true,
      sessionQueryWorks: Array.isArray(parsed?.sessionDefinitions),
      frameCache: FRAME_ROOT,
      node: process.version,
      availableEnvironments: Object.keys(ENVIRONMENTS),
    };
    emit(flags, report, () => {
      console.log('LogRocket CLI doctor\n');
      console.log(`  environment   ${report.environment}  →  LogRocket project "${report.logrocketProject}"`);
      console.log(`  secret        ${report.secretName}  (via ${report.keyResolvedVia})`);
      console.log(`  key           ${report.keyFormat} (len ${report.keyLength})`);
      console.log(`  endpoint      ${report.endpoint}`);
      console.log(`  server        ${report.server?.name} ${report.server?.version}`);
      console.log(`  protocol      ${report.protocol}`);
      console.log(`  api reachable ${report.apiReachable}`);
      console.log(`  sessions      ${report.sessionQueryWorks ? 'queryable' : 'FAILED'}`);
      console.log(`  frame cache   ${report.frameCache}`);
      console.log(`  environments  ${report.availableEnvironments.join(', ')}`);
      console.log(`\n  OK`);
    });
  },

  async tools({ flags }) {
    const r = await rpc('tools/list', {});
    const list = (r.result.tools || []).map((t) => ({ name: t.name, summary: (t.description || '').split('\n')[0], params: Object.keys(t.inputSchema?.properties || {}) }));
    emit(flags, list, () => {
      for (const t of list) console.log(`\n=== ${t.name}\n  ${t.summary}\n  params: ${t.params.join(', ')}`);
    });
  },

  async sessions({ flags, rest }) {
    const query = rest.join(' ');
    if (!query) die('usage: logrocket sessions "<query>" [--limit N] [--json]');
    const { metricDefinition, sessions: list } = await findSessions(query, flags.limit ? Number(flags.limit) : 20);
    emit(flags, { metricDefinition, sessions: list }, () => {
      console.log(`\nfilter: ${metricDefinition?.metricTitle || query}\n${list.length} session(s)\n`);
      printSessions(list);
    });
  },

  async watch({ flags, rest }) {
    let ref, query;
    if (rest[0] && /\/s\//.test(rest[0])) { ref = sessionRef(rest[0]); query = rest.slice(1).join(' '); }
    else { ref = sessionRef(rest[0], rest[1]); query = rest.slice(2).join(' '); }
    if (!query) query = 'Describe chronologically everything the user saw. Note any visual defect, overlay, broken element, or blocked interaction.';
    const payload = await watchSessions([{ query, ...ref }]);
    const dir = flags.frames ? flags.out || join(FRAME_ROOT, `${ref.recordingID}-${ref.sessionID}`) : null;
    reportWatch(payload, { framesDir: dir });
    if (dir) {
      const r = payload.completedResults?.[0];
      if (r?.keyFrames?.length) {
        const m = await fetchFrames(r.keyFrames, dir, ref);
        const ok = m.filter((x) => x.file).length;
        console.log(`\nsaved ${ok}/${m.length} frame(s) → ${dir}`);
        for (const x of m) console.log(`  ${x.file ?? 'MISSED'}  ${x.bytes ? x.bytes + ' bytes' : x.error}`);
        console.log(`manifest → ${join(dir, 'manifest.json')}`);
      }
    }
  },

  async 'watch-batch'({ flags, rest }) {
    const file = flags.file || flags.f || rest[0];
    if (!file) die('usage: logrocket watch-batch <file.json> [--frames] [--out DIR]\n  file.json = [{"query":"...","recordingID":"...","sessionID":0}, ...]  max 100');
    const sessions = JSON.parse(readFileSync(resolve(file), 'utf8'));
    if (!Array.isArray(sessions) || !sessions.length) die('file must be a non-empty JSON array of {query,recordingID,sessionID}');
    if (sessions.length > 100) die(`batch too large: ${sessions.length} (max 100 per call)`);
    const results = await watchBatch(sessions, { frames: !!flags.frames, outRoot: flags.out || FRAME_ROOT });
    const saved = results.filter((x) => x.dir);
    if (saved.length) {
      console.log(`\nframes:`);
      for (const s of saved) console.log(`  ${s.manifest.filter((x) => x.file).length}/${s.manifest.length}  ${s.dir}`);
    }
  },

  async sweep({ flags }) {
    const days = flags.days ? Number(flags.days) : 7;
    if (!Number.isFinite(days) || days <= 0) die('--days must be a positive number');
    const minMs = flags['min-duration-ms'] !== undefined ? Number(flags['min-duration-ms']) : 5000;
    if (!Number.isFinite(minMs) || minMs < 0) die('--min-duration-ms must be a non-negative number');
    const emailRe = compileRegex('--exclude-email', flags['exclude-email']);
    const cityRe = compileRegex('--exclude-city', flags['exclude-city']);
    const env = resolved?.name || process.env.LOGROCKET_ENV;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const out = resolve(flags.out && flags.out !== true ? String(flags.out) : join(FRAME_ROOT, `sweep-${env}-${stamp}`));
    const framesRoot = join(out, 'frames');
    const sheetsRoot = join(out, 'sheets');
    mkdirSync(framesRoot, { recursive: true });

    // 1. Pool. Several overlapping queries, because each is capped at 100 and
    //    the server-side filter is often dropped; union them and de-duplicate.
    const queries = [
      `all sessions in the last ${days} days`,
      'all sessions in the last 24 hours',
      `sessions on mobile devices in the last ${days} days`,
    ];
    const pooled = await Promise.all(queries.map((q) => findSessions(q, POOL_LIMIT)));
    const byRef = new Map();
    const truncated = [];
    for (const [i, { sessions: list }] of pooled.entries()) {
      console.log(`  query ${list.length.toString().padStart(3)}  "${queries[i]}"`);
      if (list.length >= POOL_LIMIT) truncated.push(queries[i]);
      for (const s of list) byRef.set(`${s.recordingID}/${s.sessionID}`, s);
    }
    if (truncated.length) {
      process.stderr.write(
        `\n!! POOL MAY BE TRUNCATED: ${truncated.length} quer${truncated.length > 1 ? 'ies' : 'y'} returned exactly the limit (${POOL_LIMIT}):\n` +
          truncated.map((q) => `     "${q}"\n`).join('') +
          `   Either the filter was dropped or the window holds more than ${POOL_LIMIT} sessions.\n` +
          `   This sweep is NOT exhaustive. Re-run with a smaller --days and sweep each window.\n\n`,
      );
    }

    // 2. Classify.
    const all = [...byRef.values()];
    const dropped = { bots: [], internal: [], tooShort: [] };
    const kept = [];
    for (const s of all) {
      const ref = `${s.recordingID}/${s.sessionID}`;
      const email = s.user?.email || s.user?.userID || '';
      if (/Headless/i.test(s.browserInfo?.browser || '')) dropped.bots.push(ref);
      else if ((emailRe && emailRe.test(email)) || (cityRe && cityRe.test(s.location?.city || ''))) dropped.internal.push(ref);
      else if (typeof s.durationMs === 'number' && s.durationMs < minMs) dropped.tooShort.push(ref);
      else kept.push(s);
    }
    kept.sort((a, b) => (a.date || 0) - (b.date || 0));
    const mobile = kept.filter((s) => deviceClass(s) === 'mobile').length;
    const counts = {
      total: all.length,
      bots: dropped.bots.length,
      internal: dropped.internal.length,
      tooShort: dropped.tooShort.length,
      kept: kept.length,
      mobile,
      desktop: kept.length - mobile,
    };
    console.log(
      `\npool  total ${counts.total}  bots ${counts.bots}  internal ${counts.internal}  too-short(<${minMs}ms) ${counts.tooShort}  kept ${counts.kept}` +
        `\nkept  mobile ${counts.mobile}  desktop ${counts.desktop}\n`,
    );
    if (!kept.length) { console.log('nothing to watch'); return; }

    // 3. Watch every kept session, frames included.
    const chunks = [];
    for (let i = 0; i < kept.length; i += BATCH_SIZE) chunks.push(kept.slice(i, i + BATCH_SIZE));
    let doneChunks = 0;
    const chunkResults = await mapPool(chunks, BATCH_CONCURRENCY, async (chunk, i) => {
      const batch = chunk.map((s) => ({ query: SWEEP_QUESTION, recordingID: s.recordingID, sessionID: s.sessionID }));
      try {
        const res = await watchBatch(batch, { frames: true, outRoot: framesRoot, report: false, soft: true });
        process.stderr.write(`  batch ${i + 1}/${chunks.length} done (${++doneChunks}/${chunks.length})\n`);
        return { res };
      } catch (e) {
        process.stderr.write(`  batch ${i + 1}/${chunks.length} FAILED: ${e.message}\n`);
        return { res: [], error: e.message };
      }
    });
    const watched = new Map();
    const chunkErrors = new Map();
    for (const [i, c] of chunkResults.entries()) {
      for (const x of c.res) watched.set(`${x.result.recordingID}/${x.result.sessionID}`, x);
      if (c.error) for (const s of chunks[i]) chunkErrors.set(`${s.recordingID}/${s.sessionID}`, c.error);
    }

    // 4. Contact sheets + index.
    const im = montageCommand();
    if (im) mkdirSync(sheetsRoot, { recursive: true });
    else process.stderr.write('  ImageMagick (montage) not on PATH — skipping contact sheets; open the frame PNGs directly.\n');
    const index = kept.map((s) => {
      const ref = `${s.recordingID}/${s.sessionID}`;
      const w = watched.get(ref);
      const device = deviceClass(s);
      const b = s.browserInfo || {};
      const l = s.location || {};
      const manifest = w?.manifest || [];
      const sheet = im && manifest.length ? buildSheet(im, manifest, device, join(sheetsRoot, `${s.recordingID}-${s.sessionID}.png`)) : null;
      return {
        recordingID: s.recordingID,
        sessionID: s.sessionID,
        sessionURL: s.sessionURL || replayUrl(s.recordingID, s.sessionID),
        date: iso(s.date),
        device,
        browser: [b.browser, b.browserVersion].filter(Boolean).join(' ') || null,
        os: b.os || null,
        country: l.country || null,
        city: l.city || null,
        durationMs: s.durationMs ?? null,
        frames: manifest.filter((m) => m.file).map((m) => m.file),
        framesDir: w?.dir || null,
        sheet,
        prose: w?.result?.content || null,
        error: w ? (w.result.ok === false ? JSON.stringify(w.result.error ?? 'not ok') : null) : chunkErrors.get(ref) || 'no watch result returned',
      };
    });
    const meta = { env, days, minDurationMs: minMs, queries, truncatedQueries: truncated, counts, dropped, generatedAt: new Date().toISOString() };
    writeFileSync(join(out, 'index.json'), JSON.stringify({ ...meta, sessions: index }, null, 2));

    // 5. Summary table the agent works through, sheet by sheet.
    const rows = index.map((x, i) => {
      const dur = x.durationMs != null ? `${Math.round(x.durationMs / 1000)}s` : '?';
      const where = [x.city, x.country].filter(Boolean).join(', ') || '?';
      const excerpt = x.prose ? x.prose.replace(/\s+/g, ' ').slice(0, 220) + (x.prose.length > 220 ? '…' : '') : `(${x.error})`;
      return `| ${i + 1} | [${x.recordingID}/${x.sessionID}](${x.sessionURL}) | ${x.date} | ${x.device} | ${mdCell(`${x.browser ?? '?'} / ${x.os ?? '?'}`)} | ${dur} | ${mdCell(where)} | ${x.frames.length} | ${x.sheet ? `\`${x.sheet}\`` : '—'} | ${mdCell(excerpt)} |`;
    });
    const md = [
      `# LogRocket sweep — ${env}, last ${days} days`,
      '',
      `Generated ${meta.generatedAt}. Pool: total ${counts.total}, bots ${counts.bots}, internal ${counts.internal}, too-short ${counts.tooShort}, **kept ${counts.kept}** (mobile ${counts.mobile}, desktop ${counts.desktop}).`,
      truncated.length ? `\n**WARNING: pool may be truncated** — these queries hit the ${POOL_LIMIT} limit: ${truncated.map((q) => `"${q}"`).join(', ')}.` : '',
      '',
      'Open **every** sheet below before reporting. The prose excerpt is a hypothesis; the frames are the evidence.',
      '',
      '| # | session | date | device | browser / os | dur | location | frames | sheet | prose excerpt |',
      '|---|---|---|---|---|---|---|---|---|---|',
      ...rows,
      '',
    ].join('\n');
    writeFileSync(join(out, 'summary.md'), md);

    const framed = index.filter((x) => x.frames.length).length;
    const sheets = index.filter((x) => x.sheet).length;
    console.log(`watched ${watched.size}/${kept.length}  with frames ${framed}  sheets ${sheets}`);
    const missing = index.filter((x) => x.error);
    if (missing.length) console.log(`!! ${missing.length} session(s) without a usable watch result — see "error" in index.json`);
    console.log(`\nindex   → ${join(out, 'index.json')}\nsummary → ${join(out, 'summary.md')}${sheets ? `\nsheets  → ${sheetsRoot}` : ''}`);
  },

  async net({ flags, rest }) {
    const ref = rest[0] && /\/s\//.test(rest[0]) ? sessionRef(rest[0]) : sessionRef(rest[0], rest[1]);
    const args = { ...ref };
    if (flags['url-filter']) args.urlFilter = flags['url-filter'];
    if (flags['min-status']) args.minStatus = Number(flags['min-status']);
    if (flags['max-status']) args.maxStatus = Number(flags['max-status']);
    if (flags.methods) args.methods = String(flags.methods).split(',').map((s) => s.trim().toUpperCase());
    if (flags.start) args.startTime = flags.start;
    if (flags.end) args.endTime = flags.end;
    args.offset = flags.offset ? Number(flags.offset) : 0;
    args.limit = flags.limit ? Number(flags.limit) : 100;
    const { parsed } = await tool('get_network_entries', args);
    const har = parsed?.har ?? parsed;
    const out = flags.out || join(FRAME_ROOT, `${ref.recordingID}-${ref.sessionID}.har`);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, JSON.stringify(har, null, 2));
    const shown = har?.log?.entries?.length ?? 0;
    const total = parsed?.total ?? shown;
    console.log(`${total} matching entries, wrote ${shown} → ${out}`);
    if (parsed?.har?.log?.pages) {
      console.log(`tabs in session: ${parsed.har.log.pages.length}`);
      for (const p of parsed.har.log.pages) console.log(`  ${p.id}  ${p.title || '(untitled)'}`);
    }
    // A page that exactly fills the limit is indistinguishable from a complete
    // HAR unless we say so. Never let a capped HAR read as "no failures".
    if (shown >= args.limit) {
      process.stderr.write(
        `\n!! TRUNCATED: wrote exactly the page limit (${shown}/${args.limit}).\n` +
          `   total is AT LEAST ${shown} and may be more. This HAR is INCOMPLETE.\n` +
          `   Re-run with --offset ${args.offset + shown} until a page returns fewer than ${args.limit}.\n` +
          `   Do NOT conclude "0 failures" from a truncated HAR.\n`,
      );
    } else if (total > shown) {
      console.log(`next page: --offset ${args.offset + shown}`);
    }
  },

  async issues({ flags, rest }) {
    const args = {};
    const q = rest.join(' ');
    if (q) args.query = q;
    if (flags.severity) args.severity = flags.severity;
    if (flags.statuses) args.triageStatuses = String(flags.statuses).split(',').map((s) => s.trim());
    if (flags.types) args.issueTypes = String(flags.types).split(',').map((s) => s.trim());
    if (flags.since) args.startDate = flags.since;
    if (flags.until) args.endDate = flags.until;
    if (flags.limit) args.limit = Number(flags.limit);
    const { parsed } = await tool('find_issues', args);
    const list = parsed?.issues || [];
    if (!list.length && (args.issueTypes || args.query)) {
      // LogRocket groups issues server-side; a filtered 0 usually means the
      // filter matched no existing group, NOT that the product is clean.
      process.stderr.write(
        `\n!! 0 issues matched ${args.issueTypes ? `--types ${args.issueTypes}` : ''}${args.query ? ` "${args.query}"` : ''}.\n` +
          `   That means "no existing group matched", NOT "no problems".\n` +
          `   Re-run with no --types/--query to see every group, and note that LogRocket's\n` +
          `   own UX detectors (deadClick/rageClick/errorState) routinely miss rendering\n` +
          `   and layout bugs entirely. Absence here is never evidence of absence.\n`,
      );
    }
    emit(flags, { count: list.length, issues: list }, () => {
      console.log(`\n${list.length} issue(s)\n`);
      for (const i of list) {
        const name = i.group?.name || i.description || i.title || '(unnamed group)';
        console.log(`- [${i.issueType}] ${name}`);
        console.log(`  events≈${i.eventCount ?? '?'}  platform=${i.platformType ?? '?'}  triage=${i.triageStatus ?? '?'}`);
        console.log(`  seen   ${i.earliest ?? '?'} → ${i.latest ?? '?'}`);
        for (const m of i.messages || []) {
          const bits = [m.method, m.url, m.status ? `status=${m.status}` : null].filter(Boolean);
          console.log(`  msg    ${bits.join('  ')}`);
        }
        if (i.issueDescription) console.log(`  AI     ${i.issueDescription}`);
        if (i.issueAnalysis) console.log(`  analysis ${JSON.stringify(i.issueAnalysis).slice(0, 700)}`);
        if (i.url) console.log(`  detail ${i.url}`);
        console.log('');
      }
    });
  },

  async metric({ flags, rest }) {
    const query = rest.join(' ');
    if (!query) die('usage: logrocket metric "<query>" [--limit N] [--tz Area/City]');
    const args = { query };
    if (flags.limit) args.limit = Number(flags.limit);
    if (flags.tz) args.timezone = flags.tz;
    const { parsed } = await tool('build_metric', args);
    console.log(JSON.stringify(parsed?.metricQueryResult ?? parsed, null, 2));
  },

  async ask({ flags, rest }) {
    const query = rest.join(' ');
    if (!query && !flags.chat) die('usage: logrocket ask "<question>" [--chat <id>]');
    let chatID = flags.chat;
    let poll = false;
    for (let attempt = 0; attempt < 160; attempt++) {
      const args = poll ? { chatID, pollForResult: true } : { query };
      if (flags.tz) args.timezone = flags.tz;
      const { parsed, text } = await tool('use_logrocket', args);
      const payload = parsed ?? { text };
      if (payload.chatID) chatID = payload.chatID;
      const status = payload.status || payload.result?.status;
      if (status === 'thinking') {
        process.stderr.write(`  galileo thinking… (${Math.round((attempt + 1) * 15)}s)\r`);
        poll = true;
        await new Promise((r) => setTimeout(r, 15000));
        continue;
      }
      console.log(JSON.stringify(payload, null, 2));
      return;
    }
    die('ask timed out after 40 minutes');
  },

  async url({ rest }) {
    const r = sessionRef(rest[0], rest[1]);
    console.log(`${r.recordingID} ${r.sessionID}`);
  },

  async help() {
    console.log(`logrocket — read LogRocket session replays from the CLI

  --env staging|prod        REQUIRED on every command (or set LOGROCKET_ENV).
                            Maps to LogRocket project + Infisical secret:
                              staging → ship-fast-staging, LOGROCKET_API_KEY_STAGING
                              prod    → ship-fast,          LOGROCKET_API_KEY_PROD

  doctor --env staging
        Verify secret resolution, endpoint, key, and API reachability. Run first.

  sessions --env <e> "<query>" [--limit N] [--json]
        Natural-language session search.
        e.g. "sessions on /generate with rage clicks in the last 3 days"

  watch --env <e> "<sessionURL | recordingID sessionID>" "<question>" [--frames] [--out DIR]
        Analyse a replay. Prints keyFrames with a replay deep-link per frame.
        --frames downloads the 1920x1080 PNG screenshots and a manifest.json.

  watch-batch --env <e> <file.json> [--frames] [--out DIR]
        file.json = [{"query":"...","recordingID":"...","sessionID":0}, ...]   max 100.
        One call analyses many sessions — prefer this over N watch calls.

  sweep --env <e> [--days N] [--out DIR] [--exclude-email REGEX]
        [--exclude-city REGEX] [--min-duration-ms 5000]
        Exhaustive: pool EVERY human session in the window, watch all with
        frames, build contact sheets + index.json + summary.md.
        See: sweep --help

  net --env <e> "<sessionURL | recordingID sessionID>" [--min-status N]
      [--max-status N] [--url-filter X] [--methods GET,POST]
      [--start ISO] [--end ISO] [--offset N] [--limit N] [--out file.har]
        Full HAR of the session's network traffic.

  issues --env <e> ["<query>"] [--severity severe|notSevere|any]
        [--statuses untriaged,highImpact,lowImpact,ignored]
        [--types exception,networkError,rageClick,deadClick,errorState,frustratingNetworkRequest]
        [--since ISO] [--until ISO] [--limit N]

  metric --env <e> "<query>" [--limit N] [--tz Area/City]
  ask --env <e> "<question>" [--chat <id>] [--tz Area/City]   (Galileo, slow)
  url "<sessionURL>"                                       -> "recordingID sessionID"
  tools                                                    -> upstream tool list

Credentials — resolved in this order, never stored in the repo:
  1. $LOGROCKET_API_KEY_STAGING / $LOGROCKET_API_KEY_PROD  (e.g. via \`infisical run\`)
  2. Infisical, through the \`infisical\` CLI (run \`infisical login\` once)
  3. ~/.config/logrocket/env  (mode 600, machine-local fallback)

Env
  LOGROCKET_ENV            pin the default environment
  LOGROCKET_INFISICAL_ENV  Infisical environment to read from (default: dev)
  LOGROCKET_FRAME_DIR      frame/HAR output root (default ~/.cache/logrocket-frames)
  LOGROCKET_MCP_URL        override endpoint

LogRocket has no video API. 'watch' is the programmatic equivalent — it reads
the replay and returns real screenshots of it. See references/invisible-bugs.md
for what to look for and references/recipes.md for triage workflows.`);
  },
};

commands.help.aliases = [];
commands.sweep.usage = SWEEP_USAGE;
commands.ask.aliases = ['galileo'];
commands.metric.aliases = ['build_metric'];
commands.net.aliases = ['network', 'har'];

const argv = process.argv.slice(2);
const name = argv[0];

if (!name || name === '-h' || name === '--help') { await commands.help(); process.exit(0); }

const cmd = commands[name] ?? Object.entries(commands).find(([k, v]) => v.aliases?.includes(name))?.[1];
if (!cmd) {
  process.stderr.write(`logrocket: unknown command "${name}"\n\n`);
  await commands.help();
  process.exit(1);
}

const { flags, rest } = parseFlags(argv.slice(1));

// Help never needs credentials or the network.
if (cmd === commands.help || flags.help) {
  if (flags.help && cmd.usage) console.log(cmd.usage);
  else await commands.help();
  process.exit(0);
}

if (flags.env) {
  const t = ENVIRONMENTS[String(flags.env).toLowerCase()];
  if (!t) die(`unknown --env "${flags.env}". known: ${Object.keys(ENVIRONMENTS).join(', ')}`);
  process.env.LOGROCKET_ENV = String(flags.env).toLowerCase();
} else if (name === 'doctor' && rest[0] && ENVIRONMENTS[rest[0].toLowerCase()]) {
  process.env.LOGROCKET_ENV = rest[0].toLowerCase();
  rest.shift();
} else if (name !== 'help' && !process.env.LOGROCKET_ENV) {
  die(
    `which environment? add --env staging|prod  (or export LOGROCKET_ENV)\n` +
      `  staging → LogRocket project "ship-fast-staging"\n` +
      `  prod    → LogRocket project "ship-fast"`,
  );
}

const started = Date.now();
await connect();
try {
  await cmd({ flags, rest, raw: argv.slice(1) });
} catch (e) {
  die(e?.stack || e?.message || String(e));
}
if (name !== 'help') process.stderr.write(`[${((Date.now() - started) / 1000).toFixed(1)}s]\n`);
