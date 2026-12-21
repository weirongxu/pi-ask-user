import type {
  CustomEntry,
  EntryRenderOptions,
  EntryRenderer,
  ExtensionAPI,
} from '@earendil-works/pi-coding-agent'
import type { Component } from '@earendil-works/pi-tui'
import { describe, expect, it, vi } from 'vitest'

import type { QuestionParamsSchema } from '../schema.js'
import { createHintSlot } from './hint-slot.js'
import {
  INLINE_ENTRY_CUSTOM_TYPE,
  type InlineEntryData,
  clearLiveInlineComponent,
  getLiveInlineComponent,
  registerInlineEntryRenderer,
  setLiveInlineComponent,
} from './inline.js'
import { createStubTheme, stripAnsi } from './test-theme.js'

class FakeComponent implements Component {
  render = vi.fn((): string[] => ['fake'])
  handleInput = vi.fn()
  invalidate = vi.fn()
}

const stubParams = (): QuestionParamsSchema => ({
  questions: [
    {
      question: 'Pick one',
      header: 'Tab',
      multiSelect: false,
      options: [
        { label: 'A', description: 'first option' },
        { label: 'B', description: 'second option' },
      ],
    },
  ],
})

const stubEntry = (data?: InlineEntryData): CustomEntry => ({
  type: 'custom',
  id: 'entry-1',
  parentId: null,
  timestamp: '2026-01-01T00:00:00.000Z',
  customType: INLINE_ENTRY_CUSTOM_TYPE,
  data: data ?? { params: stubParams(), askId: 'ask-1' },
})

const stubRenderOptions: EntryRenderOptions = { expanded: false }
const stubTheme = createStubTheme()

const stubPi = (): {
  pi: ExtensionAPI
  renderer: EntryRenderer | undefined
} => {
  const holder: { renderer: EntryRenderer | undefined } = {
    renderer: undefined,
  }
  const pi: ExtensionAPI = {
    registerEntryRenderer: (customType: string, renderer: EntryRenderer) => {
      if (customType === INLINE_ENTRY_CUSTOM_TYPE) holder.renderer = renderer
    },
  } as ExtensionAPI
  return {
    pi,
    get renderer() {
      return holder.renderer
    },
  }
}

describe('inline entry renderer', () => {
  it('registers renderer under the inline custom type', () => {
    const stub = stubPi()

    registerInlineEntryRenderer(stub.pi)

    const { renderer } = stub
    expect(renderer).toBeTypeOf('function')
    expect(
      renderer?.(stubEntry(), stubRenderOptions, stubTheme),
    ).toBeUndefined()
  })

  it('returns the same component instance across calls while live slot is set', () => {
    const { renderer } = registerStubbed()

    const component = new FakeComponent()
    setLiveInlineComponent('ask-1', component)

    const first = renderer?.(stubEntry(), stubRenderOptions, stubTheme)
    const second = renderer?.(stubEntry(), stubRenderOptions, stubTheme)

    expect(first).toBe(component)
    expect(second).toBe(component)
    expect(first).toBe(second)

    clearLiveInlineComponent()
  })

  it('returns undefined when entry askId does not match the live askId', () => {
    const { renderer } = registerStubbed()

    const component = new FakeComponent()
    setLiveInlineComponent('ask-1', component)

    expect(
      renderer?.(
        stubEntry({ params: stubParams(), askId: 'ask-2' }),
        stubRenderOptions,
        stubTheme,
      ),
    ).toBeUndefined()
    expect(
      renderer?.(
        stubEntry({ params: stubParams(), askId: 'ask-1' }),
        stubRenderOptions,
        stubTheme,
      ),
    ).toBe(component)

    clearLiveInlineComponent()
  })

  it('returns undefined when entry data has no askId', () => {
    const { renderer } = registerStubbed()

    setLiveInlineComponent('ask-1', new FakeComponent())

    expect(
      renderer?.(
        stubEntry({
          params: stubParams(),
          askId: undefined as unknown as string,
        }),
        stubRenderOptions,
        stubTheme,
      ),
    ).toBeUndefined()

    clearLiveInlineComponent()
  })

  it('returns undefined after live slot is cleared', () => {
    const { renderer } = registerStubbed()

    setLiveInlineComponent('ask-1', new FakeComponent())
    clearLiveInlineComponent()

    expect(
      renderer?.(stubEntry(), stubRenderOptions, stubTheme),
    ).toBeUndefined()
  })

  it('returns undefined when no live slot was ever set (replay)', () => {
    const { renderer } = registerStubbed()

    expect(
      renderer?.(stubEntry(), stubRenderOptions, stubTheme),
    ).toBeUndefined()
  })
})

describe('hint slot', () => {
  it('renders the hint line with a live component', () => {
    setLiveInlineComponent('ask-1', new FakeComponent())
    const slot = createHintSlot({
      theme: stubTheme,
      getLive: getLiveInlineComponent,
    })

    expect(stripAnsi(slot.render(80)[0] ?? '')).toBe('asking user ?')
    clearLiveInlineComponent()
  })

  it('forwards input verbatim to the live component', () => {
    const live = new FakeComponent()
    setLiveInlineComponent('ask-1', live)
    const slot = createHintSlot({
      theme: stubTheme,
      getLive: getLiveInlineComponent,
    })

    slot.handleInput?.('\r')

    expect(live.handleInput).toHaveBeenCalledWith('\r')
    clearLiveInlineComponent()
  })

  it('forwards invalidate to the live component', () => {
    const live = new FakeComponent()
    setLiveInlineComponent('ask-1', live)
    const slot = createHintSlot({
      theme: stubTheme,
      getLive: getLiveInlineComponent,
    })

    slot.invalidate()

    expect(live.invalidate).toHaveBeenCalledOnce()
    clearLiveInlineComponent()
  })

  it('renders the hint line when there is no live component', () => {
    clearLiveInlineComponent()
    const slot = createHintSlot({
      theme: stubTheme,
      getLive: getLiveInlineComponent,
    })

    expect(stripAnsi(slot.render(80)[0] ?? '')).toBe('asking user ?')
  })
})

function registerStubbed(): { renderer: EntryRenderer | undefined } {
  const stub = stubPi()
  registerInlineEntryRenderer(stub.pi)
  return { renderer: stub.renderer }
}
