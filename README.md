# @raidou/pi-ask-user

An [pi](https://github.com/badlogic/pi-mono) extension that provides the
`ask_user_question` tool: it lets the coding agent present one or more
multiple-choice questions to the user and collect structured answers, with a
rich TUI (options list, preview pane, scrolling and tabs).

## Install

```sh
pi install npm:@raidou/pi-ask-user
```

Or from a local checkout:

```sh
cd path/to/pi-ask-user
pi install .
```

## Subagent support

Subagent sessions can use `ask_user_question` too. Main and subagent sessions share one extension module instance, and only the real TUI session (`ctx.mode === 'tui' && ctx.hasUI`) registers as the owner. The tool is always registered, but sessions without an owner deactivate it via `setActiveTools`, so the model cannot see or call it in standalone rpc/print sessions. Sessions with a TUI owner (the TUI itself, or an in-process subagent whose main TUI session already registered as owner) keep the tool active. When a subagent asks, the tool call blocks while the question UI is rendered in the main TUI session, and the answer is returned to the subagent as the tool result (a "cancelled" result if the user cancels). If the owner session closes mid-conversation and a subagent still calls the tool, the call fails with a "requires a TUI coordinator session" error. Asks originating from a subagent are labelled with a `subagent` badge in the questionnaire UI.

## Render mode

The question UI has four render modes, cycled with the `/ask-user-mode` command
(or set explicitly, e.g. `/ask-user-mode inline`). The default is `inline`.

- `inline` — the questionnaire is appended to the chat history as a custom
  entry and stays in the transcript after answering
- `widget` — a live widget mounted above the editor input while the question is
  pending; the editor input area is blanked out for the duration
- `custom` — a transient TUI component overlaid on the current screen, gone
  once answered
- `overlay` — like `custom`, but pushed onto pi-tui's overlay stack so it
  survives editor redraws; the editor input area is blanked out for the
  duration

## Public event contract

The extension emits two events on `pi.events`:

- `pi-ask-user:ask_user_question:ui_start` — the questionnaire UI appeared
- `pi-ask-user:ask_user_question:ui_end` — the questionnaire UI is gone (also
  on cancel or session end)

Payload is `{ id: string }` where `id` is the tool-call id. Subscribe with `pi.events.on(EVENT_KEY, listener)`.

## Development

When started with `PI_DEMO=1`, the extension also registers an `/ask-user-demo` command that walks through the question UI (`/ask-user-demo subagent` previews a subagent ask).

```sh
pnpm install
pnpm test   # types + lint + unit tests
```
