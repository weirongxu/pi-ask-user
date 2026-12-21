import type { AgentToolResult } from '@earendil-works/pi-coding-agent'
import type { Theme } from '@earendil-works/pi-coding-agent'
import { Container, Text } from '@earendil-works/pi-tui'

import { flattenToSingleLine, truncateText } from '../utils/text.js'
import { wrapPrefixed } from '../utils/tui.js'
import { QuestionRender } from './render-utils.js'
import {
  type Answer,
  type AnswerSelection,
  type QuestionSchema,
  type QuestionParamsSchema,
  type QuestionResult,
} from './schema.js'
import type { AskDetails } from './tool.js'

export function answerInline({ answer }: { answer: Answer }): string {
  const parts: string[] = []
  for (const sel of answer.selected) {
    if (!sel.checked) continue
    parts.push(sel.label)
  }
  if (answer.otherContent !== undefined) {
    parts.push(`Other: ${answer.otherContent}`)
  }
  return flattenToSingleLine(parts.join(', '))
}

function buildPendingResults({
  questions,
}: {
  questions: QuestionSchema[]
}): QuestionResult[] {
  const results: QuestionResult[] = []
  for (const question of questions) {
    const selected: AnswerSelection[] = []
    for (const option of question.options) {
      selected.push({ label: option.label, checked: false })
    }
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
        `${qr.glyph(true)} ${qr.questionHeader()}${theme.fg('muted', ': ')}${answerInline({ answer })}`,
      )
    }
    return lines
  } else {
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
}

abstract class AskComponent extends Container {
  protected theme: Theme
  #width = 0

  constructor(theme: Theme) {
    super()
    this.theme = theme
  }

  override render(width: number): string[] {
    if (width !== this.#width) {
      this.#width = width
      this.rebuild()
    }
    return super.render(width)
  }

  rebuild(): void {
    this.clear()
    const raw = this.lines(this.#width)
    // Width 0 means "not rendered yet"; skip truncation.
    const lines =
      this.#width > 0 ? raw.map((line) => truncateText(line, this.#width)) : raw
    this.addChild(new Text(lines.join('\n'), 0, 0))
  }

  protected abstract lines(width: number): string[]
}

export interface AskParams {
  args: QuestionParamsSchema
  expanded: boolean
}

export class AskCallComponent extends AskComponent {
  #params: AskParams

  constructor(theme: Theme, askParams: AskParams) {
    super(theme)
    this.#params = askParams
    this.rebuild()
  }

  reuse(params: AskParams): void {
    this.#params = params
    this.rebuild()
  }

  protected lines(width: number): string[] {
    if (this.#params.expanded) {
      return renderAsk({
        results: buildPendingResults({
          questions: this.#params.args.questions,
        }),
        expanded: true,
        theme: this.theme,
        width,
      })
    }
    return [
      `${this.theme.fg('toolTitle', this.theme.bold('ASK USER QUESTION'))} ${this.theme.fg('muted', `(${this.#params.args.questions.length})`)}`,
    ]
  }
}

export interface AskResultParams {
  result: AgentToolResult<AskDetails>
  expanded: boolean
}

export class AskResultComponent extends AskComponent {
  #params: AskResultParams

  constructor(theme: Theme, askParams: AskResultParams) {
    super(theme)
    this.#params = askParams
    this.rebuild()
  }

  reuse(params: AskResultParams): void {
    this.#params = params
    this.rebuild()
  }

  protected lines(width: number): string[] {
    const { result, expanded } = this.#params
    const details = result.details
    switch (details.kind) {
      case 'cancelled':
        return [this.theme.fg('warning', 'Cancelled')]
      case 'error':
        return [this.theme.fg('warning', details.message)]
      case 'ok':
        return renderAsk({
          results: details.results,
          expanded,
          theme: this.theme,
          width,
        })
      default:
        return this.foreignLines()
    }
  }

  private foreignLines(): string[] {
    const lines: string[] = []
    for (const item of this.#params.result.content) {
      if (item.type === 'text') lines.push(flattenToSingleLine(item.text))
    }
    if (lines.length === 0) lines.push('(no content)')
    return lines.map((line) => this.theme.fg('warning', line))
  }
}
