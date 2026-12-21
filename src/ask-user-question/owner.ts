import type {
  ExtensionAPI,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent'
import { E_CANCELED, Mutex } from 'async-mutex'

import { getConfigurationState } from './config.js'
import type { QuestionParamsSchema, QuestionResult } from './schema.js'
import { runQuestionnaire } from './ui/index.js'

export type Owner = {
  sessionId: string
  ask(
    id: string,
    params: QuestionParamsSchema,
    askCtx: ExtensionContext,
  ): Promise<QuestionResult[] | null>
}

// NOTE: main and subagent sessions share one extension module instance, so this
// module-level owner bridges asks from any session to the real TUI session.
let owner: Owner | undefined

export function isTuiOwnerSession(ctx: ExtensionContext): boolean {
  return ctx.mode === 'tui' && ctx.hasUI
}

// NOTE: asks from any session other than the owner (the TUI coordinator)
// come from a subagent and are labelled as such in the UI.
function isSubagentSession(
  ownerSessionId: string,
  ctx: ExtensionContext,
): boolean {
  return ownerSessionId !== ctx.sessionManager.getSessionId()
}

export function getOwner(): Owner | undefined {
  return owner
}

export function claimOwner(pi: ExtensionAPI, ctx: ExtensionContext): void {
  if (isTuiOwnerSession(ctx)) owner = createOwner(pi, ctx)
}

export function releaseOwner(sessionId: string): void {
  if (owner?.sessionId === sessionId) owner = undefined
}

// NOTE: bindExtensions guarantees session_start fires before any tool execute
// (including after /new, /resume and /fork rebinds), so owner registration
// happens only here.
export function createOwner(pi: ExtensionAPI, ctx: ExtensionContext): Owner {
  const mutex = new Mutex()
  pi.events.on('session_shutdown', () => {
    mutex.cancel()
  })

  const runAsk = async (
    id: string,
    params: QuestionParamsSchema,
    askCtx: ExtensionContext,
  ) => {
    const subagent = isSubagentSession(sessionId, askCtx)
    ctx.ui.setWorkingVisible(false)
    try {
      return await runQuestionnaire({
        ctx,
        events: pi.events,
        id,
        mode: getConfigurationState().configuration.mode,
        params,
        pi,
        subagent,
      })
    } finally {
      ctx.ui.setWorkingVisible(true)
    }
  }

  const sessionId = ctx.sessionManager.getSessionId()

  return {
    sessionId,
    ask: (id, params, askCtx) =>
      mutex
        .runExclusive(() => runAsk(id, params, askCtx))
        .catch((error: unknown) => {
          if (error === E_CANCELED) return null
          throw error
        }),
  }
}
