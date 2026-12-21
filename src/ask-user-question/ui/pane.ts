import type { Theme } from '@earendil-works/pi-coding-agent'

export interface PaneOptions {
  theme: Theme
  title: (width: number) => string[]
  aboveBody?: (width: number) => string[]
  footer: (width: number) => string[]
  body: (width: number, usedHeight: number) => string[]
}

/** Frame: pinned title + rule, optional pinned above-body block, body viewport, pinned footer. */
export class Pane {
  private readonly theme: Theme
  private readonly title: (width: number) => string[]
  private readonly aboveBody: (width: number) => string[]
  private readonly footer: (width: number) => string[]
  private readonly body: (width: number, usedHeight: number) => string[]

  constructor(opts: PaneOptions) {
    this.theme = opts.theme
    this.title = opts.title
    this.aboveBody = opts.aboveBody ?? (() => [])
    this.footer = opts.footer
    this.body = opts.body
  }

  render = (width: number, height: number): string[] => {
    const titleLines = this.title(width)
    const ruleLines =
      titleLines.length > 0 ? [this.theme.fg('accent', '─'.repeat(width))] : []
    const aboveLines = this.aboveBody(width)
    const footerLines = this.footer(width)
    const budget = this.bodyBudget(
      height,
      titleLines.length,
      ruleLines.length,
      aboveLines.length,
      footerLines.length,
    )
    return [
      ...titleLines,
      ...ruleLines,
      ...aboveLines,
      ...this.body(width, budget),
      ...footerLines,
    ]
  }

  private bodyBudget = (
    height: number,
    title: number,
    rule: number,
    above: number,
    footer: number,
  ): number => Math.max(1, height - title - rule - above - footer)
}
