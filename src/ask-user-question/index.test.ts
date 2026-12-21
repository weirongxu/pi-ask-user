import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type {
  ExtensionAPI,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { parseParams } from './schema.js'
import type { QuestionParamsSchema, QuestionResult } from './schema.js'
import type { createAskUserTool } from './tool.js'
import { runQuestionnaire } from './ui/index.js'
import { createStubTheme, stripAnsi } from './ui/test-theme.js'

vi.mock('./ui/index.js', () => ({
  runQuestionnaire: vi.fn(async () => answer),
}))

type CtxMode = ExtensionContext['mode']

const question = {
  question: 'Pick one',
  header: 'Tab',
  multiSelect: false,
  options: [
    { label: 'a', description: 'first option' },
    { label: 'b', description: 'second option' },
  ],
}

const params: QuestionParamsSchema = { questions: [question] }

const parsed = parseParams(params)
if (!parsed.ok) throw new Error('fixture params should be valid')
const normalizedParams = parsed.value

const answer: QuestionResult[] = [
  {
    question,
    answer: {
      otherContent: undefined,
      selected: [
        { label: 'a', checked: true },
        { label: 'b', checked: false },
      ],
    },
  },
]

type ToolContext = Parameters<
  ReturnType<typeof createAskUserTool>['execute']
>[4]

function makeCtx(
  mode: CtxMode,
  hasUI: boolean,
  sessionId: string,
): ExtensionContext {
  return {
    mode,
    hasUI,
    ui: { setWorkingVisible: vi.fn(), custom: vi.fn() },
    sessionManager: { getSessionId: vi.fn(() => sessionId) },
  } as unknown as ExtensionContext
}

function withTools(ctx: ExtensionContext): ToolContext {
  return { ...ctx, tools: [], executeTool: vi.fn() }
}

const rpcCtx = makeCtx('rpc', true, 'rpc-session')
const mainCtx = makeCtx('tui', true, 'main-session')
const rpcToolCtx = withTools(rpcCtx)
const mainToolCtx = withTools(mainCtx)

type Handler = (event: unknown, ctx: ExtensionContext) => void

async function registerExtension() {
  const { registerAskUserQuestion } = await importModules()
  const handlers = new Map<string, Handler[]>()
  const registerTool = vi.fn<ExtensionAPI['registerTool']>()
  const getActiveTools = vi.fn(() => ['ask_user_question', 'read', 'bash'])
  const setActiveTools = vi.fn<ExtensionAPI['setActiveTools']>()
  const pi = {
    on(event: string, handler: Handler) {
      const list = handlers.get(event) ?? []
      list.push(handler)
      handlers.set(event, list)
    },
    registerCommand: vi.fn(),
    registerTool,
    registerEntryRenderer: vi.fn(),
    getActiveTools,
    setActiveTools,
    events: { emit: vi.fn(), on: vi.fn(() => () => {}) },
  } as unknown as ExtensionAPI
  registerAskUserQuestion(pi, { demoEnabled: false })
  const getTool = () => {
    const registered = registerTool.mock.calls[0]?.[0]
    if (!registered)
      throw new Error('ask_user_question tool was not registered')
    const typed = registered as ReturnType<typeof createAskUserTool>
    const { renderResult } = typed
    if (!renderResult) {
      throw new Error('render functions are not defined')
    }
    return { ...typed, renderResult }
  }
  return {
    registerTool,
    getActiveTools,
    setActiveTools,
    tool: new Proxy({} as ReturnType<typeof getTool>, {
      get: (_target, prop) => Reflect.get(getTool(), prop),
    }),
    fire: (
      event: 'session_start' | 'session_shutdown',
      ctx: ExtensionContext,
    ) => {
      for (const handler of handlers.get(event) ?? []) handler(undefined, ctx)
    },
  }
}

async function importModules() {
  const { registerAskUserQuestion } = await import('./index.js')
  const { getOwner, releaseOwner } = await import('./owner.js')
  return { registerAskUserQuestion, getOwner, releaseOwner }
}

describe('registerAskUserQuestion', () => {
  beforeEach(async () => {
    vi.resetModules()
    vi.mocked(runQuestionnaire).mockClear()
    vi.mocked(runQuestionnaire).mockImplementation(async () => answer)
  })

  it('registers the owner for the TUI session that starts after non-tui sessions', async () => {
    const { tool, fire } = await registerExtension()
    fire('session_start', rpcCtx)
    fire('session_start', mainCtx)

    const first = await tool.execute(
      'call-1',
      params,
      undefined,
      undefined,
      mainToolCtx,
    )

    expect(runQuestionnaire).toHaveBeenCalledTimes(1)
    expect(vi.mocked(runQuestionnaire).mock.calls[0]?.[0]?.ctx).toBe(mainCtx)
    const second = await tool.execute(
      'call-2',
      params,
      undefined,
      undefined,
      mainToolCtx,
    )
    expect(first).toBeDefined()
    expect(second).toEqual({
      content: [
        {
          type: 'text',
          text: 'Pick one: a',
        },
      ],
      details: { kind: 'ok', results: answer },
    })
  })

  it('registers the tool up front and deactivates it for sessions without a TUI owner', async () => {
    const { registerTool, setActiveTools, getActiveTools, fire } =
      await registerExtension()
    fire('session_start', rpcCtx)

    expect(registerTool).toHaveBeenCalledTimes(1)
    expect(getActiveTools).toHaveBeenCalledTimes(1)
    expect(setActiveTools).toHaveBeenCalledTimes(1)
    expect(setActiveTools.mock.calls[0]?.[0]).toEqual(['read', 'bash'])
  })

  it('keeps the tool active when a TUI owner session starts', async () => {
    const { setActiveTools, fire } = await registerExtension()
    fire('session_start', mainCtx)

    expect(setActiveTools).not.toHaveBeenCalled()
  })

  it('keeps the tool active for an rpc subagent once a TUI owner session started', async () => {
    const { setActiveTools, fire } = await registerExtension()
    fire('session_start', mainCtx)
    fire('session_start', rpcCtx)

    expect(setActiveTools).not.toHaveBeenCalled()
  })

  it('bridges a non-tui session ask to the TUI owner', async () => {
    const { tool, fire } = await registerExtension()
    fire('session_start', mainCtx)
    fire('session_start', rpcCtx)

    const result = await tool.execute(
      'call-1',
      params,
      undefined,
      undefined,
      rpcToolCtx,
    )

    expect(runQuestionnaire).toHaveBeenCalledWith(
      expect.objectContaining({
        ctx: mainCtx,
        id: 'call-1',
        params: normalizedParams,
        subagent: true,
      }),
    )
    expect(result.details).toEqual({
      kind: 'ok',
      results: answer,
    })
  })

  it('does not mark asks from the owner session as subagent', async () => {
    const { tool, fire } = await registerExtension()
    fire('session_start', mainCtx)

    const p = await tool.execute(
      'call-1',
      params,
      undefined,
      undefined,
      mainToolCtx,
    )

    expect(runQuestionnaire).toHaveBeenCalledWith(
      expect.objectContaining({
        ctx: mainCtx,
        id: 'call-1',
        params: normalizedParams,
        subagent: false,
      }),
    )
    expect(p.details).toEqual({ kind: 'ok', results: answer })
  })

  it('takes over the owner with last-wins when two TUI sessions start in sequence', async () => {
    const { tool, fire } = await registerExtension()
    const first = makeCtx('tui', true, 'first-tui')
    const second = makeCtx('tui', true, 'second-tui')
    fire('session_start', first)
    fire('session_start', second)

    const p = await tool.execute(
      'call-1',
      params,
      undefined,
      undefined,
      withTools(second),
    )

    expect(vi.mocked(runQuestionnaire).mock.calls[0]?.[0]?.ctx).toBe(second)
    expect(p.details).toEqual({ kind: 'ok', results: answer })
  })

  it('clears ownership on session_shutdown of the owner session only', async () => {
    const { tool, fire } = await registerExtension()
    fire('session_start', mainCtx)
    fire('session_shutdown', makeCtx('tui', true, 'other-session'))

    const result1 = await tool.execute(
      'call-1',
      params,
      undefined,
      undefined,
      mainToolCtx,
    )
    expect(result1.details).toEqual({ kind: 'ok', results: answer })
    expect(vi.mocked(runQuestionnaire).mock.calls[0]?.[0]?.ctx).toBe(mainCtx)

    fire('session_shutdown', mainCtx)
    const result = await tool.execute(
      'call-2',
      params,
      undefined,
      undefined,
      rpcToolCtx,
    )
    expect(runQuestionnaire).toHaveBeenCalledTimes(1)
    expect(result.details).toEqual({
      kind: 'error',
      message: 'Error: ask_user_question requires a TUI coordinator session',
    })
  })

  it('returns cancelled details when the questionnaire is cancelled', async () => {
    vi.mocked(runQuestionnaire).mockResolvedValueOnce(null)
    const { tool, fire } = await registerExtension()
    fire('session_start', mainCtx)

    const result = await tool.execute(
      'call-1',
      params,
      undefined,
      undefined,
      mainToolCtx,
    )

    expect(result.details).toEqual({ kind: 'cancelled' })
  })

  it('returns error details for invalid params', async () => {
    const { tool, fire } = await registerExtension()
    fire('session_start', mainCtx)

    const result = await tool.execute(
      'call-1',
      { questions: [] },
      undefined,
      undefined,
      mainToolCtx,
    )

    expect(result.details.kind).toBe('error')
    if (result.details.kind === 'error') {
      expect(result.details.message).toContain('Error:')
    }
  })

  describe('renderResult', () => {
    it('renders foreign results (e.g. pi validation failures) as warning text', async () => {
      const { tool, fire } = await registerExtension()
      fire('session_start', mainCtx)
      const foreign = {
        content: [
          {
            type: 'text',
            text: 'Validation failed for tool "ask_user_question": ...',
          },
        ],
        details: {},
      } as unknown as Parameters<typeof tool.renderResult>[0]
      const ctx = {
        args: {},
        toolCallId: 'call-foreign',
        invalidate: () => {},
        lastComponent: undefined,
      } as unknown as Parameters<typeof tool.renderResult>[3]

      const component = tool.renderResult(
        foreign,
        { expanded: false, isPartial: false },
        createStubTheme(),
        ctx,
      )

      expect(component).toBeDefined()
      const output = component.render(80).map(stripAnsi).join('\n')
      expect(output).toContain('Validation failed for tool "ask_user_question"')
    })

    it('joins multiple foreign content blocks into the warning text', async () => {
      const { tool, fire } = await registerExtension()
      fire('session_start', mainCtx)
      const foreign = {
        content: [
          { type: 'text', text: 'first block' },
          { type: 'text', text: 'second block' },
        ],
        details: {},
      } as unknown as Parameters<typeof tool.renderResult>[0]
      const ctx = {
        args: {},
        toolCallId: 'call-foreign-multi',
        invalidate: () => {},
        lastComponent: undefined,
      } as unknown as Parameters<typeof tool.renderResult>[3]

      const component = tool.renderResult(
        foreign,
        { expanded: false, isPartial: false },
        createStubTheme(),
        ctx,
      )

      expect(component).toBeDefined()
      const output = component
        .render(80)
        .map((line) => stripAnsi(line).trimEnd())
        .join('\n')
      expect(output).toContain('first block\nsecond block')
    })
  })
})

describe('ask-user-mode command', () => {
  type ModeHandler = (args: string, ctx: ExtensionContext) => Promise<void>

  function makeModeCtx(
    mode: CtxMode,
    hasUI: boolean,
  ): { ctx: ExtensionContext; notify: ReturnType<typeof vi.fn> } {
    const notify = vi.fn()
    const ctx = {
      mode,
      hasUI,
      ui: { notify },
      sessionManager: { getSessionId: vi.fn(() => 'mode-session') },
    } as unknown as ExtensionContext
    return { ctx, notify }
  }

  type ModeOptions = {
    handler: ModeHandler
    getArgumentCompletions: (
      prefix: string,
    ) => { value: string; label: string }[]
  }

  async function loadCommandOptions(dir: string): Promise<ModeOptions> {
    vi.stubEnv('PI_CODING_AGENT_DIR', dir)
    vi.resetModules()
    const { registerAskUserQuestion } = await import('./index.js')
    const registerCommand = vi.fn()
    registerAskUserQuestion(
      {
        on: vi.fn(),
        registerTool: vi.fn(),
        registerEntryRenderer: vi.fn(),
        getActiveTools: vi.fn(() => []),
        setActiveTools: vi.fn(),
        registerCommand,
        events: { emit: vi.fn(), on: vi.fn(() => () => {}) },
      } as unknown as ExtensionAPI,
      { demoEnabled: false },
    )
    const call = registerCommand.mock.calls.find(
      ([name]) => name === 'ask-user-mode',
    )
    if (!call) throw new Error('ask-user-mode command was not registered')
    return call[1] as ModeOptions
  }

  async function loadCommand(dir: string): Promise<ModeHandler> {
    return (await loadCommandOptions(dir)).handler
  }

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  it('toggles the mode and notifies info in a TUI session', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pi-ask-user-mode-'))
    const handler = await loadCommand(dir)
    const { ctx, notify } = makeModeCtx('tui', true)

    await handler('', ctx)

    expect(notify).toHaveBeenCalledWith('ask-user mode: widget', 'info')
    const state = JSON.parse(readFileSync(join(dir, 'ask-user.json'), 'utf8'))
    expect(state.configuration.mode).toBe('widget')
  })

  it('warns and does not toggle in a non-TUI session', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pi-ask-user-mode-'))
    const handler = await loadCommand(dir)
    const { ctx, notify } = makeModeCtx('rpc', true)

    await handler('', ctx)

    expect(notify).toHaveBeenCalledWith(
      'ask-user-mode requires a TUI session',
      'warning',
    )
    expect(existsSync(join(dir, 'ask-user.json'))).toBe(false)
  })

  it('notifies an error when writing fails and keeps state unchanged', async () => {
    const base = mkdtempSync(join(tmpdir(), 'pi-ask-user-mode-'))
    const blocked = join(base, 'blocked')
    writeFileSync(blocked, '', 'utf8')
    const handler = await loadCommand(blocked)
    const { ctx, notify } = makeModeCtx('tui', true)

    await handler('', ctx)

    expect(notify).toHaveBeenCalledTimes(1)
    const [message, style] = notify.mock.calls[0] ?? []
    expect(String(message)).toContain('failed')
    expect(style).toBe('error')
    expect(existsSync(join(blocked, 'ask-user.json'))).toBe(false)
  })

  it('sets a specific mode from args and normalizes case', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pi-ask-user-mode-'))
    const handler = await loadCommand(dir)
    const { ctx, notify } = makeModeCtx('tui', true)

    await handler('  OVERLAY  ', ctx)

    expect(notify).toHaveBeenCalledWith('ask-user mode: overlay', 'info')
    const state = JSON.parse(readFileSync(join(dir, 'ask-user.json'), 'utf8'))
    expect(state.configuration.mode).toBe('overlay')
  })

  it('completes mode args with normalization', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pi-ask-user-mode-'))
    const { getArgumentCompletions } = await loadCommandOptions(dir)

    expect(getArgumentCompletions('')).toEqual([
      { value: 'widget', label: 'widget' },
      { value: 'custom', label: 'custom' },
      { value: 'overlay', label: 'overlay' },
      { value: 'inline', label: 'inline' },
    ])
    expect(getArgumentCompletions('  O')).toEqual([
      { value: 'overlay', label: 'overlay' },
    ])
  })

  it('ignores an unknown mode arg without toggling', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pi-ask-user-mode-'))
    const handler = await loadCommand(dir)
    const { ctx, notify } = makeModeCtx('tui', true)

    await handler('bogus', ctx)

    expect(notify).not.toHaveBeenCalled()
    expect(existsSync(join(dir, 'ask-user.json'))).toBe(false)
  })
})
