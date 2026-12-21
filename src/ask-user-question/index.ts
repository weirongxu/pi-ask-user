import type { ExtensionAPI } from '@earendil-works/pi-coding-agent'

import { registerAskDemoCommand } from './command/ask-demo.js'
import { registerAskModeCommand } from './command/ask-mode.js'
import { getConfigurationState } from './config.js'
import { claimOwner, getOwner, releaseOwner } from './owner.js'
import { createAskUserTool } from './tool.js'
import { registerInlineEntryRenderer } from './ui/inline.js'

export function registerAskUserQuestion(
  pi: ExtensionAPI,
  options: { demoEnabled: boolean },
): void {
  const tool = createAskUserTool()
  pi.registerTool(tool)
  registerInlineEntryRenderer(pi)
  pi.on('session_start', (_event, ctx) => {
    claimOwner(pi, ctx)
    if (!getConfigurationState().valid) {
      ctx.ui.notify('ask-user.json is invalid, fallback to defaults', 'warning')
    }
    if (getOwner()) return
    const active = pi.getActiveTools()
    const filtered = active.filter((name) => name !== tool.name)
    if (filtered.length !== active.length) pi.setActiveTools(filtered)
  })
  pi.on('session_shutdown', (_event, ctx) => {
    releaseOwner(ctx.sessionManager.getSessionId())
  })
  registerAskModeCommand(pi)
  if (options.demoEnabled) registerAskDemoCommand(pi)
}
