import { computed, onScopeDispose, ref, shallowRef, type Ref, type ShallowRef } from 'vue'

import { api, client, type OutputOf } from '@/api'
import type { DocumentSession } from '@/apps/drive'
import { refusalText } from '@/platform/feedback'
import { translate as __ } from '@/platform/translation'

export type Asked = OutputOf<typeof api.writer.asks.get>
export type AskKind = 'ask' | 'summary' | 'catchUp' | 'presentation'
export type Earlier = NonNullable<OutputOf<typeof api.writer.presentations.earlier>['earlier']>

interface Thread {
  session: DocumentSession
  latest: ShallowRef<Asked | null>
  earlier: ShallowRef<Asked[]>
  refused: Ref<boolean>
  refusal: ShallowRef<unknown>
  stopped: Ref<boolean>
  kind: Ref<AskKind>
  offered: ShallowRef<Earlier | null>
  timer?: ReturnType<typeof setTimeout>
}

const POLL_MS = 1_500

function ending(thread: Thread) {
  if (thread.stopped.value && !thread.refused.value) {
    return __('Stopped.')
  }

  if (thread.latest.value?.status === 'capped') {
    return __('Flow ran out of steps before it finished.')
  }

  return refusalText(thread.refusal.value, __("Flow couldn't finish this."))
}

export function useAsk(session: DocumentSession) {
  const thread: Thread = {
    session,
    latest: shallowRef(null),
    earlier: shallowRef([]),
    refused: ref(false),
    refusal: shallowRef(null),
    stopped: ref(false),
    kind: ref('ask'),
    offered: shallowRef(null),
  }
  onScopeDispose(() => clearTimeout(thread.timer))

  return {
    latest: thread.latest,
    earlier: thread.earlier,
    refused: thread.refused,
    ending: computed(() => ending(thread)),
    stopped: thread.stopped,
    kind: thread.kind,
    offered: thread.offered,
    ask: (question: string) => void ask(thread, question),
    sumUp: () => void sumUp(thread),
    catchUp: () => void catchUp(thread),
    present: () => void present(thread),
    presentAgain: () => void presentAgain(thread),
    followUp: (question: string) => void followUp(thread, question),
    stop: () => void stop(thread),
    close: () => close(thread),
  }
}

export type AskThread = ReturnType<typeof useAsk>

function options(thread: Thread) {
  return { context: thread.session.credentials.context, silent: true }
}

function ask(thread: Thread, question: string) {
  thread.earlier.value = []
  thread.kind.value = 'ask'
  const node = thread.session.nodeId
  return send(thread, '', question, () =>
    client.mutation(api.writer.asks.create, { node, question }, options(thread)),
  )
}

function sumUp(thread: Thread) {
  thread.earlier.value = []
  thread.kind.value = 'summary'
  const node = thread.session.nodeId
  return send(thread, '', __('Sum up the comments'), () =>
    client.mutation(api.writer.asks.sumUp, { node }, options(thread)),
  )
}

function catchUp(thread: Thread) {
  thread.earlier.value = []
  thread.kind.value = 'catchUp'
  const node = thread.session.nodeId
  return send(thread, '', __('Catch me up'), () =>
    client.mutation(api.writer.asks.catchUp, { node }, options(thread)),
  )
}

async function present(thread: Thread) {
  close(thread)
  thread.kind.value = 'presentation'
  thread.offered.value = await earlierOne(thread)
  if (!thread.offered.value) {
    return presentAgain(thread)
  }
}

async function earlierOne(thread: Thread) {
  try {
    const context = thread.session.credentials.context
    const node = thread.session.nodeId
    const { earlier } = await client.query(api.writer.presentations.earlier, { node }, { context })
    return earlier
  } catch {
    return null
  }
}

function presentAgain(thread: Thread) {
  thread.offered.value = null
  thread.kind.value = 'presentation'
  const node = thread.session.nodeId
  return send(thread, '', __('Make a presentation'), () =>
    client.mutation(api.writer.presentations.create, { node }, options(thread)),
  )
}

function followUp(thread: Thread, question: string) {
  const asked = thread.latest.value
  if (!asked?.session) return

  thread.earlier.value = [...thread.earlier.value, asked]
  return send(thread, asked.session, question, () =>
    client.mutation(
      api.writer.asks.followUp,
      { session: asked.session, question },
      options(thread),
    ),
  )
}

async function stop(thread: Thread) {
  const asked = thread.latest.value
  if (!asked?.session) return

  clearTimeout(thread.timer)
  thread.stopped.value = true
  try {
    await client.mutation(api.writer.asks.stop, { session: asked.session }, options(thread))
  } catch (error) {
    refuse(thread, error)
  }
}

function close(thread: Thread) {
  const asked = thread.latest.value
  const running = asked?.status === 'working' && !thread.stopped.value
  if (asked?.session && running && thread.kind.value !== 'presentation') {
    client
      .mutation(api.writer.asks.stop, { session: asked.session }, options(thread))
      .catch(() => null)
  }

  clearTimeout(thread.timer)
  thread.latest.value = null
  thread.earlier.value = []
  thread.refused.value = false
  thread.refusal.value = null
  thread.stopped.value = false
  thread.kind.value = 'ask'
  thread.offered.value = null
}

async function send(
  thread: Thread,
  session: string,
  question: string,
  start: () => Promise<Asked>,
) {
  clearTimeout(thread.timer)
  thread.refused.value = false
  thread.refusal.value = null
  thread.stopped.value = false
  thread.latest.value = {
    session,
    status: 'working',
    question,
    answer: null,
    places: [],
    threads: [],
    more: 0,
    catch_up: null,
    presentation: null,
  }
  try {
    show(thread, await start())
  } catch (error) {
    refuse(thread, error)
  }
}

function show(thread: Thread, asked: Asked) {
  if (thread.stopped.value) return

  thread.latest.value = asked
  if (asked.status === 'working') {
    thread.timer = setTimeout(() => void poll(thread, asked.session), POLL_MS)
  }
}

async function poll(thread: Thread, session: string) {
  try {
    const context = thread.session.credentials.context
    const asked = await client.query(api.writer.asks.get, { session }, { context })
    if (thread.latest.value?.session === session) {
      show(thread, asked)
    }
  } catch (error) {
    refuse(thread, error)
  }
}

function refuse(thread: Thread, error: unknown) {
  const asked = thread.latest.value
  if (asked) {
    thread.latest.value = { ...asked, status: 'failed' }
  }

  thread.refused.value = true
  thread.refusal.value = error
}
