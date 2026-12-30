import { v } from 'convex/values'
import { mutation, query } from './_generated/server'

export type ChecklistStatus = 'todo' | 'ready' | 'done' | 'review'

const VALID_STATUSES: ChecklistStatus[] = ['todo', 'ready', 'done', 'review']

type ChecklistEntry = {
  status: string
  note?: string
}

/**
 * Returns the full checklist state as a map of itemId → { status, note }.
 * Called by the /launch page on load to sync item visuals, and by the
 * admin page to render the management table.
 */
export const getChecklistState = query({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query('launchChecklist').collect()
    const state: Record<string, ChecklistEntry> = {}
    for (const row of rows) {
      // Migration: derive status from legacy `checked` field if `status`
      // is missing. New writes always set `status` directly.
      const status = row.status ?? (row.checked ? 'done' : 'todo')
      state[row.itemId] = {
        status,
        note: row.note,
      }
    }
    return state
  },
})

/**
 * Sets the status of a single checklist item. Upserts by itemId.
 * Used by the /launch page (click/shift+click/right-click) and the
 * admin page (status dropdowns).
 */
export const setItemStatus = mutation({
  args: {
    itemId: v.string(),
    status: v.string(),
  },
  handler: async (ctx, { itemId, status }) => {
    if (!VALID_STATUSES.includes(status as ChecklistStatus)) {
      throw new Error(`Invalid status: ${status}`)
    }

    const existing = await ctx.db
      .query('launchChecklist')
      .withIndex('by_itemId', (q) => q.eq('itemId', itemId))
      .unique()

    const now = Date.now()

    if (existing) {
      await ctx.db.patch(existing._id, { status, updatedAt: now })
    } else {
      await ctx.db.insert('launchChecklist', {
        itemId,
        status,
        updatedAt: now,
      })
    }
  },
})

/**
 * Sets or clears the review note on a checklist item.
 * Used when marking an item for review (e.g. "use Metric instead of Postiz").
 */
export const setItemNote = mutation({
  args: {
    itemId: v.string(),
    note: v.string(),
  },
  handler: async (ctx, { itemId, note }) => {
    const existing = await ctx.db
      .query('launchChecklist')
      .withIndex('by_itemId', (q) => q.eq('itemId', itemId))
      .unique()

    const now = Date.now()

    if (existing) {
      await ctx.db.patch(existing._id, {
        note: note.trim() || undefined,
        updatedAt: now,
      })
    } else {
      // Create with todo status if the item doesn't exist yet
      await ctx.db.insert('launchChecklist', {
        itemId,
        status: 'review',
        note: note.trim() || undefined,
        updatedAt: now,
      })
    }
  },
})

/**
 * Backward-compatible toggle for the old boolean checked model.
 * Maps true→done, false→todo. Used during migration.
 */
export const toggleCheckItem = mutation({
  args: {
    itemId: v.string(),
    checked: v.boolean(),
  },
  handler: async (ctx, { itemId, checked }) => {
    const existing = await ctx.db
      .query('launchChecklist')
      .withIndex('by_itemId', (q) => q.eq('itemId', itemId))
      .unique()

    const now = Date.now()
    const status = checked ? 'done' : 'todo'

    if (existing) {
      await ctx.db.patch(existing._id, { status, updatedAt: now })
    } else {
      await ctx.db.insert('launchChecklist', {
        itemId,
        status,
        updatedAt: now,
      })
    }
  },
})
