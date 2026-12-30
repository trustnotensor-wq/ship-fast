import { describe, it, expect } from 'vite-plus/test'
import { createRenderQueue, type RenderRequest } from './render-queue'

function makeQueue() {
  const spawned: RenderRequest[] = []
  const queue = createRenderQueue((req) => spawned.push(req))
  return { queue, spawned }
}

describe('createRenderQueue', () => {
  it('starts the first request immediately', () => {
    const { queue, spawned } = makeQueue()
    expect(queue.enqueue({ sessionId: 'a' })).toBe('started')
    expect(spawned).toEqual([{ sessionId: 'a' }])
  })

  it('queues a different session while a render is running', () => {
    const { queue, spawned } = makeQueue()
    queue.enqueue({ sessionId: 'a' })
    expect(queue.enqueue({ sessionId: 'b' })).toBe('queued')
    expect(spawned).toHaveLength(1)
  })

  it('dedupes the same session whether running or pending', () => {
    const { queue } = makeQueue()
    queue.enqueue({ sessionId: 'a' })
    queue.enqueue({ sessionId: 'b' })
    expect(queue.enqueue({ sessionId: 'a' })).toBe('duplicate')
    expect(queue.enqueue({ sessionId: 'b' })).toBe('duplicate')
  })

  it('launches queued sessions in FIFO order as children exit', () => {
    const { queue, spawned } = makeQueue()
    queue.enqueue({ sessionId: 'a' })
    queue.enqueue({ sessionId: 'b', slackTs: '111.222' })
    queue.enqueue({ sessionId: 'c' })

    queue.onChildExit('a')
    expect(spawned).toEqual([
      { sessionId: 'a' },
      { sessionId: 'b', slackTs: '111.222' },
    ])

    queue.onChildExit('b')
    expect(spawned.map((r) => r.sessionId)).toEqual(['a', 'b', 'c'])
  })

  it('accepts a session again after its child exits', () => {
    const { queue, spawned } = makeQueue()
    queue.enqueue({ sessionId: 'a' })
    queue.onChildExit('a')
    expect(queue.enqueue({ sessionId: 'a' })).toBe('started')
    expect(spawned).toHaveLength(2)
  })

  it('returns to idle after the last pending session finishes', () => {
    const { queue } = makeQueue()
    queue.enqueue({ sessionId: 'a' })
    queue.enqueue({ sessionId: 'b' })
    queue.onChildExit('a')
    queue.onChildExit('b')
    expect(queue.enqueue({ sessionId: 'c' })).toBe('started')
  })
})
