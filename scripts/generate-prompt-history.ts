/**
 * Snapshots every committed version of the generation prompt sources for the
 * admin prompt-history page. The deployed image has no .git, so the page reads
 * this file instead of git. Run: bun run prompt-history:generate
 */
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'

// status and usage describe the current engine: update them when the wiring changes
const SOURCES = [
  {
    id: 'cinematic',
    label: 'Main writer',
    status: 'live',
    usage:
      'Writes landing, commerce, content and other sites in Latin-script languages.',
    path: 'src/features/generation/sitegen/cinematic.ts',
  },
  {
    id: 'cinematic-craft',
    label: 'Main writer craft',
    status: 'live',
    usage: 'Sent inside the main writer prompt, so it is live with it.',
    path: 'src/features/generation/sitegen/cinematic-craft.ts',
  },
  {
    id: 'decide',
    label: 'Site type picker',
    status: 'live',
    usage:
      'Runs on every generation to pick the site type. Its prompt rules only reach the fallback writer.',
    path: 'src/features/generation/sitegen/decide.ts',
  },
  {
    id: 'rubric',
    label: 'Fallback rules',
    status: 'sometimes',
    usage:
      'Used instead of the main writer for app, social, media, form, game and 3D sites, and for non-Latin languages.',
    path: 'src/features/generation/sitegen/rubric.ts',
  },
  {
    id: 'contracts',
    label: 'Fallback contracts',
    status: 'sometimes',
    usage:
      'Sent with the fallback rules, for the same sites. Picked per site by the site type picker.',
    path: 'src/features/generation/sitegen/contracts.ts',
  },
  {
    id: 'art-director',
    label: 'Art director + simple',
    status: 'unused',
    usage:
      'Never sent to the model: the current writers replaced it. History only.',
    path: 'src/features/generation/server/generation-prompts.ts',
  },
]

const OUTPUT = 'src/features/admin/server/prompt-history.generated.json'

const git = (...args: string[]): string =>
  execFileSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })

const versionsOf = (path: string) =>
  git(
    'log',
    '--follow',
    '--name-only',
    '--format=%x01%H%x09%aI%x09%s',
    '--',
    path,
  )
    .split('\x01')
    .filter(Boolean)
    .flatMap((entry) => {
      const [header, ...rest] = entry.trim().split('\n')
      const [sha, date, ...subject] = header.split('\t')
      const atPath = rest
        .map((line) => line.trim())
        .filter(Boolean)
        .at(-1)
      if (!atPath) return []
      try {
        return [
          {
            sha,
            date,
            subject: subject.join('\t'),
            content: git('show', `${sha}:${atPath}`),
          },
        ]
      } catch {
        // the commit deleted the file at this path: there is no version to show
        return []
      }
    })

const sources = SOURCES.map((source) => ({
  ...source,
  versions: versionsOf(source.path),
}))

writeFileSync(OUTPUT, `${JSON.stringify({ sources })}\n`)
console.log(
  sources.map((s) => `${s.id}: ${s.versions.length} versions`).join('\n'),
)
