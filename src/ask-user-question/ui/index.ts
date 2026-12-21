import { randomUUID } from 'node:crypto'

import type {
  ExtensionAPI,
  ExtensionContext,
  Theme,
} from '@earendil-works/pi-coding-agent'
import type { Component, TUI } from '@earendil-works/pi-tui'

import type { AskUserRenderMode } from '../config.js'
import type { QuestionParamsSchema, QuestionResult } from '../schema.js'
import { createQuestionnaireState } from '../state.js'
import { QuestionnaireComponent } from './component.js'
import { createHintSlot } from './hint-slot.js'
import {
  INLINE_ENTRY_CUSTOM_TYPE,
  clearLiveInlineComponent,
  getLiveInlineComponent,
  setLiveInlineComponent,
} from './inline.js'

const WIDGET_KEY = 'pi-ask-user'

export const EVENT_KEY_UI_START = 'pi-ask-user:ask_user_question:ui_start'
export const EVENT_KEY_UI_END = 'pi-ask-user:ask_user_question:ui_end'

export type AskUserUiEventPayload = { id: string }

type QuestionnaireArgs = {
  ctx: ExtensionContext
  params: QuestionParamsSchema
  subagent: boolean
}

// TUI-only by contract: non-TUI sessions never register as owner
// (isTuiOwnerSession), so the widget path never runs outside a TUI.
export async function runQuestionnaire({
  ctx,
  events,
  id,
  mode,
  params,
  subagent,
  pi,
}: QuestionnaireArgs & {
  events: ExtensionAPI['events']
  id: string
  mode: AskUserRenderMode
  pi: ExtensionAPI
}): Promise<QuestionResult[] | null> {
  try {
    events.emit(EVENT_KEY_UI_START, { id })
  } catch {
    // Swallow: failing to announce UI start must not break the question flow.
  }
  try {
    return await runMode({ ctx, events, mode, params, subagent, pi })
  } finally {
    try {
      events.emit(EVENT_KEY_UI_END, { id })
    } catch {
      // Swallow: an END-emit throw must not mask the questionnaire result.
    }
  }
}

async function runMode({
  ctx,
  events,
  mode,
  params,
  subagent,
  pi,
}: QuestionnaireArgs & {
  events: ExtensionAPI['events']
  mode: AskUserRenderMode
  pi: ExtensionAPI
}): Promise<QuestionResult[] | null> {
  switch (mode) {
    case 'widget':
      return await runWidget({ ctx, events, params, subagent })
    case 'inline':
      return await runInline({ ctx, events, params, subagent, pi })
    case 'overlay':
      return await runOverlay({ ctx, params, subagent })
    case 'custom':
      return await runCustom({ ctx, params, subagent })
  }
}

async function runInline({
  ctx,
  events,
  params,
  subagent,
  pi,
}: QuestionnaireArgs & {
  events: ExtensionAPI['events']
  pi: ExtensionAPI
}): Promise<QuestionResult[] | null> {
  const { promise: aborted, resolve } = Promise.withResolvers<
    QuestionResult[] | null
  >()
  const askId = randomUUID()
  let finishWrapper: ((r: QuestionResult[] | null) => void) | undefined
  let requestRender = () => {}
  const offShutdown = events.on('session_shutdown', () => {
    finishWrapper?.(null)
    resolve(null)
  })
  try {
    const mounted = ctx.ui.custom<QuestionResult[] | null>(
      (tui, theme, _kb, done) => {
        finishWrapper = done
        const component = renderQuestionnaire({
          onFinish: done,
          params,
          theme,
          tui,
          subagent,
        })
        setLiveInlineComponent(askId, component)
        requestRender = () => {
          tui.invalidate()
        }
        return createHintSlot({ theme, getLive: getLiveInlineComponent })
      },
      { overlay: false },
    )
    // The factory runs synchronously inside custom(); appending before the
    // slot mount would make the host drop the entry (!hasContent()).
    pi.appendEntry(INLINE_ENTRY_CUSTOM_TYPE, { params, askId })
    requestRender()
    return await Promise.race([mounted, aborted])
  } finally {
    offShutdown()
    clearLiveInlineComponent()
    requestRender()
  }
}

function runCustom({ ctx, params, subagent }: QuestionnaireArgs) {
  return ctx.ui.custom<QuestionResult[] | null>(
    (tui, theme, _kb, done) =>
      renderQuestionnaire({ onFinish: done, params, theme, tui, subagent }),
    { overlay: false },
  )
}

// The hint slot claims the editor slot with a hint line while the real
// questionnaire floats above it; releasing it restores the editor.
async function runOverlay({ ctx, params, subagent }: QuestionnaireArgs) {
  let releaseSlot: ((r: null) => void) | undefined
  void ctx.ui.custom(
    (_tui, theme, _kb, done) => {
      releaseSlot = done
      return createHintSlot({ theme })
    },
    { overlay: false },
  )
  try {
    return await ctx.ui.custom<QuestionResult[] | null>(
      (tui, theme, _kb, done) =>
        renderQuestionnaire({ onFinish: done, params, theme, tui, subagent }),
      { overlay: true },
    )
  } finally {
    releaseSlot?.(null)
  }
}

async function runWidget({
  ctx,
  events,
  params,
  subagent,
}: QuestionnaireArgs & {
  events: ExtensionAPI['events']
}): Promise<QuestionResult[] | null> {
  const { promise: aborted, resolve } = Promise.withResolvers<
    QuestionResult[] | null
  >()
  let finishWrapper: ((r: QuestionResult[] | null) => void) | undefined
  const offShutdown = events.on('session_shutdown', () => {
    finishWrapper?.(null)
    resolve(null)
  })
  try {
    return await Promise.race([
      ctx.ui.custom<QuestionResult[] | null>(
        (_tui, theme, _kb, done) => {
          finishWrapper = done
          return mountWidget({ ctx, done, params, theme, subagent })
        },
        // The slot component shows a hint while the real UI lives in the
        // widget above the editor.
        { overlay: false },
      ),
      aborted,
    ])
  } finally {
    offShutdown()
    ctx.ui.setWidget(WIDGET_KEY, undefined)
  }
}

function mountWidget({
  ctx,
  done,
  params,
  theme,
  subagent,
}: QuestionnaireArgs & {
  done: (r: QuestionResult[] | null) => void
  theme: Theme
}): Component {
  let component: QuestionnaireComponent | undefined
  ctx.ui.setWidget(
    WIDGET_KEY,
    (tui, theme) => {
      component = renderQuestionnaire({
        onFinish: done,
        params,
        theme,
        tui,
        subagent,
      })
      return component
    },
    { placement: 'aboveEditor' },
  )
  return createHintSlot({ theme, getLive: () => component })
}

export function renderQuestionnaire({
  params,
  theme,
  tui,
  onFinish,
  subagent,
}: {
  params: QuestionParamsSchema
  theme: Theme
  tui: TUI
  onFinish: (r: QuestionResult[] | null) => void
  subagent: boolean
}): QuestionnaireComponent {
  const state = createQuestionnaireState({ params, theme, tui })

  return new QuestionnaireComponent({
    state,
    params,
    theme,
    subagent,
    onFinish,
  })
}
