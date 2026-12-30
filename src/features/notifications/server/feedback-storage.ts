import * as fs from 'node:fs/promises'
import * as path from 'node:path'

export type FeedbackEntry = {
  id: string
  prompt: string
  sessionId: string
  rating: number
  rationale: string
  previewHtml: string
  createdAt: string
}

const FEEDBACK_JSON = '.forge/engine-feedback.json'
const FEEDBACK_MD = '.forge/engine-feedback.md'
let pendingAppend = Promise.resolve()

export const readEntries = async (): Promise<FeedbackEntry[]> => {
  try {
    const raw = await fs.readFile(FEEDBACK_JSON, 'utf-8')
    const entries: unknown = JSON.parse(raw)
    if (!Array.isArray(entries))
      throw new Error('Feedback log must be an array')
    return entries as FeedbackEntry[]
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT')
      return []
    throw error
  }
}

export const appendEntry = async (entry: FeedbackEntry) => {
  // Serialize submissions in this server process; shared storage across
  // multiple replicas still needs a durable database transaction.
  const append = pendingAppend.then(async () => {
    await fs.mkdir(path.dirname(FEEDBACK_JSON), { recursive: true })

    const entries = await readEntries()
    entries.push(entry)
    const temporary = `${FEEDBACK_JSON}.${process.pid}.tmp`
    await fs.writeFile(temporary, JSON.stringify(entries, null, 2))
    await fs.rename(temporary, FEEDBACK_JSON)

    const mdBlock = [
      '',
      '---',
      '',
      `### ${entry.createdAt} | Rating: ${entry.rating}/10`,
      '',
      `**Prompt:** ${entry.prompt}`,
      '',
      `**Rationale:** ${entry.rationale}`,
      '',
      `**Session:** \`${entry.sessionId}\``,
      '',
    ].join('\n')

    try {
      await fs.access(FEEDBACK_MD)
    } catch {
      await fs.writeFile(
        FEEDBACK_MD,
        '# Engine v1 Feedback Log\n\nCollected feedback for engine improvement.\n',
      )
    }

    await fs.appendFile(FEEDBACK_MD, mdBlock)
  })
  pendingAppend = append.catch(() => undefined)
  await append
}
