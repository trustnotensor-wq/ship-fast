import { createHash } from 'node:crypto'
import {
  mkdir,
  open,
  readFile,
  rename,
  unlink,
  writeFile,
} from 'node:fs/promises'
import { resolve } from 'node:path'

import {
  BASE_SHARED_PROMPT_BLOCKS,
  type SharedPromptBlocks,
} from '@/features/generation/sitegen/shared-prompt'
import {
  GLOBAL_BLOCK_KEYS,
  getGlobalSynthesisSourceHashes,
  maxGlobalBlockCharacters,
  synthesizeGlobalBlocks,
  type GlobalBlockKey,
  type GlobalSynthesisResult,
  type SynthesisFeedback,
} from './global-synthesis'

// Pilot: five cases cost ~9% more tokens than ten, with half the feedback wait.
// This is a provisional synthesis cadence; proposals still require review.
const FEEDBACK_BATCH_SIZE = 5
const STATE_VERSION = 1

type StoredEvent = {
  feedback: SynthesisFeedback
  normalizedPrompt: string
  sessionId?: string
  timestamp?: string
  ordinal: number
}

type State = {
  version: number
  nextOrdinal: number
  events: StoredEvent[]
  processedEventIds: string[]
  skippedEvents: Array<{ id: string; source: string; reason: string }>
}

type CandidateCase = {
  feedback: SynthesisFeedback
  pendingEventIds: string[]
  relatedEventIds: string[]
  relatedEvents: StoredEvent[]
  firstPendingOrdinal: number
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isBlockKey = (value: unknown): value is GlobalBlockKey =>
  typeof value === 'string' && GLOBAL_BLOCK_KEYS.some((key) => key === value)

const sha256 = (value: string): string =>
  createHash('sha256').update(value).digest('hex')

const normalizePrompt = (value: string): string =>
  value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()

const parseTimestamp = (event: Record<string, unknown>): string | undefined => {
  const value =
    event.timestamp ?? event.createdAt ?? event.created_at ?? event.date
  if (typeof value !== 'string' && typeof value !== 'number') return undefined
  const parsed = typeof value === 'number' ? value : Date.parse(value)
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : undefined
}

const parseFeedbackRow = (
  value: unknown,
  index: number,
): Omit<StoredEvent, 'ordinal'> => {
  if (!isRecord(value))
    throw new Error(`feedback row ${index} must be an object`)
  const prompt = value.prompt
  const isHumanRating = 'rating' in value || 'rationale' in value
  if (isHumanRating) {
    const rating = value.rating
    const rationale = value.rationale
    if (
      typeof rating !== 'number' ||
      !Number.isFinite(rating) ||
      rating < 0 ||
      rating > 10
    ) {
      throw new Error(`human feedback row ${index} has an invalid rating`)
    }
    if (typeof prompt !== 'string' || !prompt.trim())
      throw new Error(`human feedback row ${index} has no prompt`)
    if (typeof rationale !== 'string' || !rationale.trim())
      throw new Error(`human feedback row ${index} has no rationale`)
    const sessionId =
      typeof value.sessionId === 'string' ? value.sessionId : undefined
    const explicitId =
      typeof value.id === 'string' && value.id.trim() ? value.id : undefined
    const id =
      explicitId ??
      `human-feedback-${sha256(
        JSON.stringify([
          normalizePrompt(prompt),
          sessionId ?? '',
          rating,
          rationale,
        ]),
      ).slice(0, 16)}`
    const timestamp = parseTimestamp(value)
    return {
      feedback: {
        id,
        prompt: prompt.trim(),
        score: rating,
        findings: [],
        suggestion: rationale.trim(),
        source: 'human-rating',
      },
      normalizedPrompt: normalizePrompt(prompt),
      ...(sessionId ? { sessionId } : {}),
      ...(timestamp ? { timestamp } : {}),
    }
  }
  const score = value.score
  const suggestion = value.suggestion
  const source = value.source
  const findingsValue = value.findings
  if (
    typeof prompt !== 'string' ||
    !prompt.trim() ||
    typeof score !== 'number' ||
    !Number.isFinite(score) ||
    typeof suggestion !== 'string' ||
    typeof source !== 'string' ||
    !source.trim() ||
    !Array.isArray(findingsValue)
  ) {
    throw new Error(`feedback row ${index} is missing required fields`)
  }
  const findings = findingsValue.map((finding, findingIndex) => {
    if (
      !isRecord(finding) ||
      typeof finding.directive !== 'string' ||
      typeof finding.verdict !== 'string' ||
      typeof finding.detail !== 'string'
    ) {
      throw new Error(
        `feedback row ${index} finding ${findingIndex} is malformed`,
      )
    }
    return {
      directive: finding.directive,
      verdict: finding.verdict,
      detail: finding.detail,
    }
  })
  if (!suggestion.trim() && !findings.some((finding) => finding.detail.trim()))
    throw new Error(
      `feedback row ${index} has no recommendation or substantive finding`,
    )
  const sessionId =
    typeof value.sessionId === 'string' ? value.sessionId : undefined
  const explicitId = [value.id, value.feedbackId, value.eventId].find(
    (id): id is string => typeof id === 'string' && id.trim().length > 0,
  )
  const id =
    explicitId ??
    `feedback-${sha256(
      JSON.stringify([
        normalizePrompt(prompt),
        sessionId ?? '',
        score,
        findings,
        suggestion,
        source,
      ]),
    ).slice(0, 16)}`
  const siteKind =
    typeof value.siteKind === 'string' ? value.siteKind : undefined
  return {
    feedback: {
      id,
      prompt: prompt.trim(),
      score,
      findings,
      suggestion: suggestion.trim(),
      source: source.trim(),
      ...(siteKind ? { siteKind } : {}),
    },
    normalizedPrompt: normalizePrompt(prompt),
    ...(sessionId ? { sessionId } : {}),
    ...(parseTimestamp(value) ? { timestamp: parseTimestamp(value) } : {}),
  }
}

const readFeedback = async (
  path: string,
): Promise<{
  events: Array<Omit<StoredEvent, 'ordinal'>>
  skipped: State['skippedEvents']
}> => {
  const contents = await readFile(path, 'utf8')
  let rows: unknown
  try {
    const parsed: unknown = JSON.parse(contents)
    rows = Array.isArray(parsed) ? parsed : isRecord(parsed) ? [parsed] : parsed
  } catch {
    rows = contents
      .split(/\r?\n/)
      .filter((line) => line.trim().length > 0)
      .map((line, index) => {
        try {
          return JSON.parse(line)
        } catch {
          throw new Error(`feedback JSONL row ${index + 1} is invalid JSON`)
        }
      })
  }
  if (!Array.isArray(rows) || rows.length === 0)
    throw new Error(
      'feedback input must contain a nonempty JSON array or JSONL',
    )
  const events: Array<Omit<StoredEvent, 'ordinal'>> = []
  const skipped: State['skippedEvents'] = []
  rows.forEach((row, index) => {
    if (
      isRecord(row) &&
      row.imageMayDifferFromJudged !== true &&
      ('rating' in row || 'rationale' in row) &&
      (typeof row.prompt !== 'string' ||
        !row.prompt.trim() ||
        typeof row.rationale !== 'string' ||
        !row.rationale.trim())
    ) {
      const id =
        typeof row.id === 'string' && row.id.trim()
          ? row.id
          : `human-feedback-${sha256(JSON.stringify(row)).slice(0, 16)}`
      skipped.push({
        id,
        source: 'human-rating',
        reason:
          typeof row.prompt !== 'string' || !row.prompt.trim()
            ? 'humanRatingMissingPrompt'
            : 'humanRatingMissingRationale',
      })
    } else if (isRecord(row) && row.imageMayDifferFromJudged === true) {
      const id =
        [row.id, row.feedbackId, row.eventId, row.sessionId].find(
          (candidate): candidate is string =>
            typeof candidate === 'string' && candidate.trim().length > 0,
        ) ?? `feedback-${sha256(JSON.stringify(row)).slice(0, 16)}`
      skipped.push({
        id,
        source: typeof row.source === 'string' ? row.source : 'unknown',
        reason: 'imageMayDifferFromJudged',
      })
    } else events.push(parseFeedbackRow(row, index))
  })
  return { events, skipped }
}

const skippedCounts = (
  events: State['skippedEvents'],
): Record<string, number> =>
  events.reduce<Record<string, number>>((counts, event) => {
    counts[event.reason] = (counts[event.reason] ?? 0) + 1
    return counts
  }, {})

const readState = async (path: string): Promise<State> => {
  try {
    const value: unknown = JSON.parse(await readFile(path, 'utf8'))
    if (
      !isRecord(value) ||
      value.version !== STATE_VERSION ||
      !Array.isArray(value.events) ||
      !Array.isArray(value.processedEventIds) ||
      !Array.isArray(value.skippedEvents) ||
      typeof value.nextOrdinal !== 'number'
    ) {
      throw new Error('feedback state has an unsupported shape or version')
    }
    return value as State
  } catch (error) {
    if (isRecord(error) && error.code === 'ENOENT')
      return {
        version: STATE_VERSION,
        nextOrdinal: 0,
        events: [],
        processedEventIds: [],
        skippedEvents: [],
      }
    throw error
  }
}

const writeJsonAtomic = async (path: string, value: unknown): Promise<void> => {
  const temporary = `${path}.tmp-${process.pid}-${Date.now()}`
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  await rename(temporary, path)
}

const mergeEvents = (
  state: State,
  incoming: Array<Omit<StoredEvent, 'ordinal'>>,
) => {
  const byId = new Map(state.events.map((event) => [event.feedback.id, event]))
  for (const event of incoming) {
    const previous = byId.get(event.feedback.id)
    if (previous) {
      if (JSON.stringify(previous.feedback) !== JSON.stringify(event.feedback))
        throw new Error(
          `feedback ID ${event.feedback.id} has conflicting content`,
        )
      continue
    }
    const stored: StoredEvent = { ...event, ordinal: state.nextOrdinal++ }
    state.events.push(stored)
    byId.set(stored.feedback.id, stored)
  }
}

const mergeSkippedEvents = (state: State, incoming: State['skippedEvents']) => {
  const ids = new Set(state.skippedEvents.map((event) => event.id))
  for (const event of incoming) {
    if (!ids.has(event.id)) state.skippedEvents.push(event)
    ids.add(event.id)
  }
}

const pendingCases = (state: State): CandidateCase[] => {
  const processed = new Set(state.processedEventIds)
  const groups = new Map<string, StoredEvent[]>()
  for (const event of state.events) {
    const group = groups.get(event.normalizedPrompt) ?? []
    group.push(event)
    groups.set(event.normalizedPrompt, group)
  }
  return [...groups.values()]
    .flatMap((related) => {
      const pending = related.filter(
        (event) => !processed.has(event.feedback.id),
      )
      if (pending.length === 0) return []
      const timestamps = pending.map((event) =>
        event.timestamp ? Date.parse(event.timestamp) : Number.NaN,
      )
      const sortable = timestamps.every(Number.isFinite)
      const current = [...pending]
        .sort((a, b) =>
          sortable
            ? Date.parse(a.timestamp!) - Date.parse(b.timestamp!) ||
              a.ordinal - b.ordinal
            : a.ordinal - b.ordinal,
        )
        .at(-1)!
      const sources = [
        ...new Set(pending.map((event) => event.feedback.source)),
      ]
      const aggregatedFeedback: SynthesisFeedback = {
        ...current.feedback,
        score:
          pending.reduce((total, event) => total + event.feedback.score, 0) /
          pending.length,
        findings: pending.flatMap((event) =>
          event.feedback.findings.map((finding) => ({
            ...finding,
            detail: `[${event.feedback.id}; score=${event.feedback.score}; source=${event.feedback.source}] ${finding.detail}`,
          })),
        ),
        suggestion: pending
          .map(
            (event) =>
              `[${event.feedback.id}; score=${event.feedback.score}; source=${event.feedback.source}] ${event.feedback.suggestion}`,
          )
          .join('\n'),
        source: sources.join(', '),
      }
      return [
        {
          feedback: aggregatedFeedback,
          pendingEventIds: pending.map((event) => event.feedback.id),
          relatedEventIds: related.map((event) => event.feedback.id),
          relatedEvents: related,
          firstPendingOrdinal: Math.min(
            ...pending.map((event) => event.ordinal),
          ),
        },
      ]
    })
    .sort((a, b) => a.firstPendingOrdinal - b.firstPendingOrdinal)
}

const readBlocks = (value: unknown, name: string): SharedPromptBlocks => {
  if (!isRecord(value)) throw new Error(`${name} must be an object`)
  const keys = Object.keys(value).sort()
  if (keys.join(',') !== [...GLOBAL_BLOCK_KEYS].sort().join(','))
    throw new Error(`${name} must contain exactly the five known global blocks`)
  const blocks = {} as SharedPromptBlocks
  for (const key of GLOBAL_BLOCK_KEYS) {
    const text = value[key]
    if (typeof text !== 'string' || !text.trim())
      throw new Error(`${name}.${key} must be nonempty text`)
    blocks[key] = text
  }
  return blocks
}

const hashBlocks = (blocks: SharedPromptBlocks) =>
  Object.fromEntries(
    GLOBAL_BLOCK_KEYS.map((key) => [key, sha256(blocks[key])]),
  ) as Record<GlobalBlockKey, string>

const blocksEqual = (a: SharedPromptBlocks, b: SharedPromptBlocks): boolean =>
  GLOBAL_BLOCK_KEYS.every((key) => a[key] === b[key])

const readBlockHashes = (
  value: unknown,
  name: string,
): Record<GlobalBlockKey, string> => {
  if (!isRecord(value)) throw new Error(`${name} must be an object`)
  const hashes = {} as Record<GlobalBlockKey, string>
  for (const key of GLOBAL_BLOCK_KEYS) {
    const hash = value[key]
    if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash))
      throw new Error(`${name}.${key} must be a SHA-256 hash`)
    hashes[key] = hash
  }
  if (Object.keys(value).length !== GLOBAL_BLOCK_KEYS.length)
    throw new Error(`${name} must contain exactly the five global block hashes`)
  return hashes
}

const recordsEqual = (
  a: Record<string, string>,
  b: Record<string, string>,
): boolean =>
  Object.keys(a).sort().join('\n') === Object.keys(b).sort().join('\n') &&
  Object.keys(a).every((key) => a[key] === b[key])

const validateRecordedResult = (
  value: unknown,
  selectedIds: string[],
): Record<string, unknown> => {
  if (!isRecord(value)) throw new Error('replay artifact must be an object')
  const feedbackIds = value.feedbackIds
  if (
    !Array.isArray(feedbackIds) ||
    feedbackIds.length !== selectedIds.length ||
    new Set(feedbackIds).size !== selectedIds.length ||
    selectedIds.some((id) => !feedbackIds.includes(id))
  ) {
    throw new Error('replay feedbackIds must exactly match the selected batch')
  }
  const before = readBlocks(value.beforeBlocks, 'replay.beforeBlocks')
  if (!blocksEqual(before, BASE_SHARED_PROMPT_BLOCKS))
    throw new Error(
      'replay beforeBlocks do not match current immutable baseline',
    )
  if (
    !recordsEqual(
      readBlockHashes(value.beforeBlockHashes, 'replay.beforeBlockHashes'),
      hashBlocks(before),
    )
  )
    throw new Error('replay baseline block hashes do not match beforeBlocks')
  if (!Array.isArray(value.changes))
    throw new Error('replay changes must be an array')
  const knownIds = new Set(selectedIds)
  const after = { ...before }
  const seen = new Set<GlobalBlockKey>()
  const evidence = new Set<string>()
  for (const change of value.changes) {
    if (!isRecord(change) || !isBlockKey(change.blockKey))
      throw new Error('replay has an unknown block change')
    const key = change.blockKey
    if (seen.has(key)) throw new Error(`replay duplicates block ${key}`)
    seen.add(key)
    if (typeof change.text !== 'string' || !change.text.trim())
      throw new Error(`replay ${key} replacement must be nonempty`)
    if (change.text.length > maxGlobalBlockCharacters(key, before[key]))
      throw new Error(`replay ${key} exceeds its immutable baseline budget`)
    if (!Array.isArray(change.evidenceIds) || change.evidenceIds.length === 0)
      throw new Error(`replay ${key} needs feedback evidence IDs`)
    for (const id of change.evidenceIds) {
      if (typeof id !== 'string' || !knownIds.has(id))
        throw new Error(
          `replay ${key} cites feedback outside the selected batch`,
        )
      evidence.add(id)
    }
    after[key] = change.text
  }
  if (!Array.isArray(value.evidenceIds))
    throw new Error('replay evidenceIds must be an array')
  const overall = new Set<string>()
  for (const id of value.evidenceIds) {
    if (typeof id !== 'string' || !knownIds.has(id))
      throw new Error('replay cites feedback outside the selected batch')
    overall.add(id)
  }
  if (
    seen.size > 0 &&
    (overall.size !== evidence.size ||
      [...overall].some((id) => !evidence.has(id)))
  )
    throw new Error('replay evidenceIds must cover all block evidence exactly')
  const afterBlocks = readBlocks(value.afterBlocks, 'replay.afterBlocks')
  if (!blocksEqual(after, afterBlocks))
    throw new Error('replay afterBlocks do not equal the validated changes')
  if (
    !recordsEqual(
      readBlockHashes(value.afterBlockHashes, 'replay.afterBlockHashes'),
      hashBlocks(afterBlocks),
    )
  )
    throw new Error('replay after block hashes do not match afterBlocks')
  if (value.action !== (seen.size > 0 ? 'replace' : 'keep'))
    throw new Error('replay action does not match its block changes')
  return value
}

const runTransaction = async (
  feedbackPath: string,
  stateDir: string,
  replayPath: string | undefined,
  synthesize: boolean,
): Promise<void> => {
  const feedback = await readFeedback(resolve(feedbackPath))
  const statePath = resolve(stateDir, 'state.json')
  const proposalDir = resolve(stateDir, 'proposals')
  await mkdir(proposalDir, { recursive: true })
  const state = await readState(statePath)
  const inflightPath = resolve(stateDir, 'inflight.json')
  const hasInflight = await Bun.file(inflightPath).exists()
  const inflight: unknown = hasInflight
    ? JSON.parse(await readFile(inflightPath, 'utf8'))
    : undefined
  if (
    hasInflight &&
    (!isRecord(inflight) ||
      !Array.isArray(inflight.selected) ||
      inflight.selected.length !== FEEDBACK_BATCH_SIZE ||
      !Array.isArray(inflight.consumedEventIds))
  )
    throw new Error(
      'in-flight marker has no immutable batch snapshot; preserving it for inspection',
    )
  if (!hasInflight) {
    mergeEvents(state, feedback.events)
    mergeSkippedEvents(state, feedback.skipped)
  }
  const cases = hasInflight
    ? (inflight as { selected: CandidateCase[] }).selected
    : pendingCases(state)
  const selected = cases.slice(0, FEEDBACK_BATCH_SIZE)
  await writeJsonAtomic(statePath, state)
  if (selected.length < FEEDBACK_BATCH_SIZE) {
    console.log(
      JSON.stringify(
        {
          status: cases.length === 0 ? 'no_pending_feedback' : 'buffering',
          pendingUniqueCases: cases.length,
          requiredUniqueCases: FEEDBACK_BATCH_SIZE,
          processedEvents: state.processedEventIds.length,
          storedEvents: state.events.length,
          skippedEvents: state.skippedEvents.length,
          skippedByReason: skippedCounts(state.skippedEvents),
        },
        null,
        2,
      ),
    )
    return
  }

  const selectedFeedback = selected.map((item) => item.feedback)
  const feedbackIds = selectedFeedback.map((item) => item.id)
  const consumedEventIds = selected.flatMap((item) => item.pendingEventIds)
  const batchId = `batch-${sha256(JSON.stringify([feedbackIds, hashBlocks(BASE_SHARED_PROMPT_BLOCKS)])).slice(0, 20)}`
  const proposalPath = resolve(proposalDir, `${batchId}.json`)
  if (
    hasInflight &&
    (!isRecord(inflight) ||
      inflight.batchId !== batchId ||
      JSON.stringify(inflight.feedbackIds) !== JSON.stringify(feedbackIds) ||
      JSON.stringify(inflight.consumedEventIds) !==
        JSON.stringify(consumedEventIds))
  )
    throw new Error(
      'in-flight marker does not match its immutable batch snapshot; preserving it for inspection',
    )
  const inflightMarker = {
    batchId,
    feedbackIds,
    selected,
    consumedEventIds,
    startedAt: new Date().toISOString(),
  }
  const proposalExists = await Bun.file(proposalPath).exists()
  if (proposalExists) {
    const proposal: unknown = JSON.parse(await readFile(proposalPath, 'utf8'))
    if (
      !isRecord(proposal) ||
      JSON.stringify(proposal.feedbackIds) !== JSON.stringify(feedbackIds) ||
      JSON.stringify(proposal.consumedEventIds) !==
        JSON.stringify(consumedEventIds)
    )
      throw new Error(
        'existing proposal does not match the selected feedback batch',
      )
    const persistedBefore = readBlocks(
      proposal.beforeBlocks,
      'existing proposal.beforeBlocks',
    )
    const persistedHashes = isRecord(proposal.beforeBlockHashes)
      ? Object.fromEntries(
          Object.entries(proposal.beforeBlockHashes).filter(
            (entry): entry is [string, string] => typeof entry[1] === 'string',
          ),
        )
      : {}
    if (
      !blocksEqual(persistedBefore, BASE_SHARED_PROMPT_BLOCKS) ||
      !recordsEqual(persistedHashes, hashBlocks(BASE_SHARED_PROMPT_BLOCKS))
    )
      throw new Error(
        'existing proposal baseline no longer matches the complete live blocks',
      )
    state.processedEventIds = [
      ...new Set([...state.processedEventIds, ...consumedEventIds]),
    ]
    if (hasInflight) {
      mergeEvents(state, feedback.events)
      mergeSkippedEvents(state, feedback.skipped)
    }
    await writeJsonAtomic(statePath, state)
    if (await Bun.file(inflightPath).exists()) await unlink(inflightPath)
    console.log(
      JSON.stringify(
        { status: 'already_persisted', batchId, proposalPath },
        null,
        2,
      ),
    )
    return
  }
  if (hasInflight) {
    if (!replayPath)
      throw new Error(
        `an earlier Kimi call may have been paid but has no persisted result; refusing an automatic retry. Recover only from a recorded response: bun scripts/art-director-loop/synthesize-feedback.ts --feedback=${resolve(feedbackPath)} --state=${stateDir} --replay=<recorded-result.json>`,
      )
  }

  let result: GlobalSynthesisResult | Record<string, unknown>
  let mode: 'replay' | 'synthesize'
  const currentBlocks = { ...BASE_SHARED_PROMPT_BLOCKS }
  const sourceVersionAtStart = await getGlobalSynthesisSourceHashes()
  let recordedSourceHashes: Record<string, string>
  if (replayPath) {
    mode = 'replay'
    const replayValue: unknown = JSON.parse(
      await readFile(resolve(replayPath), 'utf8'),
    )
    result = validateRecordedResult(replayValue, feedbackIds)
    if (!isRecord(replayValue) || !isRecord(replayValue.sourceHashes))
      throw new Error('replay artifact must retain its original sourceHashes')
    recordedSourceHashes = Object.fromEntries(
      Object.entries(replayValue.sourceHashes).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string',
      ),
    )
    if (
      Object.keys(recordedSourceHashes).sort().join('\n') !==
        Object.keys(sourceVersionAtStart).sort().join('\n') ||
      Object.values(recordedSourceHashes).some(
        (hash) => !/^[a-f0-9]{64}$/.test(hash),
      )
    )
      throw new Error('replay artifact sourceHashes are incomplete')
  } else {
    if (!synthesize) {
      console.log(
        JSON.stringify(
          {
            status: 'ready',
            batchId,
            feedbackIds,
            instruction:
              'rerun with --synthesize or --replay=<recorded-result.json>',
          },
          null,
          2,
        ),
      )
      return
    }
    mode = 'synthesize'
    recordedSourceHashes = sourceVersionAtStart
    await writeJsonAtomic(inflightPath, inflightMarker)
    try {
      const synthesis = await synthesizeGlobalBlocks({
        currentBlocks,
        baselineBlocks: { ...BASE_SHARED_PROMPT_BLOCKS },
        feedback: selectedFeedback,
        history: [],
      })
      result = synthesis
    } catch (error) {
      await writeJsonAtomic(resolve(proposalDir, `${batchId}.failed.json`), {
        batchId,
        feedbackIds,
        status: 'synthesis_failed',
        error: String(error),
        attempts: isRecord(error) ? error.attempts : undefined,
        recordedAt: new Date().toISOString(),
      })
      throw error
    }
  }

  const changes = result.changes
  if (!Array.isArray(changes))
    throw new Error('synthesis result has no changes array')
  if (result.action !== 'keep' && result.action !== 'replace')
    throw new Error('synthesis result has an invalid action')
  if (typeof result.rationale !== 'string' || !result.rationale.trim())
    throw new Error('synthesis result has no rationale')
  if (!Array.isArray(result.evidenceIds))
    throw new Error('synthesis result has no evidence ID array')
  const afterBlocks = { ...currentBlocks }
  for (const change of changes) {
    if (
      !isRecord(change) ||
      !isBlockKey(change.blockKey) ||
      typeof change.text !== 'string' ||
      !change.text.trim()
    )
      throw new Error(
        'synthesis result contains an invalid global block change',
      )
    afterBlocks[change.blockKey] = change.text
  }
  if ((result.action === 'keep') !== (changes.length === 0))
    throw new Error('synthesis action does not match its block changes')
  const blocks = readBlocks(afterBlocks, 'proposal.afterBlocks')
  for (const key of GLOBAL_BLOCK_KEYS) {
    if (blocks[key].length > maxGlobalBlockCharacters(key, currentBlocks[key]))
      throw new Error(`proposal ${key} exceeds its immutable baseline budget`)
  }
  const currentSourceHashes = sourceVersionAtStart
  const proposal = {
    schemaVersion: 1,
    batchId,
    status: result.action === 'keep' ? 'keep' : 'needs_review',
    mode,
    recordedAt: new Date().toISOString(),
    feedbackIds,
    consumedEventIds,
    relatedEventIdsByFeedbackId: Object.fromEntries(
      selected.map((item) => [item.feedback.id, item.relatedEventIds]),
    ),
    feedback: selectedFeedback,
    relatedFeedbackEventsByCase: Object.fromEntries(
      selected.map((item) => [
        item.feedback.id,
        item.relatedEvents.map((event) => ({
          id: event.feedback.id,
          feedback: event.feedback,
          sessionId: event.sessionId,
          timestamp: event.timestamp,
        })),
      ]),
    ),
    beforeBlocks: currentBlocks,
    afterBlocks: blocks,
    beforeBlockHashes: hashBlocks(currentBlocks),
    afterBlockHashes: hashBlocks(blocks),
    sourceHashes: currentSourceHashes,
    recordedSourceHashes,
    action: result.action,
    rationale: result.rationale,
    changes,
    evidenceIds: result.evidenceIds,
    providerResult: result,
    skippedFeedback: {
      total: state.skippedEvents.length,
      byReason: skippedCounts(state.skippedEvents),
      events: state.skippedEvents,
    },
    usageProvenance:
      mode === 'replay'
        ? 'recorded-provider-usage-no-new-call'
        : 'live-provider-result',
  }
  const sourceVersionBeforePersist = await getGlobalSynthesisSourceHashes()
  if (
    !recordsEqual(sourceVersionAtStart, sourceVersionBeforePersist) ||
    !recordsEqual(
      hashBlocks(currentBlocks),
      hashBlocks(BASE_SHARED_PROMPT_BLOCKS),
    )
  )
    throw new Error(
      'source or full baseline block hashes changed during proposal processing',
    )
  if (mode === 'replay' && !hasInflight)
    await writeJsonAtomic(inflightPath, inflightMarker)
  await writeJsonAtomic(proposalPath, proposal)
  state.processedEventIds = [
    ...new Set([...state.processedEventIds, ...consumedEventIds]),
  ]
  if (hasInflight) {
    mergeEvents(state, feedback.events)
    mergeSkippedEvents(state, feedback.skipped)
  }
  await writeJsonAtomic(statePath, state)
  await unlink(inflightPath)
  console.log(
    JSON.stringify(
      { status: proposal.status, batchId, proposalPath, feedbackIds, mode },
      null,
      2,
    ),
  )
}

const run = async (): Promise<void> => {
  const args = new Map<string, string>()
  let synthesize = false
  for (const arg of Bun.argv.slice(2)) {
    if (arg === '--synthesize') synthesize = true
    else if (arg.startsWith('--')) {
      const split = arg.indexOf('=')
      if (split < 0) throw new Error(`expected --name=value: ${arg}`)
      const name = arg.slice(2, split)
      if (!['feedback', 'state', 'replay'].includes(name))
        throw new Error(`unknown option: --${name}`)
      args.set(name, arg.slice(split + 1))
    } else throw new Error(`unexpected argument: ${arg}`)
  }
  const feedbackPath = args.get('feedback')
  const stateDir = args.get('state')
  const replayPath = args.get('replay')
  if (!feedbackPath || !stateDir)
    throw new Error(
      'usage: --feedback=<json-or-jsonl> --state=<directory> [--synthesize | --replay=<result.json>]',
    )
  if (synthesize && replayPath)
    throw new Error('choose --synthesize or --replay, not both')

  const absoluteStateDir = resolve(stateDir)
  await mkdir(absoluteStateDir, { recursive: true })
  const lockPath = resolve(absoluteStateDir, 'transaction.lock')
  let lock
  try {
    lock = await open(lockPath, 'wx')
  } catch (error) {
    if (isRecord(error) && error.code === 'EEXIST')
      throw new Error(
        `another processor owns ${lockPath}; if it crashed, inspect its PID and remove this stale lock before retrying`,
      )
    throw error
  }
  try {
    await lock.writeFile(
      `${JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() })}\n`,
    )
    await runTransaction(feedbackPath, absoluteStateDir, replayPath, synthesize)
  } finally {
    await lock.close()
    await unlink(lockPath).catch(() => undefined)
  }
}

if (import.meta.main) {
  run().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  })
}
