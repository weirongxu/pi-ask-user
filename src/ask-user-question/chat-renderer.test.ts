import type { AgentToolResult } from '@earendil-works/pi-coding-agent'
import { describe, expect, it } from 'vitest'

import {
  AskCallComponent,
  AskResultComponent,
  answerInline,
} from './chat-renderer.js'
import type { QuestionParamsSchema, QuestionResult } from './schema.js'
import { createAskUserTool, toToolResult, type AskDetails } from './tool.js'
import { createStubTheme, stripAnsi } from './ui/test-theme.js'

const theme = createStubTheme()

const question1 = {
  question: 'Pick one',
  header: 'Tab',
  multiSelect: false,
  options: [
    { label: 'alpha', description: 'first option' },
    { label: 'beta', description: 'second option' },
  ],
}

const question2 = {
  question: 'Pick many',
  header: 'Multi',
  options: [
    { label: 'one', description: 'first option' },
    { label: 'two', description: 'second option' },
  ],
  multiSelect: true,
}

const params: QuestionParamsSchema = {
  questions: [question1, question2],
}

const answer: QuestionResult[] = [
  {
    question: question1,
    answer: {
      otherContent: undefined,
      selected: [
        { label: 'alpha', checked: true, note: 'my note' },
        { label: 'beta', checked: false },
      ],
    },
  },
  {
    question: question2,
    answer: {
      otherContent: 'freeform',
      selected: [
        { label: 'one', checked: false },
        { label: 'two', checked: true },
      ],
    },
  },
]

const resultText = ['Pick one: alpha', 'Pick many: two, freeform'].join('\n')

const okResult: AgentToolResult<AskDetails> = {
  content: [{ type: 'text', text: resultText }],
  details: { kind: 'ok', results: answer },
}

const cancelledResult: AgentToolResult<AskDetails> = {
  content: [{ type: 'text', text: 'User cancelled the questionnaire' }],
  details: { kind: 'cancelled' },
}

const errorResult: AgentToolResult<AskDetails> = {
  content: [{ type: 'text', text: 'Error: boom' }],
  details: { kind: 'error', message: 'Error: boom' },
}

// Simulates a result whose details were produced by a different tool version
// (a details object without a recognized `kind`); JSON.parse sidesteps the
// typed `details` field on purpose.
const foreignResult: AgentToolResult<AskDetails> = JSON.parse(
  JSON.stringify({
    content: [
      { type: 'text', text: 'legacy\nmulti line' },
      { type: 'text', text: 'second block' },
    ],
    details: {},
  }),
)

function render(comp: AskCallComponent | AskResultComponent): string {
  // The Text child pads lines to the full width; trim the padding.
  return comp
    .render(80)
    .map((line) => stripAnsi(line).trimEnd())
    .join('\n')
}

describe('AskCallComponent', () => {
  it('renders a single title line with the question count', () => {
    const comp = new AskCallComponent(theme, params)
    expect(render(comp)).toBe('ASK USER QUESTION (2) · call')
  })

  it('renders a single question count', () => {
    const comp = new AskCallComponent(theme, {
      questions: [question1],
    })
    expect(render(comp)).toBe('ASK USER QUESTION (1) · call')
  })

  it('is idempotent when reuse with same params is called twice', () => {
    const comp = new AskCallComponent(theme, params)
    const first = render(comp)
    comp.reuse(params)
    expect(render(comp)).toBe(first)
  })

  it('never renders question text or option labels', () => {
    const comp = new AskCallComponent(theme, params)
    const out = render(comp)
    expect(out).not.toContain('Pick one')
    expect(out).not.toContain('alpha')
  })

  it('does not intercept mouse clicks', () => {
    const comp = new AskCallComponent(theme, params)
    expect(comp).not.toHaveProperty('handleMouse')
  })
})

describe('AskResultComponent', () => {
  it('renders one collapsed line per question with both headers', () => {
    const comp = new AskResultComponent(theme, {
      result: okResult,
      expanded: false,
    })
    const out = render(comp)
    expect(out).toBe('● Tab: alpha\n■ Multi: two, Other: freeform') // Must not leak unselected option labels into the collapsed view.
    expect(out).not.toContain('beta')
    expect(out).not.toContain('one')
  })

  it('renders expanded selections, note, and custom text', () => {
    const comp = new AskResultComponent(theme, {
      result: okResult,
      expanded: false,
    })
    comp.reuse({ result: okResult, expanded: true })
    const out = render(comp)
    expect(out).toContain('Tab\nPick one')
    expect(out).toContain('Multi\nPick many')
    const expandedLines = out.split('\n')
    expect(expandedLines).toContain('  ● 1. alpha')
    expect(expandedLines).toContain('  ○ 2. beta')
    expect(expandedLines).toContain('  ■ 2. two')
    expect(expandedLines.some((l) => l.endsWith('Note: my note'))).toBe(true)
    expect(expandedLines.some((l) => l.endsWith('Other: freeform'))).toBe(true)
    expect(out).not.toContain('(wrote)')
  })

  it('always renders custom text line', () => {
    const withOtherLabel: AgentToolResult<AskDetails> = {
      content: okResult.content,
      details: {
        kind: 'ok',
        results: [
          {
            question: question1,
            answer: {
              otherContent: 'alpha',
              selected: [
                { label: 'alpha', checked: true },
                { label: 'beta', checked: false },
              ],
            },
          },
        ],
      },
    }
    const comp = new AskResultComponent(theme, {
      result: withOtherLabel,
      expanded: true,
    })
    const out = render(comp)
    expect(out).toContain('● 1. alpha')
    expect(out).toContain('Other: alpha')
  })

  it('renders cancelled results as a single warning line', () => {
    const comp = new AskResultComponent(theme, {
      result: cancelledResult,
      expanded: false,
    })
    expect(render(comp)).toBe('Cancelled')
  })

  it('renders cancelled results expanded with the question list when params exist', () => {
    const comp = new AskResultComponent(theme, {
      result: cancelledResult,
      expanded: true,
      params,
    })
    const out = render(comp)
    expect(out).toContain('Tab\nPick one')
    expect(out).toContain('Multi\nPick many')
    const expandedLines = out.split('\n')
    expect(expandedLines).toContain('  ○ 1. alpha')
    expect(expandedLines).toContain('  ○ 2. beta')
    expect(expandedLines).toContain('  □ 1. one')
    expect(expandedLines).toContain('  □ 2. two')
    expect(expandedLines.some((l) => l.includes('first option'))).toBe(true)
    expect(out).not.toContain('Note: my note')
    expect(out).not.toContain('Other: freeform')
    expect(out).not.toContain('User cancelled the questionnaire')
  })

  it('renders cancelled results expanded with the content text when params are missing', () => {
    const comp = new AskResultComponent(theme, {
      result: cancelledResult,
      expanded: true,
    })
    expect(render(comp)).toBe('User cancelled the questionnaire')
  })

  it('renders error results as a warning message', () => {
    const comp = new AskResultComponent(theme, {
      result: errorResult,
      expanded: true,
    })
    expect(render(comp)).toBe('Error: boom')
  })

  it('flattens each foreign details text block to its own warning line', () => {
    const comp = new AskResultComponent(theme, {
      result: foreignResult,
      expanded: false,
    })
    expect(render(comp)).toBe('legacy multi line\nsecond block')
  })

  it('renders foreign details expanded with the same warning text', () => {
    const comp = new AskResultComponent(theme, {
      result: foreignResult,
      expanded: true,
    })
    expect(render(comp)).toBe('legacy multi line\nsecond block')
  })
})

describe('answerInline', () => {
  it('appends note to selected label when withNotes is set', () => {
    expect(
      answerInline({
        answer: {
          otherContent: 'my own words',
          selected: [
            { label: 'alpha', checked: true, note: 'my note' },
            { label: 'beta', checked: true },
          ],
        },
        withNotes: true,
      }),
    ).toBe('alpha (Note: my note), beta, Other: my own words')
  })

  it('joins selected labels and otherContent, unaffected by notes', () => {
    expect(
      answerInline({
        answer: {
          otherContent: 'my own words',
          selected: [
            { label: 'alpha', checked: true, note: 'my note' },
            { label: 'beta', checked: true },
          ],
        },
        withNotes: false,
      }),
    ).toBe('alpha, beta, Other: my own words')
  })

  it('falls back to otherContent alone when nothing is selected', () => {
    expect(
      answerInline({
        answer: {
          otherContent: 'freeform only',
          selected: [
            { label: 'alpha', checked: false },
            { label: 'beta', checked: false },
          ],
        },
        withNotes: false,
      }),
    ).toBe('Other: freeform only')
  })

  it('returns an empty string when nothing is answered', () => {
    expect(
      answerInline({
        answer: {
          otherContent: undefined,
          selected: [
            { label: 'alpha', checked: false },
            { label: 'beta', checked: false },
          ],
        },
        withNotes: false,
      }),
    ).toBe('')
  })
})

describe('AskCallComponent args handling', () => {
  it('reuse is idempotent for equal args and updates changed args', () => {
    const comp = new AskCallComponent(theme, params)
    comp.reuse(params)
    expect(render(comp)).toBe('ASK USER QUESTION (2) · call')
    const single: QuestionParamsSchema = { questions: [question1] }
    comp.reuse(single)
    expect(render(comp)).toBe('ASK USER QUESTION (1) · call')
  })
})

describe('renderCall lastComponent reuse', () => {
  // JSON.parse keeps the test cast-free while standing in for the host-built
  // ToolRenderContext (only lastComponent/expanded matter here).
  const makeCtx = (
    lastComponent: Ctx['lastComponent'],
    expanded = false,
  ): Ctx => {
    // JSON.parse yields `any`, so this assignment needs no cast; the
    // component reference is kept as-is (not serialized).
    const ctx: Ctx = JSON.parse(
      `{"args":{},"toolCallId":"call-1","expanded":${expanded}}`,
    )
    ctx.lastComponent = lastComponent
    return ctx
  }

  const tool = createAskUserTool()
  const { renderCall } = tool
  if (!renderCall) throw new Error('renderCall is not defined')
  type Ctx = Parameters<NonNullable<typeof tool.renderCall>>[2]

  it('returns the same component instance on the second render', () => {
    const first = renderCall(params, theme, makeCtx(undefined))
    const second = renderCall(params, theme, makeCtx(first))
    expect(second).toBe(first)
  })

  it('propagates changed args through the reused component', () => {
    const first = renderCall(params, theme, makeCtx(undefined))
    const second = renderCall(params, theme, makeCtx(first))
    expect(second).toBe(first)
    const single: QuestionParamsSchema = { questions: [question1] }
    const third = renderCall(single, theme, makeCtx(first))
    expect(third).toBe(first)
    expect(third.render(80).map(stripAnsi).join('\n')).toContain('(1)')
  })

  it('renders the title form regardless of ctx.expanded', () => {
    const expanded = renderCall(params, theme, makeCtx(undefined, true))
    const collapsed = renderCall(params, theme, makeCtx(undefined, false))
    const expandedOut = expanded.render(80).map(stripAnsi).join('\n')
    const collapsedOut = collapsed.render(80).map(stripAnsi).join('\n')
    expect(expandedOut).toContain('ASK USER QUESTION')
    expect(expandedOut).not.toContain('Pick one')
    expect(collapsedOut).toBe(expandedOut)
  })
})

describe('renderResult lastComponent reuse', () => {
  const tool = createAskUserTool()
  const { renderResult } = tool
  if (!renderResult) throw new Error('renderResult is not defined')
  type ResultCtx = Parameters<NonNullable<typeof tool.renderResult>>[3]

  const makeResultCtx = (
    args: ResultCtx['args'],
    lastComponent: ResultCtx['lastComponent'],
    expanded = false,
  ): ResultCtx => {
    // JSON.parse yields `any`, so this assignment needs no cast; the args
    // and component reference are kept as-is (not serialized).
    const ctx: ResultCtx = JSON.parse(
      `{"toolCallId":"call-1","expanded":${expanded}}`,
    )
    ctx.args = args
    ctx.lastComponent = lastComponent
    return ctx
  }

  const renderOpts = { expanded: false, isPartial: false }

  it('renders cancelled expanded with the question list from ctx.args', () => {
    const comp = renderResult(
      cancelledResult,
      { expanded: true, isPartial: false },
      theme,
      makeResultCtx(params, undefined, true),
    )
    const out = comp
      .render(80)
      .map((line) => stripAnsi(line).trimEnd())
      .join('\n')
    const outLines = out.split('\n')
    expect(outLines).toContain('  ○ 1. alpha')
    expect(outLines).toContain('  □ 2. two')
    expect(outLines.some((l) => l.includes('first option'))).toBe(true)
  })

  it('reuses the component and updates params through ctx.args', () => {
    const first = renderResult(
      cancelledResult,
      renderOpts,
      theme,
      makeResultCtx(params, undefined),
    )
    const second = renderResult(
      cancelledResult,
      renderOpts,
      theme,
      makeResultCtx(params, first),
    )
    expect(second).toBe(first)
  })
})

describe('toToolResult text content', () => {
  const single = {
    question: 'Pick one',
    header: 'Tab',
    multiSelect: false,
    options: [
      { label: 'alpha', description: 'first option' },
      { label: 'beta', description: 'second option' },
    ],
  }
  const multi = {
    question: 'Pick many',
    header: 'Multi',
    multiSelect: true,
    options: [
      { label: 'one', description: 'first option' },
      { label: 'two', description: 'second option' },
    ],
  }
  const other = {
    question: 'Explain',
    header: 'Other',
    multiSelect: false,
    options: [
      { label: 'alpha', description: 'first option' },
      { label: 'beta', description: 'second option' },
    ],
  }

  it('renders plain label, other custom text, and joined selections', () => {
    const result = toToolResult([
      {
        question: single,
        answer: {
          otherContent: undefined,
          selected: [{ label: 'alpha', checked: true }],
        },
      },
      {
        question: single,
        answer: {
          otherContent: undefined,
          selected: [{ label: 'alpha', checked: true }],
        },
      },
      {
        question: other,
        answer: {
          otherContent: 'freeform',
          selected: [{ label: 'alpha', checked: false }],
        },
      },
      {
        question: multi,
        answer: {
          otherContent: undefined,
          selected: [
            { label: 'one', checked: true },
            { label: 'two', checked: true },
          ],
        },
      },
    ])
    const text =
      result.content[0]?.type === 'text' ? result.content[0].text : ''
    expect(text).toBe(
      [
        'Pick one: alpha',
        'Pick one: alpha',
        'Explain: Other: freeform',
        'Pick many: one, two',
      ].join('\n'),
    )
  })

  it('returns the cancelled result when results are null', () => {
    const result = toToolResult(null)
    expect(result.details.kind).toBe('cancelled')
    expect(result.content[0]?.type === 'text' && result.content[0].text).toBe(
      'User cancelled the questionnaire',
    )
  })
})
