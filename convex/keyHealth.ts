/**
 * Key health check — probes every configured OpenRouter API key and logs
 * its status. Runs as a Convex cron job.
 *
 * Logs one line per key: label, HTTP status, and health score. Keys that
 * respond with a non-rotatable status are flagged as degraded.
 *
 * Env vars:
 *   - OPENROUTER_API_KEY  (comma-separated, required)
 *   - OPENROUTER_HOST     (optional, defaults to https://openrouter.ai/api)
 */

import { internalAction } from './_generated/server'
import { v } from 'convex/values'

import {
  createKeyRing,
  isRotatableOpenRouterStatus,
} from './lib/openrouterKeys'
import { createConvexLogger } from './lib/logger'

const logger = createConvexLogger('key_health_check')

export const checkKeyHealth = internalAction({
  args: {
    /** How long to wait for each key's probe request (ms). */
    timeoutMs: v.optional(v.number()),
  },
  handler: async (_ctx, args) => {
    const apiKey = process.env.OPENROUTER_API_KEY
    if (!apiKey) {
      logger.error('OPENROUTER_API_KEY not set, skipping health check')
      return { healthy: 0, degraded: 0, total: 0 }
    }

    const ring = createKeyRing(apiKey)
    if (!ring) {
      logger.error('No keys found in OPENROUTER_API_KEY')
      return { healthy: 0, degraded: 0, total: 0 }
    }

    const health = ring.getAllHealth()
    const timeoutMs = args.timeoutMs ?? 15000
    const results = await Promise.all(
      health.map(async (h) => {
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), timeoutMs)
        try {
          const res = await fetch(
            `${process.env.OPENROUTER_HOST ?? 'https://openrouter.ai/api'}/v1/auth/keys`,
            {
              headers: { Authorization: `Bearer ${h.key}` },
              signal: controller.signal,
            },
          )
          return {
            label: h.label,
            status: res.status,
            healthy: res.ok,
            rotatable: isRotatableOpenRouterStatus(res.status),
          }
        } catch (err) {
          return {
            label: h.label,
            status: 0,
            healthy: false,
            rotatable: false,
            error: err instanceof Error ? err.message : 'unknown',
          }
        } finally {
          clearTimeout(timer)
        }
      }),
    )

    for (const r of results) {
      if (r.healthy) {
        logger.info('Key healthy', { label: r.label, status: r.status })
      } else if (r.rotatable) {
        logger.warn('Key degraded (rotatable error)', {
          label: r.label,
          status: r.status,
        })
      } else {
        logger.error('Key unhealthy', {
          label: r.label,
          status: r.status,
          error: r.error,
        })
      }
    }

    const healthy = results.filter((r) => r.healthy).length
    const degraded = results.filter((r) => !r.healthy).length

    logger.info('Key health summary', {
      healthy,
      degraded,
      total: results.length,
      results,
    })

    return { healthy, degraded, total: results.length }
  },
})
