/**
 * Browser-safe flag registry — no Convex imports.
 *
 * Shared between the Convex server (`featureFlags.ts`) and the admin UI
 * (`AdminFlagsPage.tsx`) so neither imports the other. The registry defines
 * which flags the UI renders, with labels, types, and descriptions.
 */
import {
  FLAG_KEYS,
  LLM_VISION_JUDGE_MODELS,
  MERCURY_MODELS,
  type FlagKey,
} from './feature_flags'

export type FlagType = 'boolean' | 'number' | 'string' | 'json' | 'select'

export type FlagSelectOption = {
  value: string
  label: string
}

export type FlagRegistryEntry = {
  key: FlagKey
  label: string
  type: FlagType
  description: string
  /** Server-side fallback when the flag row is missing. UI shows this as the effective value. */
  defaultValue?: unknown
  /** For 'select' type flags: the allowed values and their display labels. */
  options?: FlagSelectOption[]
  /**
   * How a 'select' flag is rendered. 'segmented' (default) is the pill
   * control; 'dropdown' is a native select for long option lists.
   */
  display?: 'segmented' | 'dropdown'
  /**
   * For 'select' flags whose options depend on another select flag (e.g. the
   * image critic model list depends on the selected provider). The UI resolves
   * the option group from the referenced flag's current value in the same
   * environment.
   */
  dependentOptions?: {
    flagKey: FlagKey
    groups: Record<string, FlagSelectOption[]>
  }
}

export const FLAG_REGISTRY: FlagRegistryEntry[] = [
  {
    key: FLAG_KEYS.generationSystemPrompt,
    label: 'System Prompt',
    type: 'string',
    description:
      'The production system prompt. This value IS the prompt used for all generations — edit it live and changes take effect on the next request. When empty, falls back to the built-in default. Seeded with the current ART_DIRECTOR_PROMPT; every edit is versioned in featureFlagHistory and revertible from the admin panel.',
  },
  {
    key: FLAG_KEYS.generationEnabled,
    label: 'Generation Enabled',
    type: 'boolean',
    defaultValue: true,
    description:
      'Master kill-switch. When off, all new generation requests are rejected with a maintenance error. Existing sessions are unaffected.',
  },
  {
    key: FLAG_KEYS.limitsDisabled,
    label: 'Limits Disabled',
    type: 'boolean',
    description:
      'Bypass all generation rate limits and quotas for all users. Use during incidents or load testing.',
  },
  {
    key: FLAG_KEYS.paywallDisabled,
    label: 'Paywall Disabled',
    type: 'boolean',
    description:
      'Remove the pro-tier paywall — all users get pro features. Use when Stripe is down or during outages.',
  },
  {
    key: FLAG_KEYS.generationDeterministic,
    label: 'Deterministic Generation',
    type: 'boolean',
    defaultValue: false,
    description:
      'Token-free, database-free fixture generation. When on, session creation returns a synthetic det- id and persists nothing — the /generate route renders the fixed "Cascade" waterfall site (static image list) client-side through the real loader/flyout path, so the photo transition can be tested repeatedly with identical targets. Off by default everywhere; /generate/det-<anything> links still open the fixture directly.',
  },
  {
    key: FLAG_KEYS.promptCacheEnabled,
    label: 'Prompt Cache Enabled',
    type: 'boolean',
    description:
      'Enable prompt-cache session reuse for anonymous users with identical prompts. Saves model calls.',
  },
  {
    key: FLAG_KEYS.maintenanceMessage,
    label: 'Maintenance Message',
    type: 'string',
    description:
      'Banner text shown on the homepage. When non-empty, displays a maintenance banner to all visitors. Clear to hide.',
  },
  {
    key: FLAG_KEYS.productHuntBadge,
    label: 'Product Hunt Badge',
    type: 'select',
    defaultValue: 'off',
    options: [
      { value: 'off', label: 'Off' },
      { value: 'day', label: 'Product of the Day #1' },
      { value: 'week', label: 'Product of the Week #1' },
      { value: 'month', label: 'Product of the Month #1' },
    ],
    description:
      'Controls the Product Hunt award badge next to the Ship Fast logo. "Off" hides the badge (default — do not show a non-#1 badge). Switch to the matching award only after Ship Fast wins #1 on PH.',
  },
  {
    key: FLAG_KEYS.newsletterDialog,
    label: 'Newsletter Dialog',
    type: 'boolean',
    defaultValue: false,
    description:
      'Show the Loops newsletter signup dialog on the generate/dashboard page for anonymous visitors. Defaults to off. When on, the dialog appears 10s after generation completes or on session open if email not yet submitted.',
  },
  {
    key: FLAG_KEYS.videoFlywheelEnabled,
    label: 'Video Flywheel Enabled',
    type: 'boolean',
    defaultValue: false,
    description:
      'Master switch for ALL automatic video generation. When off: no showcase video job is created on generation-complete or deploy, the hourly best-of-window cron and the daily auto-promote cron are skipped, the render reconciler drains nothing, and /api/video/trigger refuses renders. When on, every automatic video path resumes.',
  },
  {
    key: FLAG_KEYS.videoSiteLinkCtaEnabled,
    label: 'Video Website Link CTA',
    type: 'boolean',
    defaultValue: false,
    description:
      'Show the generated website link in showcase video calls to action instead of asking viewers to comment for a link.',
  },
  {
    key: FLAG_KEYS.videoFlywheelWindowHours,
    label: 'Video Flywheel Window (hours)',
    type: 'string',
    defaultValue: '3',
    description:
      'How many hours of generations to accumulate before the cron picks a winner. Default 3. The cron checks every hour and only fires when this many hours have passed since the last post.',
  },
  {
    key: FLAG_KEYS.videoFlywheelPublicationDelayHours,
    label: 'Publication delay (hours)',
    type: 'number',
    defaultValue: 24,
    description:
      'Hours between a video becoming ready for scheduling and its planned publication in Metricool. Applies to new schedules; existing posts are unchanged. Default 24.',
  },
  {
    key: FLAG_KEYS.videoFlywheelMinCandidates,
    label: 'Video Flywheel Min Candidates',
    type: 'string',
    defaultValue: '10',
    description:
      'Minimum number of unrated generations needed before the cron picks a winner. If the window has fewer, it pulls from older unrated generations. If still fewer than this, no post is made. Default 10.',
  },
  {
    key: FLAG_KEYS.videoFlywheelRealtimeMaxSeconds,
    label: 'Video Flywheel Real-time Max Seconds',
    type: 'string',
    defaultValue: '12',
    description:
      'Speed guard for the real-time build reel: a recorded take is only published when its measured click → site-on-screen time is at or under this many seconds. Slower takes are discarded (the measured time is logged) and that window posts the site tap-through instead, so a reel never shows a timer above this. Default 12.',
  },
  {
    key: FLAG_KEYS.videoReconcilerEnabled,
    label: 'Video Render Reconciler Enabled',
    type: 'boolean',
    defaultValue: true,
    description:
      'Drain switch for the stranded-render reconciler, subordinate to Video Flywheel Enabled — queued jobs only render when BOTH are on. When on, it re-drives queued showcase renders that nothing claimed (jobs created on the deploy path have no trigger of their own). When off, nothing is re-driven and jobs stay queued. Convex cron intervals cannot be changed at runtime, so this gates the work rather than the schedule.',
  },
  {
    key: FLAG_KEYS.videoReconcilerIntervalMinutes,
    label: 'Video Render Reconciler Interval (minutes)',
    type: 'string',
    defaultValue: '5',
    description:
      'Minimum minutes between reconciler claims. The cron wakes every 3 minutes regardless; this throttles how often it may actually start a render. Keep it at or above the real render duration (~2 min) or the queue grows faster than it drains. Default 5.',
  },
  {
    key: FLAG_KEYS.llmVisionJudgeProvider,
    label: 'LLM Vision Judge Provider',
    type: 'select',
    defaultValue: 'moonshot',
    options: [
      { value: 'off', label: 'Off' },
      { value: 'moonshot', label: 'Moonshot' },
      { value: 'wafer', label: 'Wafer' },
    ],
    description:
      'Vision provider that judges each generated preview screenshot against the user brief after generation completes. Analysis only — never blocks or changes the generation itself. Set to Off to disable the judge entirely: no model call, no stored verdict, no Slack reply.',
  },
  {
    key: FLAG_KEYS.llmVisionJudgeModel,
    label: 'LLM Vision Judge Model',
    type: 'select',
    defaultValue: LLM_VISION_JUDGE_MODELS.moonshot[0],
    display: 'dropdown',
    dependentOptions: {
      flagKey: FLAG_KEYS.llmVisionJudgeProvider,
      groups: {
        moonshot: LLM_VISION_JUDGE_MODELS.moonshot.map((m) => ({
          value: m,
          label: m,
        })),
        wafer: LLM_VISION_JUDGE_MODELS.wafer.map((m) => ({
          value: m,
          label: m,
        })),
      },
    },
    description:
      'Vision model used by the judge. The list follows the selected provider; a stored model that does not belong to the current provider falls back to the provider’s first model.',
  },
  {
    key: FLAG_KEYS.mercuryModel,
    label: 'Writer Model',
    type: 'select',
    defaultValue: MERCURY_MODELS[0],
    options: MERCURY_MODELS.map((m) => ({ value: m, label: m })),
    description:
      'DeepSeek model (Vercel AI Gateway) used by the cinematic writer and the Latin-script brief anchor. 1017 Fast: 12–15 s per site, about $0.07. 0731: 23–28 s, about $0.0025. Flip without a redeploy. Default 1017 Fast.',
  },
]
