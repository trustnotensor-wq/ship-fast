# Ship Fast

Prompt-to-website app built with TanStack Start, Convex, Clerk, and the local
Ship Fast engine packages.

## Development

```bash
bun install
bun run dev
```

The app runs on `http://localhost:3000`.

## Root layout

- `src/` contains the TanStack Start app.
- `convex/` contains Convex schema and session mutations.
- `packages/ship-fast-engine/` contains the generation engine.
- `packages/ship-fast-aeo/` contains SEO/AEO rendering helpers.
- `public/` contains marketing assets and browser runtime scripts.

## Environment

Local runtime values live in `.env.local`, populated from Infisical:

```bash
bun run secrets:pull
```

Commands that need secrets run through `infisical run` (e.g.
`infisical run --env=dev -- bun run dev`).

Required for normal local generation:

```bash
VITE_CONVEX_URL=
GROQ_API_KEY=
GEMINI_API_KEY=
```

Clerk, Stripe, Razorpay, Sanity, and Medusa variables are optional unless the
corresponding feature is being tested.

## Scripts

```bash
bun run dev              # Start TanStack Start on port 3000
bun run build            # Build production output
bun run generate-routes  # Regenerate TanStack route tree
```
