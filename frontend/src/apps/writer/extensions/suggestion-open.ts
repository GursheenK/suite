import type { EditorState } from '@tiptap/pm/state'

export function isSuggestionOpen(state: EditorState) {
  return state.plugins.some((plugin) => {
    const pluginState: unknown = plugin.getState(state)
    return (
      !!pluginState &&
      typeof pluginState === 'object' &&
      'query' in pluginState &&
      'range' in pluginState &&
      'active' in pluginState &&
      pluginState.active === true
    )
  })
}
