import { Editor } from '@tiptap/core'
import Document from '@tiptap/extension-document'
import Paragraph from '@tiptap/extension-paragraph'
import Text from '@tiptap/extension-text'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h } from 'vue'

import { TabsExtension } from '@/apps/writer/extensions/tabs'
import { format } from '@/platform/translation/format'

import DocumentTabs from './DocumentTabs.vue'

vi.mock('frappe-ui', async () => {
  const { defineComponent, h: render } = await import('vue')
  return {
    ...(await import('../../../../../node_modules/frappe-ui/src/components/Tabs/index.ts')),
    Button: (await import('../../../../../node_modules/frappe-ui/src/components/Button/Button.vue'))
      .default,
    ContextMenu: defineComponent({
      setup:
        (_props, { slots }) =>
        () =>
          render('div', slots.default?.()),
    }),
    vOnOutsideClick: {},
  }
})

const cleanups: Array<() => void> = []

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) {
    cleanup()
  }
})

function settle() {
  return new Promise((resolve) => setTimeout(resolve, 20))
}

async function mountTabBar(isEditable: boolean) {
  const editor = new Editor({
    extensions: [Document, Paragraph, Text, TabsExtension],
    content:
      '<div data-tab-id="tab-a" data-tab-label="A" data-tab-order="0"><p>A</p></div>' +
      '<div data-tab-id="tab-b" data-tab-label="B" data-tab-order="1"><p>B</p></div>',
  })
  cleanups.push(() => editor.destroy())
  await settle()
  const root = document.createElement('div')
  const app = createApp({ render: () => h(DocumentTabs, { editor, editable: isEditable }) })
  app.config.globalProperties.__ = format
  app.mount(root)
  cleanups.push(() => app.unmount())
  await settle()
  return root
}

function shownTabs(root: Element) {
  return [...root.querySelectorAll('[role="tab"]')].map((tab) => ({
    label: tab.textContent?.trim(),
    selected: tab.getAttribute('aria-selected') === 'true',
  }))
}

describe('the add tab button', () => {
  it('adds a tab after the last one and opens it', async () => {
    const root = await mountTabBar(true)

    root.querySelector<HTMLButtonElement>('button[aria-label="Add tab"]')!.click()
    await settle()

    expect(shownTabs(root)).toEqual([
      { label: 'A', selected: false },
      { label: 'B', selected: false },
      { label: 'Untitled', selected: true },
    ])
  })

  it('is not shown when the document is read-only', async () => {
    const root = await mountTabBar(false)

    expect(shownTabs(root)).toHaveLength(2)
    expect(root.querySelector('button[aria-label="Add tab"]')).toBeNull()
  })
})
