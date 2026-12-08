import { randomUUID } from 'node:crypto'

import type {
  ExtensionAPI,
  ExtensionContext,
  Theme,
} from '@earendil-works/pi-coding-agent'
import type { Component, TUI } from '@earendil-works/pi-tui'

import type { AskUserRenderMode } from '../config.js'
import type { QuestionParamsSchema, Result } from '../schema.js'
import { createQuestionnaireState } from '../state.js'
import { QuestionnaireComponent } from './component.js'
import {
  INLINE_ENTRY_CUSTOM_TYPE,
  clearLiveInlineComponent,
  createInlineForwarder,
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
}): Promise<Result | null> {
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
}): Promise<Result | null> {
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
}): Promise<Result | null> {
  const { promise: aborted, resolve } = Promise.withResolvers<Result | null>()
  const askId = randomUUID()
  let finishWrapper: ((r: Result | null) => void) | undefined
  let requestRender = () => {}
  const offShutdown = events.on('session_shutdown', () => {
    finishWrapper?.(null)
    resolve(null)
  })
  try {
    const mounted = ctx.ui.custom<Result | null>(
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
        return createInlineForwarder()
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
  return ctx.ui.custom<Result | null>(
    (tui, theme, _kb, done) =>
      renderQuestionnaire({ onFinish: done, params, theme, tui, subagent }),
    { overlay: false },
  )
}

// The blank dialog claims the editor slot (clearing the editor area, matching
// inline) while the real questionnaire floats above it; releasing it restores
// the editor.
async function runOverlay({ ctx, params, subagent }: QuestionnaireArgs) {
  let releaseSlot: ((r: null) => void) | undefined
  void ctx.ui.custom(
    (_tui, _theme, _kb, done) => {
      releaseSlot = done
      return { render: () => [], invalidate: () => {} }
    },
    { overlay: false },
  )
  try {
    return await ctx.ui.custom<Result | null>(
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
}): Promise<Result | null> {
  const { promise: aborted, resolve } = Promise.withResolvers<Result | null>()
  let finishWrapper: ((r: Result | null) => void) | undefined
  const offShutdown = events.on('session_shutdown', () => {
    finishWrapper?.(null)
    resolve(null)
  })
  try {
    return await Promise.race([
      ctx.ui.custom<Result | null>(
        (_tui, _theme, _kb, done) => {
          finishWrapper = done
          return mountWidget({ ctx, done, params, subagent })
        },
        // The blank slot component clears the editor area while the real UI
        // lives in the widget above the editor.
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
  subagent,
}: QuestionnaireArgs & {
  done: (r: Result | null) => void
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
  return {
    render: () => [],
    handleInput: (data) => component?.handleInput(data),
    invalidate: () => component?.invalidate(),
  }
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
  onFinish: (r: Result | null) => void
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
