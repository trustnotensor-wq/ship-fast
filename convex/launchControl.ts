import { v } from 'convex/values'

import { mutation, query } from './_generated/server'
import {
  SERVER_MUTATION_SECRET_ENV,
  verifyServerSecret,
} from './lib/server_secret'

export const PUBLIC_LAUNCH_KEY = 'public_launch_paused'

export const getStatus = query({
  args: {},
  handler: async (ctx) => {
    const setting = await ctx.db
      .query('appSettings')
      .withIndex('by_key', (index) => index.eq('key', PUBLIC_LAUNCH_KEY))
      .unique()

    return { enabled: setting?.enabled ?? false }
  },
})

/**
 * Operations-only control. The pause state is stored per Convex deployment,
 * so production can close public launch without changing staging.
 */
export const setEnabled = mutation({
  args: {
    enabled: v.boolean(),
    serverSecret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    verifyServerSecret(SERVER_MUTATION_SECRET_ENV, args.serverSecret)

    const setting = await ctx.db
      .query('appSettings')
      .withIndex('by_key', (index) => index.eq('key', PUBLIC_LAUNCH_KEY))
      .unique()
    const updatedAt = Date.now()

    if (setting === null) {
      await ctx.db.insert('appSettings', {
        key: PUBLIC_LAUNCH_KEY,
        enabled: args.enabled,
        updatedAt,
      })
    } else {
      await ctx.db.patch(setting._id, { enabled: args.enabled, updatedAt })
    }

    return { enabled: args.enabled }
  },
})
