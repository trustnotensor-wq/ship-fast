import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/api/prompt-language')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { createPromptLanguageResponse } =
          await import('@/features/localization/server/prompt-language-classifier')

        return createPromptLanguageResponse(request)
      },
    },
  },
})
