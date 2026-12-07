# dsh-hive-panel — protocol specification

Status: 0.3.0, verified against DSH 0.2.2-rc.5.

This document is normative for the browser/host contract of the plugin. It is written
for maintainers: user documentation is [README.md](README.md) and
[README.zh-CN.md](README.zh-CN.md) and deliberately omits these details. Rationale,
host-API evidence and the 0.2.2-rc.5 divergences are recorded in
[docs/DESIGN.md](docs/DESIGN.md).

## 1. Package contract

| Field | Value | Meaning |
| --- | --- | --- |
| `name` | `dsh-hive-panel` | Also the browser module id: the loader factory id must equal it |
| `type` | `module` | ESM host half |
| `exports["."]` | `./lib/index.js` | Cordis host plugin (`name`, `inject`, `apply`) |
| `exports["./client"]` | `./lib/client.js` | Browser bundle served as the plugin client script |
| `dsh.bundle.patch` | `./cordis.patch.yml` | Inserts the host plugin entry (`id: hive-panel`) into the composition |
| `dsh.client.platform` | `web` | Only value DSH accepts for a client bundle |
| `dsh.client.inject` | conversation + locale client modules | Module-graph predecessors, not Cordis service dependencies |
| `dsh.compatibility.dsh` | `0.2.2-rc.5` | Host API generation this contract was verified against |

The browser bundle is a CJS-in-factory module:

```js
window.__ModuleLoader__.load({
  id: 'dsh-hive-panel',
  factory: (require) => ({ name, apply, inject }),
})
```

`require` resolves only platform seeds and already materialised modules; this plugin
requires `react` only.

## 2. Session resolution

Every request carries a `sessionId`. The browser never sends a filesystem path.

1. Live Session: `ctx.sessions.get(sessionId)` then
   `ctx.workingDirectory.get(session)` gives the effective cwd (including a `cd`).
2. Cold Session: `ctx.get('sessionPersistence').stat(sessionId).header.cwd` (falling
   back to `ctx.workingDirectory.defaultDirectory` when the header has no cwd) gives the
   project recorded at creation; a later `cd` is not visible until the Session resumes.
3. Neither: `400`, code `hive/session-unknown`.

## 3. Transport

The host half registers one exact same-origin Connection Fetch route:

- path: `/api/hive`
- methods: `GET`, `POST`
- request body: buffered

The DSH connection layer authenticates the request (session cookie, owner peer) before
the handler runs; the plugin opens no port and registers no raw HTTP server. There is no
separate dashboard service and no proxy.

Requests:

| Request | Response |
| --- | --- |
| `GET ?op=snapshot&sessionId=<id>` | `200` snapshot object (§4) |
| `GET ?op=actions&sessionId=<id>` | `200 { writable, autoQueen, actions, repo }` |
| `GET /api/status?sessionId=<id>` | `200 { at, repo, initialised, writable, queen, contract, counts:{ tasks:{ total, byState, byRole, warming }, events:{ total, kinds } }, supervisor:{ available, queens, waiting, repos }, binSource:{ hive:'config'|'path'|'npx', … }, cached }` — light top-bar read, no lane/board payload |
| `GET /api/tasks?sessionId=<id>&state=&cursor=&limit=` | `200 { items, total, cursor, hasMore, state, search }`; items never carry `lastRun` |
| `GET /api/events?sessionId=<id>&cursor=&kind=&limit=` | `200 { items, total, cursor, nextCursor, hasMore, kind }`; newest-first, incremental, always JSON. `before=<ISO>` instead returns `200 { count, before, total }` — the exact number of events strictly older than the instant (prune preview; invalid `before` is a JSON 400) |
| `POST /api/action` with `{ op, ids?, before? }` | `200 { at, repo, op, ok, total, okCount, failedCount, results:[{ id, ok, error?, removed? }], backup?, eventWritten }`; per-id failures never abort the rest |
| `POST ?op=action&name=<action>&sessionId=<id>` with a JSON body | `200` action envelope (§5) |
| unknown `op` | `400 { ok:false, error:{ code:'hive/unknown-op', message } }` |
| wrong method | `405` |
| invalid JSON body (op=action) | `400 { ok:false, code:2, stdout:'', stderr:'hive/invalid-body: …' }` |
| `repo` / `repoPath` / `cwd` parameter naming another repository | snapshot/actions: `400 { ok:false, error:{ code:'hive/foreign-repo', message } }`; action: `400 { ok:false, code:2, stdout:'', stderr:'hive/foreign-repo: …' }` |

`name=queen-on` and `name=queen-off` are accepted in read-only mode because they only
touch host memory.

**Token governance.** The queen prompt is assembled from the trusted invariants,
the repository scope line, the workspace role, and the exit hint. The full role
(workspace body included) is injected once per activation; every later assembly
uses `formatQueenSummary()`, bounded by `QUEEN_SUMMARY_MAX_CHARS = 8192` (the summary
is used only when it is actually shorter than the full role). `/queen on` re-arms
the full injection.
**Transport default.** The DSH renderer uses `/api/hive?op=...` for every read and
write by default: `snapshot`, `status`, `tasks`, `task`, `events`, `actions` via GET,
and `action`/`batch` via POST. The split routes (`/api/status`, `/api/tasks`,
`/api/events`, `/api/action`) are optional embedder optimisations: a renderer may
pass `directEventsUrl`/`directBatchUrl`, but a failed direct call silently retries the
legacy op and never shows a degraded badge. The op handlers reuse the exact split
handlers, so paging/after/kind/limit and the batch body/results contract are identical.
The DSH mount builds every op URL with `?op=...` and `&sessionId=`; the previous
query-less route construction with `&` produced plain-404 URLs such as
`/api/status&sessionId=...`.

**Route diagnostics.** Route registration is wrapped once per process: a rejected or
duplicate exact path is logged as `[hive-panel] route registration failed: {...}` and
does not abort the remaining routes; a final `[hive-panel v<version>] routes: [...]`
line lists every path with its methods/requestBody and ok/error. DSH returns plain
`404 not found` for an unregistered exact path (and for a method mismatch), so this
line distinguishes a stale/unmounted build from a duplicate-path failure.

**Malformed requests.** A request URL with malformed percent-encoding (or any
invalid URL) is answered with `400 { ok:false, error:{ code:'hive/invalid-request',
message } }` on every host route instead of throwing out of the fetch handler.
`op=action`, `/api/action` and the light read routes also fold unexpected bridge
exceptions into JSON (`hive/internal`, 500) so a failing action can never tear down
the route.
**Repository binding.** Every request is bound to the `sessionId` it names: the host
resolves that Session's cwd and never accepts a path from the client. A `repo`, `repoPath`
or `cwd` query/body parameter is allowed only when it resolves to the same repository root
(clients may echo the snapshot's `repo`); any other value — including a relative path that
escapes with `..` — is rejected with `hive/foreign-repo` before any shell command runs. The
action envelope carries that code in `stderr`, so the panel toast shows the reason.

**Split light read routes.** The panel paints the top bar from `/api/status` (counts +
host-service supervisor summary, no lane rows) and then loads `/api/tasks` and
`/api/events` pages independently instead of re-reading one big snapshot. All three
routes share a 2 s host-memory cache: an identical parameter set inside the window is
served without running the Hive CLI, and `/api/status` + `/api/tasks` share one
`hive-tasks list --json` result (one refs probe too, not one per route). `/api/events`
keeps a byte-offset tail cache: the file is parsed once, then only bytes appended since
the previous read are parsed; a half-written trailing line is retried on the next read.
The first `/api/status` never waits for a CLI: marker files answer `initialised`
synchronously, `counts.tasks` is `{ total:null, warming:true }`, and the shared task-list
warmup is a macrotask after the response (the next poll sees real counts). Contract refresh
is likewise deferred to a macrotask, so a queen activation on the first status/snapshot
request cannot pay the first-CLI spawn. Task list payloads (snapshot `tasks`/`lanePages` and
`/api/tasks`) never carry `lastRun`; the drawer reads it from the id-only
`GET ?op=task&id=<id>` detail envelope.
**Batch mutations.** `POST /api/action` (writable mounts only) accepts three ops:
`tasks-rm` runs `hive tasks rm <id>` once per id; `events-delete` removes events by the
`ts + kind + actor + task` identity (ids are `{ts,kind,actor,task}` objects or their JSON
array string), rewrites `.hive/events.jsonl` atomically via a temp file + rename and keeps
the previous file as `.hive/events.jsonl.bak`; `events-prune` runs
`hive-consensus events prune --before <ISO date-time>`. Results are per id
(`{ id, ok, error?, removed? }`), a failure is reported without skipping the remaining ids,
and every batch appends one `panel_batch` audit event. `tasks-move` is intentionally not
implemented. The route is bound to the Session cwd like every other read: `repo`/`repoPath`/
`cwd` parameters naming another repository are rejected with `hive/foreign-repo` before any
CLI runs, and a read-only mount returns `403 hive/read-only`.
**Parsed read cache.** `/api/status` and the snapshot keep a parsed-result cache keyed
by repository root and the `writable` (readonly vs read-write) mount. Its signature is
the current `refs/hive/v1/tasks` SHA (read directly from `.git`, loose or packed) plus
the `events.jsonl` size/mtime. An unchanged signature reuses the already-parsed task
rows, event rows, board/stats/roles values without spawning the Hive CLI or
deserialising JSON again; a changed SHA or events stat invalidates the entry and the
short TTL caches immediately. Repositories never share entries, and the readonly key
never reuses a read-write parsed entry.

**Bin resolution.** At mount the host probes every logical executable once and caches
the plan: `config.bins` (an explicit local override, absolute or PATH name) -> the Hive
CLI environment overrides (`HIVE_BIN`, `HIVE_TASKS_BIN`, `HIVE_RUN_BIN`, `MOC_BIN`,
`HIVE_CONSENSUS_BIN`) -> this package's **own dependency bins** (`node_modules/.bin` and
declared dependency package `bin` paths; the plugin declares `@d86e/hive`, `hive-tasks`,
`hive-runner`, `hive-consensus` and `merge-on-commit`, so a plain npm install ships the
CLIs) -> the user PATH -> `npx -y -p <package> …`. No absolute path is a product default:
a `/Users/...` bins map exists only as local profile config. `consensus` (`hive-consensus`)
is a first-class bin, used by `events-prune`. When the probe conclusively found no
dependency/PATH executable, spawns go straight to npx instead of paying a failing PATH
attempt on every call. The plan's source map is exposed as `/api/status` `binSource`
(`config` | `path` | `npx`).
**Event pages.** `/api/events` always answers `application/json`. An empty, missing,
negative or non-numeric `cursor` is clamped to 0 and returns the newest page; a cursor
past the end returns `{ items: [], hasMore: false }` instead of 404/500; non-finite
cursors never leak `Infinity`/null. `nextCursor` equals the newest consumed offset and
`hasMore` tells the frontend when to stop paging.
## 4. Snapshot

The snapshot is assembled from fixed CLI reads and file reads in the Session cwd and always
has exactly these top-level fields. Those CLI reads run concurrently (board, stats, mode,
roles and the shared task list in `Promise.all`), and the finished payload is cached for
2 s per Session/repo/queen-state; an in-window repeat returns the same payload without
touching the shell. Task rows in the snapshot omit `lastRun` (details are id-only).

```json
{
  "at": "2026-12-04T00:00:00.000Z",
  "repo": "/abs/repo",
  "initialised": true,
  "mode": { "mode": "free", "reason": "", "since": null },
  "board": [],
  "boardError": null,
  "tasks": [],
  "stats": {},
  "events": [],
  "writable": false,
  "queen": { "active": true, "source": "auto", "repo": "/abs/repo" },
  "contract": { "version": 1, "repoVersion": 1, "status": "current", "error": null },
  "roles": {
    "list": [
      { "name": "coder", "adapter": null, "model": null, "prompt": ".hive/roles/coder.md", "promptExists": true, "limit": 2 }
    ],
    "limits": { "coder": 2 },
    "error": null
  }
}
```

- `initialised` — the repository is Hive-initialised: either a ref under
  `refs/hive/v1` exists, **or** one of the files `hive init` writes is present —
  `.hive/roles.yaml` or `.hive/config.json`. `hive init` itself writes no git refs
  (the ref appears on the first board/mode/task write), so a refs-only check left a
  freshly initialised repository stuck on the init card; the marker files are equally
  authoritative. A successful `init` action therefore shows `initialised: true` on
  the very next snapshot, and the panel switches to the board immediately instead of
  waiting for that poll.
- `mode` — the parsed `refs/hive/v1/mode` document (`{ v, mode, reason, since }`), for
  example `{ "mode": "free" }`; `{ "mode": "free" }` when the ref cannot be read or
  parsed.
- `board`, `stats` — parsed JSON from the configured Hive binaries; `board` stays `[]`
  when the read fails and `stats` is `null` when the read yields no JSON.
- `tasks` — the parsed `hive-tasks list --json` array. Every task object is passed through
  with one added field, `lastRun`: `null`, or the record read from
  `<cwd>/.hive/runs/<id>.json` shaped
  `{ cardId, agent, startedAt, endedAt, status, output, exitCode?, commit?, sessionId?,
  agentName?, overlaps?, lessons? }`. `status` is `done`, `failed` or `running`;
  `overlaps` are hive-consensus announcements from other agents writing the same paths;
  `lessons` is the worker's memory-recall summary. The optional fields are omitted on
  legacy records, and a missing, malformed or unsafe record degrades to `null`.
- `boardError` — `null` when `hive board --json` ran and returned a JSON array;
  otherwise a one-line diagnostic naming the failure ("did not run", timeout, exit
  status with the CLI stderr, or malformed JSON). `board` stays `[]` in that case,
  so consumers can distinguish "nobody is working" from "the board CLI did not run".
- `events` — the newest 80 lines of `<cwd>/.hive/events.jsonl`, newest first.
- `writable` — the plugin configuration (`false` by default).
- `contract` — repository contract tracking for plugin upgrades: `{ version, repoVersion,
  status, error }`. `version` is the plugin's `CONTRACT_VERSION`, `repoVersion` is what
  `<cwd>/.hive/contract.json` records (null when absent), and `status` is `unknown` |
  `current` | `refreshing` | `failed` | `skipped`; `error` carries the failed
  `hive init --force` diagnostic. This is a diagnostic field only: no prompt or action fails
  because of it, and there is no UI element for it.
- `queen` — current host-memory queen mode for this Session: `active` is a boolean,
  `source` is `"auto"` (snapshot auto-activation), `"manual"` (`init`, `queen-on`,
  `/queen on`) or `null` (inactive), and `repo` repeats the resolved Session cwd.
  The field is always present on a `200` snapshot.
- `roles` — the settings roles view. `list` is `hive roles list --json` normalized to
  `{ name, adapter: string|null, model: string|null, prompt: string|null,
  promptExists: boolean, limit: number|null }`; `limits` is the persisted
  `<cwd>/.hive/limits.json` map (`role -> 0..999`); `error` is `null` or a
  diagnostic string (CLI failure, malformed roles output, malformed limits file).
  `limit` is `null` when the file has no entry — effective limits (config fallback,
  runtime counts) are exposed by the hive-runner supervisor status endpoint instead.
  A successful `roles-add` shows up here on the next poll.
- An uninitialised repository (no ref and no `.hive/roles.yaml`/`.hive/config.json`)
  returns the same shape after only the `refs/hive/v1` probe and the events read:
  `board` is `[]`, `tasks` is `[]`, `stats` is `null`, `boardError` is `null`, and
  `roles` is `{ list: [], limits: {}, error: null }`; `queen` may still be active
  there after an explicit activation.

## 5. Action envelope

```json
{ "ok": true, "code": 0, "stdout": "", "stderr": "" }
```

- A nonzero CLI exit maps to `ok:false` with the same envelope, the CLI's exit code and
  HTTP `400`.
- Host-side failures (unknown action, invalid argument, unknown Session) use `code: 2`
  and start `stderr` with a stable `hive/<code>: ` prefix, e.g.
  `hive/session-unknown: no live or stored Session "…"`, `hive/unknown-action: …`,
  `hive/invalid-argument: …`. The two host-memory queen actions never spawn a command:
  they fail with `400` only when the Session cannot be resolved, and with
  `500 hive/queen-unavailable` when the queen controller is missing.
- In read-only mode a mutating action returns `403` with
  `{ ok:false, code:2, stdout:'', stderr:'read-only: hive-panel writable=false' }` and
  spawns nothing.

## 6. Action catalog

Actions: `init add plan claim done fail retry renew mode learn recall verdict run
commit doctor gc roles-add roles-remove remove watch-add watch-rm watch-list` (22
allowlisted actions) plus the host-memory actions `queen-on` and `queen-off` (24
names in the `op=actions` catalog).
`plan` is the only action that sends `--max-cards`: the host builds
`hive-run plan --goal <goal> --max-cards <n>`, with `n` defaulting to 50; `0` means
no limit and is forwarded unchanged, and `apply: true` appends `--apply` for the
write pass. `gc` runs `hive gc --archive --before <ISO> --keep-events-mb 4`, where
`ISO = now - beforeDays * 86400s` (default 90 days, 1..3650); a successful envelope
adds `archivedTasks`, `archivedEventsBytes` and `keptTasks` parsed from the output,
and a refusal (for example claimed tasks) keeps the CLI's readable message in
`stderr`/`error`. Watch actions map to `hive watch add --name <name> --repo <repo>
--ref <ref> --paths <a,b> [--create-tasks]`, `hive watch rm --name <name>` and
`hive watch list --json`; `watch-list` exposes the parsed `watches` array and watch
failures keep the CLI's readable message.

### 6.1 `roles-add`

`POST ?op=action&name=roles-add&sessionId=<id>` with JSON body:

```json
{ "name": "reviewer", "adapter": "claude", "model": "claude-x", "description": "Reviews pull requests" }
```

Maps to `hive roles add <name> [--adapter <adapter>] [--model <model>]
[--description <text>]` in the Session cwd through the shell seam (argv tokens,
single-quoted; no shell interpolation).

- `name` (required) — `^[a-z][a-z0-9-]{1,31}$` (2–32 chars).
- `adapter` (optional) — one of `dsh`, `claude`, `codex`; omitted keeps the CLI
  default (`dsh`).
- `model` (optional) — `^[A-Za-z0-9._:-]{1,64}$`.
- `description` (optional) — free-form responsibility text, at most **2000**
  characters; `""`, `null` and an omitted field all mean "not provided" and emit no
  `--description` token. Longer values or non-strings are rejected with `400`
  `hive/invalid-argument`. When present it is passed as one argv token, so spaces,
  quotes and hyphens are preserved literally (the hive CLI trims it and writes it under
  `## Contract` in `.hive/roles/<name>.md`; an empty `--description` would itself be a
  CLI error, which is why the host omits the flag instead).
- `--force` is never sent: an existing role makes the CLI exit `2` with
  `role "<name>" already exists; use --force to update it` on stderr, which the action
  envelope returns unchanged (`ok:false`, `code:2`, that stderr).
- Success: `200 { ok:true, code:0, stdout:"added role …\nwrote .hive/roles/<name>.md\n",
  stderr:"" }`; the new role appears under snapshot `roles.list` on the next poll.
  Mutating action: requires `writable: true`, otherwise `403` read-only.

### 6.2 `remove`

`POST ?op=action&name=remove&sessionId=<id>` with JSON body:

```json
{ "id": "auth-takes-an-object-dea2" }
```

Maps to `hive tasks rm <id>` in the Session cwd: the `hive` router forwards `tasks` to
hive-tasks (`bin: 'hive'`, argv `['tasks', 'rm', <id>]`), through the same shell seam.

- `id` (required) — `^[a-z0-9][a-z0-9-]{1,63}$`. The rule is deliberately stricter than
  the general task id space (`ID_RE`) because this action is destructive.
- `--force` is never sent. A claimed task is refused by the CLI (exit `2`, stderr
  `task … is claimed by …; release or reopen it first, or use --force`), and the CLI
  stderr reaches the panel unchanged as `ok:false, code:2`. A second delete reports
  `no such task` the same way: the action never silently succeeds twice.
- Success: `200 { ok:true, code:0, stdout:"<id>  deleted  [<state>]  <title>\n", stderr:"" }`.
  The task disappears from the next snapshot poll. Mutating action: requires
  `writable: true`, otherwise `403` read-only.

### 6.3 `roles-remove`

`POST ?op=action&name=roles-remove&sessionId=<id>` with JSON body:

```json
{ "name": "reviewer" }
```

Maps to `hive roles rm <name>` in the Session cwd through the shell seam (argv tokens,
single-quoted). It drops the role from `.hive/roles.yaml`; the CLI keeps the contract
file `.hive/roles/<name>.md` and says so on stdout.

- `name` (required) — `^[a-z][a-z0-9-]{1,31}$` (2–32 chars); anything else is a
  `400 hive/invalid-argument` before execution.
- Neither `--force` nor `--keep-file` is ever sent, so the CLI owns every decision.
  A missing role is a normal CLI refusal: exit `2` with
  `hive roles: role "<name>" not found in .hive/roles.yaml` on stderr, returned
  unchanged as `{ ok:false, code:2, stdout:"", stderr:<that text> }`.
- The host does not pre-check in-flight work or limits: `hive roles rm` itself does not
  inspect tasks, so deletion succeeds while tasks still name the role (they keep their
  `role` field; the supervisor simply has no definition/limit entry for it). A stale
  `<role>` key can remain in `.hive/limits.json`; this action does not edit that file.
- Success: `200 { ok:true, code:0, stdout:"removed role <name> from .hive/roles.yaml\n
  kept .hive/roles/<name>.md (pass --keep-file to silence)\n", stderr:"" }`.
  The role disappears from snapshot `roles.list` on the next poll. Mutating action:
  requires `writable: true`, otherwise `403` read-only.

For every action the host builds one fixed command template. Each argument field is
validated (id, agent, ttl, sha, verdict, mode, integer ranges, string length, NUL) and
every token is single-quoted before it enters the shell seam:

```js
quote(value) = "'" + String(value).replaceAll("'", "'\\''") + "'"
command = [bin, ...argv].map(quote).join(' ')
```

In writable mode invalid input is rejected with `400` before execution; the read-only
`403` gate runs first. `bins` (`hive`, `tasks`,
`run`, `moc`; default executables `hive`, `hive-tasks`, `hive-run`, `moc`) come
only from trusted host configuration and must each be a single executable token: a PATH
name or an absolute path. The default for every key is its PATH name; a bare PATH name
that the shell cannot resolve is retried once as
`npx -y -p <published package> ... <bin>` (`hive` installs the whole toolchain so the
router can resolve its cores), and a configured absolute path is never replaced. When
both attempts fail, the error carries an install hint naming the package set and the
`bins.<key>` to set.

## 7. Execution

Every command runs through DSH's shell seam:

```js
const request = {
  command,
  workdir: cwd,
  timeoutMs,                 // 15 s git probe · 30 s snapshot read · 30 min action
  stdoutMaxBytes: 4 * 1024 * 1024,
  signal: request.signal,
}
request.sandboxPolicy = ctx.sandboxPolicy.resolve({ session })
const spec = ctx.shell.resolve(request)
const result = await (await ctx.shell.execute(spec)).result()
```

Bounds: the `refs/hive/v1` and `mode` git probes use 15000 ms, snapshot CLI reads
30000 ms and one action 30 minutes; `stdoutMaxBytes` is 4 MiB. `timeoutMs` overrides
the snapshot read bound and `actionTimeoutMs` the action bound; the probe bound is
fixed.

No `node:child_process` fallback exists: if `ctx.shell` is missing, `apply` throws
instead of bypassing the Session sandbox policy, credential scrubbing, timeout, output
cap and cancellation.

## 8. Queen mode

Queen mode is a per-Session, in-process switch. It never writes the repository and it
never appends Session events.

Activation:

1. **First prompt assembly (default, panel-independent).** The `hive:queen` section
   evaluates on every `ctx.systemPrompt.assemble()` with the Session's `agent`. While
   the Session is not active/suppressed and `autoQueen` is not `false`, a cwd that
   contains `.hive/roles/queen.md` auto-marks the Session (`source: "auto"`), injects
   the role + trusted invariants, and registers it with the supervisor. This is the
   path that keeps a restarted DSH, or a Session that never opened the panel, on the
   queen contract instead of a plain coding agent; only that Session's cwd is read.
   Worker Sessions are excluded so they keep their normal coding tools: the host asks
   the mounted supervisor's new `isWorkerSession(sessionId)` first (authoritative when
   it answers true); otherwise it falls back to
   `session.header.parentSession` equal to the registered queen Session id, or the
   durable subagent markers (`header.origin === "subagent"` / a positive
   `header.delegationDepth`). Card workers share the repository cwd and must never be
   auto-queened, injected with the "do not write code" contract, registered as the
   queen, or blocked from their write/edit/bash tools by the queen mutation guard.
2. **Snapshot auto (default).** Before returning a `200` snapshot, the host probes
   `refs/hive/v1` and the `hive init` marker files in the Session cwd. When the repo
   is initialised, `autoQueen` is not `false`, and the Session was not explicitly
   closed, an inactive Session is marked queen with `source: "auto"` (panel display,
   no prompt required). An already active Session is not rewritten.
3. **`init` action.** A successful `init` followed by the repo probe marks the
   Session with `source: "manual"`.
4. **`queen-on` action / `/queen on`.** Explicit activation; re-reads the role file
   and clears a previous explicit exit.

Deactivation:

- `/queen off` (calling Session only), `queen-off` action, or `agent/disposed`. The exit is
  persisted in the repository as `<repo>/.hive/queen-off` (`{ at, reason }`): startup and every
  auto-activation check (prompt assembly, snapshot, `init`) read it and then skip injection,
  supervisor registration and anomaly/checkpoint delivery. Only an explicit `/queen on` or
  the panel `queen-on` action clears the marker and reactivates. An explicit
  exit does more than stop the prompt injection: it asks the mounted supervisor to clear the
  queen registration for that repository (`clearQueenSession(repo)` / its documented alias,
  plus `stopDelivery(repo)` when present) so checkpoint and anomaly delivery stop; it
  interrupts the current turn through the live Agent (`cancel` / `abort` / `interrupt`) when
  the host supports it (otherwise the result and `queen.exit` say so explicitly); and it
  delivers a user-role stop message 「女王已退出，停止当前工作」 to the Session. The action
  envelope's `stdout` lists each step, and the snapshot's `queen.exit` carries
  `{ supervisor:{cleared,method,stoppedDelivery,error}, interrupted, interruptSupported,
  messageDelivered, notices }` for the panel to show the exit state.
- Exit is idempotent and explicit: the Session is remembered as suppressed, so neither
  prompt nor snapshot auto-activation turns it back on. `queen-on` / `/queen on` lifts it.
- Process restart forgets both activation and suppression (fail-safe).

Configuration: `autoQueen` on the plugin entry config, default `true`; when `false`
neither prompt assembly nor snapshots auto-activate, and only `init` / `queen-on` /
`/queen on` activate.

Runner registration: every successful activation (prompt auto, snapshot auto, `init`,
`queen-on` / `/queen on`) registers the Session id with the resident supervisor when one
is mounted (`ctx.get('hiveSupervisor').setQueenSession(id)`). Prompt auto-activation runs
the registration on the first assembly, so the supervisor is ready even when no panel is
open; registration is in-memory, idempotent and repeated on each activation/snapshot, so a
plugin restart restores it. The supervisor then parents task workers to that conversation.

Repository registration: the same registrar also adds the Session's cwd to the supervisor
(with `hiveSupervisor.addRepo(repo)`) so a repository that was never in
`config.repos` is still dispatched. It only runs when that cwd has
`.hive/roles/queen.md` (an initialised queen repository); `addRepo` is idempotent by
normalised path, so prompt assemblies, snapshots and init/queen-on may all repeat it
safely. The registration is deliberately **one-way**: `/queen off`, agent disposal,
plugin unload and process restart never remove it, and the supervisor's
`status().repos` list (what the panel's supervisor strip renders) shows the repository.
When the mounted supervisor predates `addRepo`, the repository step is skipped with a
log line and only the queen Session is registered.

Injection: a system-prompt section `hive:queen` (order 520) evaluated on each prompt
assembly with the Session's `agent`; it auto-activates from the agent's cwd on the first
assembly (see Activation 1), renders role + invariants for the marked Session and an empty
string for every other Session. It does not enter the conversation history.

Role text: `<cwd>/.hive/roles/queen.md`, prefixed with an "untrusted role file" label
naming the absolute source path, capped at 32768 characters and marked `[truncated]`
when cut; a built-in fallback is labelled when the file is missing. Between the label and the
workspace body the plugin always injects a **trusted invariants** block (`QUEEN_INVARIANTS`):
never call `subagent`/`subagent_fork`/`subagent_claude_code` or execution tools to implement;
never call `write`/`edit`/`apply_patch`/`bash`/`cua` or any other file-mutating or
command-executing tool; tasks and state use only `hive_*` tools; `claim`/`done`/`fail` are
worker actions the queen must not call; implementation is delegated to the supervisor. The
tool-boundary sentence is injected in English and Chinese, so a repository initialised by an
older `hive init` (whose role file predates this contract) gets it without re-running init.
Three more invariants ride the same block: **scope** (act only on this repository's summaries,
tasks, anomalies and worker Sessions; ignore every other repository), **tool calling under
the PTC preset** (the Hive tools may not be exposed directly — call them inside `run_code`
as `await tools.hive_*`, e.g. `await tools.hive_tasks({ action: "list" })`; not seeing a
directly exposed tool does not mean the tool is missing) and **task naming** (a title states
only the outcome itself, at most 40 characters, with no repository/stage prefix and no
numbering because the id carries it — the counterexample `ai/A5：…` is injected verbatim).
All are injected in English and Chinese.

A per-Session **repository scope line** follows the static invariants and names the absolute
root: "you may only operate on the repository rooted at `<cwd>`; reject and ignore every
hive_* call, task, card, digest, worker Session or supervisor request that names another
repository". Two Sessions in different repositories therefore receive different injected
contracts. When the mounted supervisor blocks a queen `hive_*` call for naming another
repository, it records `crossRepoBlocked` / `lastCrossRepoBlocked { tool, repo, cwd, at }`
in `/api/hive-runner?op=status`; the panel renders that rejection as a toast and in the
supervisor tooltip (tool, requested repo, allowed cwd), so the human sees the reason and not
only the backend refusal.
Goals become Hive tasks and the supervisor dispatches them; discussion creates tasks only when
the human asks to execute. The block is plugin-owned and cannot be overridden by the workspace file.
The fallback and the exit hint both carry the coordinator contract (fine-grained tasks,
acceptance commands, supervise/review/report, `hive-queen` skill) and never grant code-writing.

### 8.1 Contract refresh after a plugin upgrade

The plugin ships a contract generation (`CONTRACT_VERSION`, currently 1, independent of
the npm version). Every queen activation (prompt, snapshot, `init`, `queen-on`) also
checks `<cwd>/.hive/contract.json` (`{ version, updatedAt }`):

- only already-initialised repositories (refs or the `.hive/` markers) are considered;
- a missing, unreadable or malformed marker counts as an old version;
- when the recorded version is lower than `CONTRACT_VERSION`, the host runs
  `hive init --force` once per repository per host process, through `ctx.shell` with the
  configured `bins.hive` (fixed argv, no browser input, Session sandbox policy);
- success writes `{ version, updatedAt }`; failure is logged and never thrown into prompt
  assembly or an action — it only surfaces as snapshot `contract.status = "failed"` with
  `contract.error` (no prompt dialog, no toast, no new UI element);
- a current marker is skipped, and an explicit `init` action records the marker directly
  instead of running a second `hive init --force`; a failed refresh is not retried until
  the host process restarts.

## 9. Security invariants

- The browser cannot choose a command, cwd, executable, env or shell fragment.
- No request-scoped cwd comes from the client; the host derives it from the Session.
- Reads are always allowed; mutations require `writable: true`.
- Panel actions bypass DSH approval and are not written to the Session audit log; the
  boundary is the Session sandbox plus the host-side allowlist.
- The route is same-origin and owner-peer only (enforced by DSH's connection layer).

## 10. Compatibility

Host APIs used: `connection.fetch.register`, `sessions`, `workingDirectory`, `shell`,
`systemPrompt.section`, `commands.register` (and `agents` in the inject list), plus
`ctx.effect` and `ctx.on('agent/disposed')`. `sandboxPolicy`, `sessionPersistence`
and `hiveSupervisor` are optional and read through `ctx.get`. The supervisor contract
used here is `setQueenSession(sessionId)` plus the optional `addRepo(repo)` /
`hasRepo(repo)` / `isWorkerSession(sessionId)` from dsh-hive-runner's `HiveSupervisor`
(feature-detected; older supervisors get no repository registration and fall back to
the Session-header worker markers). A DSH upgrade can change any of these:
re-run `npm run check` against the installed DSH before releasing.
