import type { AgentToolResult } from '@earendil-works/pi-coding-agent'
import { defineTool } from '@earendil-works/pi-coding-agent'
import { Text } from '@earendil-works/pi-tui'
import { Value } from 'typebox/value'

import { flattenToSingleLine } from '../utils/text.js'
import {
  answerInline,
  AskCallComponent,
  AskResultComponent,
} from './chat-renderer.js'
import { getOwner } from './owner.js'
import {
  MAX_OPTIONS,
  MAX_QUESTIONS,
  MIN_OPTIONS,
  MIN_QUESTIONS,
  QuestionParamsSchema,
  type QuestionResult,
  parseParams,
} from './schema.js'

export type AskDetails =
  | { kind: 'ok'; results: QuestionResult[] }
  | { kind: 'cancelled' }
  | { kind: 'error'; message: string }

function errResult(message: string): AgentToolResult<AskDetails> {
  return {
    content: [{ type: 'text', text: message }],
    details: { kind: 'error', message },
  }
}

export function toToolResult(
  results: QuestionResult[] | null,
): AgentToolResult<AskDetails> {
  if (!results) {
    return {
      content: [{ type: 'text', text: 'User cancelled the questionnaire' }],
      details: { kind: 'cancelled' },
    }
  }
  return {
    content: [
      {
        type: 'text',
        text: results
          .map(
            ({ question, answer }) =>
              `${flattenToSingleLine(question.question)}: ${answerInline({ answer, withNotes: true })}`,
          )
          .join('\n'),
      },
    ],
    details: { kind: 'ok', results },
  }
}

export function createAskUserTool() {
  return defineTool<typeof QuestionParamsSchema, AskDetails>({
    name: 'ask_user_question',
    label: 'AskUserQuestion',
    description:
      `Ask the user one or more multiple-choice questions (${MIN_QUESTIONS}–${MAX_QUESTIONS} questions, ${MIN_OPTIONS}–${MAX_OPTIONS} options each). ` +
      'Each option has a description explaining the trade-off; preview content is optional. ' +
      'A "Other:" row is always available for a free-form answer; just type to write and Enter to submit (Shift+Enter inserts a newline).',
    parameters: QuestionParamsSchema,

    async execute(
      id,
      params,
      _signal,
      _onUpdate,
      ctx,
    ): Promise<AgentToolResult<AskDetails>> {
      const parsed = parseParams(params)
      if (!parsed.ok) return errResult(`Error: ${parsed.error}`)

      const current = getOwner()
      if (!current) {
        return errResult(
          'Error: ask_user_question requires a TUI coordinator session',
        )
      }
      const results = await current.ask(id, parsed.value, ctx)
      return toToolResult(results)
    },

    renderCall(args: QuestionParamsSchema, theme, ctx) {
      if (!Value.Check(QuestionParamsSchema, args)) {
        return new Text(theme.fg('warning', '(invalid arguments)'), 0, 0)
      }
      if (ctx.lastComponent instanceof AskCallComponent) {
        ctx.lastComponent.reuse(args)
        return ctx.lastComponent
      }
      return new AskCallComponent(theme, args)
    },

    renderResult(result, opts, theme, ctx) {
      const params = Value.Check(QuestionParamsSchema, ctx.args)
        ? ctx.args
        : undefined
      if (ctx.lastComponent instanceof AskResultComponent) {
        ctx.lastComponent.reuse({ result, expanded: opts.expanded, params })
        return ctx.lastComponent
      }
      return new AskResultComponent(theme, {
        params,
        result,
        expanded: opts.expanded,
      })
    },
  })
}
