import { api } from '../../../../convex/_generated/api'

import { createRuntimeConvexHttpClient } from '@/shared/convex/http-client'

type DwellRequestBody = {
  sessionId?: string
  dwellMs?: number
  activeEngagementMs?: number
  visitorHash?: string
  isOwner?: boolean
}

export async function recordDwell(request: Request): Promise<Response> {
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Content-Type': 'application/json',
  }

  let body: DwellRequestBody
  try {
    body = (await request.json()) as DwellRequestBody
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
      status: 400,
      headers: corsHeaders,
    })
  }

  // Validate required fields
  if (!body.sessionId || typeof body.sessionId !== 'string') {
    return new Response(JSON.stringify({ error: 'sessionId is required' }), {
      status: 400,
      headers: corsHeaders,
    })
  }

  if (typeof body.dwellMs !== 'number' || body.dwellMs < 0) {
    return new Response(
      JSON.stringify({ error: 'dwellMs must be a non-negative number' }),
      { status: 400, headers: corsHeaders },
    )
  }

  // Cap dwellMs to prevent abuse (max 1 hour)
  const cappedDwellMs = Math.min(body.dwellMs, 3_600_000)

  // Validate and cap activeEngagementMs (0 to dwellMs)
  const activeEngagementMs =
    typeof body.activeEngagementMs === 'number'
      ? Math.max(0, Math.min(cappedDwellMs, body.activeEngagementMs))
      : undefined

  try {
    const client = createRuntimeConvexHttpClient(10_000)
    const result = await client.mutation(api.telemetry.recordDwell, {
      sessionId: body.sessionId,
      dwellMs: cappedDwellMs,
      activeEngagementMs,
      visitorHash: body.visitorHash,
      isOwner: body.isOwner,
    })

    return new Response(JSON.stringify({ ok: true, ...result }), {
      status: 200,
      headers: corsHeaders,
    })
  } catch (error) {
    // Silent failure — telemetry should never break the visitor's experience
    const message = error instanceof Error ? error.message : 'Unknown error'
    return new Response(JSON.stringify({ ok: false, error: message }), {
      status: 500,
      headers: corsHeaders,
    })
  }
}
