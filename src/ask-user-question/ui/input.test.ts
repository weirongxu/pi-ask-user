import { type Terminal, TuiMainScreen } from '@earendil-works/pi-tui'
import { describe, expect, it } from 'vitest'

import type { QuestionParamsSchema } from '../schema.js'
import { type QuestionnaireState, createQuestionnaireState } from '../state.js'
import { QuestionnaireInputHandler } from './input.js'
import { QuestionnairePreviewPane } from './preview-pane.js'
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

// The Other free-text row lives one slot past the last model option.
const makeHandler = (): {
  handler: QuestionnaireInputHandler
  state: QuestionnaireState
  questionPane: QuestionPaneComponent
  previewPane: QuestionnairePreviewPane
} => {
  const params: QuestionParamsSchema = {
    questions: [
      {
        question: 'Pick one',
        header: 'Tab A',
        multiSelect: false,
        options: [
          { label: 'A', description: 'first option' },
          {
            label: 'B',
            description: 'second option',
            preview: 'B preview',
          },
        ],
      },
    ],
  }
  const themeStub = createStubTheme()
  const state = createQuestionnaireState({
    params,
    theme: themeStub,
    tui: new TuiMainScreen(stubTerminal()),
  })
  const questionPane = new QuestionPaneComponent({
    state,
    params,
    theme: themeStub,
    subagent: false,
  })
  const previewPane = new QuestionnairePreviewPane(themeStub)
  previewPane.setPreview(
    Array.from({ length: 40 }, (_, i) => `preview line ${i}`).join('\n'),
    'B',
  )
  return {
    handler: new QuestionnaireInputHandler({
      state,
      params,
      questionPane,
      previewPane,
      onFinish: () => {},
    }),
    state,
    questionPane,
    previewPane,
  }
}

const focusOther = (state: QuestionnaireState): void => {
  state.curQuestion.optionIndex = state.curQuestion.question.options.length
}

describe('QuestionnaireInputHandler', () => {
  it('inserts a newline in the Other editor for a legacy \\n instead of submitting', () => {
    const { handler, state } = makeHandler()
    focusOther(state)

    handler.handleInput('a')
    handler.handleInput('\n')
    handler.handleInput('b')

    expect(state.curQuestion.editors.other.getText()).toBe('a\nb')
    expect(state.curQuestion.draft.otherContent).toBeUndefined()
  })

  it('inserts a newline in the Other editor for a kitty shift+enter', () => {
    const { handler, state } = makeHandler()
    focusOther(state)

    handler.handleInput('a')
    handler.handleInput('\x1b[13;2u')
    handler.handleInput('b')

    expect(state.curQuestion.editors.other.getText()).toBe('a\nb')
    expect(state.curQuestion.draft.otherContent).toBeUndefined()
  })

  it('still commits the Other editor on plain enter', () => {
    const { handler, state } = makeHandler()
    focusOther(state)

    handler.handleInput('a')
    handler.handleInput('\n')
    handler.handleInput('b')
    const slot = state.curQuestion
    handler.handleInput('\r')

    expect(slot.draft.otherContent).toBe('a\nb')
  })

  it('moves to the next option on Down at the last line of the Other editor', () => {
    const { handler, state } = makeHandler()
    focusOther(state)
    const editor = state.curQuestion.editors.other

    editor.setText('a\nb')
    // Move the editor cursor down to the last logical line before dispatching.
    editor.handleInput('\x1b[B')
    handler.handleInput('\x1b[B')

    // Other is the last row, so focus wraps to the first option.
    expect(state.focusedOptionIndex).toBe(0)
  })

  it('keeps the editor cursor on Down when not at the last line of the Other editor', () => {
    const { handler, state } = makeHandler()
    focusOther(state)
    const editor = state.curQuestion.editors.other

    editor.setText('a\nb')
    // setText parks the cursor at the end; bring it back to the first line.
    editor.handleInput('\x1b[A')
    // Cursor is still on the first line; Down must stay inside the editor.
    handler.handleInput('\x1b[B')

    expect(state.focusedOptionIndex).toBe(
      state.curQuestion.question.options.length,
    )
    expect(editor.getCursor().line).toBe(1)
  })

  it('moves to the previous option on Up at the first line of the Other editor', () => {
    const { handler, state } = makeHandler()
    focusOther(state)

    handler.handleInput('\x1b[A')

    expect(state.focusedOptionIndex).toBe(
      state.curQuestion.question.options.length - 1,
    )
  })

  it('moves to the next option on Down in a single-line Other editor', () => {
    const { handler, state } = makeHandler()
    focusOther(state)

    handler.handleInput('\x1b[B')

    // Other is the last option, so focus wraps to the first option.
    expect(state.focusedOptionIndex).toBe(0)
  })

  it('moves to the previous option on Up in an empty Other editor', () => {
    const { handler, state } = makeHandler()
    focusOther(state)

    handler.handleInput('\x1b[A')

    expect(state.focusedOptionIndex).toBe(
      state.curQuestion.question.options.length - 1,
    )
  })

  it('keeps the editor cursor on Up when not at the first line of the Other editor', () => {
    const { handler, state } = makeHandler()
    focusOther(state)
    const editor = state.curQuestion.editors.other

    editor.setText('a\nb')
    editor.handleInput('\x1b[B')
    handler.handleInput('\x1b[A')

    expect(state.focusedOptionIndex).toBe(
      state.curQuestion.question.options.length,
    )
    expect(editor.getCursor().line).toBe(0)
  })

  it('inserts a newline in the note editor and keeps editing', () => {
    const { handler, state } = makeHandler()
    state.enterOptionNote(0)

    handler.handleInput('a')
    handler.handleInput('\n')
    handler.handleInput('b')

    const noteEditor = state.curQuestion.editors.notes[0]
    expect(noteEditor?.getText()).toBe('a\nb')
    expect(state.curQuestion.editingNoteIndex).toBe(0)
  })

  it('exits note editing on plain enter and saves the multi-line note', () => {
    const { handler, state } = makeHandler()
    state.enterOptionNote(0)

    handler.handleInput('a')
    handler.handleInput('\n')
    handler.handleInput('b')
    handler.handleInput('\r')

    expect(state.curQuestion.editingNoteIndex).toBeNull()
    expect(state.curQuestion.draft.drafts[0]?.note).toBe('a\nb')
  })

  it('pages the question list with d/u and the preview with f/b', () => {
    const { handler, state, questionPane } = makeHandler()
    // Several notes overflow the viewport so manual scrolling has an effect.
    for (const i of [0, 1, 2, 3]) {
      state.enterOptionNote(0)
      handler.handleInput(`note ${i}`)
      handler.handleInput('\r')
    }

    questionPane.render(40, 8)
    const beforeDown = questionPane.render(40, 8).join('\n')

    handler.handleInput('d')
    const afterDown = questionPane.render(40, 8).join('\n')
    expect(afterDown).not.toBe(beforeDown)

    handler.handleInput('u')
    questionPane.render(40, 8)
    expect(questionPane.render(40, 8).join('\n')).toBe(beforeDown)
  })

  it('always shows the plain preview title', () => {
    const { previewPane } = makeHandler()
    const fresh = previewPane.render(40, 8).join('\n')
    expect(stripAnsi(fresh)).toContain('Preview: B')
    expect(stripAnsi(fresh)).not.toContain('/40')
  })

  it('keeps the plain preview title after paging', () => {
    const { handler, state, previewPane } = makeHandler()
    state.curQuestion.optionIndex = 1
    state.requestRender()
    previewPane.render(40, 8)
    handler.handleInput('f')

    const paged = previewPane.render(40, 8).join('\n')
    expect(stripAnsi(paged)).toContain('Preview: B')
  })

  it('pages the preview with f/b when a preview is focused', () => {
    const { handler, state, previewPane } = makeHandler()
    state.curQuestion.optionIndex = 1
    state.requestRender()

    previewPane.render(40, 8)
    const before = previewPane.render(40, 8).join('\n')
    handler.handleInput('f')
    const afterDown = previewPane.render(40, 8).join('\n')
    expect(afterDown).not.toBe(before)

    handler.handleInput('b')
    previewPane.render(40, 8)
    expect(previewPane.render(40, 8).join('\n')).toBe(before)
  })

  it('types d/u into the note editor instead of scrolling the list', () => {
    const { handler, state } = makeHandler()
    state.enterOptionNote(0)

    handler.handleInput('d')
    handler.handleInput('u')

    expect(state.curQuestion.editors.notes[0]?.getText()).toBe('du')
  })
})
