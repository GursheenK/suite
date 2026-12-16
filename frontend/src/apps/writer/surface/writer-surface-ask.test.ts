import { afterEach, expect, it, vi } from 'vitest'

import { api, client } from '@/api'
import { useRootStore } from '@/stores/root'

import { buttonLabelled, openedSurface, resetSurface } from './writer-surface-fixtures'

vi.hoisted(() => {
  vi.stubGlobal('__SUITE_BUILD__', '100')
  vi.stubEnv('DEV', false)
})

vi.mock('frappe-ui', async () => (await import('./writer-surface-fakes')).fakeFrappeUi())
vi.mock('@/apps/drive', async (importOriginal) => {
  const { fakeDrive } = await import('./writer-surface-fakes')
  return fakeDrive(await importOriginal<typeof import('@/apps/drive')>())
})
vi.mock('@/platform/session', async (importOriginal) => {
  const { fakeSession } = await import('./writer-surface-fakes')
  return fakeSession(await importOriginal<typeof import('@/platform/session')>())
})
vi.mock('@/apps/writer/components/CoreEditor.vue', async () =>
  (await import('./writer-surface-fakes')).fakeCoreEditor(),
)
vi.mock('@/apps/writer/collab', () => ({
  BODY_FIELD: 'default',
}))
vi.mock('@/platform/collab', async () =>
  (await import('./writer-surface-fakes')).fakeCollabPlatform(),
)
vi.mock('./writerDocument', async (importOriginal) => {
  const { fakeWriterDocument } = await import('./writer-surface-fakes')
  return fakeWriterDocument(await importOriginal<typeof import('./writerDocument')>())
})
vi.mock('@/apps/writer/components/CollabTextEditor.vue', async (importOriginal) => {
  const { fakeCollabTextEditor } = await import('./writer-surface-fakes')
  const real =
    await importOriginal<typeof import('@/apps/writer/components/CollabTextEditor.vue')>()
  return fakeCollabTextEditor(real)
})
vi.mock('@/platform/collab/UsersBar.vue', () => ({ default: { render: () => null } }))
vi.mock('./WriterDocumentMenu.vue', async () =>
  (await import('./writer-surface-fakes')).fakeDocumentMenu(),
)
vi.mock('@/platform/collab/names', async (importOriginal) => {
  const { fakeNames } = await import('./writer-surface-fakes')
  return fakeNames(await importOriginal<typeof import('@/platform/collab/names')>())
})
vi.mock('./VersionPreview.vue', async () =>
  (await import('./writer-surface-fakes')).fakeVersionPreview(),
)

afterEach(resetSurface)

it.each([false, true])('offers Flow only when it is set up (ready: %s)', async (ready) => {
  const query = client.query.bind(client)
  const status = vi.spyOn(client, 'query').mockImplementation(async (operation, ...rest) => {
    if (operation === api.writer.flow.status) {
      return { ready }
    }

    return query(operation, ...rest)
  })
  const root = await openedSurface()
  await vi.waitFor(() =>
    expect(status).toHaveBeenCalledWith(api.writer.flow.status, {}, expect.anything()),
  )
  await vi.waitFor(() => expect(Boolean(buttonLabelled(root, 'Ask Flow'))).toBe(ready))

  const palette = useRootStore()
  const ids = palette.paletteGroups.flatMap((group) => group.commands.map((command) => command.id))
  expect(ids.includes('writer-catch-up')).toBe(ready)
  expect(Boolean(palette.paletteAsk)).toBe(ready)
})
