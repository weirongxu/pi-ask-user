import type { ExtensionAPI } from '@earendil-works/pi-coding-agent'
import type { Component } from '@earendil-works/pi-tui'

import type { QuestionParamsSchema } from '../schema.js'

export const INLINE_ENTRY_CUSTOM_TYPE = 'ask-user-questionnaire'

export type InlineEntryData = { params: QuestionParamsSchema; askId: string }

let live: { askId: string; component: Component } | undefined

export const setLiveInlineComponent = (
  askId: string,
  component: Component,
): void => {
  live = { askId, component }
}

export const clearLiveInlineComponent = (): void => {
  live = undefined
}

export const createInlineForwarder = (): Component => {
  return {
    render: () => [],
    handleInput: (data) => live?.component.handleInput?.(data),
    invalidate: () => live?.component.invalidate(),
  }
}

export const registerInlineEntryRenderer = (pi: ExtensionAPI): void => {
  pi.registerEntryRenderer<InlineEntryData>(
    INLINE_ENTRY_CUSTOM_TYPE,
    (entry) => {
      if (!live) return undefined
      if (entry.data?.askId !== live.askId) return undefined
      return live.component
    },
  )
}
