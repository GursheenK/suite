import { computed, onScopeDispose, ref, shallowRef, type Ref, type ShallowRef } from 'vue'

import { api, client, type OutputOf } from '@/api'
import type { DocumentSession } from '@/apps/drive'
import { refusalText } from '@/platform/feedback'
import { translate as __ } from '@/platform/translation'
import { isRefusal, isTransient } from '@/platform/transport'

export type Asked = OutputOf<typeof api.writer.asks.get>
export type AskKind = Asked['kind']
export type Earlier = NonNullable<OutputOf<typeof api.writer.presentations.earlier>['earlier']>

interface Thread {
  session: DocumentSession
  latest: ShallowRef<Asked | null>
  earlier: ShallowRef<Asked[]>
  refused: Ref<boolean>
  refusal: ShallowRef<unknown>
  stopped: Ref<boolean>
  offered: ShallowRef<Earlier | null>
  again: ShallowRef<(() => Promise<void>) | null>
  sent: number
  halted: number
  timer?: ReturnType<typeof setTimeout>
}

const POLL_MS = 1_500
const POLL_RETRIES = 5

function ending(thread: Thread) {
  if (thread.stopped.value && !thread.refused.value) {
    return __('Stopped.')
  }

  if (thread.latest.value?.status === 'capped') {
    return __('This was too much for one ask. Try asking for something smaller.')
  }

  return refusalText(thread.refusal.value, __("Flow couldn't finish this."))
}

function canRetry(thread: Thread) {
  const plain = !refusalText(thread.refusal.value, '')
  return thread.refused.value && plain && !!thread.again.value
}

export function useAsk(session: DocumentSession) {
  const thread: Thread = {
    session,
    latest: shallowRef(null),
    earlier: shallowRef([]),
    refused: ref(false),
    refusal: shallowRef(null),
    stopped: ref(false),
    offered: shallowRef(null),
    again: shallowRef(null),
    sent: 0,
    halted: 0,
  }
  onScopeDispose(() => close(thread))

  return {
    latest: thread.latest,
    earlier: thread.earlier,
    refused: thread.refused,
    ending: computed(() => ending(thread)),
    canRetry: computed(() => canRetry(thread)),
    stopped: thread.stopped,
    offered: thread.offered,
    ask: (question: string) =>
      void start(thread, 'ask', question, (node) =>
        client.mutation(api.writer.asks.create, { node, question }, options(thread)),
      ),
    sumUp: () =>
      void start(thread, 'summary', __('Sum up the comments'), (node) =>
        client.mutation(api.writer.asks.sumUp, { node }, options(thread)),
      ),
    catchUp: () =>
      void start(thread, 'catch_up', __('Catch me up'), (node) =>
        client.mutation(api.writer.asks.catchUp, { node }, options(thread)),
      ),
    present: () => void present(thread),
    presentAgain: () => void presentAgain(thread),
    followUp: (question: string) => void followUp(thread, question),
    retry: () => void thread.again.value?.(),
    stop: () => void stop(thread),
    close: () => close(thread),
  }
}

export type AskThread = ReturnType<typeof useAsk>

function options(thread: Thread) {
  return { context: thread.session.credentials.context, silent: true }
}

function start(
  thread: Thread,
  kind: AskKind,
  question: string,
  begin: (node: string) => Promise<Asked>,
) {
  close(thread)
  thread.again.value = () => start(thread, kind, question, begin)
  const node = thread.session.nodeId
  return send(thread, { kind, session: '', question }, () => begin(node))
}

async function present(thread: Thread) {
  close(thread)
  const sent = thread.sent
  const offered = await earlierOne(thread)
  if (sent !== thread.sent) return

  if (!offered) {
    return presentAgain(thread)
  }

  thread.offered.value = offered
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
  return start(thread, 'presentation', __('Make a presentation'), (node) =>
    client.mutation(api.writer.presentations.create, { node }, options(thread)),
  )
}

function followUp(thread: Thread, question: string) {
  const asked = thread.latest.value
  if (!asked?.session) return

  thread.again.value = null
  thread.earlier.value = [...thread.earlier.value, asked]
  return send(thread, { kind: asked.kind, session: asked.session, question }, () =>
    client.mutation(
      api.writer.asks.followUp,
      { session: asked.session, question },
      options(thread),
    ),
  )
}

async function stop(thread: Thread) {
  const asked = thread.latest.value
  if (!asked) return

  thread.halted = thread.sent
  const sent = ++thread.sent
  clearTimeout(thread.timer)
  thread.stopped.value = true
  if (!asked.session) return

  try {
    await client.mutation(api.writer.asks.stop, { session: asked.session }, options(thread))
  } catch (error) {
    if (sent === thread.sent) {
      refuse(thread, error)
    }
  }
}

function close(thread: Thread) {
  const asked = thread.latest.value
  if (asked && !thread.stopped.value) {
    halt(thread, asked)
  }

  thread.sent += 1
  clearTimeout(thread.timer)
  thread.latest.value = null
  thread.earlier.value = []
  thread.refused.value = false
  thread.refusal.value = null
  thread.stopped.value = false
  thread.offered.value = null
  thread.again.value = null
}

async function send(
  thread: Thread,
  asking: Pick<Asked, 'kind' | 'session' | 'question'>,
  begin: () => Promise<Asked>,
) {
  const sent = ++thread.sent
  clearTimeout(thread.timer)
  thread.refused.value = false
  thread.refusal.value = null
  thread.stopped.value = false
  thread.latest.value = {
    ...asking,
    status: 'working',
    answer: null,
    places: [],
    threads: [],
    more: 0,
    catch_up: null,
    presentation: null,
  }
  try {
    const asked = await begin()
    if (sent !== thread.sent) {
      return halt(thread, asked, sent === thread.halted)
    }

    show(thread, sent, asked)
  } catch (error) {
    if (sent === thread.sent) {
      refuse(thread, error)
    }
  }
}

function halt(thread: Thread, asked: Asked, told = false) {
  if (!asked.session || asked.status !== 'working' || (asked.kind === 'presentation' && !told))
    return

  end(thread, asked.session)
}

function end(thread: Thread, session: string) {
  client.mutation(api.writer.asks.stop, { session }, options(thread)).catch(() => null)
}

function show(thread: Thread, sent: number, asked: Asked) {
  clearTimeout(thread.timer)
  thread.latest.value = asked
  if (asked.status === 'working') {
    thread.timer = setTimeout(() => void poll(thread, sent, asked.session), POLL_MS)
  }
}

async function poll(thread: Thread, sent: number, session: string, failures = 0) {
  try {
    const context = thread.session.credentials.context
    const asked = await client.query(api.writer.asks.get, { session }, { context })
    if (sent === thread.sent) {
      show(thread, sent, asked)
    }
  } catch (error) {
    if (sent !== thread.sent) return

    if (isRefusal(error)) {
      return refuse(thread, error)
    }

    if (!isTransient(error) || failures === POLL_RETRIES) {
      end(thread, session)
      return refuse(thread, null)
    }

    const wait = POLL_MS * 2 ** failures
    thread.timer = setTimeout(() => void poll(thread, sent, session, failures + 1), wait)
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
