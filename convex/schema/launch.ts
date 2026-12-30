import { defineTable } from 'convex/server'
import { v } from 'convex/values'

/**
 * Checklist state for the internal launch-operation plan.
 *
 * Each row is one item in the plan HTML, keyed by a stable `itemId`
 * that matches the `data-check-id` attribute on the corresponding element.
 *
 * States:
 *   todo   — not started (default)
 *   ready  — ready to be done, circled in amber
 *   done   — completed, strikethrough
 *   review — needs rework before doing; carries a `note` explaining the change
 *
 * The token-gated /launch page reads all rows on load and pushes state
 * into the iframe as `data-status` attributes. Anyone with the URL token
 * can view and change item state, which is the intended sharing model.
 */
export const launchTables = {
  launchChecklist: defineTable({
    itemId: v.string(),
    status: v.optional(v.string()),
    note: v.optional(v.string()),
    // Legacy field from the old boolean checked model. Kept for migration;
    // new writes use `status` instead.
    checked: v.optional(v.boolean()),
    updatedAt: v.number(),
  }).index('by_itemId', ['itemId']),
}
