import type { OwnerRegistration } from '@/platform/server-state'

const effects = {
  document_settings: { invalidates: ['document', 'drive.node_versions', 'drive.view_list'] },
  document_create: { invalidates: ['drive.node_children', 'drive.view_list'] },
  document_write: { invalidates: ['document', 'drive.node_versions', 'drive.view_list'] },
  convert_version: 'none',
  ask_start: 'none',
  ask_sum_up: 'none',
  ask_catch_up: 'none',
  presentation_make: { invalidates: ['presentation_earlier'] },
  ask_follow_up: { invalidates: ['ask_state'] },
  ask_stop: { invalidates: ['ask_state'] },
} as const

export const registration: OwnerRegistration = {
  policy(reference) {
    if (reference.kind === 'query') return {}
    const effect = Object.entries(effects).find(([id]) => id === reference.id)?.[1]
    if (!effect) throw new TypeError(`Missing writer effects: ${reference.id}`)
    return { effects: effect }
  },
}
