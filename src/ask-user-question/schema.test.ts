import { describe, expect, it } from 'vitest'

import { buildAnswer, parseParams } from './schema.js'

describe('parseParams', () => {
  it('normalizes multi-line option labels into single-line text', () => {
    const result = parseParams({
      questions: [
        {
          question: 'q',
          header: 't',
          multiSelect: false,
          options: [
            { label: 'line1\nline2', description: 'd1' },
            { label: 'a\r\nb\rc  ', description: 'd2' },
          ],
        },
      ],
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const [a, b] = result.value.questions[0]?.options ?? []
    expect(a?.label).toBe('line1 line2')
    expect(b?.label).toBe('a b c')
  })

  it('collapses stray carriage returns into spaces across text fields', () => {
    const result = parseParams({
      questions: [
        {
          question: '实现\r？',
          header: '方案\r确认',
          multiSelect: false,
          options: [
            {
              label: '按这个做\r',
              description: '两份\r README',
              preview: 'a\r\nb\rc 两份\rREADME',
            },
            { label: 'other', description: 'fallback' },
          ],
        },
      ],
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const q = result.value.questions[0]
    expect(q?.question).toBe('实现 ？')
    expect(q?.header).toBe('方案 确认')
    const [a] = q?.options ?? []
    expect(a?.label).toBe('按这个做')
    expect(a?.description).toBe('两份 README')
    expect(a?.preview).toBe('a\nb c 两份 README')
  })

  it('rejects invalid params', () => {
    expect(parseParams({ questions: 'nope' }).ok).toBe(false)
  })

  it('rejects a question missing multiSelect', () => {
    const result = parseParams({
      questions: [
        {
          question: 'q',
          header: 't',
          options: [
            { label: 'a', description: 'd' },
            { label: 'b', description: 'd' },
          ],
        },
      ],
    })
    expect(result.ok).toBe(false)
  })

  it('rejects an option missing description', () => {
    const result = parseParams({
      questions: [
        {
          question: 'q',
          header: 't',
          multiSelect: false,
          options: [{ label: 'a', description: 'd' }, { label: 'b' }],
        },
      ],
    })
    expect(result.ok).toBe(false)
  })
})

describe('buildAnswer', () => {
  const options = [
    { label: 'oxlint', description: 'fast linter' },
    { label: 'biome', description: 'slow linter' },
  ]

  it('embeds option labels and stores user text in otherContent', () => {
    const answer = buildAnswer({
      drafts: [{ checked: true, note: '先跑 CI' }, { checked: false }],
      options,
      otherContent: 'my own words',
    })
    expect(answer.otherContent).toBe('my own words')
    expect(answer.selected).toEqual([
      { label: 'oxlint', checked: true, note: '先跑 CI' },
      { label: 'biome', checked: false },
    ])
  })

  it('maps drafts to options one-to-one without an Other row', () => {
    const answer = buildAnswer({
      drafts: [{ checked: false }, { checked: true }],
      options,
      otherContent: undefined,
    })
    expect(answer.otherContent).toBeUndefined()
    expect(answer.selected).toEqual([
      { label: 'oxlint', checked: false },
      { label: 'biome', checked: true },
    ])
  })
})
