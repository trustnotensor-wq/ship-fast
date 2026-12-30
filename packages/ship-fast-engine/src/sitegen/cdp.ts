// cdp — raw Chrome DevTools Protocol client over WebSocket.
// Primary target is the shared browserless fleet (wss://host?token=); a local
// chromium with --remote-debugging-port is the dev fallback. No playwright.
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

type CdpEventHandler = (params: Record<string, unknown>) => void

interface Pending {
  resolve: (v: any) => void
  reject: (e: Error) => void
}

const DEBUG_PORT_RE = /DevTools listening on (ws:\/\/\S+)/

// Locate a chromium binary for the local-dev fallback: playwright's browser
// cache, common system installs, or CHROME_PATH.
const findChromium = (): string | null => {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH))
    return process.env.CHROME_PATH
  const cache = join(homedir(), 'Library/Caches/ms-playwright')
  try {
    for (const dir of readdirSync(cache)
      .filter((d) => d.startsWith('chromium'))
      .sort()
      .reverse()) {
      const bin = join(
        cache,
        dir,
        'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
      )
      if (existsSync(bin)) return bin
      const binX64 = join(
        cache,
        dir,
        'chrome-mac/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
      )
      if (existsSync(binX64)) return binX64
    }
  } catch {
    /* no cache */
  }
  for (const p of [
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ])
    if (existsSync(p)) return p
  return null
}

export interface CdpTarget {
  sessionId: string
  send: (method: string, params?: Record<string, unknown>) => Promise<any>
  evaluate: <T = any>(expression: string, awaitPromise?: boolean) => Promise<T>
  navigate: (url: string) => Promise<void>
  screenshot: () => Promise<string> // base64 jpeg
  click: (x: number, y: number) => Promise<void>
  type: (text: string) => Promise<void>
  selectAll: () => Promise<void>
  setViewport: (w: number, h: number) => Promise<void>
  scrollBy: (dx: number, dy: number) => Promise<void>
  startScreencast: (onFrame: (jpeg: string) => void) => Promise<void>
  stopScreencast: () => Promise<void>
  on: (event: string, handler: CdpEventHandler) => void
  close: () => Promise<void>
}

export class CdpBrowser {
  private ws: WebSocket
  private nextId = 1
  private pending = new Map<number, Pending>()
  private listeners = new Map<
    string,
    Set<{ sessionId?: string; handler: CdpEventHandler }>
  >()
  private localProc: ChildProcess | null = null
  private ready: Promise<void>

  private constructor(ws: WebSocket, localProc: ChildProcess | null) {
    this.ws = ws
    this.localProc = localProc
    this.ready = new Promise((resolve, reject) => {
      ws.addEventListener('open', () => resolve(), { once: true })
      ws.addEventListener('error', () => reject(new Error('cdp ws error')), {
        once: true,
      })
    })
    ws.addEventListener('message', (ev) => {
      let msg: any
      try {
        msg = JSON.parse(
          typeof ev.data === 'string' ? ev.data : String(ev.data),
        )
      } catch {
        return
      }
      if (msg.id !== undefined) {
        const p = this.pending.get(msg.id)
        if (!p) return
        this.pending.delete(msg.id)
        if (msg.error)
          p.reject(new Error(`${msg.error.message ?? 'cdp error'}`))
        else p.resolve(msg.result ?? {})
      } else if (msg.method) {
        const subs = this.listeners.get(msg.method)
        if (subs)
          for (const s of subs)
            if (!s.sessionId || s.sessionId === msg.sessionId)
              s.handler(msg.params ?? {})
      }
    })
  }

  // Connect to browserless when configured, else spawn a local chromium with
  // a debugging port and attach to its browser-level ws endpoint.
  static async open(): Promise<CdpBrowser> {
    const host = process.env.BROWSERLESS_HOST
    const token = process.env.BROWSERLESS_TOKEN
    if (host && token) {
      const scheme =
        host.startsWith('ws') || host.startsWith('http')
          ? host.replace(/^http/, 'ws')
          : `wss://${host}`
      // 30min cap — browserless kills sessions ~30s in otherwise, and
      // heal + agent exploration outlive that.
      const url = `${scheme}?token=${token}&timeout=1800000`
      const b = new CdpBrowser(new WebSocket(url), null)
      await b.ready
      return b
    }
    const bin = findChromium()
    if (!bin)
      throw new Error('cdp: no BROWSERLESS_HOST and no local chromium found')
    const port = 9000 + Math.floor(Math.random() * 1000)
    const proc = spawn(
      bin,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
        `--remote-debugging-port=${port}`,
        '--user-data-dir=/tmp/cdp-profile-' + port,
        'about:blank',
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    )
    const wsUrl = await new Promise<string>((resolve, reject) => {
      const t = setTimeout(
        () => reject(new Error('cdp: chromium ws timeout')),
        10000,
      )
      proc.stderr!.on('data', (d) => {
        const m = DEBUG_PORT_RE.exec(d.toString())
        if (m) {
          clearTimeout(t)
          resolve(m[1])
        }
      })
    })
    const b = new CdpBrowser(new WebSocket(wsUrl), proc)
    await b.ready
    return b
  }

  send(
    method: string,
    params: Record<string, unknown> = {},
    sessionId?: string,
  ): Promise<any> {
    const id = this.nextId++
    const payload: Record<string, unknown> = { id, method, params }
    if (sessionId) payload.sessionId = sessionId
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.ws.send(JSON.stringify(payload))
    })
  }

  on(event: string, handler: CdpEventHandler, sessionId?: string): void {
    let subs = this.listeners.get(event)
    if (!subs) {
      subs = new Set()
      this.listeners.set(event, subs)
    }
    subs.add({ sessionId, handler })
  }

  // New target → flattened session → session-scoped command channel.
  async newPage(
    opts: { width?: number; height?: number; mobile?: boolean } = {},
  ): Promise<CdpTarget> {
    // background:false — backgrounded targets are occluded and get no
    // BeginFrames in new headless (Chrome 153+): Page.startScreencast then
    // silently produces zero frames. Foreground keeps the compositor running.
    const { targetId } = await this.send('Target.createTarget', {
      url: 'about:blank',
      background: false,
    })
    const { sessionId } = await this.send('Target.attachToTarget', {
      targetId,
      flatten: true,
    })
    const browser = this
    const send = (method: string, params: Record<string, unknown> = {}) =>
      browser.send(method, params, sessionId)
    const target: CdpTarget = {
      sessionId,
      send,
      evaluate: async <T>(
        expression: string,
        awaitPromise = false,
      ): Promise<T> => {
        const res = await send('Runtime.evaluate', {
          expression,
          returnByValue: true,
          awaitPromise,
        })
        if (res.exceptionDetails)
          throw new Error(
            res.exceptionDetails.exception?.description ??
              res.exceptionDetails.text ??
              'evaluate failed',
          )
        return res.result?.value as T
      },
      navigate: async (url: string) => {
        await send('Page.enable')
        await send('Runtime.enable')
        await send('Log.enable')
        await send('Network.enable')
        await send('Page.navigate', { url })
        // wait for loadEventFired or readyState complete
        const deadline = Date.now() + 15000
        while (Date.now() < deadline) {
          const state = await target
            .evaluate<string>('document.readyState')
            .catch(() => null)
          if (state === 'complete') break
          await new Promise((r) => setTimeout(r, 100))
        }
      },
      screenshot: async () =>
        (await send('Page.captureScreenshot', { format: 'jpeg', quality: 72 }))
          .data as string,
      click: async (x, y) => {
        for (const type of ['mousePressed', 'mouseReleased'] as const)
          await send('Input.dispatchMouseEvent', {
            type,
            x,
            y,
            button: 'left',
            clickCount: 1,
          })
      },
      type: (text) => send('Input.insertText', { text }),
      selectAll: async () => {
        const mod = process.platform === 'darwin' ? 4 : 2
        await send('Input.dispatchKeyEvent', {
          type: 'keyDown',
          key: 'a',
          code: 'KeyA',
          modifiers: mod,
          commands: ['selectAll'],
        })
        await send('Input.dispatchKeyEvent', {
          type: 'keyUp',
          key: 'a',
          code: 'KeyA',
          modifiers: mod,
        })
      },
      setViewport: (w, h) =>
        send('Emulation.setDeviceMetricsOverride', {
          width: w,
          height: h,
          deviceScaleFactor: 1,
          mobile: w < 500,
        }),
      scrollBy: (dx, dy) =>
        send('Input.dispatchMouseEvent', {
          type: 'mouseWheel',
          x: Math.round(viewportWidth / 2),
          y: Math.round(viewportHeight * 0.77),
          deltaX: dx,
          deltaY: dy,
        }),
      startScreencast: async (onFrame) => {
        let loggedSurface = false
        browser.on(
          'Page.screencastFrame',
          async (params) => {
            const meta = params.metadata as
              | { deviceWidth?: number; deviceHeight?: number }
              | undefined
            if (!loggedSurface && meta?.deviceWidth) {
              loggedSurface = true
              console.log(
                `  [cdp] screencast surface ${meta.deviceWidth}x${meta.deviceHeight} (viewport ${viewportWidth}x${viewportHeight})`,
              )
            }
            if (params.data) onFrame(params.data as string)
            send('Page.screencastFrameAck', {
              sessionId: params.sessionId,
            }).catch(() => {})
          },
          sessionId,
        )
        await send('Page.startScreencast', {
          format: 'jpeg',
          quality: 70,
          everyNthFrame: 2,
        })
      },
      stopScreencast: () => send('Page.stopScreencast'),
      on: (event, handler) => browser.on(event, handler, sessionId),
      close: () =>
        browser.send('Target.closeTarget', { targetId }).catch(() => {}),
    }
    const viewportWidth = opts.width ?? 1120
    const viewportHeight = opts.height ?? 780
    await send('Page.enable')
    await send('Emulation.setDeviceMetricsOverride', {
      width: viewportWidth,
      height: viewportHeight,
      deviceScaleFactor: 1,
      mobile: opts.mobile ?? false,
    })
    // setDeviceMetricsOverride only pins the LAYOUT viewport — on old-headless
    // builds (some browserless images) Page.startScreencast captures the OS
    // window framebuffer instead, which stays at its launch size and leaves the
    // page in a corner of a wider surface. Pin the surface itself; unsupported
    // on new headless, so failures are ignored.
    await send('Emulation.setVisibleSize', {
      width: viewportWidth,
      height: viewportHeight,
    }).catch(() => {})
    try {
      const { windowId } = await browser.send('Browser.getWindowForTarget', {
        targetId,
      })
      await browser.send('Browser.setWindowBounds', {
        windowId,
        bounds: {
          width: viewportWidth,
          height: viewportHeight,
          windowState: 'normal',
        },
      })
    } catch {
      /* headless variants without window management */
    }
    await send('Emulation.setFocusEmulationEnabled', { enabled: true })
    return target
  }

  async close(): Promise<void> {
    try {
      this.ws.close()
    } catch {
      /* closed */
    }
    this.localProc?.kill()
  }
}
