import type { Theme } from '@earendil-works/pi-coding-agent'
import { Editor, type EditorTheme, type TUI } from '@earendil-works/pi-tui'

import type {
  Draft,
  QuestionParamsSchema,
  QuestionResult,
  QuestionSchema,
} from './schema.js'
import { buildAnswer } from './schema.js'

export type QuestionSlot = {
  question: QuestionSchema
  draft: {
    drafts: Draft[]
    otherCheck: boolean
    otherContent: string | undefined
  }
  editors: { other: Editor; notes: Editor[] }
  editingNoteIndex: number | null
  optionIndex: number
}

export interface QuestionnaireState {
  questionIndex: number
  questions: QuestionSlot[]
  get curQuestion(): QuestionSlot
  get focusedOptionIndex(): number
  get isFinished(): boolean
  get results(): QuestionResult[] | null
  get answeredIndices(): Set<number>
  toggleSelect(index: number): void
  enterOptionNote(index: number): void
  exitOptionNote(): void
  updateOptionNote(index: number, text: string): void
  commitOption(): void
  commitOtherContent(value: string): void
  moveOption(delta: 1 | -1): void
  advance(): void
  requestRender(): void
  getFocusedPreview(): { preview: string; label: string } | null
  switchTab(direction: 'next' | 'prev'): void
  cancel(): void
}

function createEditorTheme(theme: Theme): EditorTheme {
  return {
    borderColor: (s: string) => theme.fg('accent', s),
    selectList: {
      selectedPrefix: (t: string) => theme.fg('accent', t),
      selectedText: (t: string) => theme.fg('accent', t),
      description: (t: string) => theme.fg('muted', t),
      scrollInfo: (t: string) => theme.fg('dim', t),
      noMatch: (t: string) => theme.fg('warning', t),
    },
  }
}

function createDraft(options: QuestionSchema['options']): Draft[] {
  return options.map(() => ({
    checked: false,
  }))
}

function buildSlots(
  questions: QuestionParamsSchema['questions'],
  tui: TUI,
  editorTheme: EditorTheme,
  onSubmitOtherContent: (value: string) => void,
  onSubmitNote: (index: number, value: string) => void,
): QuestionSlot[] {
  return questions.map((question) => {
    const drafts = createDraft(question.options)
    const otherEditor = new Editor(tui, editorTheme)
    const noteEditors = drafts.map(() => new Editor(tui, editorTheme))
    otherEditor.onSubmit = onSubmitOtherContent
    noteEditors.forEach((editor, i) => {
      editor.onSubmit = (value) => {
        onSubmitNote(i, value)
      }
    })
    return {
      question,
      draft: {
        drafts,
        otherCheck: false,
        otherContent: undefined,
      },
      editors: { other: otherEditor, notes: noteEditors },
      editingNoteIndex: null,
      optionIndex: 0,
    }
  })
}

export function createQuestionnaireState(args: {
  params: QuestionParamsSchema
  theme: Theme
  tui: TUI
}): QuestionnaireState {
  const { params, theme, tui } = args

  let isFinished = false
  let results: QuestionResult[] | null = null
  const editorTheme = createEditorTheme(theme)

  const finish = (r: QuestionResult[] | null): void => {
    if (isFinished) return
    isFinished = true
    results = r
  }

  const state: QuestionnaireState = {
    questionIndex: 0,
    questions: [],
    get curQuestion() {
      const slot = this.questions[this.questionIndex]
      if (!slot) throw new Error('internal: question index out of range')
      return slot
    },
    get focusedOptionIndex() {
      return this.curQuestion.optionIndex
    },
    get isFinished() {
      return isFinished
    },
    get results() {
      if (!isFinished) throw new Error('internal: questionnaire not finished')
      return results
    },
    get answeredIndices() {
      const result = new Set<number>()
      this.questions.forEach((slot, i) => {
        if (
          slot.draft.drafts.some((d) => d.checked) ||
          slot.draft.otherCheck ||
          slot.draft.otherContent !== undefined
        ) {
          result.add(i)
        }
      })
      return result
    },
    toggleSelect(index: number) {
      const slot = this.curQuestion
      const draftItem = slot.draft.drafts[index]
      if (!draftItem) return
      if (slot.question.multiSelect) {
        draftItem.checked = !draftItem.checked
      } else {
        slot.draft.drafts.forEach((d, i) => {
          d.checked = i === index
        })
      }
      this.requestRender()
    },
    enterOptionNote(index: number) {
      const slot = this.curQuestion
      const draftItem = slot.draft.drafts[index]
      if (!draftItem) return
      if (!draftItem.checked) this.toggleSelect(index)
      slot.editingNoteIndex = index
      this.requestRender()
    },
    exitOptionNote() {
      const slot = this.curQuestion
      const index = slot.editingNoteIndex
      if (index !== null) {
        const editor = slot.editors.notes[index]
        if (editor) editor.onSubmit?.(editor.getText())
      }
      slot.editingNoteIndex = null
      this.requestRender()
    },
    updateOptionNote(index: number, text: string) {
      const slot = this.curQuestion
      const draftItem = slot.draft.drafts[index]
      if (!draftItem) return
      draftItem.note = text.trim() || undefined
    },
    commitOption() {
      const slot = this.curQuestion
      if (
        !slot.question.multiSelect &&
        slot.optionIndex < slot.draft.drafts.length
      ) {
        slot.draft.drafts.forEach((d, i) => {
          d.checked = i === slot.optionIndex
        })
      }
      slot.draft.otherCheck = false
      slot.draft.otherContent = undefined
      this.advance()
    },
    commitOtherContent(value: string) {
      const trimmed = value.trim()
      if (!trimmed) return
      const slot = this.curQuestion
      slot.draft.otherContent = trimmed
      slot.draft.otherCheck = true
      if (!slot.question.multiSelect) {
        slot.draft.drafts.forEach((d) => {
          d.checked = false
        })
      }
      this.advance()
    },
    moveOption(delta: 1 | -1) {
      const slot = this.curQuestion
      const count = slot.question.options.length + 1
      slot.optionIndex = (slot.optionIndex + delta + count) % count
    },
    advance() {
      const answered = this.answeredIndices
      const unansweredIndex = this.questions.findIndex(
        (_, i) => !answered.has(i),
      )
      if (unansweredIndex !== -1) {
        this.questionIndex = unansweredIndex
        this.requestRender()
        return
      }
      this.questionIndex += 1
      if (this.questionIndex >= this.questions.length) {
        finish(
          this.questions.map((s) => ({
            question: s.question,
            answer: buildAnswer({
              drafts: s.draft.drafts,
              options: s.question.options,
              otherContent: s.draft.otherContent,
            }),
          })),
        )
        return
      }
      this.requestRender()
    },
    requestRender() {
      if (isFinished) return
      tui.requestRender()
    },
    getFocusedPreview() {
      const slot = this.questions[this.questionIndex]
      if (!slot) return null
      const q = slot.question
      const opt = q.options[slot.optionIndex]
      if (!opt || typeof opt.preview !== 'string') return null
      return { preview: opt.preview, label: opt.label }
    },
    switchTab(direction: 'next' | 'prev') {
      const count = this.questions.length
      if (count <= 1) return
      this.questionIndex =
        direction === 'next'
          ? (this.questionIndex + 1) % count
          : (this.questionIndex - 1 + count) % count
      this.requestRender()
    },
    cancel() {
      finish(null)
    },
  }

  state.questions = buildSlots(
    params.questions,
    tui,
    editorTheme,
    (value) => {
      state.commitOtherContent(value)
    },
    (index, value) => {
      state.updateOptionNote(index, value)
    },
  )

  return state
}
