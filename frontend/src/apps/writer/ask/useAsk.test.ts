import { fromPartial } from '@total-typescript/shoehorn'
import { expect, it, vi } from 'vitest'
import { effectScope } from 'vue'

import type { DocumentSession } from '@/apps/drive'
import { TransportError } from '@/platform/transport'

import { useAsk } from './useAsk'

const { query, mutation } = vi.hoisted(() => ({ query: vi.fn(), mutation: vi.fn() }))
vi.mock('@/platform/translation', () => ({ translate: (text: string) => text }))
vi.mock('@/api', () => ({
  api: {
    writer: {
      asks: { create: 'ask', stop: 'stop' },
      presentations: { earlier: 'earlier', create: 'create' },
    },
  },
  client: { query, mutation },
}))

const session = fromPartial<DocumentSession>({ nodeId: 'doc1', credentials: { context: {} } })
const earlier = { node: 'p1', made_on: '2026-12-15T10:00:00' }

function held() {
  let land: (value: unknown) => void = () => undefined
  const promise = new Promise((resolve) => (land = resolve))
  return { promise, land }
}

it('makes a presentation at once, offers the earlier one first, and makes none once closed', async () => {
  mutation.mockResolvedValue({ session: 's1', kind: 'presentation', status: 'done' })
  const thread = effectScope().run(() => useAsk(session))!

  query.mockResolvedValueOnce({ earlier: null })
  thread.present()
  await vi.waitFor(() => expect(mutation).toHaveBeenCalledTimes(1))
  expect(mutation).toHaveBeenLastCalledWith('create', { node: 'doc1' }, expect.anything())

  query.mockResolvedValueOnce({ earlier })
  thread.present()
  await vi.waitFor(() => expect(thread.offered.value).toEqual(earlier))
  expect(thread.latest.value).toBeNull()
  expect(mutation).toHaveBeenCalledTimes(1)

  thread.presentAgain()
  await vi.waitFor(() => expect(mutation).toHaveBeenCalledTimes(2))
  expect(mutation).toHaveBeenLastCalledWith('create', { node: 'doc1' }, expect.anything())
  expect(thread.offered.value).toBeNull()

  const looking = held()
  query.mockReturnValueOnce(looking.promise)
  thread.present()
  thread.close()
  looking.land({ earlier: null })
  await new Promise((resolve) => setTimeout(resolve))
  expect(mutation).toHaveBeenCalledTimes(2)
  expect(thread.latest.value).toBeNull()
})

it('shows only the latest ask, and stops an ask it replaced, closed, left or was told to stop once its session lands', async () => {
  const scope = effectScope()
  const thread = scope.run(() => useAsk(session))!
  const first = held()
  mutation.mockReturnValueOnce(first.promise)
  thread.ask('What does it cost?')
  mutation.mockResolvedValueOnce({ session: 's2', kind: 'ask', status: 'answered', answer: 'Ten' })
  thread.ask('And the tax?')
  await vi.waitFor(() => expect(thread.latest.value?.answer).toBe('Ten'))
  first.land({ session: 's1', kind: 'ask', status: 'working' })
  await vi.waitFor(() =>
    expect(mutation).toHaveBeenLastCalledWith('stop', { session: 's1' }, expect.anything()),
  )
  expect(thread.latest.value?.session).toBe('s2')

  mutation.mockResolvedValueOnce({ session: 's3', kind: 'ask', status: 'working' })
  thread.ask('Who pays?')
  await vi.waitFor(() => expect(thread.latest.value?.session).toBe('s3'))
  mutation
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce({ session: 's8', kind: 'ask', status: 'working' })
  thread.ask('Who signs?')
  expect(mutation).toHaveBeenCalledWith('stop', { session: 's3' }, expect.anything())
  await vi.waitFor(() => expect(thread.latest.value?.session).toBe('s8'))
  thread.close()
  expect(mutation).toHaveBeenLastCalledWith('stop', { session: 's8' }, expect.anything())

  const unseen = held()
  mutation.mockReturnValueOnce(unseen.promise)
  thread.ask('When?')
  thread.close()
  unseen.land({ session: 's4', kind: 'ask', status: 'working' })
  await vi.waitFor(() =>
    expect(mutation).toHaveBeenLastCalledWith('stop', { session: 's4' }, expect.anything()),
  )
  expect(thread.latest.value).toBeNull()

  const stopped = held()
  mutation.mockReturnValueOnce(stopped.promise)
  thread.presentAgain()
  thread.stop()
  stopped.land({ session: 's7', kind: 'presentation', status: 'working' })
  await vi.waitFor(() =>
    expect(mutation).toHaveBeenLastCalledWith('stop', { session: 's7' }, expect.anything()),
  )
  expect(thread.ending.value).toBe('Stopped.')

  const leaving = held()
  mutation.mockReturnValueOnce(leaving.promise)
  thread.ask('When is it due?')
  scope.stop()
  leaving.land({ session: 's9', kind: 'ask', status: 'working' })
  await vi.waitFor(() =>
    expect(mutation).toHaveBeenLastCalledWith('stop', { session: 's9' }, expect.anything()),
  )
})

it("says why a run ended: its loop cap, a stop, the server's refusal, or one plain sentence it can try again", async () => {
  const thread = effectScope().run(() => useAsk(session))!
  mutation.mockResolvedValueOnce({ session: 's5', kind: 'ask', status: 'capped' })
  thread.ask('What does it cost?')
  await vi.waitFor(() => expect(thread.latest.value?.status).toBe('capped'))
  expect(thread.ending.value).toBe(
    'This was too much for one ask. Try asking for something smaller.',
  )
  expect(thread.canRetry.value).toBe(false)

  mutation.mockResolvedValueOnce({ session: 's6', kind: 'ask', status: 'working' })
  mutation.mockResolvedValueOnce({ session: 's6', kind: 'ask', status: 'working' })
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
  mutation.mockResolvedValueOnce({ session: 's10', kind: 'ask', status: 'answered', answer: 'Ten' })
  mutation.mockClear()
  thread.retry()
  expect(mutation).toHaveBeenCalledExactlyOnceWith(
    'ask',
    { node: 'doc1', question: 'Who pays?' },
    expect.anything(),
  )
  await vi.waitFor(() => expect(thread.latest.value?.answer).toBe('Ten'))

  const words = 'Ask a question of up to 2000 characters'
  const refusal = { type: 'ValidationError', status: 417, message: words, fromServer: true }
  mutation.mockRejectedValueOnce(new TransportError(refusal))
  thread.ask('x'.repeat(2001))
  await vi.waitFor(() => expect(thread.ending.value).toBe(words))
  expect(thread.canRetry.value).toBe(false)
})

it('keeps asking through a passing failure for a while, ends on a gone question, a broken answer or a server fault, and stops a run it gives up on', async () => {
  vi.useFakeTimers()
  const thread = effectScope().run(() => useAsk(session))!
  const dropped = { type: 'NetworkError', status: 0, message: 'Failed to fetch' }
  const words = 'That question was not found'
  const gone = { type: 'DriveNotFound', status: 404, message: words, fromServer: true }
  const fault = { type: 'InternalError', status: 500, message: 'Traceback', fromServer: true }
  const busy = { type: 'ServiceUnavailable', status: 503, message: 'Busy' }
  const working = { session: 's7', kind: 'ask', status: 'working' }
  mutation.mockReset().mockResolvedValue(working)
  query.mockResolvedValue(working)
  query.mockRejectedValueOnce(new TransportError(dropped))
  query.mockResolvedValueOnce(working)
  query.mockRejectedValueOnce(new TransportError(gone))
  thread.ask('What does it cost?')
  await vi.advanceTimersByTimeAsync(5_000)
  expect(thread.ending.value).toBe(words)
  expect(mutation).not.toHaveBeenCalledWith('stop', expect.anything(), expect.anything())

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
  expect(mutation.mock.calls).toEqual([['stop', { session: 's7' }, expect.anything()]])
  mutation.mockReset()
})
