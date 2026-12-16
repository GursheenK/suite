import { fromPartial } from '@total-typescript/shoehorn'
import { expect, it, vi } from 'vitest'
import { effectScope } from 'vue'

import type { DocumentSession } from '@/apps/drive'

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

it('makes a presentation at once, and offers the earlier one before making another', async () => {
  mutation.mockResolvedValue({ session: 's1', status: 'done', presentation: null })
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
})

it('stops a running ask when the card closes', async () => {
  mutation.mockResolvedValue({ session: 's2', status: 'working', presentation: null })
  const thread = effectScope().run(() => useAsk(session))!
  thread.ask('What does it cost?')
  await vi.waitFor(() => expect(thread.latest.value?.session).toBe('s2'))

  thread.close()

  expect(mutation).toHaveBeenLastCalledWith('stop', { session: 's2' }, expect.anything())
})
