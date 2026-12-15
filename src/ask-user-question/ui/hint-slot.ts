import type { Theme } from '@earendil-works/pi-coding-agent'
import type { Component } from '@earendil-works/pi-tui'

// Placeholder that claims the editor slot with a hint line while the real
// questionnaire UI renders elsewhere (widget above editor / overlay / chat).
export const createHintSlot = ({
  theme,
  getLive,
}: {
  theme: Theme
  getLive?: () => Component | undefined
}): Component => {
  const render = () => [theme.fg('accent', 'asking user ?')]
  if (!getLive) {
    return { render, invalidate: () => {} }
  }
  return {
    render,
    handleInput: (data) => getLive()?.handleInput?.(data),
    invalidate: () => getLive()?.invalidate(),
  }
}
