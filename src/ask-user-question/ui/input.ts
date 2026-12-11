import { type Editor, Key, matchesKey } from '@earendil-works/pi-tui'

import type { QuestionParamsSchema, Result } from '../schema.js'
import type { QuestionnaireState } from '../state.js'
import type { QuestionnairePreviewPane } from './preview-pane.js'
import type { QuestionPaneComponent } from './question-pane.js'

const KEYMAP = {
  'option.prev': [Key.up, Key.ctrl('p'), 'k'],
  'option.next': [Key.down, Key.ctrl('n'), 'j'],
  'tab.next': [Key.tab, Key.right, 'l'],
  'tab.prev': ['shift+tab', Key.left, 'h'],
  'list.scrollDown': ['d'],
  'list.scrollUp': ['u'],
  'preview.scrollDown': ['f'],
  'preview.scrollUp': ['b'],
} as const

type Action = keyof typeof KEYMAP

export class QuestionnaireInputHandler {
  private readonly state: QuestionnaireState
  private readonly params: QuestionParamsSchema
  private readonly questionPane: QuestionPaneComponent
  private readonly previewPane: QuestionnairePreviewPane
  private readonly onFinish: (r: Result | null) => void
  private finishedNotified = false

  constructor({
    state,
    params,
    questionPane,
    previewPane,
    onFinish,
  }: {
    state: QuestionnaireState
    params: QuestionParamsSchema
    questionPane: QuestionPaneComponent
    previewPane: QuestionnairePreviewPane
    onFinish: (r: Result | null) => void
  }) {
    this.state = state
    this.params = params
    this.questionPane = questionPane
    this.previewPane = previewPane
    this.onFinish = onFinish
  }

  handleInput = (data: string): void => {
    if (this.state.isFinished) return
    this.dispatchInput(data)
    this.notifyFinished()
  }

  private notifyFinished(): void {
    if (this.finishedNotified || !this.state.isFinished) return
    this.finishedNotified = true
    this.onFinish(this.state.result)
  }

  private dispatchInput = (data: string): void => {
    const { state } = this
    const q = state.curQuestion.question
    const option = q.options[state.cursor.optionIndex]
    const isOtherOption = option?.isOther === true
    const isEditingNote = state.curQuestion.editingNoteIndex !== null

    if (isEditingNote) {
      this.handleNoteInput(data)
      return
    }

    if (isOtherOption) {
      this.handleOtherOptionInput(data)
      return
    }

    if (this.handleScrollInput(data)) return

    if (this.handleNormalOptionInput(data)) {
      return
    }

    this.handleTabNavigation(data, this.params.questions.length)
  }

  private matches(data: string, action: Action): boolean {
    return KEYMAP[action].some((key) => matchesKey(data, key))
  }

  private handleScrollInput(data: string): boolean {
    if (this.matches(data, 'list.scrollDown')) {
      this.questionPane.pageDown()
      return true
    }
    if (this.matches(data, 'list.scrollUp')) {
      this.questionPane.pageUp()
      return true
    }
    if (this.state.getFocusedPreview() === null) return false
    if (this.matches(data, 'preview.scrollDown')) {
      this.previewPane.pageDown()
      return true
    }
    if (this.matches(data, 'preview.scrollUp')) {
      this.previewPane.pageUp()
      return true
    }
    return false
  }

  // Branch order: cancel/clear -> newline -> submit (exit edit) -> fall through to editor
  private handleNoteInput(data: string): boolean {
    const { state } = this
    const slot = state.curQuestion
    const noteIndex = slot.editingNoteIndex
    if (noteIndex === null) return false

    const editor = slot.noteEditors[noteIndex]
    if (!editor) return false

    if (matchesKey(data, Key.escape)) {
      if (editor.getText().length > 0) {
        editor.setText('')
        state.requestRender()
      } else {
        state.exitOptionNote()
      }
      return true
    }

    if (this.handleEditorNewLine(editor, data)) return true

    if (matchesKey(data, Key.enter)) {
      state.exitOptionNote()
      return true
    }

    editor.handleInput(data)
    state.requestRender()
    return true
  }

  // Branch order: cursor move -> tab switch -> cancel/clear -> newline -> submit -> editor
  private handleOtherOptionInput(data: string): boolean {
    const { state, params } = this
    const q = state.curQuestion.question
    const editor = state.curQuestion.customEditor
    const isOtherNextTab = matchesKey(data, Key.tab)
    const isOtherPrevTab = matchesKey(data, 'shift+tab')

    // Editor consumes Up/Down internally unless the cursor is at the outermost
    // line, in which case move focus to the adjacent option.
    if (
      matchesKey(data, Key.up) &&
      q.options.length > 1 &&
      editor.getCursor().line === 0
    ) {
      this.moveOption(-1)
      return true
    }

    if (
      matchesKey(data, Key.down) &&
      q.options.length > 1 &&
      editor.getCursor().line === editor.getLines().length - 1
    ) {
      this.moveOption(1)
      return true
    }

    if (params.questions.length > 1) {
      if (isOtherNextTab) {
        this.resetScrolls()
        state.switchTab('next')
        return true
      }
      if (isOtherPrevTab) {
        this.resetScrolls()
        state.switchTab('prev')
        return true
      }
    }

    if (matchesKey(data, Key.escape)) {
      if (editor.getText().length > 0) {
        editor.setText('')
        state.requestRender()
      } else {
        state.cancel()
      }
      return true
    }

    if (this.handleEditorNewLine(editor, data)) return true

    if (matchesKey(data, Key.enter)) {
      const text = editor.getText()
      if (text.trim().length > 0) {
        state.commitOtherCustom(text)
      } else if (q.multiSelect === true) {
        state.commitOption()
      }
      return true
    }

    editor.handleInput(data)
    state.requestRender()
    return true
  }

  // Branch order: cursor move -> cancel -> select -> note -> submit
  private handleNormalOptionInput(data: string): boolean {
    const { state } = this
    const slot = state.curQuestion
    const q = slot.question
    const optionCount = q.options.length

    if (this.matches(data, 'option.prev') && optionCount > 1) {
      this.moveOption(-1)
      return true
    }

    if (this.matches(data, 'option.next') && optionCount > 1) {
      this.moveOption(1)
      return true
    }

    if (matchesKey(data, Key.escape)) {
      state.cancel()
      return true
    }

    if (matchesKey(data, Key.space)) {
      state.toggleSelect(state.cursor.optionIndex)
      return true
    }

    if (matchesKey(data, 'n')) {
      state.enterOptionNote(state.cursor.optionIndex)
      return true
    }

    if (matchesKey(data, Key.enter)) {
      this.resetScrolls()
      state.commitOption()
      return true
    }

    return false
  }

  // Branch order: tab switch (next -> prev)
  private handleTabNavigation(data: string, questionCount: number): boolean {
    const { state } = this
    if (questionCount <= 1) {
      return false
    }

    if (this.matches(data, 'tab.next')) {
      this.resetScrolls()
      state.switchTab('next')
      return true
    }

    if (this.matches(data, 'tab.prev')) {
      this.resetScrolls()
      state.switchTab('prev')
      return true
    }

    return false
  }

  // NOTE: matchesKey treats a lone "\n" as plain enter when the kitty protocol is off, but the editor inserts a newline for it (legacy terminals send "\n" for shift+enter).
  private handleEditorNewLine(editor: Editor, data: string): boolean {
    if (matchesKey(data, 'shift+enter') || data === '\n') {
      editor.handleInput(data)
      this.state.requestRender()
      return true
    }
    return false
  }

  // Manual scroll offsets are transient; clear both panes on any navigation.
  private resetScrolls(): void {
    this.questionPane.resetScroll()
    this.previewPane.resetScroll()
  }

  // Move option focus by -1/+1 with wrap-around, then refresh UI.
  private moveOption(delta: 1 | -1): void {
    const { state } = this
    const count = state.curQuestion.question.options.length
    state.cursor.optionIndex =
      (state.cursor.optionIndex + delta + count) % count
    this.resetScrolls()
    state.requestRender()
  }
}
