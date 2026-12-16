import { computed, onScopeDispose, ref, shallowRef, type Ref, type ShallowRef } from 'vue'

import { api, client, type OutputOf } from '@/api'
import type { DocumentSession } from '@/apps/drive'
import { refusalText } from '@/platform/feedback'
import { translate as __ } from '@/platform/translation'
import {
  isPassingFailure,
  isRefusal,
  TransportError,
  type MutationRef,
  type Operation,
} from '@/platform/transport'

export type Asked = OutputOf<typeof api.writer.asks.get>

interface Thread {
  session: DocumentSession
  latest: ShallowRef<Asked | null>
  earlier: ShallowRef<Asked[]>
  refused: Ref<boolean>
  said: Ref<string>
  stopped: Ref<boolean>
  again: ShallowRef<(() => Promise<void>) | null>
  sent: number
  timer?: ReturnType<typeof setTimeout>
}

const POLL_MS = 1_500
const POLL_RETRIES = 5
const BACKOFF = 2

function ending(thread: Thread) {
  if (thread.stopped.value && !thread.refused.value) {
    return __('Stopped.')
  }

  if (thread.latest.value?.status === 'capped') {
    return __('This was too much for one ask. Try asking for something smaller.')
  }

  return thread.said.value || __("Flow couldn't finish this.")
}

function canRetry(thread: Thread) {
  return thread.refused.value && !thread.said.value && !!thread.again.value
}

function said(error: unknown, operation: Operation) {
  const isDeclared = error instanceof TransportError && operation.errors?.includes(error.type)
  if (!isDeclared) {
    return ''
  }

  return refusalText(error, '')
}

function newThread(session: DocumentSession): Thread {
  return {
    session,
    latest: shallowRef(null),
    earlier: shallowRef([]),
    refused: ref(false),
    said: ref(''),
    stopped: ref(false),
    again: shallowRef(null),
    sent: 0,
  }
}

export function useAsk(session: DocumentSession) {
  const thread = newThread(session)
  onScopeDispose(() => close(thread))

  return {
    latest: thread.latest,
    earlier: thread.earlier,
    refused: thread.refused,
    ending: computed(() => ending(thread)),
    canRetry: computed(() => canRetry(thread)),
    stopped: thread.stopped,
    ask: (question: string) => void start(thread, question),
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

function start(thread: Thread, question: string) {
  close(thread)
  thread.again.value = () => start(thread, question)
  const node = thread.session.nodeId
  return send(thread, { session: '', question }, api.writer.asks.create, { node, question })
}

function followUp(thread: Thread, question: string) {
  const asked = thread.latest.value
  if (!asked?.session) return

  thread.again.value = null
  thread.earlier.value = [...thread.earlier.value, asked]
  const input = { session: asked.session, question }
  return send(thread, input, api.writer.asks.followUp, input)
}

async function stop(thread: Thread) {
  const asked = thread.latest.value
  if (!asked) return

  const sent = ++thread.sent
  clearTimeout(thread.timer)
  thread.stopped.value = true
  if (!asked.session) return

  try {
    await client.mutation(api.writer.asks.stop, { session: asked.session }, options(thread))
  } catch (error) {
    if (sent === thread.sent) {
      refuse(thread, said(error, api.writer.asks.stop))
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
  thread.said.value = ''
  thread.stopped.value = false
  thread.again.value = null
}

async function send<Input>(
  thread: Thread,
  asking: Pick<Asked, 'session' | 'question'>,
  operation: MutationRef<Input, Asked>,
  input: Input,
) {
  const sent = ++thread.sent
  clearTimeout(thread.timer)
  thread.refused.value = false
  thread.said.value = ''
  thread.stopped.value = false
  thread.latest.value = { ...asking, status: 'working', answer: null, places: [] }
  try {
    const asked = await client.mutation(operation, input, options(thread))
    if (sent !== thread.sent) {
      return halt(thread, asked)
    }

    show(thread, sent, asked)
  } catch (error) {
    if (sent === thread.sent) {
      refuse(thread, said(error, operation))
    }
  }
}

function halt(thread: Thread, asked: Asked) {
  if (!asked.session || asked.status !== 'working') return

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
      return refuse(thread, said(error, api.writer.asks.get))
    }

    if (!isPassingFailure(error) || failures === POLL_RETRIES) {
      end(thread, session)
      return refuse(thread, '')
    }

    const wait = POLL_MS * BACKOFF ** failures
    thread.timer = setTimeout(() => void poll(thread, sent, session, failures + 1), wait)
  }
}

function refuse(thread: Thread, words: string) {
  const asked = thread.latest.value
  if (asked) {
    thread.latest.value = { ...asked, status: 'failed' }
  }

  thread.refused.value = true
  thread.said.value = words
}
