import { fromPartial } from '@total-typescript/shoehorn'
import { expect, it, vi } from 'vitest'
import { effectScope } from 'vue'

import type { DocumentSession } from '@/apps/drive'
import { TransportError } from '@/platform/transport'

import { useAsk } from './useAsk'

const { query, mutation, ask, followUp, stop, get } = vi.hoisted(() => ({
  query: vi.fn(),
  mutation: vi.fn(async () => null),
  ask: { id: 'ask', errors: ['DriveError', 'FlowNotReady'] },
  followUp: { id: 'followUp', errors: ['DriveError', 'FlowNotReady'] },
  stop: { id: 'stop', errors: ['DriveError'] },
  get: { id: 'get', errors: ['DriveNotFound'] },
}))
vi.mock('@/platform/translation', () => ({ translate: (text: string) => text }))
vi.mock('@/api', () => ({
  api: { writer: { asks: { create: ask, followUp, stop, get } } },
  client: { query, mutation },
}))

const session = fromPartial<DocumentSession>({ nodeId: 'doc1', credentials: { context: {} } })

function held() {
  const { promise, resolve: land } = Promise.withResolvers()
  return { promise, land }
}

it('shows only the latest ask, and stops an ask it replaced, closed, left or was told to stop once its session lands', async () => {
  const scope = effectScope()
  const thread = scope.run(() => useAsk(session))!
  const first = held()
  mutation.mockReturnValueOnce(first.promise)
  thread.ask('What does it cost?')
  mutation.mockResolvedValueOnce({ session: 's2', status: 'answered', answer: 'Ten' })
  thread.ask('And the tax?')
  await vi.waitFor(() => expect(thread.latest.value?.answer).toBe('Ten'))
  first.land({ session: 's1', status: 'working' })
  await vi.waitFor(() =>
    expect(mutation).toHaveBeenLastCalledWith(stop, { session: 's1' }, expect.anything()),
  )
  expect(thread.latest.value?.session).toBe('s2')

  mutation.mockResolvedValueOnce({ session: 's3', status: 'working' })
  thread.ask('Who pays?')
  await vi.waitFor(() => expect(thread.latest.value?.session).toBe('s3'))
  mutation.mockResolvedValueOnce(null).mockResolvedValueOnce({ session: 's8', status: 'working' })
  thread.ask('Who signs?')
  expect(mutation).toHaveBeenCalledWith(stop, { session: 's3' }, expect.anything())
  await vi.waitFor(() => expect(thread.latest.value?.session).toBe('s8'))
  thread.close()
  expect(mutation).toHaveBeenLastCalledWith(stop, { session: 's8' }, expect.anything())

  const unseen = held()
  mutation.mockReturnValueOnce(unseen.promise)
  thread.ask('When?')
  thread.close()
  unseen.land({ session: 's4', status: 'working' })
  await vi.waitFor(() =>
    expect(mutation).toHaveBeenLastCalledWith(stop, { session: 's4' }, expect.anything()),
  )
  expect(thread.latest.value).toBeNull()

  const stopped = held()
  mutation.mockReturnValueOnce(stopped.promise)
  thread.ask('Who decides?')
  thread.stop()
  stopped.land({ session: 's7', status: 'working' })
  await vi.waitFor(() =>
    expect(mutation).toHaveBeenLastCalledWith(stop, { session: 's7' }, expect.anything()),
  )
  expect(thread.ending.value).toBe('Stopped.')

  const leaving = held()
  mutation.mockReturnValueOnce(leaving.promise)
  thread.ask('When is it due?')
  scope.stop()
  leaving.land({ session: 's9', status: 'working' })
  await vi.waitFor(() =>
    expect(mutation).toHaveBeenLastCalledWith(stop, { session: 's9' }, expect.anything()),
  )
})

it("says why a run ended: its loop cap, a stop, the server's refusal, or one plain sentence it can try again unless it followed up", async () => {
  const thread = effectScope().run(() => useAsk(session))!
  mutation.mockResolvedValueOnce({ session: 's5', status: 'capped' })
  thread.ask('What does it cost?')
  await vi.waitFor(() => expect(thread.latest.value?.status).toBe('capped'))
  expect(thread.ending.value).toBe(
    'This was too much for one ask. Try asking for something smaller.',
  )
  expect(thread.canRetry.value).toBe(false)

  mutation.mockResolvedValueOnce({ session: 's6', status: 'working' })
  mutation.mockResolvedValueOnce({ session: 's6', status: 'working' })
  thread.ask('And the tax?')
  await vi.waitFor(() => expect(thread.latest.value?.session).toBe('s6'))
  thread.stop()
  expect(thread.ending.value).toBe('Stopped.')
  expect(thread.canRetry.value).toBe(false)

  mutation.mockRejectedValueOnce(new Error('Failed to fetch'))
  thread.ask('Who pays?')
  await vi.waitFor(() => expect(thread.refused.value).toBe(true))
  expect(thread.ending.value).toBe("Flow couldn't finish this.")
  expect(thread.canRetry.value).toBe(true)
  mutation.mockResolvedValueOnce({ session: 's10', status: 'answered', answer: 'Ten' })
  mutation.mockClear()
  thread.retry()
  expect(mutation).toHaveBeenCalledExactlyOnceWith(
    ask,
    { node: 'doc1', question: 'Who pays?' },
    expect.anything(),
  )
  await vi.waitFor(() => expect(thread.latest.value?.answer).toBe('Ten'))

  mutation.mockRejectedValueOnce(new Error('Failed to fetch'))
  thread.followUp('And who pays it?')
  await vi.waitFor(() => expect(thread.refused.value).toBe(true))
  expect(mutation).toHaveBeenLastCalledWith(
    followUp,
    { session: 's10', question: 'And who pays it?' },
    expect.anything(),
  )
  expect(thread.ending.value).toBe("Flow couldn't finish this.")
  expect(thread.canRetry.value).toBe(false)

  const words = 'Ask a question of up to 2000 characters'
  const refusal = { type: 'DriveError', status: 400, message: words, fromServer: true }
  mutation.mockRejectedValueOnce(new TransportError(refusal))
  thread.ask('x'.repeat(2001))
  await vi.waitFor(() => expect(thread.ending.value).toBe(words))
  expect(thread.canRetry.value).toBe(false)

  const fault = { type: 'FlowFailed', status: 500, message: 'Flow broke', fromServer: true }
  mutation.mockRejectedValueOnce(new TransportError(fault))
  thread.ask('Who signs?')
  await vi.waitFor(() => expect(thread.refused.value).toBe(true))
  expect(thread.ending.value).toBe("Flow couldn't finish this.")
  expect(thread.canRetry.value).toBe(true)
})

it('keeps asking through a passing failure for a while, ends on a gone question, a broken answer or a server fault, and stops a run it gives up on', async () => {
  vi.useFakeTimers()
  const thread = effectScope().run(() => useAsk(session))!
  const dropped = { type: 'NetworkError', status: 0, message: 'Failed to fetch' }
  const words = 'That question was not found'
  const gone = { type: 'DriveNotFound', status: 404, message: words, fromServer: true }
  const fault = { type: 'InternalError', status: 500, message: 'Traceback', fromServer: true }
  const busy = { type: 'ServiceUnavailable', status: 503, message: 'Busy' }
  const working = { session: 's7', status: 'working' }
  mutation.mockReset().mockResolvedValue(working)
  query.mockResolvedValue(working)
  query.mockRejectedValueOnce(new TransportError(dropped))
  query.mockResolvedValueOnce(working)
  query.mockRejectedValueOnce(new TransportError(gone))
  thread.ask('What does it cost?')
  await vi.advanceTimersByTimeAsync(5_000)
  expect(thread.ending.value).toBe(words)
  expect(mutation).not.toHaveBeenCalledWith(stop, expect.anything(), expect.anything())

  for (const failure of [new TransportError(fault), new Error('answer has no status')]) {
    query.mockRejectedValueOnce(failure)
    thread.ask('And the tax?')
    await vi.advanceTimersByTimeAsync(5_000)
    expect([thread.latest.value?.status, thread.ending.value]).toEqual([
      'failed',
      "Flow couldn't finish this.",
    ])
  }

  query.mockRejectedValue(new TransportError(busy))
  thread.ask('Who pays?')
  mutation.mockClear()
  await vi.advanceTimersByTimeAsync(5 * 60_000)
  vi.useRealTimers()
  query.mockReset()
  expect(thread.latest.value?.status).toBe('failed')
  expect(thread.canRetry.value).toBe(true)
  expect(mutation.mock.calls).toEqual([[stop, { session: 's7' }, expect.anything()]])
  mutation.mockReset()
})
