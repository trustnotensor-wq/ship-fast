import { PRO_PRICE_BOOK } from '../../../convex/lib/billing/pro_price_book'

export const FREE_PROOF_ACTIONS = 2
export const PRO_MONTHLY_PRICE_INR = PRO_PRICE_BOOK.monthlyPrice
export const PRO_GENERATIONS_PER_MONTH = 30

export const PRO_UNLOCKS = [
  'Custom domain',
  'Private project',
  'Continued AI iteration',
  'Editing and localization',
  'Export and GitHub deployment',
  'Commerce, analytics, and SEO',
  'Remove Ship Fast branding',
] as const

export const FREE_PREVIEW_ACCESS = [
  'Branded public preview',
  'View and share access',
  'No further AI generation',
] as const

export type ConversionStage =
  | 'proof-1'
  | 'proof-2'
  | 'value-receipt'
  | 'claim-checkout'
  | 'launch-checklist'
  | 'preserved-preview'

export type PaidIntent =
  | 'custom-domain'
  | 'private-project'
  | 'continued-iteration'
  | 'editing'
  | 'localization'
  | 'export'
  | 'github-deployment'
  | 'commerce'
  | 'analytics-seo'
  | 'remove-branding'

export type ConversionJourneyInput = {
  isPaid: boolean
  isSignedIn: boolean
  projectName?: string
  projectReady: boolean
  requestedPaidIntent?: PaidIntent
  successfulProofEvents: number
}

export type ConversionJourney = {
  completedProofEvents: number
  primaryCta: string
  projectName: string
  remainingProofEvents: number
  showValueReceipt: boolean
  stage: ConversionStage
}

export type ConversionValueReceipt = {
  freePreviewAccess: readonly string[]
  priceLabel: string
  projectName: string
  proGenerationsLabel: string
  proUnlocks: readonly string[]
}

export type PaywallTriggerInput = {
  errorCode?: string
  journey: ConversionJourney
  requestedPaidIntent?: PaidIntent
}

const clampProofEvents = (successfulProofEvents: number) =>
  Math.max(0, Math.min(FREE_PROOF_ACTIONS, Math.floor(successfulProofEvents)))

const projectLabel = (projectName: string | undefined) => {
  const normalized = projectName?.trim()
  return normalized === undefined || normalized === ''
    ? 'your site'
    : normalized
}

export const deriveConversionProjectName = (prompt: string | undefined) => {
  const normalized = prompt
    ?.trim()
    .split(/[.!?\n]/u)[0]
    ?.trim()
  if (normalized === undefined || normalized === '') return 'your site'
  return normalized.length > 64
    ? `${normalized.slice(0, 61).trimEnd()}…`
    : normalized
}

export const deriveConversionJourney = ({
  isPaid,
  isSignedIn,
  projectName,
  projectReady,
  requestedPaidIntent,
  successfulProofEvents,
}: ConversionJourneyInput): ConversionJourney => {
  const completedProofEvents = clampProofEvents(successfulProofEvents)
  const normalizedProjectName = projectLabel(projectName)
  const hasCompletedProofJourney = completedProofEvents >= FREE_PROOF_ACTIONS
  const showValueReceipt = projectReady && hasCompletedProofJourney && !isPaid

  if (isPaid) {
    return {
      completedProofEvents,
      primaryCta: 'Continue launching',
      projectName: normalizedProjectName,
      remainingProofEvents: 0,
      showValueReceipt: false,
      stage: 'launch-checklist',
    }
  }

  if (showValueReceipt) {
    return {
      completedProofEvents,
      primaryCta: isSignedIn
        ? `Claim and launch ${normalizedProjectName}`
        : 'Claim and launch your site',
      projectName: normalizedProjectName,
      remainingProofEvents: 0,
      showValueReceipt: true,
      stage:
        requestedPaidIntent !== undefined ? 'claim-checkout' : 'value-receipt',
    }
  }

  if (projectReady && completedProofEvents === 1) {
    return {
      completedProofEvents,
      primaryCta: 'Make it feel like mine',
      projectName: normalizedProjectName,
      remainingProofEvents: 1,
      showValueReceipt: false,
      stage: 'proof-2',
    }
  }

  if (!projectReady && completedProofEvents >= 1) {
    return {
      completedProofEvents,
      primaryCta: 'Refine this site',
      projectName: normalizedProjectName,
      remainingProofEvents: 1,
      showValueReceipt: false,
      stage: 'proof-2',
    }
  }

  if (projectReady && completedProofEvents === 0) {
    return {
      completedProofEvents,
      primaryCta: 'Make it feel like mine',
      projectName: normalizedProjectName,
      remainingProofEvents: FREE_PROOF_ACTIONS,
      showValueReceipt: false,
      stage: 'proof-1',
    }
  }

  return {
    completedProofEvents,
    primaryCta: 'Build and refine one site free',
    projectName: normalizedProjectName,
    remainingProofEvents: FREE_PROOF_ACTIONS - completedProofEvents,
    showValueReceipt: false,
    stage: 'proof-1',
  }
}

export const buildConversionValueReceipt = (
  projectName: string | undefined,
): ConversionValueReceipt => ({
  freePreviewAccess: FREE_PREVIEW_ACCESS,
  priceLabel: `₹${PRO_MONTHLY_PRICE_INR}/month`,
  projectName: projectLabel(projectName),
  proGenerationsLabel: `${PRO_GENERATIONS_PER_MONTH} generations/month`,
  proUnlocks: PRO_UNLOCKS,
})

export const shouldShowConversionPaywall = ({
  errorCode,
  journey,
  requestedPaidIntent,
}: PaywallTriggerInput) =>
  errorCode === undefined &&
  (journey.showValueReceipt || requestedPaidIntent !== undefined)
