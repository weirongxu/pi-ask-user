import { type Static, Type } from 'typebox'
import { Value } from 'typebox/value'

import { flattenToSingleLine, normalizeNewlines } from '../utils/text.js'

export const MIN_QUESTIONS = 1
export const MAX_QUESTIONS = 10
export const MIN_OPTIONS = 2
export const MAX_OPTIONS = 10

export const QuestionOptionSchema = Type.Object({
  label: Type.String({
    description:
      'The display text for this option that the user will see and select. Should be concise (1-5 words).',
  }),
  description: Type.String({
    description:
      'Explanation of what this option means or what will happen if chosen.',
  }),
  preview: Type.Optional(
    Type.String({
      description:
        'Optional preview content rendered when this option is focused. Use for mockups, code snippets, or visual comparisons.',
    }),
  ),
})

export const QuestionSchema = Type.Object({
  question: Type.String({
    description:
      'The complete question to ask the user. Should be clear and specific.',
  }),
  header: Type.String({
    description: 'Short tab header, a few words (e.g. "Build", "Tests")',
  }),
  options: Type.Array(QuestionOptionSchema, {
    description:
      'Each option should be a distinct choice (unless multiSelect is enabled). There should be no "Other" option, that will be provided automatically.',
  }),
  multiSelect: Type.Boolean({
    description:
      'Set to true to allow the user to select multiple options instead of just one. Use when choices are not mutually exclusive.',
  }),
})

export const QuestionParamsSchema = Type.Object({
  questions: Type.Array(QuestionSchema),
})

export type QuestionOptionSchema = Static<typeof QuestionOptionSchema>
export type QuestionSchema = Static<typeof QuestionSchema>
export type QuestionParamsSchema = Static<typeof QuestionParamsSchema>

export type AnswerSelection = { label: string; checked: boolean; note?: string }

export interface Answer {
  otherContent: string | undefined
  selected: AnswerSelection[]
}

export interface Draft {
  checked: boolean
  note?: string
}

export interface QuestionResult {
  question: QuestionSchema
  answer: Answer
}

export function parseParams(
  input: unknown,
): { ok: true; value: QuestionParamsSchema } | { ok: false; error: string } {
  if (!Value.Check(QuestionParamsSchema, input)) {
    const errors = Value.Errors(QuestionParamsSchema, input)
    return { ok: false, error: errors[0]?.message ?? 'Invalid parameters.' }
  }
  const qs = input.questions
  if (qs.length < MIN_QUESTIONS || qs.length > MAX_QUESTIONS) {
    return {
      ok: false,
      error: `Expected ${MIN_QUESTIONS}–${MAX_QUESTIONS} questions.`,
    }
  }
  for (const q of qs) {
    const opts = q.options
    if (opts.length < MIN_OPTIONS || opts.length > MAX_OPTIONS) {
      return {
        ok: false,
        error: `Each question must have ${MIN_OPTIONS}–${MAX_OPTIONS} options.`,
      }
    }
  }
  return { ok: true, value: normalizeParams(input) }
}

function normalizeParams(params: QuestionParamsSchema): QuestionParamsSchema {
  return {
    questions: params.questions.map((q) => ({
      ...q,
      question: flattenToSingleLine(q.question),
      header: flattenToSingleLine(q.header),
      options: q.options.map((opt) => {
        const option = {
          label: flattenToSingleLine(opt.label),
          description: flattenToSingleLine(opt.description),
        }
        if (opt.preview === undefined) return option
        return { ...option, preview: normalizeNewlines(opt.preview) }
      }),
    })),
  }
}

export function buildAnswer({
  drafts,
  options,
  otherContent,
}: {
  drafts: Draft[]
  options: QuestionOptionSchema[]
  otherContent: string | undefined
}): Answer {
  const selected: AnswerSelection[] = []
  for (const [i, d] of drafts.entries()) {
    const option = options[i]
    if (!option) continue
    selected.push({
      label: option.label,
      checked: d.checked,
      note: d.note,
    })
  }
  return { otherContent, selected }
}
