// opencode-session-time for OpenCode Desktop: the session's timings on one line, as the TUI's
// sidebar shows them. When the session started, the last user message, the last thought (how
// many phases and their total time this turn), the last reply (and how long that step took),
// and the current turn's stopwatch. The line sits above the composer, in a strip at the bottom
// of the window, or both (Settings › Plugins). Click it to switch between clock times and ages.
//
// It reads the session's newest messages from the server when Desktop says they changed, keeps
// only the few facts it needs from each step (`timings.summarize`), and after the first read
// asks only for the newest steps. Every request is a GET, so it needs no capability.
const plugin = require("@opencode/plugin")
const ui = require("@opencode/ui")
const timings = require("./timings")

// Steps read again on every change once a session is known; the step in progress is among them.
const NEWEST = 3
// Steps per page while catching up, and how many pages one read may take.
const PAGE = 10
const PAGES = 5
// Steps and sessions kept between reads.
const KEEP_STEPS = 300
const KEEP_SESSIONS = 8
// Seconds between reads while a turn runs, and while it doesn't.
const BUSY_GAP = 2
const IDLE_GAP = 0.25
// The most a failing read waits before the next try, in seconds.
const MAX_BACKOFF = 60

// Where the line shows: above the composer, in a strip at the bottom of the window, or both.
const PLACES = Object.freeze([
  { value: "composer", label: "Above the composer" },
  { value: "bottom", label: "Bottom strip" },
  { value: "both", label: "Both" },
])

// Above the composer: wraps onto a second line when the window is narrow.
const LINE = Object.freeze({
  w: "full",
  gap: 14,
  align: "center",
  wrap: true,
  px: 12,
  label: "Session timings",
})
// The bottom strip: one line at the window's trailing edge, as a status bar (and as OpenCode
// Quota's strip) draws.
const STRIP = Object.freeze({
  w: "full",
  h: 26,
  gap: 14,
  align: "center",
  justify: "end",
  clip: true,
  px: 12,
  label: "Session timings",
})
const TEXT = Object.freeze({ size: 12, lineHeight: 17.4, noWrap: true, tabular: true })
const STOPWATCH = Object.freeze({ gap: 4, align: "center", help: "This turn" })

module.exports = plugin.defineWindow((ctx) => {
  const Sessions = ctx.GetService("Sessions")
  const Server = ctx.GetService("Server")
  const Store = ctx.GetService("Store")
  const I18n = ctx.GetService("I18n")

  /** Whether moments read as ages ("3m ago") instead of clock times, in every window. */
  const mode = Store.Value("view", { relative: false })
  /** Where the line shows, one of `PLACES`. */
  const placement = Store.Value("placement", "composer")
  const changed = ctx.CreateSignal()

  function place() {
    const value = placement.Get()
    return PLACES.some((p) => p.value === value) ? value : "composer"
  }

  /**
   * The local UTC offset at `ms`, in milliseconds, from the app's own time zone name for that
   * moment (`GMT+2`). The script engine's local time can't be trusted to know the zone on
   * every system, so this asks the host, once per hour of time it is asked about.
   */
  const offsets = new Map()
  function offsetAt(ms) {
    const hour = Math.floor(ms / 3_600_000)
    let offset = offsets.get(hour)
    if (offset === undefined) {
      offset = timings.parseOffset(I18n.Date(hour * 3_600_000, "timeZone"))
      if (offset === undefined) {
        const minutes = new Date(ms).getTimezoneOffset()
        offset = Number.isFinite(minutes) ? -minutes * 60_000 : 0
      }
      if (offsets.size > 64) offsets.clear()
      offsets.set(hour, offset)
    }
    return offset
  }

  /** Per session (`server \n id`), most recently used last: what its reads found. */
  const caches = new Map()
  /** What the line shows (`{ sessionId, line }`), and its fingerprint. */
  let shown = null
  let shownKey = ""
  let disposed = false
  ctx.Disposing.Connect(() => {
    disposed = true
  })

  function keyOf(session) {
    return `${session.serverId || ""}\n${session.id}`
  }

  function cacheFor(session) {
    const key = keyOf(session)
    let cache = caches.get(key)
    if (cache) {
      caches.delete(key)
    } else {
      cache = {
        user: null,
        steps: [],
        complete: false,
        timings: null,
        version: undefined,
        read: false,
        reading: false,
        readAt: 0,
        failures: 0,
      }
    }
    caches.set(key, cache)
    while (caches.size > KEEP_SESSIONS) caches.delete(caches.keys().next().value)
    return cache
  }

  async function list(session, query) {
    const path = `/api/session/${Server.EncodeUri(session.id)}/message?${query}`
    const res = await Server.RequestAsync("GET", path, undefined, {
      server: session.serverId || undefined,
      directory: session.directory || undefined,
      timeout: 30,
    })
    if (!res || !res.ok || !res.json || !Array.isArray(res.json.data)) {
      throw new Error((res && res.error) || `HTTP ${res ? res.status : 0}`)
    }
    return { data: res.json.data, next: (res.json.cursor && res.json.cursor.next) || undefined }
  }

  /** A first read can stop once it is past the current turn and has a reply and a thought. */
  function enough(user, steps) {
    const oldest = steps[steps.length - 1]
    if (!oldest || oldest.created >= (user ? user.created : 0)) return false
    return (
      steps.some((step) => step.completed && step.hasText) && steps.some((step) => step.reasoning.length > 0)
    )
  }

  async function read(session, cache) {
    const users = await list(session, "type=user&order=desc&limit=1")
    const last = users.data[0]
    const user = last && last.time && last.time.created ? { created: last.time.created } : null

    const known = new Set(cache.steps.map((step) => step.id))
    const fetched = []
    let cursor
    let overlap = false
    let exhausted = false
    for (let page = 0; page < PAGES; page++) {
      const limit = page === 0 && known.size > 0 ? NEWEST : PAGE
      // A cursor carries its order, and the server refuses both together.
      const res = await list(
        session,
        `type=assistant&limit=${limit}&${cursor ? `cursor=${Server.EncodeUri(cursor)}` : "order=desc"}`,
      )
      for (const message of res.data) {
        if (!message || !message.id) continue
        if (known.has(message.id)) overlap = true
        fetched.push(timings.summarize(message))
      }
      cursor = res.next
      if (!cursor || res.data.length < limit) {
        exhausted = true
        break
      }
      if (overlap || (known.size === 0 && enough(user, fetched))) break
    }

    let steps
    let complete
    if (known.size > 0 && !overlap && !exhausted) {
      // More changed than a read reaches: start over from what this one found.
      steps = fetched
      complete = false
    } else {
      const ids = new Set(fetched.map((step) => step.id))
      // A kept step newer than the oldest one read, but not read, is gone (a revert).
      const floor = exhausted
        ? -Infinity
        : fetched.length > 0
          ? fetched[fetched.length - 1].created
          : Infinity
      const byId = new Map()
      for (const step of cache.steps) if (ids.has(step.id) || step.created <= floor) byId.set(step.id, step)
      for (const step of fetched) byId.set(step.id, step)
      steps = [...byId.values()].sort((a, b) => b.created - a.created)
      complete = exhausted || (overlap && cache.complete)
    }
    if (steps.length > KEEP_STEPS) {
      steps = steps.slice(0, KEEP_STEPS)
      complete = false
    }

    const since = user ? user.created : 0
    const oldest = steps[steps.length - 1]
    const partial = !!user && !complete && !(oldest && oldest.created < since)
    cache.user = user
    cache.steps = steps
    cache.complete = complete
    cache.timings = timings.compute(user, steps, partial)
    cache.read = true
  }

  function routed() {
    const session = Sessions.Routed()
    return session && session.id ? session : null
  }

  function maybeRead(session) {
    const cache = cacheFor(session)
    if (cache.reading || (cache.read && cache.version === session.messagesVersion)) return
    const wait = Math.max(
      session.busy ? BUSY_GAP : IDLE_GAP,
      cache.failures > 0 ? Math.min(MAX_BACKOFF, 2 ** cache.failures) : 0,
    )
    if (Date.now() - cache.readAt < wait * 1000) return
    const version = session.messagesVersion
    cache.reading = true
    task.spawn(async () => {
      try {
        await read(session, cache)
        cache.version = version
        cache.failures = 0
      } catch (error) {
        // The next tick tries again, later after each failure in a row.
        cache.failures++
      } finally {
        cache.reading = false
        cache.readAt = Date.now()
      }
      if (!disposed) update()
    })
  }

  /** Works out the line for the routed session, and redraws only when its text changes. */
  function update() {
    const session = routed()
    let next = null
    if (session) {
      maybeRead(session)
      const cache = caches.get(keyOf(session))
      const t = cache && cache.timings
      if (t && (t.user || cache.steps.length > 0)) {
        const now = Date.now()
        const line = timings.items(t, session.created, {
          relative: !!mode.Get().relative,
          now,
          clock: (ms) => timings.clock(ms, offsetAt, now),
          busy: !!session.busy,
        })
        next = { sessionId: session.id, line }
      }
    }
    const key = next ? `${next.sessionId}\n${JSON.stringify(next.line)}` : ""
    if (key === shownKey) return
    shown = next
    shownKey = key
    changed.Fire()
  }

  function toggle() {
    mode.Set({ relative: !mode.Get().relative })
    update()
  }

  // The stopwatch moves every second, ages at most once a minute; `update` redraws only when the
  // text changed, and reads happen only when the messages did.
  task.spawn(async () => {
    while (!disposed) {
      await task.wait(1)
      update()
    }
  })
  Sessions.RoutedChanged.Connect(() => update())
  // This fires as replies stream in: start a read if one is due, and leave drawing to the tick.
  Sessions.Changed.Connect((session) => {
    const current = routed()
    if (current && session && session.id === current.id) maybeRead(current)
  })
  mode.Changed.Connect(() => update())
  placement.Changed.Connect(() => changed.Fire())
  update()

  /** The line's content in `frame` (`LINE` or `STRIP`), or null when it has nothing for `sessionId`. */
  function build(frame, sessionId) {
    if (!shown || shown.sessionId !== sessionId) return null
    const children = shown.line.items.map((item) =>
      ui.rich(
        [
          { text: item.label, color: "text-weak" },
          " ",
          { text: item.value, color: "text-base" },
          item.detail ? { text: ` · ${item.detail}`, color: "text-weak" } : null,
        ],
        TEXT,
        { key: item.key },
      ),
    )
    if (shown.line.stopwatch) {
      // Above the composer the stopwatch sits at the far end; the strip keeps it all there.
      if (frame === LINE) children.push(ui.spacer({ key: "gap" }))
      children.push(
        ui.row(STOPWATCH, { key: "stopwatch" }, [
          ui.icon("stopwatch", { size: 12, color: "icon-weak" }),
          ui.text(shown.line.stopwatch, TEXT, { color: "text-base" }),
        ]),
      )
    }
    const relative = !!mode.Get().relative
    return ui.row(frame, { onPress: toggle, help: relative ? "Show clock times" : "Show ages" }, children)
  }

  ctx.AddSlot({
    id: "line",
    at: "composer.before",
    // Above other plugins' content there, so a strip meant to sit on the composer still does.
    order: -10,
    render: (view, props) => {
      if (!props || props.draft || !props.sessionId || place() === "bottom") return null
      return view.Memo("line", `${props.sessionId}:${changed.Version()}`, () => build(LINE, props.sessionId))
    },
  })

  ctx.AddSlot({
    id: "strip",
    at: "window.bottom",
    render: (view, props) => {
      if (!props || !props.sessionId || place() === "composer") return null
      return view.Memo("strip", `${props.sessionId}:${changed.Version()}`, () =>
        build(STRIP, props.sessionId),
      )
    },
  })

  ctx.AddSetting({
    id: "placement",
    title: "Where session timings show",
    description: "Above the composer, in a strip at the bottom of the window, or both",
    keywords: "session time timings stopwatch composer bottom strip status",
    // Three labeled buttons rather than a dropdown: every choice shows, with no menu to open.
    render: (view) =>
      view.Memo("placement", `${placement.Version()}`, () =>
        ui.segmented({
          key: "session-time-placement",
          showLabels: true,
          value: place(),
          items: PLACES.map((p) => ({ id: p.value, label: p.label })),
          onChange: (event) => {
            if (event && PLACES.some((p) => p.value === event.value)) placement.Set(event.value)
          },
        }),
      ),
  })

  ctx.AddCommand({
    id: "placement",
    title: "Session time: Move the timings",
    description: "Above the composer, then the bottom strip, then both",
    keywords: "session time timings stopwatch composer bottom strip status",
    run: () => {
      const at = PLACES.findIndex((p) => p.value === place())
      placement.Set(PLACES[(at + 1) % PLACES.length].value)
    },
  })
})
