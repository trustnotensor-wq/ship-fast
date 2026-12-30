import { describe, expect, test } from 'bun:test'

import type { Doc, Id } from '../_generated/dataModel'
import {
  buildImportedSessionDoc,
  collectShowcaseProblems,
  collectShowcaseStorageUrls,
  deploymentNameFromUrl,
  findConvexStorageUrls,
  pickShowcaseSessionFields,
  readShowcaseEligibility,
  rewriteStorageUrls,
  sessionCacheVersion,
  type ShowcaseExport,
} from './showcase_import_helpers'

const HOME_SOURCE =
  '<!doctype html><html><body><h1>Chiya &amp; Momo</h1><img src="https://images.pexels.com/photos/1.jpeg"></body></html>'
const STORAGE_URL =
  'https://lovable-lark-258.convex.cloud/api/storage/0b6f5e1c-1a2b-4c3d-8e9f-0123456789ab'

const sourceSession = (overrides: Partial<Doc<'sessions'>> = {}) =>
  ({
    _id: 'kh70e61jgdjj133yb9zh4gshe18gjxh6' as Id<'sessions'>,
    _creationTime: 1,
    userId: 'https://clerk.example|user_123',
    ownerEmail: 'owner@example.com',
    anonOwnerSecretHash: 'secret-hash',
    anonymousClientIdHash: 'client-hash',
    clientIpHash: 'ip-hash',
    workspace: 'ws',
    cost: 0.0018,
    slackNotification: { ts: '1', blocks: [] },
    deploymentSlug: 'chiya-and-momo-shop-b5c0',
    promptCacheKey: 'cache-key',
    prompt: 'chiya and momo shop in thamel kathmandu',
    preferredLanguage: 'en',
    preferredExportTarget: 'html',
    status: 'preview_ready',
    ready: true,
    elapsed: 7220,
    previewVersion: 1,
    isPrivate: false,
    isDraft: false,
    createdAt: 1792444001783,
    updatedAt: 1792444009231,
    ...overrides,
  }) as Doc<'sessions'>

const bundle = (overrides: Partial<ShowcaseExport> = {}): ShowcaseExport => {
  const session = sourceSession()
  return {
    sourceSessionId: session._id,
    session: pickShowcaseSessionFields(session),
    eligibility: readShowcaseEligibility(session),
    modules: [
      {
        moduleKey: 'home',
        source: HOME_SOURCE,
        status: 'succeeded',
        createdAt: 1,
        updatedAt: 2,
      },
      {
        moduleKey: 'shop',
        source: '<!doctype html><html><body>Shop</body></html>',
        status: 'succeeded',
        createdAt: 1,
        updatedAt: 2,
      },
    ],
    preview: {
      version: 1,
      generatedSource: HOME_SOURCE,
      createdAt: 1,
      source: 'generation',
    },
    siteSpec: null,
    edits: [],
    runCompleted: { createdAt: 3, elapsedMs: 7220, previewVersion: 1 },
    thumbnail: null,
    ...overrides,
  }
}

describe('pickShowcaseSessionFields', () => {
  test('copies only allow-listed public fields', () => {
    const picked = pickShowcaseSessionFields(sourceSession())
    expect(picked).toEqual({
      prompt: 'chiya and momo shop in thamel kathmandu',
      preferredLanguage: 'en',
      preferredExportTarget: 'html',
      status: 'preview_ready',
      ready: true,
      elapsed: 7220,
      previewVersion: 1,
      createdAt: 1792444001783,
      updatedAt: 1792444009231,
    })
  })

  test('never carries owner identity, hashes, cost or deployment slug', () => {
    const picked = pickShowcaseSessionFields(sourceSession()) as Record<
      string,
      unknown
    >
    for (const leaked of [
      '_id',
      'userId',
      'ownerEmail',
      'anonOwnerSecretHash',
      'anonymousClientIdHash',
      'clientIpHash',
      'workspace',
      'cost',
      'slackNotification',
      'deploymentSlug',
      'promptCacheKey',
      'showcaseExcluded',
      'isPrivate',
    ]) {
      expect(picked).not.toHaveProperty(leaked)
    }
  })
})

describe('buildImportedSessionDoc', () => {
  test('is public, listed and owner-less', () => {
    const doc = buildImportedSessionDoc(
      pickShowcaseSessionFields(sourceSession({ isPrivate: true })),
    )
    expect(doc.isPrivate).toBe(false)
    expect(doc.isDraft).toBe(false)
    expect(doc).not.toHaveProperty('userId')
    expect(doc).not.toHaveProperty('anonOwnerSecretHash')
    expect(doc).not.toHaveProperty('anonymousClientIdHash')
    expect(doc).not.toHaveProperty('showcaseExcluded')
  })

  test('keeps the source version so a copied thumbnail stays valid', () => {
    const fields = pickShowcaseSessionFields(sourceSession())
    expect(sessionCacheVersion(buildImportedSessionDoc(fields))).toBe(
      '1792444009231',
    )
    expect(sessionCacheVersion({ createdAt: 5 })).toBe('5')
  })
})

describe('storage URL remapping', () => {
  test('finds Convex storage URLs once each, ignoring stock hosts', () => {
    const text = `<img src="${STORAGE_URL}"><img src="${STORAGE_URL}"><img src="https://images.pexels.com/x.jpg">`
    expect(findConvexStorageUrls(text)).toEqual([STORAGE_URL])
    expect(findConvexStorageUrls(undefined)).toEqual([])
  })

  test('collects URLs from modules, preview, siteSpec and edits', () => {
    const other = STORAGE_URL.replace('0b6f5e1c', '1b6f5e1c')
    const urls = collectShowcaseStorageUrls(
      bundle({
        edits: [
          {
            previewVersion: 1,
            editType: 'image',
            afterHtml: `<img src="${other}">`,
            createdAt: 1,
          },
        ],
        preview: {
          version: 1,
          generatedSource: `${HOME_SOURCE}<img src="${STORAGE_URL}">`,
          createdAt: 1,
          source: 'generation',
        },
      }),
    )
    expect(urls.sort()).toEqual([STORAGE_URL, other].sort())
  })

  test('rewrites every occurrence and leaves undefined alone', () => {
    const map = new Map([
      [STORAGE_URL, 'https://prod.convex.cloud/api/storage/new'],
    ])
    expect(rewriteStorageUrls(`a ${STORAGE_URL} b ${STORAGE_URL}`, map)).toBe(
      'a https://prod.convex.cloud/api/storage/new b https://prod.convex.cloud/api/storage/new',
    )
    expect(rewriteStorageUrls(undefined, map)).toBeUndefined()
    expect(rewriteStorageUrls('untouched', new Map())).toBe('untouched')
  })

  test('deploymentNameFromUrl', () => {
    expect(deploymentNameFromUrl('https://lovable-lark-258.convex.cloud')).toBe(
      'lovable-lark-258',
    )
  })
})

describe('collectShowcaseProblems', () => {
  test('accepts a finished public generation', () => {
    expect(collectShowcaseProblems(bundle())).toEqual([])
  })

  test('rejects private, excluded, deleted, draft and clone sessions', () => {
    const problems = collectShowcaseProblems(
      bundle({
        eligibility: {
          isPrivate: true,
          showcaseExcluded: true,
          deleted: true,
          isDraft: true,
          cloneMode: true,
        },
      }),
    )
    expect(problems).toHaveLength(5)
  })

  test('rejects unfinished sessions and missing/unrenderable home', () => {
    const base = bundle()
    expect(
      collectShowcaseProblems({
        ...base,
        session: { ...base.session, status: 'failed' },
      }),
    ).toContain('status is failed, not preview_ready')
    const noHome = collectShowcaseProblems({
      ...base,
      modules: base.modules.filter((module) => module.moduleKey !== 'home'),
      preview: null,
    })
    expect(noHome).toContain('no home module')
    expect(noHome).toContain('no preview row')
    expect(noHome).toContain('home source is not renderable')
    expect(
      collectShowcaseProblems({
        ...base,
        modules: [{ ...base.modules[0], source: 'Error: failed to render' }],
        preview: {
          ...base.preview!,
          generatedSource: 'Error: failed to render',
        },
      }),
    ).toContain('home source is not renderable')
  })

  test('rejects duplicate module keys', () => {
    const base = bundle()
    expect(
      collectShowcaseProblems({
        ...base,
        modules: [base.modules[0], base.modules[0]],
      }),
    ).toContain('duplicate generatedModules moduleKey')
  })

  test('requires every source storage URL to be re-uploaded', () => {
    const base = bundle()
    const withUpload = {
      ...base,
      modules: [
        {
          ...base.modules[0],
          source: `${HOME_SOURCE}<img src="${STORAGE_URL}">`,
        },
      ],
    }
    expect(collectShowcaseProblems(withUpload)).toContain(
      '1 source-deployment storage URL(s) not re-uploaded',
    )
    expect(collectShowcaseProblems(withUpload, new Set([STORAGE_URL]))).toEqual(
      [],
    )
  })
})
