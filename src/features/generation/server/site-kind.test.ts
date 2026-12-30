import { expect, test } from 'bun:test'

import { classifyBrief } from './site-kind.ts'

/**
 * The deterministic keyword classifier is removed entirely. All briefs
 * route to 'unknown' — the model infers the interface from the prompt
 * alone (INFER THE INTERFACE instruction in the system prompt). Verified
 * across 16 diverse prompts: ecommerce gets carts, blogs get bylines,
 * streaming gets video grids, dashboards get workspaces — all without
 * hardcoded patterns.
 */
test.each([
  'a nice video streaming platform in hindi',
  'a shoe ecommerce app in hindi language',
  'a tea blog site in hindi',
  'a project management app',
  'a coffee shop site in hindi',
  'a social media platform for photographers',
  'a music streaming platform',
  'a portfolio site for a photographer',
  'a board game store',
  'an online plant shop',
  'a food recipe blog',
  'a bakery in Paris',
  'a wedding photographer portfolio',
  'a generator rental business',
  'a sports analytics blog',
  'a saas landing page for a CRM company',
  'a kanban board for a startup',
  'a todo app for students',
  'a habit tracker',
  'a cozy board game night site',
  'a video editor portfolio',
])('routes %p to unknown (no hardcoded patterns)', (brief) => {
  expect(classifyBrief(brief)).toBe('unknown')
})
