import { describe, it, expect } from 'vite-plus/test'
import { stagedRuntimeEnv } from './ffmpeg'

// The staged ffmpeg / Chromium in the run image only load with the
// /app/.runtime env the nixpacks [start] cmd sets. stagedRuntimeEnv must
// reproduce it for processes that did not inherit it (docker exec, workers).
const ROOT = '/app/.runtime'

describe('stagedRuntimeEnv', () => {
  it('adds the start-cmd runtime env to a bare docker-exec env', () => {
    const env = stagedRuntimeEnv({ PATH: '/usr/bin:/bin', HOME: '/root' }, ROOT)
    expect(env).toEqual({
      PATH: '/app/.runtime/bin:/usr/bin:/bin',
      LD_LIBRARY_PATH: '/app/.runtime/lib',
      FONTCONFIG_PATH: '/app/.runtime/etc/fonts',
      XDG_DATA_HOME: '/app/.runtime/share',
      HOME: '/root',
    })
  })

  it('is a no-op on the server (PID 1) env', () => {
    const pid1 = {
      PATH: '/app/.runtime/bin:/usr/local/bin:/usr/bin',
      LD_LIBRARY_PATH: '/app/.runtime/lib:',
      FONTCONFIG_PATH: '/app/.runtime/etc/fonts',
      XDG_DATA_HOME: '/app/.runtime/share',
    }
    expect(stagedRuntimeEnv(pid1, ROOT)).toEqual(pid1)
  })

  it('keeps an existing LD_LIBRARY_PATH after the staged lib dir', () => {
    expect(
      stagedRuntimeEnv({ LD_LIBRARY_PATH: '/opt/lib' }, ROOT).LD_LIBRARY_PATH,
    ).toBe('/app/.runtime/lib:/opt/lib')
  })

  it('leaves the env untouched when there is no staged runtime (local dev)', () => {
    const base = { PATH: '/usr/bin' }
    expect(stagedRuntimeEnv(base, undefined)).toBe(base)
  })
})
