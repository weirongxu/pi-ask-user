import type { CustomEntry } from '@earendil-works/pi-coding-agent'
import type { ExtensionContext } from '@earendil-works/pi-coding-agent'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { QuestionParamsSchema, QuestionResult } from '../schema.js'
import {
  EVENT_KEY_UI_END,
  EVENT_KEY_UI_START,
  runQuestionnaire,
} from './index.js'
import {
  INLINE_ENTRY_CUSTOM_TYPE,
  type InlineEntryData,
  clearLiveInlineComponent,
  registerInlineEntryRenderer,
} from './inline.js'
import { createStubTheme, stripAnsi } from './test-theme.js'

const mocks = vi.hoisted(() => ({
  lastOnFinish: undefined as undefined | ((r: unknown) => void),
  component: undefined as
    | undefined
    | {
        handleInput: (data: string) => void
        render: (width: number) => string[]
      },
}))

vi.mock('./component.js', () => ({
  QuestionnaireComponent: class {
    handleInput = vi.fn((data: string) => data)
    invalidate = vi.fn()
    render = vi.fn(() => ['line'])
    constructor({ onFinish }: { onFinish: (r: unknown) => void }) {
      mocks.lastOnFinish = onFinish
      mocks.component = this as unknown as {
        handleInput: (data: string) => void
        render: (width: number) => string[]
      }
    }
  },
}))
vi.mock('../state.js', () => ({
  createQuestionnaireState: () => ({
    questions: [],
    questionIndex: 0,
  }),
}))

const params: QuestionParamsSchema = {
  questions: [
    {
      question: 'Pick one',
      header: 'Tab',
      multiSelect: false,
      options: [
        { label: 'a', description: 'first option' },
        { label: 'b', description: 'second option' },
      ],
    },
  ],
}

const sentinel: QuestionResult[] = []

beforeEach(() => {
  mocks.lastOnFinish = undefined
  mocks.component = undefined
  clearLiveInlineComponent()
})

type Wrapper = {
  render: (width: number) => string[]
  handleInput: (data: string) => void
}

// Returns the mock fns separately so tests never reference them as bound
// methods of the ctx object (avoids unbound-method lint noise).
type CustomImpl = (
  factory: (...args: unknown[]) => unknown,
  options?: unknown,
) => Promise<unknown>

type CustomCtx = {
  ctx: ExtensionContext
  custom: ReturnType<typeof vi.fn>
  setWidget: ReturnType<typeof vi.fn>
  wrapper: () => Wrapper | undefined
  wrappers: Wrapper[]
  doneCalls: unknown[]
}

function makeCtx(impl?: CustomImpl): CustomCtx {
  const wrappers: Wrapper[] = []
  const doneCalls: unknown[] = []
  const setWidget = vi.fn()
  const custom = vi.fn(
    (
      factory: (...args: unknown[]) => unknown,
      options?: unknown,
    ): Promise<unknown> =>
      impl
        ? impl(factory, options)
        : new Promise((resolve) => {
            const done = (r: unknown) => {
              doneCalls.push(r)
              resolve(r)
            }
            const wrapper = factory(
              { invalidate: vi.fn() },
              createStubTheme(),
              {},
              done,
            ) as Wrapper
            wrappers.push(wrapper)
          }),
  )
  const ctx = {
    mode: 'tui',
    hasUI: true,
    ui: { custom, setWidget },
  } as unknown as ExtensionContext
  return {
    ctx,
    custom,
    setWidget,
    wrapper: () => wrappers.at(-1),
    wrappers,
    doneCalls,
  }
}

function makeShutdownEvents(): {
  events: Parameters<typeof runQuestionnaire>[0]['events']
  shutdown: () => void
} {
  const shutdownCallbacks: Array<() => void> = []
  return {
    events: {
      emit: vi.fn(),
      on: vi.fn((key: string, cb: () => void) => {
        if (key === 'session_shutdown') shutdownCallbacks.push(cb)
        return () => {}
      }),
    },
    shutdown: () => {
      for (const cb of shutdownCallbacks) cb()
    },
  }
}

function makePi(): {
  pi: Parameters<typeof runQuestionnaire>[0]['pi']
  appendEntry: ReturnType<typeof vi.fn>
  renderEntry: (entry: CustomEntry) => unknown
} {
  const appendEntry = vi.fn()
  const pi = {
    appendEntry,
    registerEntryRenderer: vi.fn(),
  } as unknown as Parameters<typeof runQuestionnaire>[0]['pi']
  registerInlineEntryRenderer(pi)
  const renderer = (pi.registerEntryRenderer as ReturnType<typeof vi.fn>).mock
    .calls[0]?.[1] as ((entry: CustomEntry) => unknown) | undefined
  return {
    pi,
    appendEntry,
    renderEntry: (entry: CustomEntry) => renderer?.(entry),
  }
}

const stubEntry = (askId: string): CustomEntry => ({
  type: 'custom',
  id: 'entry-1',
  parentId: null,
  timestamp: '2026-01-01T00:00:00.000Z',
  customType: INLINE_ENTRY_CUSTOM_TYPE,
  data: { params, askId },
})

async function ask(input: {
  ctx: ExtensionContext
  events?: Parameters<typeof runQuestionnaire>[0]['events']
  mode: 'widget' | 'custom' | 'overlay' | 'inline'
  id?: string
  pi?: Parameters<typeof runQuestionnaire>[0]['pi']
}): Promise<QuestionResult[] | null> {
  return await runQuestionnaire({
    ctx: input.ctx,
    events: input.events ?? { emit: vi.fn(), on: vi.fn(() => () => {}) },
    id: input.id ?? 'id-1',
    mode: input.mode,
    params,
    subagent: false,
    pi: input.pi ?? makePi().pi,
  })
}

describe('runQuestionnaire dispatch', () => {
  it.each([
    { mode: 'custom', overlay: false },
    { mode: 'widget', overlay: false },
  ] as const)(
    'renders $mode via ctx.ui.custom with overlay=$overlay',
    async ({
      mode,
      overlay,
    }: {
      mode: 'custom' | 'widget'
      overlay: boolean
    }) => {
      const { ctx, custom } = makeCtx()
      const pending = ask({ ctx, mode })

      expect(custom).toHaveBeenCalledTimes(1)
      const [, options] = custom.mock.calls[0] as [
        (...args: unknown[]) => unknown,
        { overlay?: boolean } | undefined,
      ]
      expect(options?.overlay).toBe(overlay)
      pending.catch(() => {})
    },
  )

  it('renders overlay via a hint slot custom (overlay=false) then the questionnaire custom (overlay=false) then the questionnaire custom (overlay=true)', async () => {
    const { ctx, custom, wrappers } = makeCtx()
    const pending = ask({ ctx, mode: 'overlay' })

    expect(custom).toHaveBeenCalledTimes(2)
    const [slotOptions, questionOptions] = custom.mock.calls.map(
      (call) => call[1] as { overlay?: boolean } | undefined,
    )
    expect(slotOptions?.overlay).toBe(false)
    expect(questionOptions?.overlay).toBe(true)
    // First custom is the hint slot claiming the editor area.
    expect(stripAnsi(wrappers[0]?.render(80)[0] ?? '')).toBe('asking user ?')
    pending.catch(() => {})
  })

  it('propagates a non-null done result', async () => {
    const { ctx } = makeCtx()
    const pending = ask({ ctx, mode: 'custom' })

    mocks.lastOnFinish?.(sentinel)
    await expect(pending).resolves.toBe(sentinel)
  })
})

describe('runQuestionnaire event contract', () => {
  function makeEvents(log: string[] = []): {
    events: Parameters<typeof runQuestionnaire>[0]['events']
    emit: ReturnType<typeof vi.fn>
  } {
    const emit = vi.fn((key: string) => {
      if (key === EVENT_KEY_UI_START) log.push('start')
      if (key === EVENT_KEY_UI_END) log.push('end')
    })
    return {
      events: { emit } as unknown as Parameters<
        typeof runQuestionnaire
      >[0]['events'],
      emit,
    }
  }

  it('emits START with the id before and END after the questionnaire settles', async () => {
    const log: string[] = []
    const { events, emit } = makeEvents(log)
    const { ctx } = makeCtx(async (factory, options) => {
      // START must already have been emitted before custom is invoked.
      expect(log).toEqual(['start'])
      if ((options as { overlay?: boolean } | undefined)?.overlay !== true) {
        // Blank slot custom: nothing to settle the questionnaire with.
        return sentinel
      }
      ;(
        factory as (
          _tui: unknown,
          _theme: unknown,
          _kb: unknown,
          done: (r: QuestionResult[] | null) => void,
        ) => unknown
      )(null, null, null, () => {})
      // Simulate the keypress that settles the questionnaire.
      mocks.lastOnFinish?.(sentinel)
      log.push('custom-invoked')
      return sentinel
    })

    const result = await ask({ ctx, events, mode: 'overlay', id: 'id-2' })

    expect(result).toBe(sentinel)
    expect(emit).toHaveBeenCalledWith(EVENT_KEY_UI_START, { id: 'id-2' })
    expect(emit).toHaveBeenCalledWith(EVENT_KEY_UI_END, { id: 'id-2' })
    expect(log).toEqual(['start', 'custom-invoked', 'end'])
  })

  it('resolves with the result even when the START emit throws', async () => {
    const log: string[] = []
    const emit = vi.fn((key: string) => {
      if (key === EVENT_KEY_UI_START) {
        log.push('start')
        throw new Error('listener exploded')
      }
      if (key === EVENT_KEY_UI_END) log.push('end')
    })
    const events = { emit } as unknown as Parameters<
      typeof runQuestionnaire
    >[0]['events']
    const { ctx } = makeCtx(async (factory) => {
      ;(
        factory as (
          _tui: unknown,
          _theme: unknown,
          _kb: unknown,
          done: (r: QuestionResult[] | null) => void,
        ) => unknown
      )(null, null, null, () => {})
      mocks.lastOnFinish?.(sentinel)
      return sentinel
    })

    const result = await ask({ ctx, events, mode: 'custom', id: 'id-3' })

    expect(result).toBe(sentinel)
    expect(log).toEqual(['start', 'end'])
  })

  it('still resolves normally when the END emit throws', async () => {
    const emit = vi.fn((key: string) => {
      if (key === EVENT_KEY_UI_END) throw new Error('listener exploded')
    })
    const events = { emit } as unknown as Parameters<
      typeof runQuestionnaire
    >[0]['events']
    const { ctx } = makeCtx(async (factory) => {
      ;(
        factory as (
          _tui: unknown,
          _theme: unknown,
          _kb: unknown,
          done: (r: QuestionResult[] | null) => void,
        ) => unknown
      )(null, null, null, () => {})
      mocks.lastOnFinish?.(sentinel)
      return sentinel
    })

    const result = await ask({ ctx, events, mode: 'custom', id: 'id-4' })

    expect(result).toBe(sentinel)
    expect(emit).toHaveBeenCalledWith(EVENT_KEY_UI_END, { id: 'id-4' })
  })
})

describe('runQuestionnaire widget mode', () => {
  function mountWidgetFactory(input: {
    setWidget: ReturnType<typeof vi.fn>
  }): (tui: unknown, theme: unknown) => unknown {
    const [, factory] = input.setWidget.mock.lastCall as [
      string,
      (tui: unknown, theme: unknown) => unknown,
    ]
    return factory
  }

  it('calls ctx.ui.custom with overlay=false and mounts the widget via setWidget', async () => {
    const { events, shutdown } = makeShutdownEvents()
    const { ctx, custom, setWidget, wrapper } = makeCtx()
    const pending = ask({ ctx, events, mode: 'widget' })
    await Promise.resolve()

    expect(custom).toHaveBeenCalledTimes(1)
    expect(custom.mock.calls[0]?.[1]).toEqual({ overlay: false })
    expect(setWidget).toHaveBeenCalledTimes(1)
    expect(setWidget.mock.calls[0]?.[0]).toBe('pi-ask-user')

    // The wrapper renders the hint line; the real UI lives in the widget component.
    expect(stripAnsi(wrapper()?.render(80)[0] ?? '')).toBe('asking user ?')
    mountWidgetFactory({ setWidget })({}, createStubTheme())
    expect(mocks.component).toBeDefined()

    shutdown()
    await expect(pending).resolves.toBeNull()
    expect(setWidget).toHaveBeenLastCalledWith('pi-ask-user', undefined)
  })

  it('forwards wrapper input to the widget component and resolves through done', async () => {
    const { events } = makeShutdownEvents()
    const { ctx, setWidget, wrapper } = makeCtx()
    const pending = ask({ ctx, events, mode: 'widget' })
    await Promise.resolve()

    mountWidgetFactory({ setWidget })({}, createStubTheme())

    wrapper()?.handleInput('x')
    expect(mocks.component?.handleInput).toHaveBeenCalledWith('x')

    mocks.lastOnFinish?.(sentinel)
    await expect(pending).resolves.toBe(sentinel)
    expect(setWidget).toHaveBeenLastCalledWith('pi-ask-user', undefined)
  })

  it('resolves null on session_shutdown, settles the wrapper, and allows a follow-up run', async () => {
    const { events, shutdown } = makeShutdownEvents()
    const { ctx, custom, setWidget, doneCalls } = makeCtx()
    const first = ask({ ctx, events, mode: 'widget' })
    await Promise.resolve()

    shutdown()
    await expect(first).resolves.toBeNull()
    // The wrapper's custom promise must be settled too, otherwise the core
    // prompt bookkeeping (ui_prompt_start/end) stays open for good.
    expect(doneCalls).toEqual([null])
    expect(setWidget).toHaveBeenLastCalledWith('pi-ask-user', undefined)

    const second = ask({ ctx, events, mode: 'widget' })
    await Promise.resolve()
    expect(custom).toHaveBeenCalledTimes(2)
    mountWidgetFactory({ setWidget })({}, createStubTheme())
    mocks.lastOnFinish?.(sentinel)
    await expect(second).resolves.toBe(sentinel)
    expect(setWidget).toHaveBeenLastCalledWith('pi-ask-user', undefined)
  })
})

describe('runQuestionnaire inline mode', () => {
  type CustomCall = [
    (
      tui: unknown,
      theme: unknown,
      kb: unknown,
      done: (r: QuestionResult[] | null) => void,
    ) => unknown,
    { overlay?: boolean } | undefined,
  ]

  const customCall = (custom: ReturnType<typeof vi.fn>): CustomCall =>
    custom.mock.calls[0] as CustomCall

  it('renders via ctx.ui.custom with overlay=false and appends the entry after mounting the live slot', async () => {
    const { pi, appendEntry } = makePi()
    const { ctx, custom, wrapper } = makeCtx()
    const pending = ask({ ctx, mode: 'inline', pi })

    expect(custom).toHaveBeenCalledTimes(1)
    const [, options] = customCall(custom)
    expect(options?.overlay).toBe(false)
    // Slot must be mounted before appendEntry, otherwise the host skips the
    // entry component entirely (addCustomEntryToChat drops !hasContent()).
    expect(wrapper()).toBeDefined()
    expect(appendEntry).toHaveBeenCalledTimes(1)
    expect(appendEntry).toHaveBeenCalledWith(INLINE_ENTRY_CUSTOM_TYPE, {
      params,
      askId: expect.any(String),
    })
    pending.catch(() => {})
  })

  it('resolves through done and clears the live slot on normal completion', async () => {
    const { pi, appendEntry, renderEntry } = makePi()
    const { ctx, doneCalls } = makeCtx()
    const pending = ask({ ctx, mode: 'inline', pi })
    await Promise.resolve()

    expect(appendEntry).toHaveBeenCalledTimes(1)
    const [, appended] = appendEntry.mock.calls[0] as [string, InlineEntryData]
    expect(renderEntry(stubEntry(appended.askId))).toBe(mocks.component)
    expect(renderEntry(stubEntry('other-ask'))).toBeUndefined()
    mocks.lastOnFinish?.(sentinel)
    await expect(pending).resolves.toBe(sentinel)
    expect(doneCalls).toEqual([sentinel])
    // Slot cleared: the entry renderer yields nothing after completion.
    expect(renderEntry(stubEntry(appended.askId))).toBeUndefined()
  })

  it('resolves null on session_shutdown, settles the wrapper, and clears the live slot', async () => {
    const { events, shutdown } = makeShutdownEvents()
    const { pi, appendEntry, renderEntry } = makePi()
    const { ctx, doneCalls } = makeCtx()
    const pending = ask({ ctx, events, mode: 'inline', pi })
    await Promise.resolve()

    expect(appendEntry).toHaveBeenCalledTimes(1)
    const [, appended] = appendEntry.mock.calls[0] as [string, InlineEntryData]
    expect(renderEntry(stubEntry(appended.askId))).toBe(mocks.component)
    shutdown()
    await expect(pending).resolves.toBeNull()
    expect(doneCalls).toEqual([null])
    expect(renderEntry(stubEntry(appended.askId))).toBeUndefined()
  })

  it('leaves the live slot empty after shutdown so a follow-up run re-mounts cleanly', async () => {
    const { events, shutdown } = makeShutdownEvents()
    const { pi } = makePi()
    const { ctx, custom } = makeCtx()
    const first = ask({ ctx, events, mode: 'inline', pi })
    await Promise.resolve()

    shutdown()
    await expect(first).resolves.toBeNull()

    const { pi: pi2 } = makePi()
    const second = ask({ ctx, events, mode: 'inline', pi: pi2 })
    await Promise.resolve()
    expect(custom).toHaveBeenCalledTimes(2)
    mocks.lastOnFinish?.(sentinel)
    await expect(second).resolves.toBe(sentinel)
  })
})
