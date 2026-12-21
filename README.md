# opencode-session-time

> ⚠️ **Interactive updates (collapse/click/live refresh) are frozen on cached installs**
> — both `npm` and `github:` sources — due to upstream OpenCode bug
> [anomalyco/opencode#39986](https://github.com/anomalyco/opencode/issues/39986)
> ("tui: support reactive external TSX plugins in packaged CLI", open): the packaged CLI
> skips the host TSX transform for plugins loaded from a cache (npm or git), so the
> plugin's own copies of `@opentui/solid` disconnect the reactivity graph — the first
> frame renders, then nothing updates (collapse, clicks, timers).
> **The working install is a local clone referenced by an absolute path** (the host
> transform applies). See [Install](#install) below.

[![npm version](https://img.shields.io/npm/v/opencode-session-time)](https://www.npmjs.com/package/opencode-session-time)
[![license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

Timestamps for your [OpenCode](https://opencode.ai) V2 sessions: a current-turn
stopwatch in the prompt footer, a `Session`/`Last answer` sidebar block, and a
`/time` timeline popup.

> **v0.2.0–v0.2.1 contributed by [@ransagy](https://github.com/ransagy)** — last user
> input, last model thought and last model reply timings, turn stopwatch, API backfill,
> durable persistence and throttled live refresh.

Small TUI plugin built on the official [`@opencode/plugin/tui`](https://opencode.ai/v2/docs/build/plugins/cli/) API,
with an experimental [OpenCode Desktop](#opencode-desktop-experimental) part in `gui/`.

## What you get

| Where | What |
| --- | --- |
| Prompt footer (`prompt.footer.status`) | current-turn elapsed time, `⏱ MM:SS` (or `⏱ H:MM:SS`). Starts when the first assistant step begins after the last user input and freezes when the turn completes. If that step is outside the loaded message window, it falls back to the last user input time. |
| Sidebar (`sidebar.content`) | `Session` block styled like the built-in `Context`/`MCP` blocks (session start, request/step counters), plus a `Last answer` section: last user input, model thought phases (count ×N and total duration), last model reply, and top tool counts. Rows are laid out in a fixed order with the timestamp/payload right-aligned; they refresh on data events. Historical values are backfilled from the API when they are outside the loaded window. **Click any timestamp row to flip the whole block between absolute clock time and relative `x ago` ages; click again to switch back** (the choice persists). |
| `/time` command (palette popup) | assistant turn timeline as a searchable popup, newest first: time, agent, model, duration, reply preview. **Enter** opens a per-turn details card (timing, tokens, cost, finish reason); **Esc** returns to the list, **Esc** again closes. |

The sidebar block updates on data events (and once per second): timestamps and durations
re-render whenever the data behind them changes. By default the timestamps are absolute
clock times; clicking any timestamp row (`Started`, `User`, `Thought`, `Reply`) switches
the block to relative ages — fine-grained below one hour so it ticks every second:
`45s ago` · `40m34s ago` · `3h12m ago` · `5d ago` · `2mo ago` — and clicking again
switches back — the mode is stored in durable storage, so it survives restarts. The
prompt-footer timer is a turn stopwatch, not a wall clock; it shows `00:00` while waiting
for the first assistant step and `—` when there is no turn.

Per-session anchors are persisted in durable storage, so a TUI restart restores the
last input, thought, and reply immediately; the API backfill covers new sessions and
other devices.

Example:

```text
▼ Session
• Started              16:27:31
• Requests 12 · Steps 48
  Last answer  ⏱
  • User                17:43:12
  • Thought ×2 · 2.1s   17:43:20
  • Reply · 8.4s        17:44:02
  • Tools 5 · shell 3 · read 2
```

Same-day timestamps omit the date. Older timestamps include it (`23.10, 16:27:31`).

The prompt footer shows the current-turn stopwatch:

```text
⏱ 03:12
```

## Why the sidebar and not under each message?

The plugin API exposes slots for `app`, `home.footer*`, `prompt.footer*`,
`session.composer.top`, `sidebar.*` and `session.panel` — but there is **no slot for
the per-message footer**, and no settings option for it either. Inline per-message
timestamps would need an upstream `message.footer` slot. Until then, the sidebar block
is the closest native place.

## OpenCode Desktop (experimental)

OpenCode Desktop's side panel shows plugins as tabs, one at a time, so timings there would be
hidden whenever another tab is selected. The `gui/` folder keeps the same timings visible on
one line instead, above the composer or in a strip at the bottom of the window:

```text
Started 16:27:31  User 17:43:12  Thought ×2 17:43:20 · 2.1s  Reply 17:44:02 · 8.4s     ⏱ 03:12
```

- `Started`, `User`, `Thought` and `Reply` mean what they do in the sidebar. A value with
  nothing behind it yet is left out.
- The stopwatch on the right counts the current turn while it runs and keeps its length once
  it ends; `00:00` means a message waits for its first step.
- Times read as the TUI writes them: 24-hour local time, with the date for another day
  (`23.10, 16:27:31`). Click the line to switch to ages (`just now`, `3m ago`, `2h ago`,
  `5d ago`), which change at most once a minute, and back; the choice is kept.
- **Settings › Plugins › Where session timings show** puts the line above the composer (the
  default), right-aligned in a strip at the bottom of the window, or both. The palette's
  **Session time: Move the timings** steps through the three.
- It reads the session's newest messages when Desktop says they changed, and keeps only what
  the line needs. A session's first read takes up to 50 steps; later ones, the newest few.
- It needs no permissions: it only reads from the server. It uses Desktop's plugin contract
  1.22 (OpenCode 2.6).

## Install

The TUI part is reactive. **Cached installs (`npm`, `github:…`) freeze interactive
updates** (see the warning above, [anomalyco/opencode#39986](https://github.com/anomalyco/opencode/issues/39986)):
they load and render, but collapse/click/live refresh don't work. **The working install
is a local clone referenced by an absolute path.** Switch to npm/`github:` once the
upstream fix lands.

### Working: git clone + absolute path

```bash
git clone https://github.com/LazyGatto/opencode-session-time.git \
  ~/opencode-plugins/opencode-session-time
```

For the TUI and OpenCode Desktop, list the clone in OpenCode's global config:

```jsonc
// ~/.config/opencode/opencode.json
{
  "plugins": ["/absolute/path/to/opencode-session-time"]
}
```

OpenCode lists it with both parts: the TUI loads its part from this entry, and Desktop reads
plugin parts only from this global file. Restart the TUI. In Desktop, restart it and allow
**Session time** when it asks; it asks again whenever the files in `gui/` change, such as
after a `git pull`. Turn it off under **Settings › Extensions › Plugins**.

For the TUI only, list the clone in `~/.config/opencode/cli.json` instead. An existing
`cli.json` entry can stay next to the `opencode.json` one: the TUI runs the `cli.json`
entry, with its options.

### Not for now: npm / `github:` (load, but reactivity is frozen)

```bash
opencode plugin add opencode-session-time
# or
opencode plugin add github:LazyGatto/opencode-session-time
```

These install and load the plugin, but interactive updates stay frozen until
[anomalyco/opencode#39986](https://github.com/anomalyco/opencode/issues/39986) is fixed.
As the package has a Desktop part, `opencode plugin add` lists it in the global
`opencode.json`.

### Desktop part only

To try the Desktop part on its own, copy or link the clone's `gui/` folder into Desktop's
plugin folder as `session-time`, instead of the `opencode.json` entry (not as well: both
are the same plugin).

| OS | Folder |
| --- | --- |
| Windows | `%APPDATA%\rune-opencode\plugins\session-time\` |
| macOS | `~/Library/Application Support/rune-opencode/plugins/session-time/` |
| Linux | `rune-opencode/plugins/session-time/` in the XDG data folder (usually `~/.local/share`) |

```powershell
# Windows, from the clone: a link keeps it in step with `git pull`
New-Item -ItemType Junction -Path "$env:APPDATA\rune-opencode\plugins\session-time" -Target "$PWD\gui"
```

Then open **Settings › Extensions › Plugins** (or restart Desktop) and allow
**Session time**.

## Notes

- `/time` shows the timeline for the session you are currently in.
- The sidebar block uses `append`, so it appears after the built-in Context/MCP panels.
- Plugin edits hot-reload: the plugin is rebuilt on reconciliation, no TUI restart needed.

## License

MIT. Original work copyright (c) 2026 LazyGatto; see [LICENSE](LICENSE).
