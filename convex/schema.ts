import { defineSchema } from 'convex/server'
import { generationTables } from './schema/generation.ts'
import { moderationTables } from './schema/moderation.ts'
import { githubTables } from './schema/github.ts'
import { commerceTables } from './schema/commerce.ts'
import { billingTables } from './schema/billing.ts'
import { mediaTables } from './schema/media.ts'
import { translationTables } from './schema/translation.ts'
import { adminTables } from './schema/admin.ts'
import { telemetryTables } from './schema/telemetry.ts'
import { launchTables } from './schema/launch.ts'
import { engineFeedbackTables } from './schema/engineFeedback.ts'

export default defineSchema({
  ...generationTables,
  ...moderationTables,
  ...githubTables,
  ...commerceTables,
  ...billingTables,
  ...mediaTables,
  ...translationTables,
  ...adminTables,
  ...telemetryTables,
  ...launchTables,
  ...engineFeedbackTables,
})
