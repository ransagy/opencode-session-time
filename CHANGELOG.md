# Changelog

## Unreleased

- OpenCode Desktop (experimental, `gui/`): the sidebar's timings on one line, above the
  composer, in a strip at the bottom of the window, or both (a setting, and a palette
  command that steps through them): `Started`, `User`, `Thought ×N · total`,
  `Reply · duration`, and the turn stopwatch on the right. Times are 24-hour local clock
  times as in the TUI; click the line to switch to minute-granular ages and back (kept).
  It reads the session's newest messages only when Desktop reports a change, keeps a few
  facts per step, and needs no permissions. The package exports it as `./gui-experimental`:
  list the clone in the global `opencode.json` for both parts (see the README).

## 0.5.0 — 2026-11-23

- Sidebar timestamps toggle: click any timestamp row (`Started`, `User`, `Thought`, `Reply`)
  to flip the whole block between absolute clock time and relative ages; click again to
  switch back. Relative ages are fine-grained below one hour (`45s ago` · `40m34s ago` ·
  `3h12m ago` · `5d ago` · `2mo ago`) and tick every second — the sidebar values come from a
  memo that depends on the plugin's 1s tick. The mode persists in durable storage (global for
  the install, survives TUI restarts).
- The `/time` popup keeps absolute timestamps (a timeline reads better as clock times).


## 0.4.0 — 2026-11-11

- Redesigned sidebar: **Session** block (start time + request/step counters) and **Last answer**
  block (input, thought ×N + total, reply + duration, tool/MCP counts with per-tool breakdown).
- Two-tone rendering (values base, labels muted) via StyledText tags.
- Session counters computed once via full pagination, then refreshed from the message window.

## 0.3.4 — 2026-11-11

- Fix: aggregated thought duration was never shown — `dur(0, totalMs)` hit the
  `!start` guard and returned undefined. Added `durMs()` for precomputed durations.

## 0.3.3 — 2026-11-11

- `thought` row now aggregates all reasoning phases since the last user input:
  `thought ×N · <total duration>` (single phase stays `thought · <duration>`).

## 0.3.2 — 2026-11-11

- Sidebar `Session Timings` again shows plain timestamps/durations refreshed on data events.
  The ticking `x ago` ages are removed: the TUI repaints on activity, not every second
  while idle, so live ages froze and misled.

## 0.3.1 — 2026-11-11

- Clicking the prompt-footer timer opens the `/time` timeline popup (the popup itself is mouse-friendly: click, scroll).
- Reset the prompt-footer stopwatch to `00:00` when a new user message is waiting for its first
  assistant step, instead of continuing the previous turn's value. (contributed by [@ransagy](https://github.com/ransagy))
- Package metadata points back at the upstream repository. (contributed by [@ransagy](https://github.com/ransagy))

## 0.3.0 — 2026-11-08

- `/time` is now a palette-style popup (`dialog.select`): searchable timeline with the
  newest turns first, `ctrl+n`/`ctrl+p` navigation, `ctrl+a` to close. Replaces the
  session panel.
- Each timeline row previews the text reply. **Enter** opens a per-turn details card
  (timing, agent, model, tokens, cost, finish reason, reply preview); **Esc** returns
  to the timeline, **Esc** again closes it.
- `xlarge` + `centered` dialog presentation for both popups.

## 0.2.2 — 2026-11-08

- `/time` is now a toggle: a repeated command closes the panel
  (`context.ui.panel.current()` + `panel.close()`).

## 0.2.1 — 2026-10-27

- Sort `Session Timings` rows oldest to newest so the sidebar always shows the
  sequence of events; rows without a timestamp stay at the bottom.

## 0.2.0 — 2026-10-24

- Rename the sidebar block to `Session Timings`.
- Show session start, last user input, last model thought, and last model reply.
- Add relative ages (`just now`, `3m ago`, `2d ago`) that refresh every second.
- Add seconds to timestamps; same-day timestamps omit the date.
- Show thought and reply durations in the sidebar.
- Prompt footer now shows current-turn elapsed time (`⏱ MM:SS`), anchored to the first
  assistant step after the last user input and frozen when the turn completes. Falls
  back to the last user input time when the turn start is outside the loaded window.
- Backfill last user input, last text reply, and last thought from the API when they
  are outside the loaded message window; long tool-only runs no longer show `—`.
- Persist per-session timestamps in durable storage so the sidebar survives TUI
  restarts and crashes.
- Make live refresh event-driven with a 1s minimum interval, a 5s running fallback,
  and a final idle sync.
- `/time` panel now lists assistant turns only and includes turn durations.

## 0.1.1 — 2026-10-11

- Fix: explicit `@jsxImportSource @opentui/solid` (pragma + tsconfig) — the plugin loader
  compiles published packages with the React JSX runtime by default, which broke loading.
## 0.1.0 — 2026-10-11

- Wall clock in the prompt footer (`prompt.footer.status`).
- Sidebar block `Session`: `DD.MM, HH:mm started` / `DD.MM, HH:mm last answer`
  (`sidebar.content`, updates on data events).
- `/time` command: timeline panel with every turn's start/end time, agent and model.
