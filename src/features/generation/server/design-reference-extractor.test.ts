import { beforeEach, describe, expect, mock, test } from 'bun:test'

type ExecCall = { file: string; args: string[] }
const execFileCalls: ExecCall[] = []
const execSyncCalls: string[] = []

mock.module('node:child_process', () => ({
  execFileSync: (file: string, args: string[]) => {
    execFileCalls.push({ file, args })
    // Stop right after `open` so the test never needs a real browser.
    if (args.includes('eval')) throw new Error('stop-after-open')
    return ''
  },
  execSync: (command: string) => {
    execSyncCalls.push(command)
    return ''
  },
}))

const { analyzeDesignReference } = await import('./design-reference-extractor')

beforeEach(() => {
  execFileCalls.length = 0
  execSyncCalls.length = 0
})

describe('analyzeDesignReference — shell injection', () => {
  test.each([
    'https://8.8.8.8/$(touch /tmp/pwned)',
    'https://8.8.8.8/`touch /tmp/pwned`',
    'https://8.8.8.8/";touch /tmp/pwned;"',
  ])('passes %s as one argv element, never through a shell', async (url) => {
    await analyzeDesignReference(url).catch(() => {})

    expect(execSyncCalls).toEqual([])
    const open = execFileCalls.find((c) => c.args.includes('open'))
    expect(open?.file).toBe('agent-browser')
    const openIndex = open?.args.indexOf('open') ?? -1
    // The argv element is the (URL-normalised) payload, verbatim, as a
    // single argument — no quoting, no splitting.
    expect(open?.args[openIndex + 1]).toBe(url)
    expect(open?.args).toHaveLength(openIndex + 2)
  })
})

describe('analyzeDesignReference — SSRF guard', () => {
  test.each([
    'https://127.0.0.1/',
    'https://169.254.169.254/latest/meta-data/',
    'http://10.0.0.5/admin',
    'https://localhost/',
    'file:///etc/passwd',
    'javascript:alert(1)',
  ])('rejects %s before any browser call', async (url) => {
    await expect(analyzeDesignReference(url)).rejects.toThrow(/Blocked URL/)
    expect(execFileCalls).toEqual([])
    expect(execSyncCalls).toEqual([])
  })
})
