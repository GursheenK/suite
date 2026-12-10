import { Extension, type Editor } from '@tiptap/core'
import type { Node } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state'

import { mapRanges, rangesChangedBy, type Range } from './ranges'
import { isReceived } from './received-content-guard'
import { isSuggestionOpen } from './suggestion-open'

const PIXELS = /^(-?\d+)px$/

export const INDENTED_BLOCKS = ['paragraph', 'heading']

export const DRIVE_HEADING_LINE_HEIGHT = '100%'

const INDENT_STEP = 24

const MAX_INDENT = 240

const LIST_ITEMS = ['listItem', 'taskItem']

const TAB_OWNERS = [...LIST_ITEMS, 'tableCell', 'tableHeader']

function parseIndent(element: HTMLElement) {
  const found = PIXELS.exec(element.style.marginLeft)
  const isDrives = element.style.getPropertyPriority('margin-left') === 'important'
  if (!found || !isDrives || Number(found[1]) === 0) {
    return null
  }

  return Number(found[1])
}

function renderIndent(attrs: Record<string, unknown>) {
  if (attrs.indent === null) {
    return {}
  }

  return { style: `margin-left: ${attrs.indent}px!important;` }
}

function parseLineHeight(element: HTMLElement) {
  const height = element.style.lineHeight
  if (!height || height === DRIVE_HEADING_LINE_HEIGHT) {
    return null
  }

  return height
}

function renderLineHeight(attrs: Record<string, unknown>) {
  if (!attrs.lineHeight) {
    return {}
  }

  return { style: `line-height: ${attrs.lineHeight}` }
}

export const BlockLayout = Extension.create({
  name: 'blockLayout',

  addGlobalAttributes() {
    return [
      {
        types: INDENTED_BLOCKS,
        attributes: {
          indent: { default: null, parseHTML: parseIndent, renderHTML: renderIndent },
        },
      },
      {
        types: ['heading'],
        attributes: {
          lineHeight: { default: null, parseHTML: parseLineHeight, renderHTML: renderLineHeight },
        },
      },
    ]
  },
})

function blocksToIndent(doc: Node, from: number, to: number) {
  const blocks: { node: Node; pos: number }[] = []
  doc.nodesBetween(from, to, (node, pos) => {
    if (INDENTED_BLOCKS.includes(node.type.name)) {
      blocks.push({ node, pos })
      return false
    }

    return !TAB_OWNERS.includes(node.type.name)
  })

  return blocks
}

function shiftIndent(editor: Editor, step: number) {
  const { doc, selection } = editor.state
  const blocks = blocksToIndent(doc, selection.from, selection.to)
  if (!editor.isEditable || !blocks.length) {
    return false
  }

  if (isSuggestionOpen(editor.state)) {
    return true
  }

  return editor.commands.command(({ tr }) => {
    for (const { node, pos } of blocks) {
      const current: number = node.attrs.indent ?? 0
      const indent = Math.min(Math.max(current + step, 0), MAX_INDENT)
      if (indent !== current) {
        tr.setNodeAttribute(pos, 'indent', indent || null)
      }
    }

    return true
  })
}

function rangesEditedHere(transactions: readonly Transaction[]) {
  let ranges: Range[] = []
  for (const tr of transactions) {
    ranges = mapRanges(ranges, tr.mapping)
    if (!isReceived(tr)) {
      ranges.push(...rangesChangedBy(tr))
    }
  }

  return ranges
}

function indentedListBlocks(doc: Node, ranges: readonly Range[]) {
  const found = new Set<number>()
  for (const [from, to] of ranges) {
    const start = Math.max(from - 1, 0)
    const end = Math.min(to + 1, doc.content.size)
    doc.nodesBetween(start, end, (node, pos, parent) => {
      if (!node.isTextblock) {
        return true
      }

      const isIndented = INDENTED_BLOCKS.includes(node.type.name) && node.attrs.indent !== null
      if (isIndented && LIST_ITEMS.includes(parent?.type.name ?? '')) {
        found.add(pos)
      }

      return false
    })
  }

  return found
}

function clearListIndents(transactions: readonly Transaction[], newState: EditorState) {
  const found = indentedListBlocks(newState.doc, rangesEditedHere(transactions))
  if (!found.size) {
    return null
  }

  const tr = newState.tr
  for (const pos of found) {
    tr.setNodeAttribute(pos, 'indent', null)
  }

  return tr
}

export const BlockIndent = Extension.create({
  name: 'blockIndent',
  priority: 50,

  addKeyboardShortcuts() {
    return {
      Tab: () => shiftIndent(this.editor, INDENT_STEP),
      'Shift-Tab': () => shiftIndent(this.editor, -INDENT_STEP),
    }
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('blockIndent'),
        appendTransaction: (transactions, _oldState, newState) =>
          clearListIndents(transactions, newState),
      }),
    ]
  },
})
