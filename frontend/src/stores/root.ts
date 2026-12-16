import { defineStore } from 'pinia'
import { computed, ref, shallowReactive, shallowRef, toValue, type MaybeRefOrGetter } from 'vue'

export interface PaletteCommand {
  id: string
  label: string
  enterHint?: string
  description?: string
  shortcut?: string
  icon?: string
  keywords?: string[]
  disabled?: boolean
  keepOpen?: boolean
  run: (context?: { query: string; filters?: Record<string, string> }) => void | Promise<void>
}

export interface PaletteCommandGroup {
  label?: string
  commands: PaletteCommand[]
}

export interface PaletteAsk {
  about: string
  run: (question: string) => void
}

export const useRootStore = defineStore('suite-root', () => {
  const theme = ref<'light' | 'dark'>('light')
  const paletteOpen = ref(false)
  const paletteRegistrations = shallowReactive(
    new Map<string, MaybeRefOrGetter<PaletteCommandGroup[]>>(),
  )
  const paletteGroups = computed(() =>
    [...paletteRegistrations.values()].flatMap((groups) => toValue(groups)),
  )
  const paletteAsk = shallowRef<PaletteAsk | null>(null)

  function setTheme(next: 'light' | 'dark') {
    theme.value = next
    document.documentElement.setAttribute('data-theme', next)
    document.documentElement.setAttribute('data-theme-mode', next)
  }

  function registerPaletteGroups(owner: string, groups: MaybeRefOrGetter<PaletteCommandGroup[]>) {
    paletteRegistrations.set(owner, groups)
    return () => {
      if (paletteRegistrations.get(owner) === groups) paletteRegistrations.delete(owner)
    }
  }

  function offerPaletteAsk(ask: PaletteAsk) {
    paletteAsk.value = ask
    return () => {
      if (paletteAsk.value === ask) {
        paletteAsk.value = null
      }
    }
  }

  return {
    theme,
    paletteOpen,
    paletteGroups,
    paletteAsk,
    setTheme,
    registerPaletteGroups,
    offerPaletteAsk,
  }
})
