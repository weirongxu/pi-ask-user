import type { AgentToolResult } from '@earendil-works/pi-coding-agent'
import type { Theme } from '@earendil-works/pi-coding-agent'
import { Text, type Component } from '@earendil-works/pi-tui'

import { flattenToSingleLine, truncateText } from '../utils/text.js'
import { wrapPrefixed } from '../utils/tui.js'
import { QuestionRender } from './render-utils.js'
import type {
  Answer,
  QuestionParamsSchema,
  QuestionResult,
  QuestionSchema,
} from './schema.js'
import type { AskDetails } from './tool.js'

export function answerInline({ answer, withNotes }: { answer: Answer; withNotes: boolean }): string {
  const parts: string[] = []
  for (const sel of answer.selected) {
    if (!sel.checked) continue
    if (withNotes && sel.note) {
      parts.push(`${sel.label} (Note: ${sel.note})`)
    } else {
      parts.push(sel.label)
    }
  }
  if (answer.otherContent !== undefined) {
    parts.push(`Other: ${answer.otherContent}`)
  }
  return flattenToSingleLine(parts.join(', '))
}

function renderContent({
  content,
  theme,
}: {
  content: AgentToolResult<AskDetails>['content']
  theme: Theme
}): string[] {
  const lines: string[] = []
  for (const item of content) {
    if (item.type === 'text') lines.push(flattenToSingleLine(item.text))
  }
  if (lines.length === 0) lines.push('(no content)')
  return lines.map((line) => theme.fg('warning', line))
}

function buildPendingResults({
  questions,
}: {
  questions: QuestionSchema[]
}): QuestionResult[] {
  const results: QuestionResult[] = []
  for (const question of questions) {
    const selected = question.options.map((option) => ({
      label: option.label,
      checked: false,
    }))
    results.push({ question, answer: { otherContent: undefined, selected } })
  }
  return results
}

function renderAsk({
  results,
  expanded,
  theme,
  width,
}: {
  results: QuestionResult[]
  expanded: boolean
  theme: Theme
  width: number
}): string[] {
  if (!expanded) {
    const lines: string[] = []
    for (const { question, answer } of results) {
      const qr = new QuestionRender(theme, question)
      lines.push(
        `${qr.glyph(true)} ${qr.questionHeader()}${theme.fg('muted', ': ')}${answerInline({ answer, withNotes: false })}`,
      )
    }
    return lines
  }
  const lines: string[] = []
  for (const { question, answer } of results) {
    const qr = new QuestionRender(theme, question)
    lines.push(
      qr.questionHeader(),
      ...wrapPrefixed('', qr.questionTitle(), width),
    )
    for (const [j, sel] of answer.selected.entries()) {
      lines.push(
        ...wrapPrefixed(
          `  ${qr.glyph(sel.checked)} `,
          qr.optionLabel(j, false),
          width,
        ),
        ...qr.optionDescription(j, width),
        ...qr.optionNote(sel.note, width),
      )
    }
    if (answer.otherContent !== undefined) {
      lines.push(...qr.optionOther(answer.otherContent, width))
    }
  }
  return lines
}

abstract class AskComponent implements Component {
  protected theme: Theme
  #width = 0
  #text: Text

  constructor(theme: Theme) {
    this.theme = theme
    this.#text = new Text('', 0, 0)
  }

  render(width: number): string[] {
    if (width !== this.#width) {
      this.#width = width
      this.rebuild()
    }
    return this.#text.render(width)
  }

  invalidate(): void {
    this.#width = 0
  }

  rebuild(): void {
    const raw = this.lines(this.#width)
    // Width 0 means "not rendered yet"; skip truncation.
    const lines =
      this.#width > 0 ? raw.map((line) => truncateText(line, this.#width)) : raw
    this.#text.setText(lines.join('\n'))
  }

  protected abstract lines(width: number): string[]
}

export class AskCallComponent extends AskComponent {
  #params: QuestionParamsSchema

  constructor(theme: Theme, params: QuestionParamsSchema) {
    super(theme)
    this.#params = params
  }

  reuse(params: QuestionParamsSchema): void {
    this.#params = params
    this.rebuild()
  }

  protected lines(_width: number): string[] {
    return [
      `${this.theme.fg('toolTitle', this.theme.bold('ASK USER QUESTION'))} ${this.theme.fg('muted', `(${this.#params.questions.length}) · call`)}`,
    ]
  }
}

export interface AskResultParams {
  params?: QuestionParamsSchema
  result: AgentToolResult<AskDetails>
  expanded: boolean
}

export class AskResultComponent extends AskComponent {
  #params: AskResultParams

  constructor(theme: Theme, askParams: AskResultParams) {
    super(theme)
    this.#params = askParams
  }

  reuse(params: AskResultParams): void {
    this.#params = params
    this.rebuild()
  }

  protected lines(width: number): string[] {
    const { result, expanded, params } = this.#params
    const details = result.details
    if (details.kind === 'cancelled' && !expanded) {
      return [this.theme.fg('warning', 'Cancelled')]
    }

    const normalizeResults = (): QuestionResult[] | undefined => {
      switch (details.kind) {
        case 'ok':
          return details.results
        case 'cancelled':
          return params
            ? buildPendingResults({ questions: params.questions })
            : undefined
        default:
          return undefined
      }
    }
    const results = normalizeResults()
    if (!results) {
      if (details.kind === 'error')
        return [this.theme.fg('warning', details.message)]
      return renderContent({ content: result.content, theme: this.theme })
    }
    return renderAsk({ results, expanded, theme: this.theme, width })
  }
}
