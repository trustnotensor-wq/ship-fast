function readmeProjectName(siteSpec: any): string {
  const value = String(siteSpec?.projectName || '').trim()
  return value || 'Generated Project'
}

function readmeRoutes(siteSpec: any): string[] {
  const routes: string[] = Array.from(
    new Set(
      (siteSpec?.pages || [])
        .map((page: Record<string, unknown>) =>
          String(page?.route || '').trim(),
        )
        .filter(Boolean)
        .map((route: unknown) =>
          route === '/'
            ? '/'
            : String(route).startsWith('/')
              ? route
              : `/${route}`,
        ),
    ),
  )

  if (siteSpec?.exportOptions?.cms === 'sanity' && !routes.includes('/blog')) {
    routes.push('/blog')
  }

  if (
    siteSpec?.exportOptions?.cms === 'sanity' &&
    siteSpec?.exportOptions?.embedSanityStudio !== false &&
    !routes.includes('/studio')
  ) {
    routes.push('/studio')
  }

  if (siteSpec?.siteType === 'ecommerce') {
    if (!routes.includes('/shop')) routes.push('/shop')
    if (!routes.includes('/checkout')) routes.push('/checkout')
  }

  return routes.length ? routes : ['/']
}

function readmeTargetDetails(
  target: string,
  siteSpec: any = {},
): {
  label: string
  description: string
  commands: string[]
  notes: string[]
} {
  switch (target) {
    case 'html':
      return {
        label: 'HTML',
        description: 'static HTML, CSS, and JavaScript site',
        commands: ['python3 -m http.server 4173'],
        notes: [
          'Entry point: `index.html`',
          'Shared assets: `site.css` and `site.js`',
          'Open `http://localhost:4173` after starting the server.',
        ],
      }
    case 'react':
      return {
        label: 'React',
        description: 'Vite + React application',
        commands: [
          'bun install',
          'bun dev',
          'bun run build',
          'bun run preview',
        ],
        notes: [
          'Uses Bun (`packageManager` in `package.json`). `bun install` writes `bun.lock` — commit it for faster installs.',
          'App entry: `src/main.jsx`',
          'Routes: `src/pages/`',
          'Shared components and styling: `src/components/` and `src/styles.css`',
        ],
      }
    case 'nextjs': {
      const notes = [
        'Uses Bun (`packageManager` in `package.json`). `bun install` writes `bun.lock` — commit it for faster installs.',
        'App routes: `app/`',
        'Shared components: `components/`',
        'generated site data: `lib/site-spec.js`',
      ]
      if (siteSpec.exportOptions?.cms === 'sanity') {
        notes.push(
          'Sanity: copy `.env.example` to `.env.local`; when a session has Sanity credentials, the generated env files are pre-filled for that session, otherwise use `NEXT_PUBLIC_SANITY_*`, optional `SANITY_READ_TOKEN`, and for Studio also `SANITY_STUDIO_PROJECT_ID` / `SANITY_STUDIO_DATASET` (or reuse the same project id). Blog routes: `app/blog/`.',
        )
        if (siteSpec.exportOptions?.embedSanityStudio !== false) {
          notes.push(
            'Embedded Sanity Studio is served at `/studio` after `bun install`. Use `bun run studio` to run the copied `studio/` package standalone.',
          )
        }
      }
      if (siteSpec.siteType === 'ecommerce') {
        notes.push(
          'Medusa: run the bundled backend with `bun run medusa:dev` (see `medusa-backend/README.md`) or any Medusa v2 server; copy `.env.example.medusa` into `.env.local` and use the session-prefilled Medusa values when present, otherwise set `MEDUSA_BACKEND_URL`, `NEXT_PUBLIC_MEDUSA_BACKEND_URL`, and `NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY`. Allow your Next origin in `STORE_CORS` (`infra/medusa/README.md`). Catalog sync: `bun run sync:medusa-catalog` with a site-spec JSON file.',
        )
      }
      return {
        label: 'Next.js',
        description: 'Next.js App Router application',
        commands: ['bun install', 'bun dev', 'bun run build', 'bun run start'],
        notes,
      }
    }
    default:
      return {
        label: 'Project',
        description: 'web project',
        commands: [],
        notes: [],
      }
  }
}

export function renderProjectReadme(siteSpec: any, target: string): string {
  const projectName = readmeProjectName(siteSpec)
  const targetDetails = readmeTargetDetails(target, siteSpec)
  const routes = readmeRoutes(siteSpec)

  return `# ${projectName}

This project was generated with ShipFast as a ${targetDetails.description} export.

## Run locally

${
  targetDetails.commands.length
    ? `\`\`\`bash
${targetDetails.commands.join('\n')}
\`\`\``
    : 'Use the tooling for this target to run the project locally.'
}

## Project notes

${targetDetails.notes.map((note) => `- ${note}`).join('\n')}

## Included routes

${routes.map((route) => `- \`${route}\``).join('\n')}

## Built with ShipFast

Generate your own SaaS starter: https://ship-fast.ai
`
}
