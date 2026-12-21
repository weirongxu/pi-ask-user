import type {
  AgentToolResult,
  ExtensionAPI,
  Theme,
} from '@earendil-works/pi-coding-agent'
import type { ExtensionCommandContext } from '@earendil-works/pi-coding-agent'
import { Box, Container, MouseRegion, Text } from '@earendil-works/pi-tui'
import type { TuiMouseEvent } from '@earendil-works/pi-tui'

import type { AskParams, AskResultParams } from '../chat-renderer.js'
import { AskCallComponent, AskResultComponent } from '../chat-renderer.js'
import { getConfigurationState } from '../config.js'
import { isTuiOwnerSession } from '../owner.js'
import type { QuestionParamsSchema } from '../schema.js'
import { toToolResult, type AskDetails } from '../tool.js'
import { runQuestionnaire } from '../ui/index.js'

const DEMO_PARAMS: QuestionParamsSchema = {
  questions: [
    {
      question: 'What feature do you want to test next?',
      header: 'Feature',
      multiSelect: false,
      options: [
        {
          label: 'Questionnaire UI',
          description: 'Interactive TUI questionnaire',
          preview: `# Interactive TUI Component

## Core Features

**Multi-tab question support** for organizing related questions.

### Selection Modes

- Single/multi-select options
- Custom text input via "Other:" option
- *Keyboard navigation* (↑↓, Space, Enter, Esc, Tab)

> Designed for seamless terminal interactions.
`,
        },
        {
          label: 'File commands',
          description: 'File system operations',
          preview: `## File System Operations

| Command | Description |
|---------|-------------|
| \`read\` | View file contents |
| \`write\` | Create or overwrite files |
| \`edit\` | Targeted text replacement |
| \`find\` | Fuzzy path search |
| \`grep\` | Pattern-based content search |

---

See [documentation](https://example.com/docs) for details.
`,
        },
        {
          label: 'MCP tool integration',
          description: 'External MCP server tools',
          preview: `# MCP Tool Integration

Connect to external Model Context Protocol servers.

\`\`\`typescript
const tools = await mcp.listTools({
  server: 'my-server'
})
\`\`\`

## Supported Operations

1. **Discovery**: Search and describe available tools
2. **Execution**: Call tools with structured arguments
3. **Auth**: OAuth flow for secured services

*~~Deprecated~~ direct tool calls - use mcpScript instead.*
`,
        },
        {
          label: 'Network tools',
          description: 'Web search and fetch',
          preview: `## Network Tools

### Search

Perform web searches using multiple providers:

- brave
- tavily
- serper
- ~~exa~~ (deprecated)

### Fetch

Retrieve URL content:

\`\`\`bash
curl -H "Accept: text/html" https://example.com
\`\`\`

> Note: Requests outside China use proxy configuration.
`,
        },
      ],
    },
    {
      question: 'Which localization features do you need?',
      header: 'internationalization-and-localization-config',
      multiSelect: true,
      options: [
        {
          label:
            'i18n 消息目录管理\ni18n message catalogs\n支持 JSON/YAML 双格式加载\n构建期合并与运行时懒加载\n含 fallback 链与区域回退策略\n可导出翻译覆盖率报告',
          description: 'JSON/YAML catalogs with fallback chain',
          preview: `# Message Catalogs

## Overview

Load per-locale **JSON/YAML** catalogs at build time.

### Loading Strategies

1. Eager: bundle all locales up front
2. Lazy: fetch locale chunks on first use
3. Hybrid: eager default + lazy fallback

    const messages = await loadLocale('ja-JP')   // indented code block

> Fallback chain: region → language → default.

---

*Bundle-size impact:* each locale adds ~12KB gzipped.
`,
        },
        {
          label:
            'RTL 布局全面支持\nRTL layout support for Arabic & Hebrew\n逻辑属性自动镜像图标与间距\n轮播/步进器方向自动翻转\n数字与 LTR 片段保持嵌入方向\n兼容 dir 属性切换的动态重排',
          description: 'RTL mirroring for Arabic & Hebrew',
          preview: `# RTL Layout

Right-to-left rendering for Arabic/Hebrew locales.

## Checklist

- Mirror icons and padding via logical properties
- Flip carousel/stepper direction
- Keep numbers/LTR snippets embedded

    dir: 'rtl';
   // indented code block
`,
        },
        {
          label:
            '复数规则与性别变体\nPlural rules & gender forms\nCLDR 复数类别完整覆盖\nselect/orientation 子句支持\nICU MessageFormat 兼容解析\n含运行时缓存与降级策略',
          description: 'CLDR plural & gender variants',
        },
      ],
    },
    {
      question: 'How should we handle timezone-aware formatting?',
      header: 'datetime-formatting-and-timezone-rendering-pipeline',
      multiSelect: false,
      options: [
        {
          label: 'Intl.DateTimeFormat wrappers',
          description: 'Use the platform Intl API',
          preview: `# Timezone Formatting

Use the platform: \`Intl.DateTimeFormat\` with \`timeZone\`.

## Gotchas

- \`en-US\` 12h vs \`fr-FR\` 24h default hour cycle
- \`timeZoneName: 'short'\` varies by locale
- DST transitions need \`offset\`-aware parsing

    new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo' })

> Test around DST boundaries every release.
`,
        },
        {
          label: 'Library (date-fns-tz)',
          description: 'Use a dedicated timezone library',
        },
        {
          label: 'Store UTC only, format client-side',
          description: 'Keep storage simple, format locally',
        },
      ],
    },
    {
      question: 'Which keyboard shortcuts need documentation?',
      header: 'keyboard-shortcuts-reference-and-migration-notes-for-v2',
      multiSelect: true,
      options: [
        { label: 'Navigation keys', description: 'Arrow/tab navigation' },
        {
          label: 'Scrolling (list d/u, preview f/b)',
          description: 'Half-page scrolling shortcuts',
          preview: `# Scrolling Shortcuts

## v2 Behavior

- \`d\` / \`u\` scroll the **question list** down/up half a page
- \`f\` / \`b\` scroll the **preview pane** down/up half a page
- Offset clamps at both ends: no dead presses

### Step Size

    step = max(1, floor(visibleLines / 2))

> Step adapts to the pane height on resize.

---

*Migration:* replaces v1's d/u preview scroll and 1-line-at-a-time j/k list scroll.
`,
        },
        {
          label: 'Note editing keys',
          description: 'Keys used while editing notes',
        },
      ],
    },
    {
      question: 'Which interaction modes do you want to test?',
      header: 'Mode',
      multiSelect: true,
      options: [
        { label: 'Single select', description: 'Pick exactly one option' },
        { label: 'Multi toggle', description: 'Toggle several options' },
        { label: 'Custom input', description: 'Free-form answer via Other' },
        { label: 'Tab switching', description: 'Move between question tabs' },
      ],
    },
    {
      question: 'What is the test environment?',
      header: 'Env',
      multiSelect: true,
      options: [
        { label: 'Local dev', description: 'Developer machine' },
        { label: 'CI runner', description: 'Automated CI environment' },
        { label: 'Staging', description: 'Pre-production environment' },
        { label: 'Production', description: 'Live environment' },
      ],
    },
    {
      question: 'Should we merge immediately?',
      header: 'Merge',
      multiSelect: false,
      options: [
        {
          label: 'Yes, merge now',
          description: 'Proceed with the merge right away',
          preview: `# Immediate Merge

Proceed directly with merging the changes.

### Prerequisites

- All tests passing
- Code review approved
- ~~Breaking changes~~ documented

> Use when you are **confident** in the review.

---

This action is *irreversible*.
`,
        },
        {
          label: 'Review first',
          description: 'Inspect changes before merging',
          preview: `## Review Workflow

Examine the changes before merging.

### Checklist

1. Check diff for correctness
2. Verify test coverage
3. Test integration points
4. Update documentation

### Tools

\`git diff\` to review changes locally.

See [review guide](https://example.com/review) for best practices.
`,
        },
        {
          label: 'Iterate one more',
          description: 'Refine once more before merging',
          preview: `# Iteration Cycle

Refine before finalizing.

## Common Reasons

- Edge cases discovered
- Performance concerns
- ~~API~~ changes needed
- Documentation gaps

> "Perfection is achieved not when there is nothing more to add, but when there is nothing left to take away."

### Next Steps

Return to development phase.
`,
        },
        {
          label: 'Hold off',
          description: 'Delay the merge for now',
          preview: `## Hold Operation

Pause the merge process.

### Scenarios

- Waiting for dependencies
- Blocked by external factors
- Need team discussion
- ~~Incomplete~~ testing

---

Changes remain in the current branch for later consideration.

*No action taken immediately.*
`,
        },
      ],
    },
  ],
}

const DEMO_CALL_ENTRY_CUSTOM_TYPE = 'ask-user-question-call'
const DEMO_RESULT_ENTRY_CUSTOM_TYPE = 'ask-user-question-result'

type DemoCallEntryData = QuestionParamsSchema
type DemoResultEntryData = AgentToolResult<AskDetails>

function appendDemoCallEntry(
  pi: ExtensionAPI,
  params: QuestionParamsSchema,
): void {
  pi.appendEntry<DemoCallEntryData>(DEMO_CALL_ENTRY_CUSTOM_TYPE, params)
}

function appendDemoResultEntry(
  pi: ExtensionAPI,
  result: AgentToolResult<AskDetails>,
): void {
  pi.appendEntry<DemoResultEntryData>(DEMO_RESULT_ENTRY_CUSTOM_TYPE, result)
}

async function runAskUserDemo(
  ctx: ExtensionCommandContext,
  events: ExtensionAPI['events'],
  pi: ExtensionAPI,
  params: QuestionParamsSchema,
  subagent: boolean,
): Promise<void> {
  appendDemoCallEntry(pi, params)

  const results = await runQuestionnaire({
    ctx,
    events,
    id: 'ask-user-demo',
    params,
    mode: getConfigurationState().configuration.mode,
    pi,
    subagent,
  })

  appendDemoResultEntry(pi, toToolResult(results))
}

function toggleExpanded<P extends { expanded: boolean }>(
  event: TuiMouseEvent,
  component: { reuse(params: P): void },
  params: P,
): { handled: true } | undefined {
  if (event.type !== 'click' || event.button !== 'left') return undefined
  params.expanded = !params.expanded
  component.reuse(params)
  return { handled: true }
}

class DemoCallComponent extends Container {
  #call: AskCallComponent
  #callParams: AskParams

  constructor({
    params,
    expanded,
    theme,
  }: {
    params: QuestionParamsSchema
    expanded: boolean
    theme: Theme
  }) {
    super()
    this.#callParams = { args: params, expanded }
    this.#call = new AskCallComponent(theme, this.#callParams)

    const box = new Box(1, 1, (text) => theme.bg('toolPendingBg', text))
    box.addChild(
      new MouseRegion(this.#call, (event) =>
        toggleExpanded(event, this.#call, this.#callParams),
      ),
    )
    this.addChild(box)
  }
}

class DemoResultComponent extends Container {
  #result: AskResultComponent
  #resultParams: AskResultParams

  constructor({
    result,
    expanded,
    theme,
  }: {
    result: AgentToolResult<AskDetails>
    expanded: boolean
    theme: Theme
  }) {
    super()
    this.#resultParams = { result, expanded }
    this.#result = new AskResultComponent(theme, this.#resultParams)

    const box = new Box(1, 1, (text) => theme.bg('toolSuccessBg', text))
    box.addChild(
      new MouseRegion(this.#result, (event) =>
        toggleExpanded(event, this.#result, this.#resultParams),
      ),
    )
    this.addChild(box)
    const contentText = this.#buildContentTextBox(result, theme)
    if (!contentText) return
    this.addChild(contentText)
  }

  #buildContentTextBox(
    result: AgentToolResult<AskDetails>,
    theme: Theme,
  ): Box | undefined {
    const text = result.content
      .filter((item) => item.type === 'text')
      .map((item) => item.text)
      .join('\n')
    if (!text.trim()) return undefined
    const box = new Box(0, 0, (text) => theme.bg('customMessageBg', theme.fg('customMessageText', text)))
    box.addChild(new Text(text))
    return box
  }
}

const DEMO_ARGUMENTS = ['subagent'] as const
type DemoArgument = (typeof DEMO_ARGUMENTS)[number]

function isDemoArgument(value: string): value is DemoArgument {
  return DEMO_ARGUMENTS.some((arg) => arg === value)
}

export function registerAskDemoCommand(pi: ExtensionAPI): void {
  pi.registerEntryRenderer<DemoCallEntryData>(
    DEMO_CALL_ENTRY_CUSTOM_TYPE,
    (entry, { expanded }, theme) => {
      if (!entry.data) return undefined
      return new DemoCallComponent({ params: entry.data, expanded, theme })
    },
  )
  pi.registerEntryRenderer<DemoResultEntryData>(
    DEMO_RESULT_ENTRY_CUSTOM_TYPE,
    (entry, { expanded }, theme) => {
      if (!entry.data) return undefined
      return new DemoResultComponent({
        result: entry.data,
        expanded,
        theme,
      })
    },
  )
  pi.registerCommand('ask-user-demo', {
    description:
      "Test ask_user_question tool UI component ('subagent' previews a subagent ask)",
    getArgumentCompletions: (prefix) => {
      const typed = prefix.trim().toLowerCase()
      return DEMO_ARGUMENTS.filter((arg) => arg.startsWith(typed)).map(
        (arg) => ({
          value: arg,
          label: arg,
        }),
      )
    },
    handler: async (args, ctx) => {
      if (!isTuiOwnerSession(ctx)) {
        ctx.ui.notify('ask-user-demo requires a TUI session', 'warning')
        return
      }
      const requested = args.trim().toLowerCase()
      const subagent = isDemoArgument(requested)
      await runAskUserDemo(ctx, pi.events, pi, DEMO_PARAMS, subagent)
    },
  })
}
