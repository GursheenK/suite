<template>
  <section
    v-if="shown"
    class="absolute bottom-4 right-4 z-20 flex max-h-[70%] w-80 max-w-[calc(100%-2rem)] flex-col gap-3 overflow-y-auto rounded-6 border border-outline-gray-2 bg-surface-elevation-2 p-3 shadow-lg"
    :aria-label="__('Flow')"
  >
    <header class="flex items-center justify-between">
      <span class="flex items-center gap-1.5 text-sm-medium text-ink-gray-8">
        <span class="lucide-sparkles size-4" aria-hidden="true" />
        {{ __('Flow') }}
      </span>
      <Button variant="ghost" icon="lucide-x" :aria-label="__('Close')" @click="thread.close()" />
    </header>

    <div v-if="offered" class="flex flex-col gap-2">
      <p class="text-p-sm text-ink-gray-8">{{ __('You made one on {0}', [madeOn]) }}</p>
      <div class="flex items-center gap-1">
        <Button size="sm" variant="solid" :label="__('Open')" :route="opening(offered.node)" />
        <Button size="sm" :label="__('Make a new one')" @click="thread.presentAgain()" />
      </div>
    </div>

    <details
      v-for="(asked, index) in thread.earlier.value"
      :key="index"
      class="text-p-sm text-ink-gray-6"
    >
      <summary class="cursor-pointer truncate">{{ asked.question }}</summary>
      <p class="mt-1 whitespace-pre-line text-ink-gray-7">{{ asked.answer }}</p>
    </details>

    <p v-if="latest" class="text-sm-medium text-ink-gray-8">{{ latest.question }}</p>

    <div v-if="made" class="flex items-center justify-between gap-2">
      <p class="text-p-sm text-ink-gray-8" role="status">{{ __('Presentation ready') }}</p>
      <Button size="sm" variant="solid" :label="__('Open')" :route="opening(made)" />
    </div>
    <div v-else-if="working" class="flex items-start justify-between gap-2">
      <ol v-if="presenting" class="flex flex-col gap-1" role="status">
        <li
          v-for="step in steps"
          :key="step.label"
          class="flex items-center gap-2 text-p-sm"
          :class="step.text"
        >
          <LoadingIndicator v-if="step.now" class="size-3.5 text-ink-gray-5" />
          <span v-else class="size-3.5" :class="step.icon" aria-hidden="true" />
          {{ step.label }}
        </li>
      </ol>
      <span v-else class="text-p-sm text-ink-gray-5" role="status">
        {{ __('Thinking…') }}
      </span>
      <Button size="sm" :label="__('Stop')" @click="thread.stop()" />
    </div>
    <div v-else-if="thread.refused.value" class="flex items-start justify-between gap-2">
      <p class="text-p-sm text-ink-red-4" role="alert">{{ thread.ending.value }}</p>
      <Button
        v-if="thread.canRetry.value"
        size="sm"
        :label="__('Try again')"
        @click="thread.retry()"
      />
    </div>
    <p v-else-if="thread.stopped.value" class="text-p-sm text-ink-gray-5">
      {{ thread.ending.value }}
    </p>
    <p v-else-if="presenting" class="text-p-sm text-ink-gray-8">
      {{ thread.ending.value }}
    </p>
    <template v-else-if="latest">
      <div v-if="caughtUp" class="flex flex-col gap-2">
        <p class="px-1.5 text-p-sm text-ink-gray-5">{{ caughtUpNote }}</p>
        <p v-if="editedBy" class="px-1.5 text-p-sm text-ink-gray-7">{{ editedBy }}</p>
        <p v-if="onlySmall" class="px-1.5 text-p-sm text-ink-gray-7">
          {{ __('Only small changes.') }}
        </p>
        <ul v-if="caughtUp.lines.length" class="flex flex-col gap-0.5">
          <li v-for="(caught, index) in caughtUp.lines" :key="index">
            <button
              v-if="caught.place"
              type="button"
              class="w-full rounded-2 px-1.5 py-1 text-left text-p-sm text-ink-gray-8 hover:bg-surface-gray-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-outline-gray-3"
              @click="goToHeading(caught.place)"
            >
              <span class="block text-xs-medium text-ink-gray-5">{{ caught.place }}</span>
              {{ caught.line }}
            </button>
            <p v-else class="px-1.5 py-1 text-p-sm text-ink-gray-8">{{ caught.line }}</p>
          </li>
        </ul>
        <Button
          v-if="caughtUp.comments"
          class="self-start"
          size="sm"
          variant="ghost"
          icon-right="lucide-arrow-right"
          :label="newComments"
          @click="emit('openComments')"
        />
      </div>
      <div v-else-if="hasSummary" class="flex flex-col gap-2">
        <section v-for="group in summaryGroups" :key="group.label" class="flex flex-col gap-0.5">
          <h3 v-if="group.label" class="px-1.5 text-xs-medium text-ink-gray-5">
            {{ group.label }}
          </h3>
          <ul class="flex flex-col gap-0.5">
            <li v-for="summed in group.threads" :key="summed.thread">
              <button
                type="button"
                class="w-full rounded-2 px-1.5 py-1 text-left text-p-sm text-ink-gray-8 hover:bg-surface-gray-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-outline-gray-3"
                @click="emit('openThread', summed.thread)"
              >
                {{ summed.line }}
              </button>
            </li>
          </ul>
        </section>
        <p v-if="latest.more" class="px-1.5 text-p-sm text-ink-gray-5">
          {{ __('and {0} more', [latest.more]) }}
        </p>
      </div>
      <p v-else class="whitespace-pre-line text-p-sm text-ink-gray-8">
        {{ answer }}
      </p>
      <div class="flex flex-wrap items-center gap-1">
        <Button
          v-for="place in latest.places"
          :key="place"
          size="sm"
          variant="ghost"
          icon-right="lucide-arrow-right"
          :label="place"
          @click="goToHeading(place)"
        />
        <Button
          v-if="canCopy"
          size="sm"
          variant="ghost"
          icon-left="lucide-copy"
          :label="__('Copy')"
          @click="copy"
        />
      </div>
    </template>

    <form v-if="canFollowUp" @submit.prevent="followUp">
      <TextInput
        v-model="draft"
        size="sm"
        :placeholder="__('Ask a follow-up…')"
        :aria-label="__('Ask a follow-up')"
      />
    </form>
  </section>
</template>

<script setup lang="ts">
import type { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { Button, LoadingIndicator, TextInput } from 'frappe-ui'
import { computed, ref } from 'vue'

import { toast } from '@/platform/feedback'
import { translate as __ } from '@/platform/translation'

import type { AskThread } from './useAsk'

const props = defineProps<{ thread: AskThread; editor: Editor | null }>()
const emit = defineEmits<{ openThread: [thread: string]; openComments: [] }>()
const RECENT: Intl.DateTimeFormatOptions = { weekday: 'long', hour: 'numeric', minute: '2-digit' }
const OLDER: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', hour: 'numeric' }
const DAY_MS = 86_400_000
const RECENT_DAYS = 6
const MADE_RECENT: Intl.DateTimeFormatOptions = { weekday: 'long' }
const MADE_OLDER: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }
const STEPS = { writing: 1, making: 2 } as const

const draft = ref('')
const latest = computed(() => props.thread.latest.value)
const offered = computed(() => props.thread.offered.value)
const madeOn = computed(() => dateLabel(offered.value?.made_on ?? '', MADE_RECENT, MADE_OLDER))
const presenting = computed(() => latest.value?.kind === 'presentation')
const made = computed(() => latest.value?.presentation?.node ?? null)
const shown = computed(() => !!latest.value || !!offered.value)
const stepAt = computed(() => {
  const step = latest.value?.presentation?.step
  if (step === 'writing' || step === 'making') {
    return STEPS[step]
  }

  return 0
})
const steps = computed(() =>
  [__('Reading the doc'), __('Writing the slides'), __('Making the presentation')].map(
    (label, index) => ({
      label,
      now: index === stepAt.value,
      text: index > stepAt.value ? 'text-ink-gray-5' : 'text-ink-gray-8',
      icon: index < stepAt.value ? 'lucide-check' : 'lucide-circle',
    }),
  ),
)
const working = computed(() => latest.value?.status === 'working' && !props.thread.stopped.value)
const answer = computed(() => latest.value?.answer || props.thread.ending.value)
const canFollowUp = computed(
  () => !!latest.value?.session && !working.value && latest.value?.kind === 'ask',
)
const caughtUp = computed(() => latest.value?.catch_up ?? null)
const caughtUpNote = computed(() => {
  const mode = caughtUp.value?.mode
  if (mode === 'first') {
    return __("You haven't opened this doc before. Here is what it says.")
  }

  if (mode === 'unrecorded') {
    return __("There's no earlier visit to compare with yet. Here is what the doc says now.")
  }

  if (mode === 'stale') {
    return __('Your last visit was too long ago to compare. Here is what the doc says now.')
  }

  const since = dateLabel(caughtUp.value?.since ?? '', RECENT, OLDER)
  if (!caughtUp.value?.editors.length) {
    return __('Nothing new from others since {0}', [since])
  }

  return __('Since {0}', [since])
})
const editedBy = computed(() => {
  const editors = caughtUp.value?.editors ?? []
  if (caughtUp.value?.mode !== 'changes' || !editors.length) {
    return ''
  }

  const names = new Intl.ListFormat(undefined, { type: 'conjunction' }).format(editors)
  return __('Edited by {0}', [names])
})
const onlySmall = computed(() => !!editedBy.value && !caughtUp.value?.lines.length)
const newComments = computed(() => {
  const count = caughtUp.value?.comments ?? 0
  if (count === 1) {
    return __('1 new comment')
  }

  return __('{0} new comments', [count])
})
const hasSummary = computed(() => !!latest.value?.threads.length)
const canCopy = computed(
  () => hasSummary.value || !!caughtUp.value?.lines.length || !!latest.value?.answer,
)
const summaryGroups = computed(() => {
  const threads = latest.value?.threads ?? []
  return [
    { label: __('Waiting on you'), threads: threads.filter((summed) => summed.waiting) },
    { label: '', threads: threads.filter((summed) => !summed.waiting) },
  ].filter((group) => group.threads.length)
})
const copied = computed(() => {
  const caught = caughtUp.value?.lines.map(copiedLine)
  const lines = caught ?? latest.value?.threads.map((summed) => `- ${summed.line}`) ?? []
  if (lines.length) {
    return lines.join('\n')
  }

  return answer.value
})

function dateLabel(
  stamp: string,
  recentForm: Intl.DateTimeFormatOptions,
  olderForm: Intl.DateTimeFormatOptions,
) {
  const date = new Date(stamp)
  const recent = Date.now() - date.getTime() < RECENT_DAYS * DAY_MS
  return new Intl.DateTimeFormat(undefined, recent ? recentForm : olderForm).format(date)
}

function opening(node: string) {
  return { name: 'document-host', params: { node } }
}

function copiedLine(caught: { place: string | null; line: string }) {
  const text = [caught.place, caught.line].filter(Boolean).join(': ')
  return `- ${text}`
}

function followUp() {
  const question = draft.value.trim()
  if (!question) return

  draft.value = ''
  props.thread.followUp(question)
}

function goToHeading(place: string) {
  const view = props.editor?.view
  if (!view) return

  const wanted = place.trim().toLowerCase()
  const headings = [...view.dom.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')]
  const heading = headings.find((element) => element.textContent?.trim().toLowerCase() === wanted)
  if (!heading) return

  const position = view.posAtDOM(heading, 0)
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, position)))
  view.focus()
  document.querySelector('#editor-scroll-container')?.scrollTo({ top: heading.offsetTop })
}

async function copy() {
  try {
    await navigator.clipboard.writeText(copied.value)
  } catch {
    toast.error(__('Could not copy the answer'))
    return
  }

  toast.success(__('Answer copied'))
}
</script>
