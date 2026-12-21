import type { Theme } from '@earendil-works/pi-coding-agent'
import { type Editor, visibleWidth } from '@earendil-works/pi-tui'

import { wrapPrefixed, wrapUnits } from '../../utils/tui.js'
import { NOTE_PREFIX, QuestionRender } from '../render-utils.js'
import type { QuestionParamsSchema } from '../schema.js'
import type { QuestionnaireState } from '../state.js'
import { Pane } from './pane.js'
import { type FocusRange, ScrollView } from './scroll.js'
import { Tabs } from './tabs.js'

// Unfocused editors still render a reverse-video cursor and must contribute
// zero host signaling (pi-tui APC markers).
// oxlint-disable-next-line no-control-regex
const EDITOR_CURSOR = /\x1b\[7m([\s\S]*?)\x1b\[[\d;]*m/g

// oxlint-disable-next-line no-control-regex
const HOST_SIGNALING = /\x1b_pi:[^\x07]*\x07/g

const stripEditorCursor = (line: string): string =>
  line.replaceAll(EDITOR_CURSOR, '$1').replaceAll(HOST_SIGNALING, '')

export class QuestionPaneComponent {
  private readonly state: QuestionnaireState
  private readonly params: QuestionParamsSchema
  private readonly theme: Theme
  private readonly pane: Pane
  private readonly scrollView: ScrollView

  private readonly subagent: boolean

  constructor({
    state,
    params,
    theme,
    subagent,
  }: {
    state: QuestionnaireState
    params: QuestionParamsSchema
    theme: Theme
    subagent: boolean
  }) {
    this.state = state
    this.params = params
    this.theme = theme
    this.subagent = subagent
    this.scrollView = new ScrollView({ theme })
    this.pane = new Pane({
      theme,
      title: (width) => [...this.renderTabs(width)],
      aboveBody: () => this.renderSubagentBadge(),
      footer: (width) => this.renderFooter(width),
      body: (width, usedHeight) => this.renderBody(width, usedHeight),
    })
  }

  render = (width: number, height: number): string[] => {
    this.scrollView.setFocusIndex(this.state.focusedOptionIndex)
    return this.pane.render(width, height)
  }

  invalidate = (): void => {}

  pageDown = (): void => {
    this.scrollView.pageDown()
  }

  pageUp = (): void => {
    this.scrollView.pageUp()
  }

  resetScroll = (): void => {
    this.scrollView.reset()
  }

  private renderTabs(width: number): string[] {
    const { state, params, theme } = this
    return new Tabs({
      items: params.questions.map((q, i) => ({
        name: q.header,
        answered: state.answeredIndices.has(i),
        multiSelect: q.multiSelect,
      })),
      currentIndex: state.questionIndex,
      width,
      theme,
    }).render()
  }

  private renderSubagentBadge(): string[] {
    if (!this.subagent) return []
    return [this.theme.fg('warning', ' subagent')]
  }

  private renderFooter(width: number): string[] {
    const { state, params, theme } = this
    const units: [string, string][] = [
      ['↑↓', 'navigate'],
      ['Space', 'toggle'],
      ['n', 'add note'],
      ['Enter', 'next'],
      ['Esc', 'cancel'],
    ]
    if (params.questions.length > 1) units.push(['Tab/Shift+Tab', 'jump'])
    if (state.getFocusedPreview() !== null) {
      units.push(['d/u', 'list scroll'], ['f/b', 'preview scroll'])
    } else {
      units.push(['d/u', 'scroll'])
    }
    return [
      '',
      ...wrapUnits(
        theme,
        width,
        units.map(([key, desc]) => theme.fg('dim', `${key} ${desc}`)),
      ).map((line) => ` ${line}`),
    ]
  }

  private renderBody = (width: number, usedHeight: number): string[] =>
    this.scrollView.render(width, usedHeight, (cw) => {
      const qr = new QuestionRender(this.theme, this.state.curQuestion.question)
      const question = wrapPrefixed(' ', qr.questionTitle(), cw)
      const { lines: optionLines, focusRanges } = this.renderOptions(cw, qr)
      const offset = question.length
      return {
        lines: [...question, ...optionLines],
        focusRanges: focusRanges.map(({ start, end }) => ({
          start: start + offset,
          end: end + offset,
        })),
      }
    })

  private renderEditorLines({
    width,
    prefix,
    editor,
    isFocused,
  }: {
    width: number
    prefix: string
    editor: Editor
    isFocused: boolean
  }): string[] {
    const editorWidth = Math.max(1, width - visibleWidth(prefix))
    const rawLines = editor.render(editorWidth).slice(1, -1)
    const contentLines = isFocused ? rawLines : rawLines.map(stripEditorCursor)
    const cont = ' '.repeat(visibleWidth(prefix))
    return [
      `${prefix}${contentLines[0] ?? ''}`,
      ...contentLines.slice(1).map((line) => `${cont}${line}`),
    ]
  }

  private renderOption(width: number, qr: QuestionRender, i: number): string[] {
    const { state } = this
    const slot = state.curQuestion
    const draftItem = slot.draft.drafts[i]
    if (!draftItem) return []

    const isFocused = i === state.focusedOptionIndex
    const lines: string[] = []
    lines.push(
      ...wrapPrefixed(
        qr.optionPrefix(isFocused, draftItem.checked),
        qr.optionLabel(i, isFocused),
        width,
      ),
    )
    const isEditingNote = slot.editingNoteIndex === i
    if (isEditingNote) {
      lines.push(...qr.optionDescription(i, width))
      const editor = slot.editors.notes[i]
      if (!editor) return lines
      return [
        ...lines,
        ...this.renderEditorLines({
          width,
          prefix: NOTE_PREFIX,
          editor,
          isFocused: true,
        }),
      ]
    }
    lines.push(...qr.optionDescription(i, width))
    lines.push(...qr.optionNote(draftItem.note, width))
    return lines
  }

  private renderOtherOption(width: number, qr: QuestionRender): string[] {
    const { state } = this
    const slot = state.curQuestion
    const isFocused = state.focusedOptionIndex === slot.question.options.length
    const optionPrefix = qr.optionPrefix(isFocused, slot.draft.otherCheck)
    const label = qr.otherLabel(isFocused)
    if (!isFocused && slot.editors.other.getText().trim() === '') {
      return wrapPrefixed(optionPrefix, label, width)
    }
    return this.renderEditorLines({
      width,
      prefix: `${optionPrefix}${label} `,
      editor: slot.editors.other,
      isFocused,
    })
  }

  private renderOptions(
    width: number,
    qr: QuestionRender,
  ): {
    lines: string[]
    focusRanges: FocusRange[]
  } {
    const lines: string[] = []
    const focusRanges: FocusRange[] = []
    for (const [i] of this.state.curQuestion.question.options.entries()) {
      const start = lines.length
      lines.push(...this.renderOption(width, qr, i))
      focusRanges.push({ start, end: lines.length })
    }
    const start = lines.length
    lines.push(...this.renderOtherOption(width, qr))
    focusRanges.push({ start, end: lines.length })
    lines.push('')
    return { lines, focusRanges }
  }
}
