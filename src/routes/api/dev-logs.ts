import { createFileRoute } from '@tanstack/react-router'

import {
  getLogBuffer,
  installDevLogCapture,
  isLocalhostRequest,
  subscribeToLogs,
  type LogEntry,
} from '@/features/dev-tools/server/log-buffer'

// Install the console interceptor as soon as this module is imported in dev.
installDevLogCapture()

function sseField(field: string, value: string): string {
  return `${field}: ${value.replace(/\r?\n/g, '\n')}\n`
}

function serializeEntry(entry: LogEntry): string {
  return [
    sseField('id', String(entry.id)),
    sseField('event', entry.level),
    sseField('data', JSON.stringify(entry)),
    '\n',
  ].join('')
}

export const Route = createFileRoute('/api/dev-logs')({
  server: {
    handlers: {
      GET: async ({ request }: { request: Request }) => {
        // Double-gate: dev mode + localhost only
        if (process.env.NODE_ENV !== 'development') {
          return new Response('Not available', { status: 404 })
        }
        if (!isLocalhostRequest(request)) {
          return new Response('Forbidden', { status: 403 })
        }

        const encoder = new TextEncoder()
        const replay = getLogBuffer().map(serializeEntry).join('')

        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            // Send buffered history
            controller.enqueue(encoder.encode(replay))

            // Stream new entries
            const unsubscribe = subscribeToLogs((entry) => {
              try {
                controller.enqueue(encoder.encode(serializeEntry(entry)))
              } catch {
                // stream closed
              }
            })

            // Heartbeat every 15s to keep connection alive
            const heartbeat = setInterval(() => {
              try {
                controller.enqueue(
                  encoder.encode(`: heartbeat ${Date.now()}\n`),
                )
              } catch {
                // closed
              }
            }, 15000)

            // Cleanup when stream is cancelled
            const cleanup = () => {
              clearInterval(heartbeat)
              unsubscribe()
              try {
                controller.close()
              } catch {
                // already closed
              }
            }

            // request.signal may not exist in all server runtimes
            if (request.signal) {
              request.signal.addEventListener('abort', cleanup)
            } else {
              // Fallback: close after 5 minutes if no signal
              setTimeout(cleanup, 300000)
            }
          },
          cancel() {
            // subscriber cleanup handled in start
          },
        })

        return new Response(stream, {
          headers: {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
            'X-Accel-Buffering': 'no',
          },
        })
      },
    },
  },
})
