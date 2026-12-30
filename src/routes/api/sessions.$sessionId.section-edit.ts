import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/api/sessions/$sessionId/section-edit')({
  server: {
    handlers: {
      // Dynamic import keeps esbuild (and its native fsevents dep) out of
      // Vite's client-side dependency scan — the module is only loaded when
      // a section-edit request actually arrives.
      POST: async ({ request, params }) => {
        try {
          const { createSectionEditResponse } =
            await import('@/features/editing/server/section-edit-response')
          return await createSectionEditResponse(params.sessionId, request)
        } catch (error) {
          console.error('[section-edit] UNHANDLED error:', {
            sessionId: params.sessionId,
            name: error instanceof Error ? error.name : typeof error,
            message: error instanceof Error ? error.message : String(error),
            stack: error instanceof Error ? error.stack : undefined,
            error,
          })
          return new Response(
            JSON.stringify({
              error:
                error instanceof Error
                  ? error.message
                  : 'Section edit failed (unhandled)',
            }),
            {
              status: 500,
              headers: { 'Content-Type': 'application/json' },
            },
          )
        }
      },
    },
  },
})
