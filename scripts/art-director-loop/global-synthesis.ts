import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

export * from '../../src/shared/quality/global-synthesis'

const sha256 = (value: string): string =>
  createHash('sha256').update(value).digest('hex')

export const getGlobalSynthesisSourceHashes = async (): Promise<
  Record<string, string>
> => {
  const sources = [
    'scripts/art-director-loop/global-synthesis.ts',
    'src/shared/quality/global-synthesis.ts',
    'scripts/art-director-loop/compare-synthesis-cadence.ts',
    'src/features/generation/sitegen/shared-prompt.ts',
    'src/features/generation/server/generation-runner.ts',
    'src/features/generation/sitegen/index.ts',
    'src/features/generation/sitegen/rubric.ts',
    'src/features/generation/sitegen/faults.ts',
    'src/features/generation/sitegen/contracts.ts',
    'convex/engineFeedbackWorker.ts',
    'convex/engineFeedback.ts',
    'convex/schema/engineFeedback.ts',
    'scripts/art-director-loop/promote-feedback.ts',
    'scripts/art-director-loop/feedback-proposal-overrides.ts',
    'scripts/art-director-loop/write-global-synthesis-provenance.ts',
  ]
  return Object.fromEntries(
    await Promise.all(
      sources.map(
        async (path) =>
          [
            path,
            sha256(await readFile(resolve(process.cwd(), path), 'utf8')),
          ] as const,
      ),
    ),
  )
}
