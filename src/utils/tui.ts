import type { Theme } from '@earendil-works/pi-coding-agent'
import {
  truncateToWidth,
  visibleWidth,
  wrapTextWithAnsi,
} from '@earendil-works/pi-tui'

export const wrapUnits = (
  theme: Theme,
  width: number,
  units: string[],
): string[] => {
  const sep = theme.fg('dim', ' · ')
  const lines: string[] = []
  let line = ''
  for (const unit of units) {
    const candidate = line === '' ? unit : `${line}${sep}${unit}`
    if (visibleWidth(candidate) <= width) {
      line = candidate
    } else {
      if (line !== '') lines.push(line)
      line = truncateToWidth(unit, width, '…')
    }
  }
  if (line !== '') lines.push(line)
  return lines
}

export const wrapPrefixed = (
  prefix: string,
  text: string,
  width: number,
): string[] => {
  const pw = visibleWidth(prefix)
  if (pw >= width) return wrapTextWithAnsi(prefix + text, width)
  const wrapped = wrapTextWithAnsi(text, width - pw)
  const cont = ' '.repeat(pw)
  return wrapped.map((seg, i) => `${i === 0 ? prefix : cont}${seg}`)
}
