import { Editor, Extension, generateJSON, type AnyExtension } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'
import { ySyncPluginKey } from '@tiptap/y-tiptap'
import { afterEach, describe, expect, it } from 'vitest'

import { writerSchema } from '@/apps/writer/schema'

import { BlockIndent } from './block-layout'
import { TablePointer } from './table-pointer'

function indentsOf(margin: string) {
  const style = `style="margin-left: ${margin}"`
  const json = generateJSON(`<p ${style}>one</p><h2 ${style}>Two</h2>`, writerSchema())
  return json.content?.map((block: { attrs?: { indent?: unknown } }) => block.attrs?.indent)
}

describe('BlockLayout', () => {
  it("reads an indent from a px margin with Drive's priority", () => {
    expect(indentsOf('24px !important')).toEqual([24, 24])
  })

  it.each(['24px', '2em', '18pt'])('reads no indent from a %s margin', (margin) => {
    expect(indentsOf(margin)).toEqual([null, null])
  })
})

let editor: Editor | null = null
afterEach(() => {
  editor?.destroy()
  editor = null
})

function mountEditor(content: string, extensions: AnyExtension[] = []) {
  const element = document.createElement('div')
  document.body.append(element)
  editor = new Editor({
    element,
    extensions: [...writerSchema(), ...extensions, BlockIndent],
    content,
  })
  return editor
}

function press(instance: Editor, keys: 'Tab' | 'Shift-Tab') {
  const isShifted = keys === 'Shift-Tab'
  const event = new KeyboardEvent('keydown', {
    key: 'Tab',
    shiftKey: isShifted,
    bubbles: true,
    cancelable: true,
  })
  return !!instance.view.someProp('handleKeyDown', (handle) => handle(instance.view, event))
}

function blockIndents(instance: Editor) {
  const indents: unknown[] = []
  instance.state.doc.descendants((node) => {
    if (node.type.name === 'paragraph' || node.type.name === 'heading') {
      indents.push(node.attrs.indent)
    }
  })
  return indents
}

describe('BlockIndent', () => {
  it('indents a paragraph or heading 24px with Tab and takes it back with Shift-Tab', () => {
    const instance = mountEditor('<p>one</p><h2>Two</h2>')
    instance.commands.setTextSelection(2)
    press(instance, 'Tab')
    press(instance, 'Tab')
    expect(blockIndents(instance)).toEqual([48, null])

    press(instance, 'Shift-Tab')
    expect(blockIndents(instance)).toEqual([24, null])
    press(instance, 'Shift-Tab')
    expect(blockIndents(instance)).toEqual([null, null])

    instance.commands.setTextSelection(7)
    press(instance, 'Tab')
    expect(blockIndents(instance)).toEqual([null, 24])
  })

  it('keeps the indent between none and 240px, and still takes the key at the limits', () => {
    const instance = mountEditor('<p>one</p><p style="margin-left: 240px !important">two</p>')
    instance.commands.setTextSelection(2)
    expect(press(instance, 'Shift-Tab')).toBe(true)

    instance.commands.setTextSelection(7)
    expect(press(instance, 'Tab')).toBe(true)
    expect(blockIndents(instance)).toEqual([null, 240])
  })

  it('indents every paragraph and heading in the selection', () => {
    const instance = mountEditor(
      '<p>one</p><h2>Two</h2><p style="margin-left: 24px !important">three</p>',
    )
    instance.commands.setTextSelection({ from: 2, to: 13 })
    press(instance, 'Tab')
    expect(blockIndents(instance)).toEqual([24, 24, 48])

    press(instance, 'Shift-Tab')
    press(instance, 'Shift-Tab')
    expect(blockIndents(instance)).toEqual([null, null, null])
  })

  it('leaves Tab in a list to the list', () => {
    const instance = mountEditor('<ul><li><p>one</p></li><li><p>two</p></li></ul>')
    instance.commands.setTextSelection(4)
    expect(press(instance, 'Tab')).toBe(false)

    instance.commands.setTextSelection(11)
    press(instance, 'Tab')
    expect(instance.getHTML()).toContain('<li><p>one</p><ul><li><p>two</p></li></ul></li>')
    expect(blockIndents(instance)).toEqual([null, null])
  })

  it('leaves Tab in a table to the table', () => {
    const table = '<table><tr><td><p>Ann</p></td><td><p>Bo</p></td></tr></table>'
    const instance = mountEditor(table, [TablePointer])
    instance.commands.setTextSelection(7)
    press(instance, 'Shift-Tab')
    expect(blockIndents(instance)).toEqual([null, null])

    press(instance, 'Tab')
    expect(instance.state.selection.$from.parent.textContent).toBe('Bo')
    expect(blockIndents(instance)).toEqual([null, null])
  })

  it('gives Tab to an open menu first', () => {
    const received: string[] = []
    const menu = Extension.create({
      name: 'menu',
      addProseMirrorPlugins: () => [
        new Plugin({ props: { handleKeyDown: (_view, event) => !!received.push(event.key) } }),
      ],
    })
    const instance = mountEditor('<p>one</p>', [menu])
    instance.commands.setTextSelection(2)
    press(instance, 'Tab')
    expect(received).toEqual(['Tab'])
    expect(blockIndents(instance)).toEqual([null])
  })

  it('keeps Tab without indenting while the slash menu is open', () => {
    const instance = mountEditor('<p style="margin-left: 24px !important">one</p>')
    instance.commands.setTextSelection(4)
    instance.commands.insertContent(' /')
    expect(press(instance, 'Tab')).toBe(true)
    expect(blockIndents(instance)).toEqual([24])
    expect(press(instance, 'Shift-Tab')).toBe(true)
    expect(blockIndents(instance)).toEqual([24])
  })

  it('clears the indent of paragraphs that become list items', () => {
    const instance = mountEditor(
      '<p style="margin-left: 48px !important">one</p><p style="margin-left: 24px !important">two</p>',
    )
    instance.commands.setTextSelection({ from: 2, to: 8 })
    instance.commands.toggleBulletList()
    expect(instance.getHTML()).toBe('<ul><li><p>one</p></li><li><p>two</p></li></ul>')
  })

  it('keeps an indent inside a list that arrives from someone else', () => {
    const instance = mountEditor('<p>one</p>')
    const paragraph = {
      type: 'paragraph',
      attrs: { indent: 24 },
      content: [{ type: 'text', text: 'one' }],
    }
    const list = instance.schema.nodeFromJSON({
      type: 'bulletList',
      content: [{ type: 'listItem', content: [paragraph] }],
    })
    const received = instance.state.tr
      .replaceWith(0, instance.state.doc.content.size, list)
      .setMeta(ySyncPluginKey, { isChangeOrigin: true })
    instance.view.dispatch(received)
    expect(blockIndents(instance)).toEqual([24])
  })

  it('leaves Tab alone when the document is read-only', () => {
    const instance = mountEditor('<p>one</p>')
    instance.setEditable(false)
    instance.commands.setTextSelection(2)
    expect(press(instance, 'Tab')).toBe(false)
    expect(blockIndents(instance)).toEqual([null])
  })
})
