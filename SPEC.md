# dsh-hive-panel — protocol specification

Status: 0.1.0, verified against DSH 0.2.2-rc.5.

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
2. Cold Session: `ctx.get('sessionPersistence').stat(sessionId).header.cwd` gives the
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
| `GET ?op=actions&sessionId=<id>` | `200 { writable, actions, repo }` |
| `POST ?op=action&name=<action>&sessionId=<id>` with a JSON body | `200` action envelope (§5) |
| unknown `op` | `400 { ok:false, error:{ code:'hive/unknown-op', message } }` |
| wrong method | `405` |
| invalid JSON body | `400` |

`name=queen-off` is accepted in read-only mode because it only touches host memory.

## 4. Snapshot

The snapshot is assembled from fixed CLI reads in the Session cwd and always has exactly
these top-level fields:

```json
{
  "at": "2026-12-04T00:00:00.000Z",
  "repo": "/abs/repo",
  "initialised": true,
  "mode": "free",
  "board": {},
  "tasks": {},
  "stats": {},
  "events": [],
  "writable": false
}
```

- `initialised` — `refs/hive/v1` exists in the repository (a refs probe), not a guess.
- `board`, `tasks`, `stats` — parsed JSON from the configured Hive binaries.
- `events` — the newest 80 lines of `<cwd>/.hive/events.jsonl`, newest first.
- `writable` — the plugin configuration (`false` by default).
- An uninitialised repository returns the same shape with empty reads after only the
  refs probe.

## 5. Action envelope

```json
{ "ok": true, "code": 0, "stdout": "", "stderr": "" }
```

- A nonzero CLI exit maps to `ok:false` with the same envelope and the CLI's exit code.
- In read-only mode a mutating action returns `403` with
  `{ ok:false, code:2, stdout:'', stderr:'read-only: hive-panel writable=false' }` and
  spawns nothing.

## 6. Action catalog

Actions: `init add plan claim done fail retry block renew mode learn recall verdict run
commit doctor` plus the host-memory action `queen-off`.

For every action the host builds one fixed command template. Each argument field is
validated (id, agent, ttl, sha, ref mode, integer ranges, string length, NUL) and every
token is single-quoted before it enters the shell seam:

```js
quote(value) = "'" + String(value).replaceAll("'", "'\\''") + "'"
command = [bin, ...argv].map(quote).join(' ')
```

Invalid input is rejected with `400` before execution. `bins` (hive, hive-tasks,
hive-run, moc) come only from trusted host configuration and must each be a single
executable token: a PATH name or an absolute path.

## 7. Execution

Every command runs through DSH's shell seam:

```js
const request = {
  command,
  workdir: cwd,
  timeoutMs: 30_000,
  stdoutMaxBytes: 4 * 1024 * 1024,
  signal: request.signal,
}
request.sandboxPolicy = ctx.sandboxPolicy.resolve({ session })
const spec = ctx.shell.resolve(request)
const result = await (await ctx.shell.execute(spec)).result()
```

No `node:child_process` fallback exists: if `ctx.shell` is missing, `apply` throws
instead of bypassing the Session sandbox policy, credential scrubbing, timeout, output
cap and cancellation.

## 8. Queen mode

- Trigger: a successful `init` action followed by the `refs/hive/v1` probe.
- State: `Map<SessionId, roleText>` in host memory only — no custom Session event is
  appended, so a Session log always stays resumable.
- Injection: a system-prompt section `hive:queen` (order 520) that renders text only
  for the queen Session and an empty string for every other Session, evaluated on each
  prompt assembly. It does not enter the conversation history.
- Role text: `<cwd>/.hive/roles/queen.md`, prefixed with an "untrusted role file"
  label, capped at 4096 characters and marked `[truncated]` when cut; a built-in
  fallback is labelled when the file is missing.
- Exit: `/queen off` (calling Session only), `queen-off` action, `agent/disposed`,
  or process restart (memory is not persisted: fail-safe).

## 9. Security invariants

- The browser cannot choose a command, cwd, executable, env or shell fragment.
- No request-scoped cwd comes from the client; the host derives it from the Session.
- Reads are always allowed; mutations require `writable: true`.
- Panel actions bypass DSH approval and are not written to the Session audit log; the
  boundary is the Session sandbox plus the host-side allowlist.
- The route is same-origin and owner-peer only (enforced by DSH's connection layer).

## 10. Compatibility

Host APIs used: `connection.fetch.register`, `sessions`, `workingDirectory`,
`shell`, `systemPrompt.section`, `commands.register`, `agents`. `sandboxPolicy`
and `sessionPersistence` are optional and read through `ctx.get`. A DSH upgrade can
change any of these: re-run `npm run check` against the installed DSH before releasing.
