import type { Theme } from '@earendil-works/pi-coding-agent'

import { flattenToSingleLine } from '../utils/text.js'
import { wrapPrefixed } from '../utils/tui.js'
import type { QuestionSchema } from './schema.js'

export const OPTION_BODY_INDENT = '    '
export const NOTE_INDENT = `${OPTION_BODY_INDENT}  `
export const NOTE_LABEL = 'Note: '
export const NOTE_PREFIX = `${NOTE_INDENT}${NOTE_LABEL}`

export function glyphChar({
  multi,
  checked,
}: {
  multi: boolean
  checked: boolean
}): string {
  return multi ? (checked ? '■' : '□') : checked ? '●' : '○'
}

export class QuestionRender {
  constructor(
    private theme: Theme,
    private question: QuestionSchema,
  ) {}

  private get multi() {
    return this.question.multiSelect
  }

  private option(index: number) {
    return this.question.options[index]
  }

  pointer(isFocused: boolean): string {
    return isFocused ? this.theme.fg('accent', '❯ ') : '  '
  }

  glyph(checked: boolean): string {
    const box = glyphChar({ multi: this.multi, checked })
    return this.theme.fg(checked ? 'accent' : 'muted', box)
  }

  optionPrefix(isFocused: boolean, checked: boolean): string {
    return `${this.pointer(isFocused)}${this.glyph(checked)} `
  }

  otherLabel(isFocused: boolean): string {
    return isFocused
      ? this.theme.fg('accent', this.theme.bold('Other:'))
      : 'Other:'
  }

  questionTitle(): string {
    return this.theme.fg('text', flattenToSingleLine(this.question.question))
  }

  questionHeader(): string {
    const header = flattenToSingleLine(this.question.header)
    return this.theme.fg('accent', this.theme.bold(header))
  }

  optionLabel(index: number, active: boolean): string {
    const label = this.option(index)?.label
    if (label === undefined) return ''
    const text = `${index + 1}. ${flattenToSingleLine(label)}`
    if (!active) return text
    return this.theme.fg('accent', this.theme.bold(text))
  }

  optionDescription(index: number, width: number): string[] {
    const option = this.option(index)
    if (!option?.description) return []
    return wrapPrefixed(
      OPTION_BODY_INDENT,
      this.theme.fg('muted', option.description),
      width,
    )
  }

  optionNote(note: string | undefined, width: number): string[] {
    if (note === undefined) return []
    return wrapPrefixed(
      NOTE_INDENT,
      this.theme.fg('muted', `${NOTE_LABEL}${note}`),
      width,
    )
  }

  optionOther(content: string, width: number): string[] {
    return wrapPrefixed(
      `  ${this.glyph(true)} `,
      this.theme.fg('accent', `Other: ${content}`),
      width,
    )
  }
}
