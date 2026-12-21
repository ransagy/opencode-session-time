// Session timings for OpenCode Desktop, worked out as the TUI's sidebar does (`src/tui.tsx`),
// from a session's last user message and its newest assistant steps. No host calls here, so it
// also runs under plain Node.

const pad = (n) => String(n).padStart(2, "0")

/** `mm:ss`, or `h:mm:ss` from an hour on. */
function stopwatch(ms) {
  if (ms === undefined || ms < 0) return "-"
  const total = Math.floor(ms / 1000)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`
}

/** A duration: `850ms`, `12.4s`, `3m05s`, `2h10m`, `1d03h`. */
function durMs(ms) {
  if (ms < 1000) return `${ms}ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`
  const minutes = Math.floor(ms / 60_000)
  const seconds = Math.floor((ms % 60_000) / 1000)
  if (minutes < 60) return `${minutes}m${pad(seconds)}s`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h${pad(minutes % 60)}m`
  return `${Math.floor(hours / 24)}d${pad(hours % 24)}h`
}

/**
 * A relative age in its largest whole unit, from minutes up: `just now`, `3m ago`, `2h ago`,
 * `5d ago`, `2w ago`, `3mo ago`, `1y ago`. It changes at most once a minute.
 */
function ago(ms, now) {
  if (!ms) return "-"
  const seconds = Math.max(0, Math.floor((now - ms) / 1000))
  if (seconds < 60) return "just now"
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d ago`
  if (days < 30) return `${Math.floor(days / 7)}w ago`
  if (days < 365) return `${Math.floor(days / 30)}mo ago`
  return `${Math.floor(days / 365)}y ago`
}

/**
 * A UTC offset in milliseconds from a short zone name such as `GMT+2`, `GMT-07:00`, `UTC+5:30`
 * or `UTC`, or undefined for anything else (a localized name).
 */
function parseOffset(text) {
  const match = /^(?:GMT|UTC)(?:([+\u2212-])(\d{1,2})(?::?(\d{2}))?)?$/.exec(String(text || "").trim())
  if (!match) return undefined
  if (!match[1]) return 0
  const minutes = Number(match[2]) * 60 + Number(match[3] || 0)
  if (minutes > 18 * 60) return undefined
  return (match[1] === "+" ? 1 : -1) * minutes * 60_000
}

/**
 * A moment as the TUI writes it, in 24-hour local time: `17:43:12` today, `23.10, 16:27:31`
 * another day. `offsetAt(ms)` is the local UTC offset in milliseconds at that moment.
 */
function clock(ms, offsetAt, now) {
  if (!ms) return "-"
  const local = new Date(ms + offsetAt(ms))
  const time = `${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}:${pad(local.getUTCSeconds())}`
  const today = new Date(now + offsetAt(now))
  const sameDay =
    local.getUTCFullYear() === today.getUTCFullYear() &&
    local.getUTCMonth() === today.getUTCMonth() &&
    local.getUTCDate() === today.getUTCDate()
  return sameDay ? time : `${pad(local.getUTCDate())}.${pad(local.getUTCMonth() + 1)}, ${time}`
}

/**
 * What the line needs from one assistant step (one message of type `assistant`). A finished step
 * never changes, so the caller keeps these instead of the messages, which carry tool output.
 */
function summarize(message) {
  const time = (message && message.time) || {}
  const created = time.created || 0
  let activity = Math.max(created, time.streamed || 0, time.completed || 0)
  const reasoning = []
  let hasText = false
  for (const part of (message && message.content) || []) {
    if (!part) continue
    const t = part.time
    if (t) activity = Math.max(activity, t.created || 0, t.ran || 0, t.completed || 0)
    if (part.type === "reasoning" && t && t.created)
      reasoning.push({ created: t.created, completed: t.completed })
    if (part.type === "text" && typeof part.text === "string" && part.text.trim()) hasText = true
  }
  return { id: message.id, created, completed: time.completed, activity, reasoning, hasText }
}

/** Total time and count of reasoning phases across `steps`, and when the newest one started. */
function thinking(steps) {
  let count = 0
  let totalMs = 0
  let last = 0
  for (const step of steps) {
    for (const phase of step.reasoning) {
      count++
      if (phase.created > last) last = phase.created
      if (phase.completed && phase.completed >= phase.created) totalMs += phase.completed - phase.created
    }
  }
  return count > 0 ? { at: last, count, ms: totalMs } : null
}

/**
 * The timings of a session: `user` is its last user message (`{ created }`) or null, `steps` its
 * newest assistant steps as `summarize` returns them, newest first.
 *
 * - `thought`: the reasoning phases since the last user message; before the current turn has
 *   any, the newest earlier step that had some (as the TUI's sidebar keeps the last one shown).
 * - `reply`: the newest finished step with text, and how long that step took.
 * - `turn`: the current turn, from its first step to its latest activity; `waiting` once a user
 *   message has no step after it yet. With `partial` (the steps read do not reach back to the
 *   user message), the turn starts at the user message instead.
 */
function compute(user, steps, partial) {
  const since = user ? user.created || 0 : 0
  const turnSteps = steps.filter((step) => step.created && step.created >= since)

  let thought = thinking(turnSteps)
  if (!thought) {
    const earlier = steps.find((step) => step.created < since && step.reasoning.length > 0)
    if (earlier) thought = thinking([earlier])
  }

  const replyStep = steps.find((step) => step.completed && step.hasText)
  const reply = replyStep
    ? {
        at: replyStep.completed,
        ms:
          replyStep.created && replyStep.completed >= replyStep.created
            ? replyStep.completed - replyStep.created
            : undefined,
      }
    : null

  let turn = null
  if (turnSteps.length > 0) {
    const newest = turnSteps[0]
    const first = turnSteps[turnSteps.length - 1]
    let last = first.created
    for (const step of turnSteps) last = Math.max(last, step.activity)
    const start = partial && since ? since : first.created
    turn = { start, last, completed: newest.completed !== undefined }
  } else if (user) {
    turn = { waiting: true }
  }

  return { user: user ? user.created || 0 : 0, thought, reply, turn }
}

/** The turn stopwatch: ticking while `busy`, else the finished turn's length. */
function elapsed(turn, busy, now) {
  if (!turn) return undefined
  if (turn.waiting) return "00:00"
  const running = busy || (busy === undefined && !turn.completed)
  return stopwatch((running ? now : turn.last) - turn.start)
}

/**
 * The line's items, left to right: `{ label, value, detail }`, plus the stopwatch. `clock(ms)`
 * writes a moment as a clock time; with `relative`, moments read as ages instead.
 */
function items(timings, started, options) {
  const { relative, now, clock, busy } = options
  const when = (ms) => (relative ? ago(ms, now) : clock(ms))
  const out = []
  if (started) out.push({ key: "started", label: "Started", value: when(started) })
  if (timings.user) out.push({ key: "user", label: "User", value: when(timings.user) })
  if (timings.thought) {
    const t = timings.thought
    out.push({
      key: "thought",
      label: t.count > 1 ? `Thought ×${t.count}` : "Thought",
      value: when(t.at),
      detail: durMs(t.ms),
    })
  }
  if (timings.reply) {
    const r = timings.reply
    out.push({
      key: "reply",
      label: "Reply",
      value: when(r.at),
      detail: r.ms === undefined ? undefined : durMs(r.ms),
    })
  }
  return { items: out, stopwatch: elapsed(timings.turn, busy, now) }
}

module.exports = { stopwatch, durMs, ago, parseOffset, clock, summarize, compute, elapsed, items }
