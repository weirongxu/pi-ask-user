import {
  CURSOR_MARKER,
  TuiMainScreen,
  type Terminal,
  visibleWidth,
} from '@earendil-works/pi-tui'
import {
  FAKE_CURSOR_END,
  FAKE_CURSOR_START,
} from '@earendil-works/pi-tui/dist/tui.js'
import { describe, expect, it } from 'vitest'

import type { QuestionParamsSchema } from '../schema.js'
import { type QuestionnaireState, createQuestionnaireState } from '../state.js'
import { QuestionPaneComponent } from './question-pane.js'
import { createStubTheme, stripAnsi } from './test-theme.js'

const stubTerminal = (): Terminal => ({
  start: () => {},
  stop: () => {},
  drainInput: async () => {},
  write: () => {},
  get columns() {
    return 80
  },
  get rows() {
    return 24
  },
  get kittyProtocolActive() {
    return false
  },
  moveBy: () => {},
  hideCursor: () => {},
  showCursor: () => {},
  clearLine: () => {},
  clearFromCursor: () => {},
  clearScreen: () => {},
  setTitle: () => {},
  setProgress: () => {},
  setProgramStatus: () => {},
})

// Two questions -> pinned title is the 2-line tab block + rule.
const makeParams = (): QuestionParamsSchema => ({
  questions: [
    {
      question: 'Pick one',
      header: 'Tab A',
      multiSelect: false,
      options: Array.from({ length: 5 }, (_, i) => ({
        label: `Option ${i + 1}`,
        description: `Description ${i + 1}`,
      })),
    },
    {
      question: 'Pick another',
      header: 'Tab B',
      multiSelect: false,
      options: [
        {
          label: 'A',
          description: 'first option',
          preview: 'A preview text',
        },
        {
          label: 'B',
          description: 'second option',
          preview: 'B preview text',
        },
      ],
    },
  ],
})

const makePane = (
  subagent = false,
): {
  pane: QuestionPaneComponent
  state: QuestionnaireState
} => {
  const params = makeParams()
  const theme = createStubTheme()
  const state = createQuestionnaireState({
    params,
    theme,
    tui: new TuiMainScreen(stubTerminal()),
  })
  return {
    pane: new QuestionPaneComponent({ state, params, theme, subagent }),
    state,
  }
}

// render(120, 12): title is 1 tab line + 1 Pane-drawn rule, footer 3 -> scroll
// viewport = 12 - 1 - 1 - 3 = 7 while the body has 9 lines, so the body
// scrolls (maxOffset = 2).
const TITLE_LINES = 1
const RULE_LINES = 1
const FOOTER_LINES = 3
const PINNED_LINES = TITLE_LINES + RULE_LINES

const assertNoCursorArtifacts = (rendered: string[]): void => {
  for (const line of rendered) {
    expect(line.includes('\x1b[7m')).toBe(false)
    expect(line.includes(CURSOR_MARKER)).toBe(false)
    expect(line.includes(FAKE_CURSOR_START)).toBe(false)
    expect(line.includes(FAKE_CURSOR_END)).toBe(false)
  }
}

describe('QuestionPaneComponent', () => {
  it('shows the plain scroll hint in the footer when no preview is focused', () => {
    const { pane } = makePane()
    const rendered = pane.render(120, 12)

    const footer = rendered.slice(-FOOTER_LINES).join('\n')
    expect(stripAnsi(footer)).toContain('d/u scroll')
    expect(stripAnsi(footer)).toContain('↑↓ navigate')
  })
  it('shows the preview-aware hint in the footer when a preview is focused', () => {
    const { pane, state } = makePane()
    state.questionIndex = 1
    const rendered = pane.render(120, 12)

    const footer = rendered.slice(-FOOTER_LINES).join('\n')
    expect(stripAnsi(footer)).toContain('d/u list scroll')
    expect(stripAnsi(footer)).toContain('f/b preview scroll')
    expect(stripAnsi(footer)).not.toContain('d/u scroll')
  })

  it('wraps footer hint units onto multiple lines at narrow width', () => {
    const { pane } = makePane()
    const rendered = pane.render(34, 20)

    const footer = rendered.slice(-FOOTER_LINES).join('\n')
    const hintLines = footer
      .split('\n')
      .filter((line) => stripAnsi(line).trim() !== '')
    expect(hintLines.length).toBeGreaterThan(1)
    expect(hintLines[0]).not.toBe(hintLines[1])
  })

  it('pins the tabs and rule while the body scrolls to the focused option', () => {
    const { pane, state } = makePane()
    const first = pane.render(120, 12)

    state.curQuestion.optionIndex = 4
    const scrolled = pane.render(120, 12)
    expect(scrolled).toHaveLength(first.length)
    expect(scrolled.slice(0, PINNED_LINES)).toEqual(
      first.slice(0, PINNED_LINES),
    )
    expect(scrolled.slice(PINNED_LINES)).not.toEqual(first.slice(PINNED_LINES))
    const focused = scrolled.findIndex(
      (line) => stripAnsi(line).includes('❯') && line.includes('Option 5'),
    )
    expect(focused).toBeGreaterThanOrEqual(PINNED_LINES)
  })

  it('prefixes every option row with the fixed 4-column pointer/glyph prefix', () => {
    const { pane } = makePane()
    const rendered = pane.render(120, 12)

    const optionRows = rendered.filter((line) =>
      /Option [12]/.test(stripAnsi(line)),
    )
    expect(optionRows.length).toBeGreaterThan(0)
    for (const line of optionRows) {
      // pointer (2 cols: "❯ " focused, "  " otherwise) + glyph (1 col) + space
      expect(stripAnsi(line)).toMatch(/^(?:❯ | {2})[■□●○] /)
    }
    // Exactly one focused row carries the pointer.
    expect(
      optionRows.filter((line) => stripAnsi(line).startsWith('❯')),
    ).toHaveLength(1)
  })

  it('renders the scrolled body within the pane width with a bar column', () => {
    const { pane, state } = makePane()
    pane.render(120, 12)

    state.curQuestion.optionIndex = 4
    const scrolled = pane.render(120, 12)
    const body = scrolled.slice(PINNED_LINES, -FOOTER_LINES)
    // Scrollable body: height is constant (= viewport budget) and every
    // visible line is padded to full width with the bar at the last column.
    expect(body).toHaveLength(12 - PINNED_LINES - FOOTER_LINES)
    for (const line of body) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(120)
      const plain = stripAnsi(line)
      expect(plain.endsWith('▐') || plain.endsWith('░')).toBe(true)
    }
    // The focused option is inside the visible window.
    expect(
      body.some(
        (line) => stripAnsi(line).includes('❯') && line.includes('Option 5'),
      ),
    ).toBe(true)
  })

  it('strips the reverse-video cursor of an unfocused Other editor', () => {
    const { pane, state } = makePane()
    const other = state.curQuestion.question.options.length
    state.curQuestion.optionIndex = other
    state.curQuestion.editors.other.setText('hi')

    state.curQuestion.optionIndex = 0
    const rendered = pane.render(120, 24)

    assertNoCursorArtifacts(rendered)
    // The blank cursor degrades to a plain space right after the text.
    const editorLine = rendered.find((line) => stripAnsi(line).includes('hi'))
    expect(stripAnsi(editorLine ?? '')).toMatch(/hi /)
  })

  it('keeps the character under an unfocused Other editor cursor', () => {
    const { pane, state } = makePane()
    const other = state.curQuestion.question.options.length
    state.curQuestion.optionIndex = other
    state.curQuestion.editors.other.setText('hi')
    state.curQuestion.editors.other.handleInput('\x1b[D')

    state.curQuestion.optionIndex = 0
    const rendered = pane.render(120, 12)

    assertNoCursorArtifacts(rendered)
    expect(rendered.some((line) => stripAnsi(line).includes('hi'))).toBe(true)
  })

  it('hides the empty unfocused Other editor even when the editor holds focus', () => {
    const { pane, state } = makePane()
    const other = state.curQuestion.question.options.length
    state.curQuestion.optionIndex = other
    state.curQuestion.editors.other.focused = true
    state.curQuestion.optionIndex = 0

    const rendered = pane.render(120, 24)

    assertNoCursorArtifacts(rendered)
    const otherRows = rendered.filter((line) =>
      stripAnsi(line).includes('Other:'),
    )
    expect(otherRows).toHaveLength(1)
    const plain = stripAnsi(otherRows[0] ?? '')
    expect(plain.replace(/[░▐]$/, '').trimEnd()).toBe('  ○ Other:')
  })

  it('pins the subagent badge between rule and body, outside scroll', () => {
    const { pane } = makePane(true)
    const rendered = pane.render(120, 12)

    const ruleIndex = rendered.findIndex((line) =>
      stripAnsi(line).includes('─'),
    )
    // Title block: 1 tab line + Pane-drawn rule, no badge among them.
    const titleLines = rendered.slice(0, ruleIndex + 1).map(stripAnsi)
    expect(titleLines).toHaveLength(2)
    expect(stripAnsi(rendered[ruleIndex + 1] ?? '').trim()).toBe('subagent')
    const questionIndex = rendered.findIndex((line) =>
      stripAnsi(line).includes('Pick one'),
    )
    expect(questionIndex).toBeGreaterThan(ruleIndex + 1)
    expect(stripAnsi(rendered[questionIndex] ?? '')).not.toContain('subagent')
  })

  it('omits the subagent badge when subagent is false', () => {
    const { pane } = makePane(false)
    const rendered = pane.render(120, 12)

    expect(
      rendered
        .slice(0, PINNED_LINES)
        .some((line) => stripAnsi(line).includes('subagent')),
    ).toBe(false)
  })

  it('keeps the cursor marker while editing the Other editor', () => {
    const { pane, state } = makePane()
    const other = state.curQuestion.question.options.length
    state.curQuestion.optionIndex = other
    state.curQuestion.editors.other.focused = true

    const rendered = pane.render(120, 12)

    expect(rendered.some((line) => line.includes(CURSOR_MARKER))).toBe(true)
    expect(rendered.some((line) => line.includes(FAKE_CURSOR_START))).toBe(true)
  })
})
