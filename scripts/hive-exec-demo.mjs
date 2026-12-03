/**
 * scripts/hive-exec-demo.mjs — minimal reference implementation of the
 * recommendation in docs/RESEARCH.md.
 *
 * Host half only: one authenticated same-origin Connection route whose
 * endpoints run fixed Hive CLI commands in the calling Session's working
 * directory through DSH's own shell seam (`ctx.shell.resolve` +
 * `ctx.shell.execute`), with the Session's resolved sandbox policy attached.
 * No HTTP server, no extra port, no upstream.
 *
 * Two transports are shown because both are public Connection extension points:
 *   - fetch (default): `ctx.connection.fetch.register({ path: '/api/hive-panel' })`
 *     — proven by shipped packages (session-log-export, file-upload, ...),
 *       plain JSON fetch on the browser side, owner-authenticated.
 *   - rpc (config.transport = 'rpc'): `ctx.connection.rpc.handle('/hive-panel')`
 *     — logical RPC channel, browser calls `ctx.connection.rpc.call(...)`.
 *
 * This file is a demo/shim target, not installed by package.json: the shipped
 * host half remains lib/index.js until the panel is migrated.
 */

export const name = 'hive-panel-exec-demo'

/** Services that must be present before apply() runs (Cordis inject). */
export const inject = ['connection', 'sessions', 'workingDirectory', 'shell']

/** Exact Fetch route under /api used by the default transport. */
export const FETCH_PATH = '/api/hive-panel'

/** Logical RPC channel used by the alternative transport. */
export const RPC_CHANNEL = '/hive-panel'

const DEFAULT_BINS = Object.freeze({ hive: 'hive', tasks: 'hive-tasks' })
const TIMEOUT_MS = 30_000
/** In-process trusted caller: allow a full JSON snapshot, not the 64 KiB tool cap. */
const STDOUT_MAX_BYTES = 4 * 1024 * 1024

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/
const AGENT_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
const TTL_RE = /^\d{1,4}[smhd]$/

/** A coded bridge failure: returned as a Connection failure, never thrown to the wire. */
class BridgeError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'BridgeError'
    this.code = code
  }
}

/** Envelope shared by both transports (`ConnectionRpcResult` shape). */
const ok = (value) => ({ ok: true, value })
const fail = (code, message, details = {}) => ({ ok: false, error: { code, message, details } })

/** Quote one argv token for the `bash -c` command string the shell seam takes. */
function quote(value) {
  return "'" + String(value).replaceAll("'", "'\\''") + "'"
}

/** Map one allowlisted endpoint to fixed argv strings; user data is validated, not interpolated. */
export function commandFor(op, args, bins = DEFAULT_BINS) {
  switch (op) {
    case 'board':
      return [`${bins.hive} board --json`]
    case 'tasks':
      return [`${bins.tasks} list --json`]
    case 'ready':
      return [`${bins.tasks} ready --json`]
    case 'snapshot':
      return [`${bins.hive} board --json`, `${bins.tasks} list --json`]
    case 'claim': {
      const id = args?.id
      const agent = args?.agent ?? 'dsh'
      const ttl = args?.ttl ?? '5m'
      if (!ID_RE.test(id ?? '')) throw new BridgeError('hive/invalid-argument', 'claim.id must match ' + ID_RE)
      if (!AGENT_RE.test(agent)) throw new BridgeError('hive/invalid-argument', 'claim.agent must match ' + AGENT_RE)
      if (!TTL_RE.test(ttl)) throw new BridgeError('hive/invalid-argument', 'claim.ttl must match ' + TTL_RE)
      return [`${bins.tasks} claim ${quote(id)} --agent ${quote(agent)} --ttl ${quote(ttl)}`]
    }
    default:
      throw new BridgeError('hive/unknown-op', 'unknown Hive endpoint ' + JSON.stringify(op))
  }
}

/** Parse one CLI stdout as JSON; empty output is an empty array. */
function parseJson(text) {
  const trimmed = text.trim()
  return trimmed === '' ? [] : JSON.parse(trimmed)
}

/** Resolve the Session's effective working directory; live Sessions first. */
async function cwdOf(ctx, sessionId) {
  if (typeof sessionId !== 'string' || sessionId === '') {
    throw new BridgeError('hive/invalid-argument', 'sessionId is required')
  }
  const session = ctx.sessions.get(sessionId)
  if (session !== undefined) {
    return { session, cwd: ctx.workingDirectory.get(session) }
  }
  // Cold Session: header.cwd is the creation-time project (a later cd is not replayed here).
  const persistence = ctx.get('sessionPersistence')
  if (persistence !== undefined) {
    const stored = await persistence.stat(sessionId)
    if (stored !== undefined) {
      return { session: undefined, cwd: stored.header.cwd ?? ctx.workingDirectory.defaultDirectory }
    }
  }
  throw new BridgeError('hive/session-unknown', 'no live or stored session ' + JSON.stringify(sessionId))
}

/**
 * Build the transport-independent bridge: endpoint + payload -> envelope.
 * @param {object} ctx - Host Cordis context.
 * @param {{ bins?: Record<string,string> }} [config] - trusted command prefixes.
 */
export function createBridge(ctx, config = {}) {
  const bins = { ...DEFAULT_BINS, ...(config.bins ?? {}) }
  const shell = ctx.get('shell')
  if (shell === undefined) {
    // Fail loud instead of silently falling back to child_process: the fallback
    // would bypass sandbox, policy, and credential scrubbing (RESEARCH.md §1).
    throw new Error('hive-panel-exec: ctx.shell is unavailable; mount a bash executor (dsh-bash-sandbox / dsh-bash-local)')
  }
  const sandboxPolicy = ctx.get('sandboxPolicy')

  /** Execute one allowlisted command through the shell seam, under the Session's policy. */
  async function run(command, cwd, session, signal) {
    const request = {
      command,
      workdir: cwd,
      timeoutMs: TIMEOUT_MS,
      stdoutMaxBytes: STDOUT_MAX_BYTES,
      ...(signal === undefined ? {} : { signal }),
    }
    if (sandboxPolicy !== undefined) {
      request.sandboxPolicy = sandboxPolicy.resolve(session === undefined ? {} : { session })
    }
    const spec = shell.resolve(request)
    const result = await (await shell.execute(spec)).result()
    return { spec, result }
  }

  return async function bridge(endpoint, payload, signal) {
    try {
      const args = payload ?? {}
      const { session, cwd } = await cwdOf(ctx, args.sessionId)
      const commands = commandFor(endpoint, args, bins)
      const runs = await Promise.all(commands.map(command => run(command, cwd, session, signal)))
      const failed = runs.find(entry => entry.result.exitCode !== 0)
      if (failed !== undefined) {
        return fail('hive/exit', 'Hive command exited ' + String(failed.result.exitCode), {
          exitCode: failed.result.exitCode,
          command: failed.spec.command,
          stdout: failed.result.stdout.text,
          stderr: failed.result.stderr.text,
        })
      }
      const value = { cwd, commands: runs.map(entry => entry.spec.command), sandbox: runs[0].result.sandbox }
      if (endpoint === 'snapshot') {
        value.board = parseJson(runs[0].result.stdout.text)
        value.tasks = parseJson(runs[1].result.stdout.text)
      } else {
        value.data = parseJson(runs[0].result.stdout.text)
      }
      return ok(value)
    } catch (error) {
      if (error instanceof BridgeError) return fail(error.code, error.message)
      return fail('gateway/internal', String(error?.message ?? error))
    }
  }
}

/**
 * Register the demo bridge.
 * @param {object} ctx - Host Cordis context carrying connection/sessions/workingDirectory/shell.
 * @param {{ bins?: Record<string,string>, transport?: 'fetch' | 'rpc' }} [config]
 * @returns {(() => Promise<void>) | undefined} disposer for the rpc transport; fetch owns its own Cordis effect.
 */
export function apply(ctx, config = {}) {
  const bridge = createBridge(ctx, config)
  if (config.transport === 'rpc') {
    return ctx.connection.rpc.handle(RPC_CHANNEL, (endpoint, payload, signal) => bridge(endpoint, payload, signal))
  }
  return ctx.connection.fetch.register({
    path: FETCH_PATH,
    methods: ['GET', 'POST'],
    requestBody: 'buffered',
    async fetch(request) {
      const url = new URL(request.url)
      const op = url.searchParams.get('op')
      const payload = request.method === 'POST'
        ? await request.json().catch(() => ({}))
        : Object.fromEntries(url.searchParams)
      const outcome = await bridge(op, payload, request.signal)
      const status = outcome.ok
        ? 200
        : outcome.error.code === 'hive/unknown-op' ? 404 : 400
      return Response.json(outcome, { status })
    },
  })
}
