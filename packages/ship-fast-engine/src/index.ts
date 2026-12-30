import { z } from 'zod'
import {
  generateStructuredWithTools,
  generateText,
  generateWithTools,
} from './generate.ts'
import { THEME_CATALOG } from './theme-apply.ts'
import { stripFences } from './parser.ts'
import {
  pickCuratedPreset,
  deterministicCuratedTheme,
} from './genui/curated-theme.ts'
import { calculateKnownModelCost } from './llm/utils.ts'

export {
  generateStructuredWithTools,
  generateText,
  generateWithTools,
  THEME_CATALOG,
  stripFences,
  pickCuratedPreset,
  deterministicCuratedTheme,
  calculateKnownModelCost,
}
export {
  loadSiteSpec,
  saveSiteSpec,
  SUPPORTED_EXPORT_TARGETS,
} from './spec/index.ts'
export {
  buildSiteBlocks,
  buildSitePages,
  HOME_MODULE_KEY,
  moduleKeyToRoute,
  routeToModuleKey,
  type SitePage,
  type SitePageModule,
} from './site-model.ts'
export {
  AI_EDIT_MODEL,
  DEFAULT_UI_GENERATION_MODEL,
  resolveUiGenerationModel,
} from './ui-model.ts'
export {
  prewarmSystemPrompt,
  isPrewarmed,
  resetPrewarmCache,
} from './llm/prewarm.ts'

export const IntegrationIntentSchema = z.object({
  type: z.enum(['stripe', 'form', 'auth', 'search', 'database', 'custom']),
  description: z.string(),
  config: z.record(z.string(), z.any()).optional(),
})

export type IntegrationIntent = z.infer<typeof IntegrationIntentSchema>

export const IntegrationPlanSchema = z.object({
  id: z.string(),
  intent: IntegrationIntentSchema,
  steps: z.array(
    z.object({
      description: z.string(),
      targetFile: z.string().optional(),
      status: z.enum(['pending', 'completed', 'failed']),
    }),
  ),
})

export type IntegrationPlan = z.infer<typeof IntegrationPlanSchema>
