import { readFile } from 'node:fs/promises'
import { extname, isAbsolute, relative, resolve } from 'node:path'
import type { Context } from '@earendil-works/chord'
import { Type } from '@earendil-works/pi-ai'
import {
  defineExtension,
  defineTool,
  type ToolExecutionApi,
} from '@earendil-works/pi-durable'
import {
  createBashTool,
  createEditTool,
  createWriteTool,
} from '@earendil-works/pi-durable/tools'
import sharp from 'sharp'
import {
  FIX,
  FIX_WORK_ROOT,
  FRAME_MAX_WIDTH,
  FRAMES_PER_VIEW,
  REPO_DIR,
} from './config.ts'
import { Ledger } from './ledger.ts'

// Trust boundary: these tools execute inside the daemon (root, holding the
// secrets) except `bash`, whose commands run through `agent-shell` as the
// unprivileged `node` user with only the variables below. Replay text is
// written by real users, so everything the model can reach is treated as
// reachable by a prompt injection.

function shellEnv(): Record<string, string> {
  const env: Record<string, string> = {
    HOME: '/tmp',
    LOGROCKET_FRAME_DIR: '/tmp/lr-frames',
    LANG: 'C.UTF-8',
  }
  for (const name of [
    'PATH',
    'LOGROCKET_API_KEY_STAGING',
    'LOGROCKET_API_KEY_PROD',
    'GIT_SHA',
  ]) {
    const value = process.env[name]
    if (value) env[name] = value
  }
  return env
}

const bash = createBashTool({
  prepare: (execution) => {
    execution.inheritEnv = false
    execution.env = shellEnv()
  },
})

async function agentCwd(
  api: ToolExecutionApi,
  context: Context,
): Promise<string> {
  return (await api.agent(context)).cwd ?? REPO_DIR
}

const FRAME_ROOTS = ['/tmp/', `${REPO_DIR}/`, `${FIX_WORK_ROOT}/`]
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp'])

/** The built-in read refuses images, and the skill's whole method is looking at frame PNGs. */
const viewFrames = defineTool({
  name: 'view_frames',
  description:
    `Look at LogRocket keyFrame screenshots (PNG files written by \`watch\`/\`watch-batch --frames\`, or crops you made). ` +
    `Pass up to ${FRAMES_PER_VIEW} image paths per call. This is the only way to see an image.`,
  parameters: Type.Object({
    paths: Type.Array(
      Type.String({
        description: 'Absolute path, or relative to the working directory.',
      }),
      {
        minItems: 1,
        maxItems: FRAMES_PER_VIEW,
      },
    ),
  }),
  replay: 'safe',
  execute: async ({ paths }, api, context) => {
    const cwd = await agentCwd(api, context)
    const content: (
      | { type: 'text'; text: string }
      | { type: 'image'; data: string; mimeType: string }
    )[] = []
    for (const path of paths.slice(0, FRAMES_PER_VIEW)) {
      const file = isAbsolute(path) ? resolve(path) : resolve(cwd, path)
      if (
        !IMAGE_EXTENSIONS.has(extname(file).toLowerCase()) ||
        !FRAME_ROOTS.some((root) => file.startsWith(root))
      ) {
        content.push({
          type: 'text',
          text: `Refused ${file}: only image files under /tmp or the repository can be viewed.`,
        })
        continue
      }
      try {
        const jpeg = await sharp(await readFile(file))
          .resize({ width: FRAME_MAX_WIDTH, withoutEnlargement: true })
          .jpeg({ quality: 78 })
          .toBuffer()
        content.push({ type: 'text', text: `Frame ${file}:` })
        content.push({
          type: 'image',
          data: jpeg.toString('base64'),
          mimeType: 'image/jpeg',
        })
      } catch (error) {
        content.push({
          type: 'text',
          text: `Cannot open ${file}: ${error instanceof Error ? error.message : String(error)}`,
        })
      }
    }
    return { content }
  },
})

const FindingSchema = Type.Object({
  severity: Type.Union([
    Type.Literal('critical'),
    Type.Literal('high'),
    Type.Literal('medium'),
    Type.Literal('low'),
  ]),
  title: Type.String({ description: 'One line: the defect, in plain words.' }),
  layer: Type.String({ description: 'chrome, content or overlay.' }),
  whatUserSaw: Type.String(),
  evidence: Type.String({
    description:
      'The frame file(s) you opened with view_frames, plus HAR status if pulled.',
  }),
  replayUrl: Type.String({ description: 'Replay deep link, or "" if none.' }),
  code: Type.String({ description: 'Responsible path:line, or "not found".' }),
  suggestedFix: Type.String({
    description: 'One-line fix. You do not change code.',
  }),
})

const submitReport = defineTool({
  name: 'submit_report',
  description:
    'Deliver the final report for this run. Call it exactly once, at the end. Include only defects you saw in a frame or a HAR; ' +
    'everything suspected but not seen goes in `unproven`. An empty findings list is a valid report.',
  parameters: Type.Object({
    headline: Type.String({
      description: 'One sentence a developer reads first.',
    }),
    findings: Type.Array(FindingSchema),
    notABug: Type.Array(Type.String(), {
      description: 'Things investigated and cleared, with why.',
    }),
    unproven: Type.Array(Type.String()),
    dataQuality: Type.String({
      description:
        'Pool size, bot share, n, frames opened, what you could not measure.',
    }),
  }),
  replay: 'safe',
  execute: async (report, api, context) => {
    await api.commit(async (tx) => {
      const ledger = await tx.doc(Ledger)
      for (const run of Object.values(ledger.runs)) {
        if (run.conversationId === api.conversationId) run.report = report
      }
    }, context)
    return {
      content: [
        {
          type: 'text',
          text: 'Report recorded. Stop now: reply with the single word "done".',
        },
      ],
    }
  },
})

// ─── Fix agent: file changes confined to its private workspace ──────────────

/** Repository-relative path of `path` inside the fix workspace, or an error message. */
function fixTarget(
  workspace: string,
  path: string,
): { rel: string } | { refused: string } {
  if (!workspace.startsWith(`${FIX_WORK_ROOT}/`))
    return { refused: 'file changes are only allowed in a fix run' }
  const absolute = isAbsolute(path) ? resolve(path) : resolve(workspace, path)
  const rel = relative(workspace, absolute)
  if (!rel || rel.startsWith('..') || isAbsolute(rel))
    return { refused: `${path} is outside the repository copy` }
  const forbidden = FIX.forbiddenPaths.find((pattern) => pattern.test(rel))
  if (forbidden)
    return {
      refused: `${rel} is human-only (CI, agents, dependencies, secrets or the product spec)`,
    }
  return { rel }
}

async function recordChange(
  api: ToolExecutionApi,
  context: Context,
  rel: string,
): Promise<void> {
  await api.commit(async (tx) => {
    const ledger = await tx.doc(Ledger)
    for (const run of Object.values(ledger.runs)) {
      if (
        run.conversationId === api.conversationId &&
        !run.changedFiles.includes(rel)
      )
        run.changedFiles.push(rel)
    }
  }, context)
}

const baseEdit = createEditTool()
const guardedEdit: typeof baseEdit = {
  ...baseEdit,
  execute: async (args, api, context) => {
    const target = fixTarget(await agentCwd(api, context), args.path)
    if ('refused' in target) throw new Error(`Refused: ${target.refused}.`)
    const result = await baseEdit.execute(args, api, context)
    if (!result.isError) await recordChange(api, context, target.rel)
    return result
  },
}

const baseWrite = createWriteTool()
const guardedWrite: typeof baseWrite = {
  ...baseWrite,
  execute: async (args, api, context) => {
    const target = fixTarget(await agentCwd(api, context), args.path)
    if ('refused' in target) throw new Error(`Refused: ${target.refused}.`)
    const result = await baseWrite.execute(args, api, context)
    if (!result.isError) await recordChange(api, context, target.rel)
    return result
  },
}

const submitFix = defineTool({
  name: 'submit_fix',
  description:
    'Finish the fix run. Call it exactly once, at the end. decision "fixed" means your edits repair the confirmed cause and should become a PR; ' +
    '"not-fixed" means you could not confirm the defect, could not find the responsible code, or it needs a product decision. ' +
    'The daemon opens the PR from your edits; you never run git.',
  parameters: Type.Object({
    decision: Type.Union([Type.Literal('fixed'), Type.Literal('not-fixed')]),
    prTitle: Type.String({
      description:
        'Conventional title, e.g. "fix(home): stop the moodboard input rendering as a striped pill".',
    }),
    summary: Type.String({
      description: 'What was wrong and what changed, two or three sentences.',
    }),
    mechanism: Type.String({
      description:
        'path:line and which state, prop or CSS rule produced the broken behaviour.',
    }),
    evidence: Type.String({
      description: 'Frame files, replay link, HAR status.',
    }),
    verification: Type.String({
      description:
        'What you ran to check the change, with its output. Say "unverified" if nothing.',
    }),
    notChanged: Type.String({
      description:
        'What you deliberately did not change, and why; anything needing a product decision.',
    }),
  }),
  replay: 'safe',
  execute: async (outcome, api, context) => {
    await api.commit(async (tx) => {
      const ledger = await tx.doc(Ledger)
      for (const run of Object.values(ledger.runs)) {
        if (run.conversationId === api.conversationId) run.fix = outcome
      }
    }, context)
    return {
      content: [
        {
          type: 'text',
          text: 'Fix recorded. Stop now: reply with the single word "done".',
        },
      ],
    }
  },
})

// ─── Verifier and reviewer (Kimi-K3): read-only, then one verdict ───────────

const submitVerdict = defineTool({
  name: 'submit_verdict',
  description:
    'Deliver your verdict on the ONE finding you were given. Call it exactly once, at the end. ' +
    '"confirmed" only when you yourself saw the defect in a frame you opened (or a HAR you pulled) AND found the responsible code; ' +
    '"rejected" when your own evidence contradicts the finding (or it is input masking, or the app behaves as the product spec says); ' +
    '"inconclusive" when you could not gather enough evidence either way. Missing evidence is never "confirmed".',
  parameters: Type.Object({
    decision: Type.Union([
      Type.Literal('confirmed'),
      Type.Literal('rejected'),
      Type.Literal('inconclusive'),
    ]),
    reason: Type.String({
      description:
        'Why, in two to four sentences: what you saw, what the code does, and how that proves or disproves the finding.',
    }),
    framesSeen: Type.Array(Type.String(), {
      description:
        'Every frame file you opened with view_frames for this verdict, plus the replay URL(s) you watched.',
    }),
    codeLocation: Type.String({
      description:
        'Exact path:line of the responsible code you read, and the state/prop/CSS rule at fault; "not found" if you could not find it.',
    }),
    specConflict: Type.String({
      description:
        'If the behaviour contradicts specs/PRODUCT-SPEC.md, quote the requirement and cite specs/PRODUCT-SPEC.md:<line>; otherwise "none".',
    }),
  }),
  replay: 'safe',
  execute: async (verdict, api, context) => {
    await api.commit(async (tx) => {
      const ledger = await tx.doc(Ledger)
      for (const run of Object.values(ledger.runs)) {
        if (run.conversationId === api.conversationId) run.verdict = verdict
      }
    }, context)
    return {
      content: [
        {
          type: 'text',
          text: 'Verdict recorded. Stop now: reply with the single word "done".',
        },
      ],
    }
  },
})

const submitReview = defineTool({
  name: 'submit_review',
  description:
    'Deliver your review of the fix PR diff. Call it exactly once, at the end. "approve" means the diff fixes the confirmed cause, ' +
    'is minimal, and breaks none of the repository rules; the daemon will then merge it into develop. Anything else is "request-changes", ' +
    'with reasons a fix agent can act on.',
  parameters: Type.Object({
    decision: Type.Union([
      Type.Literal('approve'),
      Type.Literal('request-changes'),
    ]),
    reasons: Type.Array(Type.String(), {
      description:
        'One entry per point, each citing path:line in the diff. For approve: what you checked. For request-changes: what must change.',
    }),
    summary: Type.String({ description: 'One or two sentences.' }),
  }),
  replay: 'safe',
  execute: async (review, api, context) => {
    await api.commit(async (tx) => {
      const ledger = await tx.doc(Ledger)
      for (const run of Object.values(ledger.runs)) {
        if (run.conversationId === api.conversationId) run.review = review
      }
    }, context)
    return {
      content: [
        {
          type: 'text',
          text: 'Review recorded. Stop now: reply with the single word "done".',
        },
      ],
    }
  },
})

/** Verifier: re-watch the replay, look at frames, read code (read-only shell), one verdict. */
export const VerifierTools = defineExtension({
  name: 'ship-fast-finding-verifier',
  tools: [bash, viewFrames, submitVerdict],
})

/** Reviewer: read the snapshot for context (read-only shell); the diff is in its task. */
export const ReviewerTools = defineExtension({
  name: 'ship-fast-fix-reviewer',
  tools: [bash, submitReview],
})

/** Report agents: run the CLI, look at frames, trace code (read-only shell), report. */
export const ReporterTools = defineExtension({
  name: 'ship-fast-bug-reporter',
  tools: [bash, viewFrames, submitReport],
})

/** Fix agent: the same, plus write/edit confined to its private repository copy. */
export const FixerTools = defineExtension({
  name: 'ship-fast-bug-fixer',
  tools: [bash, viewFrames, guardedEdit, guardedWrite, submitFix],
})
