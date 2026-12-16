<template>
  <section
    v-if="latest"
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

    <details
      v-for="(asked, index) in thread.earlier.value"
      :key="index"
      class="text-p-sm text-ink-gray-6"
    >
      <summary class="cursor-pointer truncate">{{ asked.question }}</summary>
      <p class="mt-1 whitespace-pre-line text-ink-gray-7">{{ asked.answer }}</p>
    </details>

    <p class="text-sm-medium text-ink-gray-8">{{ latest.question }}</p>

    <div v-if="working" class="flex items-start justify-between gap-2">
      <span class="text-p-sm text-ink-gray-5" role="status">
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
    <template v-else>
      <p class="whitespace-pre-line text-p-sm text-ink-gray-8">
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
          v-if="latest.answer"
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
import { Button, TextInput } from 'frappe-ui'
import { computed, ref } from 'vue'

import { toast } from '@/platform/feedback'
import { translate as __ } from '@/platform/translation'

import type { AskThread } from './useAsk'

const props = defineProps<{ thread: AskThread; editor: Editor | null }>()

const draft = ref('')
const latest = computed(() => props.thread.latest.value)
const working = computed(() => latest.value?.status === 'working' && !props.thread.stopped.value)
const answer = computed(() => latest.value?.answer || props.thread.ending.value)
const canFollowUp = computed(() => !!latest.value?.session && !working.value)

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
    await navigator.clipboard.writeText(answer.value)
  } catch {
    toast.error(__('Could not copy the answer'))
    return
  }

  toast.success(__('Answer copied'))
}
</script>
