/**
 * dsh-hive-panel — host half.
 *
 * One same-origin, cookie-authenticated Connection Fetch route
 * (`GET|POST /api/hive`) and no separate HTTP service, no proxy port:
 *
 *   browser  GET /api/hive?op=snapshot&sessionId=<id>
 *   host     ctx.sessions.get(id) -> ctx.workingDirectory.get(session)   (live)
 *            ctx.sessionPersistence.stat(id).header.cwd                 (cold)
 *   host     ctx.shell.resolve({ command, workdir, sandboxPolicy })      (fixed CLI)
 *            ctx.shell.execute(spec).result()
 *   browser  same-origin JSON
 *
 * The browser can only choose an op + a Session id. Every executable command
 * is a fixed string built from the allowlist below; action arguments are
 * validated per field and quoted as single argv tokens, never interpolated as
 * shell syntax. Execution goes through DSH's own shell seam so the Session
 * sandbox policy, credential scrubbing, timeout, and output caps apply.
 *
 * Queen mode (see lib/queen.js): while an initialised Session is open the
 * snapshot loop auto-marks it as queen (unless `config.autoQueen` is false or
 * the Session was explicitly closed); a successful allowlisted `init` action
 * and `op=action&name=queen-on` also mark it. The `hive:queen` system-prompt
 * section then renders `<cwd>/.hive/roles/queen.md` for that Session only.
 * Every snapshot reports `queen: { active, source, repo }`; `/queen off` or
 * `op=action&name=queen-off` exits and suppresses auto-activation for that
 * Session.
 *
 * @module dsh-hive-panel
 */
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CONTRACT_VERSION, createContractRefresher } from './contract.js'
import { clearQueenOffMarker, createQueen, hasQueenRole, QUEEN_OFF_ACTION, QUEEN_ON_ACTION, readQueenOffMarker, writeQueenOffMarker } from './queen.js'
export { CONTRACT_FILE, CONTRACT_VERSION, readContractVersion, writeContractMarker } from './contract.js'

/** Cordis plugin name used in logs and fiber diagnostics. */
export const name = 'hive-panel'

/** This package's install root (bin discovery scans its own node_modules). */
export const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** Installed plugin version, used only in one-time route diagnostics. */
export const PACKAGE_VERSION = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'package.json'), 'utf8')).version ?? null
  } catch {
    return null
  }
})

/**
 * Host-plane services this plugin consumes. `sandboxPolicy` and
 * `sessionPersistence` stay optional (read through `ctx.get`) so the plugin
 * still mounts in compositions without them.
 */
export const inject = [
  'connection',
  'sessions',
  'workingDirectory',
  'shell',
  'agents',
  'systemPrompt',
  'commands',
]

/** Exact Connection Fetch route claimed by this plugin. */
export const FETCH_PATH = '/api/hive'
/** Lightweight top-bar status route: counts + supervisor summary, no board/lane rows. */
export const STATUS_PATH = '/api/status'
/** Paginated task list route: one lane window per request, no lastRun payload. */
export const TASKS_PATH = '/api/tasks'
/** Incremental event page route: byte-tail reader + parsed-row cache. */
export const EVENTS_PATH = '/api/events'
/** Snapshot/list cache window: identical parameters inside this window are served from memory. */
export const CACHE_TTL_MS = 2000
/** Batch mutation route: one JSON body, per-id results, partial failures allowed. */
export const ACTION_PATH = '/api/action'
/** Allowlisted batch operations. */
export const BATCH_OPS = Object.freeze(['tasks-rm', 'events-delete', 'events-prune'])
/** Maximum ids accepted by one batch request. */
export const BATCH_MAX_IDS = 500

/** Read-only probes used to derive `initialised` / `mode` (never parameterized). */
export const SNAPSHOT_READS = Object.freeze({
  refs: buildCommand('git', ['for-each-ref', '--format=%(refname)', 'refs/hive/v1']),
  mode: buildCommand('git', ['cat-file', '-p', 'refs/hive/v1/mode']),
})

/**
 * Files `hive init` writes before any git ref exists. Either one (or a non-empty
 * `refs/hive/v1`) means the repository is initialised for Hive.
 */
export const HIVE_INIT_MARKERS = Object.freeze([
  path.join('.hive', 'roles.yaml'),
  path.join('.hive', 'config.json'),
])

/**
 * Whether one repository counts as Hive-initialised.
 *
 * `hive init` only writes `.hive/` files and git hooks; `refs/hive/v1` appears
 * later, on the first board/mode/task write. Checking only the refs kept a
 * freshly initialised repository (and its panel) stuck on the init card, so the
 * marker files count too.
 *
 * @param {string} cwd - resolved Session working directory.
 * @param {string} [refsOutput] - stdout of {@link SNAPSHOT_READS.refs} ('' when it failed/empty).
 * @returns {boolean} true when a ref or a `hive init` marker exists.
 */
export function isHiveInitialised(cwd, refsOutput = '') {
  if (typeof refsOutput === 'string' && refsOutput.trim() !== '') return true
  if (typeof cwd !== 'string' || cwd === '') return false
  for (const marker of HIVE_INIT_MARKERS) {
    try {
      if (fs.existsSync(path.join(cwd, marker))) return true
    } catch {
      // A failed probe means "marker absent"; a ref may still have decided true.
    }
  }
  return false
}

/** Request parameters that could re-target a panel call at another repository. */
export const REPO_SCOPE_PARAM_KEYS = Object.freeze(['repo', 'repoPath', 'cwd'])

/**
 * Reject any request parameter that names a repository other than the Session cwd.
 * Equal values are accepted (a client may echo the snapshot's own repo); a
 * relative path is resolved against the Session cwd, so `..` escapes are rejected.
 * @param {object} params - query/body object.
 * @param {string} cwd - resolved Session working directory.
 * @param {string} source - request label used in the error message.
 * @throws {HiveRequestError} \`hive/foreign-repo\` (400) for a cross-repository value.
 */
/**
 * Validate the ids array of one batch request.
 * @param {unknown} value - body.ids.
 * @returns {unknown[]} 1..BATCH_MAX_IDS entries (validated per op).
 * @throws {HiveRequestError} `hive/invalid-argument` for a non-array/empty/oversized list.
 */
export function batchIds(value) {
  if (!Array.isArray(value) || value.length === 0) {
    throw new HiveRequestError('hive/invalid-argument', 'ids must be a non-empty array')
  }
  if (value.length > BATCH_MAX_IDS) {
    throw new HiveRequestError('hive/invalid-argument', 'ids accepts at most ' + String(BATCH_MAX_IDS) + ' entries')
  }
  return value
}
export function assertRepoScope(params, cwd, source = 'request') {
  if (params === null || typeof params !== 'object') return
  const root = path.resolve(String(cwd))
  for (const key of REPO_SCOPE_PARAM_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(params, key)) continue
    const value = params[key]
    if (value === undefined || value === null || value === '') continue
    if (typeof value !== 'string') {
      throw new HiveRequestError('hive/foreign-repo', source + ' repository parameter ' + key + ' must be a string', 400)
    }
    let resolved
    try {
      resolved = path.resolve(root, value.trim())
    } catch {
      resolved = undefined
    }
    if (resolved !== root) {
      throw new HiveRequestError(
        'hive/foreign-repo',
        source + ' is bound to repository ' + JSON.stringify(root)
          + '; cross-repository parameter ' + key + '=' + JSON.stringify(value) + ' is not accepted',
        400,
      )
    }
  }
}

/** User-facing stop message delivered to the Session on an explicit queen exit. */
export const QUEEN_STOP_MESSAGE = '女王已退出，停止当前工作。（Queen mode is off: stop the current work.）'

/**
 * Build the user-role message that tells the Session to stop after `/queen off`.
 * Mirrors the host UserMessage shape (`{ id, role, content, source }`) without
 * importing the LLM package.
 * @param {string} [text] - override for tests.
 * @returns {object} a frozen host user message.
 */
export function createQueenStopMessage(text = QUEEN_STOP_MESSAGE) {
  return Object.freeze({
    id: randomUUID(),
    role: 'user',
    content: Object.freeze([{ type: 'text', text: String(text) }]),
    source: Object.freeze({ kind: 'user' }),
  })
}

const QUEEN_CLEAR_METHODS = Object.freeze(['clearQueenSession', 'queenOff', 'unregisterQueen', 'removeQueenSession', 'clearQueen'])

/**
 * Ask the mounted supervisor to forget this Session's queen for one repository
 * (stops checkpoint/anomaly delivery). Feature-detected so an older supervisor
 * degrades to a readable notice instead of an exception.
 * @param {object} ctx - host context with the optional `hiveSupervisor` service.
 * @param {string} repo - repository root.
 * @param {string} sessionId - queen Session id.
 * @returns {{ cleared: boolean, method: string|null, stoppedDelivery: boolean, error: string|null }}
 */
export function clearQueenRegistration(ctx, repo, sessionId) {
  let runner
  try {
    runner = typeof ctx?.get === 'function' ? ctx.get('hiveSupervisor') : undefined
  } catch (error) {
    return { cleared: false, method: null, stoppedDelivery: false, error: 'supervisor lookup failed: ' + String(error?.message ?? error) }
  }
  if (runner === undefined) return { cleared: false, method: null, stoppedDelivery: false, error: 'supervisor service is unavailable' }
  const method = QUEEN_CLEAR_METHODS.find(name => typeof runner[name] === 'function')
  if (method === undefined) {
    return { cleared: false, method: null, stoppedDelivery: false, error: 'supervisor does not expose clearQueenSession()' }
  }
  let cleared = false
  let firstError = null
  for (const argument of [repo, sessionId]) {
    if (typeof argument !== 'string' || argument === '') continue
    try {
      // The supervisor interface is clearQueenSession(repo, sessionId?): the
      // second argument only clears when that Session is still the current
      // queen, so a stale exit cannot clear a newer registration.
      runner[method](argument, sessionId)
      cleared = true
      break
    } catch (error) {
      if (firstError === null) firstError = error instanceof Error ? error.message : String(error)
    }
  }
  let stoppedDelivery = false
  if (typeof runner.stopDelivery === 'function') {
    try {
      runner.stopDelivery(repo)
      stoppedDelivery = true
    } catch (error) {
      firstError = firstError === null ? String(error?.message ?? error) : firstError
    }
  }
  return {
    cleared,
    method: cleared ? method : null,
    stoppedDelivery,
    error: cleared ? null : (firstError ?? 'supervisor refused to clear the queen'),
  }
}

/**
 * Apply one explicit queen exit: unregister the supervisor queen, interrupt the
 * current turn when the host Agent supports it, and deliver the stop message.
 * Every step is best-effort and reported back for the command/panel result.
 * @param {object} ctx - host context.
 * @param {{ sessionId: string, cwd: string, log?: Function }} input - exit target.
 * @returns {{ supervisor: object, agent: object|null, interrupted: boolean, interruptSupported: boolean, messageDelivered: boolean, notices: string[] }}
 */
export function performQueenExit(ctx, { sessionId, cwd, log = () => {} }) {
  const notices = []
  let marker = null
  try {
    marker = writeQueenOffMarker(cwd, '/queen off')
  } catch (error) {
    log('queen exit: cannot write the persistent off marker', error)
    notices.push('persistent queen-off marker not written: ' + String(error?.message ?? error))
  }
  const supervisor = clearQueenRegistration(ctx, cwd, sessionId)
  if (!supervisor.cleared && supervisor.error !== null) notices.push('supervisor: ' + supervisor.error)
  let agent
  try {
    agent = typeof ctx?.agents?.get === 'function' ? ctx.agents.get(sessionId) : undefined
  } catch (error) {
    log('queen exit: agent lookup failed', error)
    agent = undefined
  }
  let interrupted = false
  let interruptSupported = false
  let messageDelivered = false
  if (agent !== undefined && agent !== null) {
    const cancel = typeof agent.cancel === 'function' ? 'cancel' : (typeof agent.abort === 'function' ? 'abort' : (typeof agent.interrupt === 'function' ? 'interrupt' : null))
    interruptSupported = cancel !== null
    if (cancel !== null) {
      try {
        agent[cancel](new Error('queen off'), { keepInbox: false })
        interrupted = true
      } catch (error) {
        notices.push('interrupt failed: ' + String(error?.message ?? error))
      }
    } else {
      notices.push('宿主不支持中断当前回合（no agent.cancel/abort/interrupt）')
    }
    const deliverName = typeof agent.followup === 'function' ? 'followup' : (typeof agent.steer === 'function' ? 'steer' : (typeof agent.send === 'function' ? 'send' : null))
    if (deliverName !== null) {
      try {
        const message = createQueenStopMessage()
        if (deliverName === 'send') agent.send(message, 'next-turn', true)
        else agent[deliverName](message)
        messageDelivered = true
      } catch (error) {
        notices.push('message delivery failed: ' + String(error?.message ?? error))
      }
    } else {
      notices.push('宿主无法向该会话投递消息（no agent.followup/steer/send）')
    }
  } else {
    notices.push('no live Agent for this Session; stop message not delivered')
  }
  return { supervisor, agent: agent ?? null, interrupted, interruptSupported, messageDelivered, marker, notices }
}
/** Default executables; override through the Cordis entry config `bins`. */
export const DEFAULT_BINS = Object.freeze({
  hive: 'hive',
  tasks: 'hive-tasks',
  run: 'hive-run',
  moc: 'moc',
  consensus: 'hive-consensus',
})

/**
 * npm packages that publish the executable behind each default bin. When a
 * default PATH name is not resolvable in the shell that runs the command, the
 * host retries once through `npx -y -p <package> ... <bin>` before reporting an
 * actionable error. `hive` is the umbrella router, so the whole toolchain is
 * installed into the npx cache and the router can resolve its cores.
 */
export const BIN_PACKAGES = Object.freeze({
  hive: Object.freeze(['@d86e/hive', 'hive-consensus', 'hive-tasks', 'hive-runner', 'merge-on-commit']),
  tasks: Object.freeze(['hive-tasks']),
  run: Object.freeze(['hive-runner']),
  moc: Object.freeze(['merge-on-commit']),
  consensus: Object.freeze(['hive-consensus']),
})

/** Environment overrides understood by the Hive CLI (explicit absolute bin paths). */
export const ENV_BIN_NAMES = Object.freeze({
  hive: 'HIVE_BIN',
  tasks: 'HIVE_TASKS_BIN',
  run: 'HIVE_RUN_BIN',
  moc: 'MOC_BIN',
  consensus: 'HIVE_CONSENSUS_BIN',
})

/** The executable name inside each npx package set (the package's declared bin). */
const BIN_EXECUTABLES = Object.freeze({
  hive: 'hive',
  tasks: 'hive-tasks',
  run: 'hive-run',
  moc: 'moc',
  consensus: 'hive-consensus',
})

/**
 * Build the `npx` argv that runs one bin from its published package(s).
 * @param {string} key - one of the DEFAULT_BINS keys.
 * @param {string[]} [argv] - arguments for the bin, always appended after its name.
 * @returns {string[] | null}
 */
export function npxInvocation(key, argv = []) {
  const packages = BIN_PACKAGES[key]
  const executable = BIN_EXECUTABLES[key]
  if (packages === undefined || executable === undefined) return null
  const tokens = ['-y']
  for (const name of packages) tokens.push('-p', name)
  tokens.push(executable, ...argv.map(token => String(token)))
  return tokens
}

/**
 * The npx fallback command for one configured bin. A configured absolute (or
 * relative) path is the operator's explicit choice and is never replaced; only
 * the default PATH name gets the package fallback.
 * @param {string} key - one of the DEFAULT_BINS keys.
 * @param {string[]} [argv] - arguments for the executable.
 * @param {object} [bins] - trusted executable overrides.
 * @returns {string | null}
 */
export function fallbackCommandForBin(key, argv = [], bins = DEFAULT_BINS) {
  const executable = bins[key]
  if (typeof executable !== 'string' || executable === '') return null
  if (executable.includes('/') || executable.includes('\\')) return null
  const tokens = npxInvocation(key, argv)
  return tokens === null ? null : buildCommand('npx', tokens)
}

/** Whether a path is an executable file (probe helper). */
function defaultIsExecutable(file) {
  try {
    const stat = fs.statSync(file)
    return stat.isFile() && (stat.mode & 0o111) !== 0
  } catch {
    return false
  }
}

/**
 * Discover executable shims shipped with this package's own dependencies.
 *
 * The published plugin declares the Hive CLI packages as dependencies, so an npm
 * install places their bins in `node_modules/.bin` (and their package-internal
 * `bin` paths stay available under strict/pnpm layouts). This is the product
 * default: no absolute path is hard-coded and no DSH profile discovery is needed.
 * @param {string} packageRoot - this plugin's package root (PACKAGE_ROOT).
 * @returns {Map<string, string>} bin name -> absolute executable path.
 */
export function discoverPackageBins(packageRoot) {
  const found = new Map()
  if (typeof packageRoot !== 'string' || packageRoot === '') return found
  const add = (token, file) => {
    if (typeof token === 'string' && token !== '' && !found.has(token)) found.set(token, file)
  }
  const parentModules = path.resolve(packageRoot, '..')
  // Declared dependencies first, resolved from their own package.json bin map.
  // The shared .bin folder cannot be trusted for the "hive" token: @d86e/hive and
  // hive-consensus both publish a bin named "hive", and a hoisted profile keeps
  // whichever link pnpm wrote last (often the wrong, older one).
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8'))
    for (const dependency of Object.keys(pkg?.dependencies ?? {})) {
      const packageDir = [
        path.join(packageRoot, 'node_modules', dependency),
        path.join(parentModules, dependency),
      ].find((candidate) => fs.existsSync(path.join(candidate, 'package.json')))
      if (packageDir === undefined) continue
      let dependencyPkg
      try {
        dependencyPkg = JSON.parse(fs.readFileSync(path.join(packageDir, 'package.json'), 'utf8'))
      } catch {
        continue
      }
      if (typeof dependencyPkg?.bin === 'string') {
        add(path.basename(String(dependencyPkg.name ?? dependency)), path.join(packageDir, dependencyPkg.bin))
      } else if (dependencyPkg?.bin !== null && typeof dependencyPkg?.bin === 'object') {
        for (const [token, relative] of Object.entries(dependencyPkg.bin)) {
          add(token, path.join(packageDir, String(relative)))
        }
      }
    }
  } catch {
    // A missing/unreadable package.json simply yields no dependency bins.
  }
  // Bin links next: npm/pnpm installs, including hoisted dependency bins whose
  // packages are not declared here. First wins, so declared deps keep precedence.
  const binDirs = [
    path.join(packageRoot, 'node_modules', '.bin'),
    path.join(parentModules, '.bin'),
  ]
  for (const binDir of binDirs) {
    try {
      for (const token of fs.readdirSync(binDir)) add(token, path.join(binDir, token))
    } catch {
      // No installed .bin directory at this level.
    }
  }
  return found
}

/**
 * Probe the executable for every logical bin once: config.bins (explicit local
 * override) -> env -> package-dependency bins (npm install) -> user PATH -> `npx`.
 * The result is cached by the caller and used for every spawn (`binSource` is
 * exposed on `/api/status` as `config` | `path` | `npx`).
 *
 * @param {{
 *   configBins?: object,
 *   keys?: string[],
 *   pathValue?: string,
 *   packageRoot?: string,
 *   packageBins?: Map<string, string>,
 *   isExecutable?: (file: string) => boolean
 * }} [options]
 * @returns {{ bins: object, source: object, paths: object }}
 */
export function probeBinPlan(options = {}) {
  const keys = Array.isArray(options.keys) && options.keys.length > 0 ? options.keys : Object.keys(DEFAULT_BINS)
  const configBins = options.configBins !== null && typeof options.configBins === 'object' ? options.configBins : {}
  const env = options.env !== null && typeof options.env === 'object' ? options.env : process.env
  const pathValue = typeof options.pathValue === 'string' ? options.pathValue : String(env.PATH ?? '')
  const packageRoot = typeof options.packageRoot === 'string' ? options.packageRoot : PACKAGE_ROOT
  const isExecutable = typeof options.isExecutable === 'function' ? options.isExecutable : defaultIsExecutable
  const packageBins = options.packageBins instanceof Map ? options.packageBins : discoverPackageBins(packageRoot)
  const pathDirs = pathValue.split(path.delimiter).filter(dir => dir !== '')
  const bins = {}
  const source = {}
  const paths = {}
  for (const key of keys) {
    const defaultName = String(DEFAULT_BINS[key] ?? key)
    if (typeof configBins[key] === 'string' && configBins[key] !== '') {
      bins[key] = configBins[key]
      source[key] = 'config'
      continue
    }
    // The hive CLI's own environment contract (HIVE_BIN, HIVE_TASKS_BIN, ...)
    // is an explicit operator choice and wins over the generic PATH probe.
    const envName = ENV_BIN_NAMES[key]
    const envValue = envName === undefined ? undefined : env[envName]
    if (typeof envValue === 'string' && envValue !== '') {
      if (isExecutable(envValue)) {
        bins[key] = envValue
        source[key] = 'config'
        paths[key] = envValue
        continue
      }
    }
    // 1) The user's PATH wins: docs say to install/update the Hive CLI once and
    //    the panel should use that build, not a copy pinned in its dependencies.
    let found = null
    for (const dir of pathDirs) {
      const candidate = path.join(dir, defaultName)
      if (isExecutable(candidate)) {
        found = candidate
        break
      }
    }
    if (found !== null) {
      // Keep the bare token: the shell resolves it through the same PATH.
      bins[key] = defaultName
      source[key] = 'path'
      paths[key] = found
      continue
    }
    // 2) Fallback for machines without a global install: the CLIs declared as
    //    this plugin's dependencies (npm install ships them).
    const dependencyBin = packageBins.get(defaultName) ?? packageBins.get(key)
    if (typeof dependencyBin === 'string' && isExecutable(dependencyBin)) {
      bins[key] = dependencyBin
      source[key] = 'path'
      paths[key] = dependencyBin
      continue
    }
    bins[key] = defaultName
    source[key] = 'npx'
  }
  return { bins, source, paths }
}
/** Read-only commands emitted for one snapshot (all fixed; no browser input). */
export const SNAPSHOT_COMMANDS = Object.freeze({
  board: ['board', '--json'],
  tasks: ['list', '--json'],
  stats: ['stats', '--json'],
  roles: ['roles', 'list', '--json'],
})

const DEFAULT_SNAPSHOT_TIMEOUT_MS = 30_000
const DEFAULT_ACTION_TIMEOUT_MS = 30 * 60_000
const PROBE_TIMEOUT_MS = 15_000
/** Trusted in-process caller: must parse one complete JSON document. */
const STDOUT_MAX_BYTES = 4 * 1024 * 1024
const MAX_EVENTS = 80
const MAX_TEXT = 4096
const MAX_LIST = 64
const MAX_LIST_ITEM = 512

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/
/** Card ids accepted by the destructive 'remove' action (stricter than ID_RE). */
export const REMOVE_ID_RE = /^[a-z0-9][a-z0-9-]{1,63}$/
const AGENT_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
const TTL_RE = /^\d{1,4}[smhd]$/
const SHA_RE = /^(HEAD|[0-9a-fA-F]{4,64})$/
const BIN_RE = /^[A-Za-z0-9_./-]+$/
/** Role names accepted by `hive roles add`; minimum length 2. */
export const ROLE_NAME_RE = /^[a-z][a-z0-9-]{1,31}$/
/** Coding hosts accepted by `--adapter`. */
export const ROLE_ADAPTERS = Object.freeze(['dsh', 'claude', 'codex'])
/** Model ids accepted by `--model`. */
export const ROLE_MODEL_RE = /^[A-Za-z0-9._:-]{1,64}$/
/** Persisted per-role concurrency file (`hive-runner` owns the effective values). */
const ROLE_LIMITS_FILE = path.join('.hive', 'limits.json')
const ROLE_LIMIT_MAX = 999

/** Last-run records written by hive-runner: one file per card id. */
export const RUNS_DIR = path.join('.hive', 'runs')
/** Defensive read cap; hive-runner already truncates to this size. */
const MAX_RUN_OUTPUT_BYTES = 32 * 1024
/** Record statuses the panel understands. */
const RUN_STATUSES = Object.freeze(['done', 'failed', 'running'])

/** One typed failure with the HTTP status and JSON code returned to the browser. */
export class HiveRequestError extends Error {
  /**
   * @param {string} code - stable wire code such as `hive/session-unknown`.
   * @param {string} message - human-readable explanation.
   * @param {number} [status] - HTTP status (400 unless a more specific code applies).
   */
  constructor(code, message, status = 400) {
    super(message)
    this.name = 'HiveRequestError'
    this.code = code
    this.status = status
  }
}

/** Quote one validated value as a single `bash -c` token. */
export function quote(value) {
  const text = String(value)
  if (text === '') return "''"
  return "'" + text.replaceAll("'", "'\\''") + "'"
}

/** Build the `bash -c` command string from one executable and its argv tokens. */
export function buildCommand(executable, argv) {
  if (typeof executable !== 'string' || executable === '') throw new TypeError('hive-panel: executable is required')
  const tokens = Array.isArray(argv) ? argv.map(token => String(token)) : []
  return [executable, ...tokens].map(quote).join(' ')
}

/** Normalize the trusted `bins` config into four executable tokens. */
export function normalizeBins(input) {
  const bins = { ...DEFAULT_BINS }
  if (input === undefined || input === null) return bins
  if (typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError('hive-panel: config.bins must be an object')
  }
  for (const key of Object.keys(DEFAULT_BINS)) {
    const value = input[key]
    if (value === undefined || value === null) continue
    if (typeof value !== 'string' || value === '' || !BIN_RE.test(value)) {
      throw new TypeError('hive-panel: config.bins.' + key + ' must be one executable token (PATH name or absolute path)')
    }
    bins[key] = value
  }
  return bins
}

export const EVENT_PAGE_LIMIT = 80;

/**
 * Parsed-row cache for one events.jsonl file: the file is read once, then only
 * the bytes appended since the previous read are parsed. `offset` always points
 * just past the last complete newline, so a half-written last line is retried on
 * the next append instead of being dropped.
 * @type {Map<string, { size: number, mtimeMs: number, offset: number, rows: object[] }>}
 */
const EVENT_CACHE = new Map()

/**
 * Resolve the git dir for a working copy (a `.git` directory or a worktree
 * `.git` file). Returns null when the repository has no visible git metadata.
 * @param {string} cwd
 * @returns {string|null}
 */
function gitDirFor(cwd) {
  const dot = path.join(cwd, '.git')
  try {
    const stat = fs.statSync(dot)
    if (stat.isDirectory()) return dot
    if (stat.isFile()) {
      const match = fs.readFileSync(dot, 'utf8').match(/^gitdir:\s*(.+)$/m)
      if (match !== null) return path.resolve(cwd, match[1].trim())
    }
  } catch {
    // No git metadata: the caller falls back to the no-ref signature.
  }
  return null
}

/**
 * Read the current `refs/hive/v1/tasks` SHA without spawning git. Loose refs
 * and packed-refs are both supported; a missing ref returns null.
 * @param {string} cwd - repository root.
 * @returns {string|null}
 */
export function readTasksRefSha(cwd) {
  const gitDir = gitDirFor(cwd)
  if (gitDir === null) return null
  const ref = 'refs/hive/v1/tasks'
  try {
    const value = fs.readFileSync(path.join(gitDir, ref), 'utf8').trim()
    if (/^[0-9a-f]{40,64}$/i.test(value)) return value.toLowerCase()
  } catch {
    // Fall through to packed-refs.
  }
  try {
    const packed = fs.readFileSync(path.join(gitDir, 'packed-refs'), 'utf8')
    for (const line of packed.split('\n')) {
      if (line.startsWith('#') || line.startsWith('^')) continue
      const space = line.indexOf(' ')
      if (space <= 0) continue
      const sha = line.slice(0, space)
      if (line.slice(space + 1).trim() === ref && /^[0-9a-f]{40,64}$/i.test(sha)) return sha.toLowerCase()
    }
  } catch {
    // No packed-refs.
  }
  return null
}

/**
 * Cheap events.jsonl identity used by the parsed read cache: size + mtime.
 * @param {string} cwd - repository root.
 * @returns {string}
 */
export function readEventsFileSignature(cwd) {
  try {
    const stat = fs.statSync(path.join(cwd, '.hive', 'events.jsonl'))
    return String(stat.size) + ':' + String(stat.mtimeMs)
  } catch {
    return '0:0'
  }
}
/** Drop every parsed events cache entry (tests / repository switches). */
export function resetEventCache() {
  EVENT_CACHE.clear()
}

function readFileBytes(file, start, end) {
  const length = Math.max(0, end - start)
  const buffer = Buffer.alloc(length)
  const fd = fs.openSync(file, 'r')
  try {
    if (length > 0) fs.readSync(fd, buffer, 0, length, start)
  } finally {
    fs.closeSync(fd)
  }
  return buffer.toString('utf8')
}

function parseEventLines(text) {
  const newline = text.lastIndexOf('\n')
  const complete = newline < 0 ? '' : text.slice(0, newline + 1)
  const rows = []
  for (const line of complete.split('\n')) {
    if (line === '') continue
    try { rows.push(JSON.parse(line)) } catch { /* skip one corrupt line */ }
  }
  return { rows, completeBytes: Buffer.byteLength(complete) }
}

/**
 * Read `<cwd>/.hive/events.jsonl` newest-first, reusing the parsed cache and only
 * parsing bytes appended since the previous call (partial trailing lines retried).
 * @param {string} cwd - repository root.
 * @returns {object[]} parsed events, newest first.
 */
export function readEventRows(cwd) {
  const file = path.join(String(cwd), '.hive', 'events.jsonl')
  let stat
  try {
    stat = fs.statSync(file)
  } catch {
    EVENT_CACHE.delete(file)
    return []
  }
  const cached = EVENT_CACHE.get(file)
  if (cached && cached.size === stat.size && cached.mtimeMs === stat.mtimeMs) return cached.rows
  try {
    if (cached && stat.size > cached.size && stat.mtimeMs !== cached.mtimeMs) {
      const appended = parseEventLines(readFileBytes(file, cached.offset, stat.size))
      cached.rows = [...appended.rows.reverse(), ...cached.rows]
      cached.offset += appended.completeBytes
      cached.size = stat.size
      cached.mtimeMs = stat.mtimeMs
      return cached.rows
    }
    const parsed = parseEventLines(fs.readFileSync(file, 'utf8'))
    parsed.rows.reverse()
    const entry = { size: stat.size, mtimeMs: stat.mtimeMs, offset: parsed.completeBytes, rows: parsed.rows }
    EVENT_CACHE.set(file, entry)
    return entry.rows
  } catch {
    return []
  }
}

export function readEventsPage(cwd, { cursor = 0, limit = EVENT_PAGE_LIMIT, kind = '' } = {}) {
  const wanted = String(kind || '')
  const rows = readEventRows(cwd).filter(event => !wanted || String(event.kind || '') === wanted)
  const total = rows.length
  // Empty/invalid/negative cursors mean "start at the newest event"; an
  // Infinity/NaN cursor must never leak a non-JSON number (Infinity -> null).
  const rawCursor = Number(cursor)
  const offset = Number.isFinite(rawCursor) && rawCursor > 0 ? Math.floor(rawCursor) : 0
  const rawLimit = Number(limit)
  const size = Number.isFinite(rawLimit) && rawLimit > 0
    ? Math.max(1, Math.min(200, Math.floor(rawLimit)))
    : EVENT_PAGE_LIMIT
  const items = rows.slice(offset, offset + size)
  const next = offset + items.length
  return { items, total, cursor: next, nextCursor: next, hasMore: next < total, kind: wanted }
}

export function readEventKinds(cwd) {
  const counts = new Map()
  for (const event of readEventRows(cwd)) {
    const kind = String(event.kind || '')
    if (!kind) continue
    counts.set(kind, (counts.get(kind) || 0) + 1)
  }
  return [...counts.entries()].map(([kind, count]) => ({ kind, count }))
    .sort((left, right) => right.count - left.count || left.kind.localeCompare(right.kind))
    .slice(0, 30)
}

/**
 * Canonical event identity used by batch events-delete: ts + kind + actor + task.
 * @param {object} event - one parsed events.jsonl row.
 * @returns {string} JSON array key.
 */
export function eventIdentity(event) {
  return JSON.stringify([
    String(event?.ts ?? ''),
    String(event?.kind ?? ''),
    String(event?.actor ?? ''),
    String(event?.task ?? ''),
  ])
}

/**
 * Normalize one events-delete id (object or JSON-array string) to a canonical key.
 * @param {unknown} value - `{ts,kind,actor,task}` or its JSON array string.
 * @returns {string} canonical event identity key.
 * @throws {Error} when the id shape is invalid.
 */
export function normalizeEventIdentity(value) {
  let tuple = null
  if (typeof value === 'string') {
    if (value === '' || value.length > 512) throw new Error('event id must be a JSON array of ts+kind+actor+task')
    try { tuple = JSON.parse(value) } catch { throw new Error('event id must be a JSON array of ts+kind+actor+task') }
  } else if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    tuple = [value.ts, value.kind, value.actor, value.task]
  }
  if (!Array.isArray(tuple) || tuple.length !== 4) throw new Error('event id must carry ts+kind+actor+task')
  return JSON.stringify(tuple.map(part => String(part ?? '')))
}

/**
 * Atomically rewrite events.jsonl after a batch delete: copy the current file to
 * `events.jsonl.bak`, write a sibling temp file, then rename it over the target.
 * The original file's order is preserved (rows are passed oldest-first).
 * @param {string} cwd - repository root.
 * @param {object[]} rows - events to keep, oldest first.
 * @returns {string|null} backup path relative to cwd, or null when there was no file.
 */
export function rewriteEventsFile(cwd, rows) {
  const file = path.join(String(cwd), '.hive', 'events.jsonl')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  let backup = null
  try {
    backup = file + '.bak'
    fs.copyFileSync(file, backup)
  } catch (error) {
    backup = null
    if (error?.code !== 'ENOENT') throw error
  }
  const temp = file + '.tmp-' + String(process.pid) + '-' + Math.random().toString(36).slice(2)
  const text = rows.length === 0 ? '' : rows.map(row => JSON.stringify(row)).join('\n') + '\n'
  fs.writeFileSync(temp, text)
  fs.renameSync(temp, file)
  resetEventCache()
  return backup === null ? null : path.relative(String(cwd), backup)
}

/**
 * Append one audit event to events.jsonl and invalidate the parsed-row cache.
 * @param {string} cwd - repository root.
 * @param {object} event - event row to append.
 * @returns {boolean} whether the audit event was written.
 */
export function appendAuditEvent(cwd, event) {
  try {
    const file = path.join(String(cwd), '.hive', 'events.jsonl')
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.appendFileSync(file, JSON.stringify(event) + '\n')
    resetEventCache()
    return true
  } catch {
    resetEventCache()
    return false
  }
}

export function readEvents(cwd, limit = MAX_EVENTS) {
  return readEventRows(cwd).slice(0, limit)
}

/** Parse one CLI JSON document; empty output yields the fallback. */
export function parseJson(text, fallback) {
  const trimmed = typeof text === 'string' ? text.trim() : ''
  if (trimmed === '') return fallback
  try {
    return JSON.parse(trimmed)
  } catch {
    return fallback
  }
}

/** Last `max` characters of CLI output collapsed onto one line. */
function tailText(text, max = 300) {
  const normalized = String(text ?? '').replace(/\s+/g, ' ').trim()
  return normalized.length <= max ? normalized : '…' + normalized.slice(-max)
}

/**
 * A stable diagnostic for a failed snapshot CLI read, or null on success.
 * The snapshot previously collapsed every failure into the empty fallback, which
 * made "the CLI did not run" indistinguishable from "there is nothing to show".
 * @param {object|undefined} result - ctx.shell execute result.
 * @param {string} label - user-facing command name, for example `hive board`.
 * @returns {string|null}
 */
export function snapshotReadError(result, label) {
  if (result === undefined || result === null) return label + ' did not run'
  if (result.timedOut === true) return label + ' timed out'
  if (result.aborted === true) return label + ' was aborted'
  if (result.exitCode !== 0) {
    const stderr = String(result.stderr?.text ?? '')
    const stdout = String(result.stdout?.text ?? '')
    const detail = tailText(stderr !== '' ? stderr : stdout)
    return label + ' exited ' + String(result.exitCode) + (detail === '' ? ' with no output' : ': ' + detail)
  }
  return null
}

/**
 * Parse `hive board --json` into `{ board, boardError }`. A failed, empty or
 * malformed read keeps the array empty but reports why, so the panel can show a
 * diagnostic instead of the misleading "no agents" empty state.
 * @param {object|undefined} result - board CLI execute result.
 * @returns {{ board: object[], boardError: string|null }}
 */
export function parseBoardSnapshot(result) {
  const failure = snapshotReadError(result, 'hive board')
  if (failure !== null) return { board: [], boardError: failure }
  const parsed = parseJson(result.stdout?.text, undefined)
  if (parsed === undefined) return { board: [], boardError: 'hive board returned no JSON' }
  if (!Array.isArray(parsed)) return { board: [], boardError: 'hive board returned a non-array JSON value' }
  return { board: parsed, boardError: null }
}

/** The bin key behind each snapshot command. */
export const SNAPSHOT_BINS = Object.freeze({
  board: 'hive',
  tasks: 'tasks',
  stats: 'tasks',
  roles: 'hive',
})

/** The read-only commands one snapshot fans out to (fixed argv, validated bins). */
export function snapshotCliCommands(bins = DEFAULT_BINS) {
  return {
    board: buildCommand(bins.hive, SNAPSHOT_COMMANDS.board),
    tasks: buildCommand(bins.tasks, SNAPSHOT_COMMANDS.tasks),
    stats: buildCommand(bins.tasks, SNAPSHOT_COMMANDS.stats),
    roles: buildCommand(bins.hive, SNAPSHOT_COMMANDS.roles),
  }
}

/** npx fallback command per snapshot read; null for an explicit absolute bin. */
export function snapshotFallbackCommands(bins = DEFAULT_BINS) {
  return {
    board: fallbackCommandForBin('hive', SNAPSHOT_COMMANDS.board, bins),
    tasks: fallbackCommandForBin('tasks', SNAPSHOT_COMMANDS.tasks, bins),
    stats: fallbackCommandForBin('tasks', SNAPSHOT_COMMANDS.stats, bins),
    roles: fallbackCommandForBin('hive', SNAPSHOT_COMMANDS.roles, bins),
  }
}

/** Bash exit status for "command not found". */
const COMMAND_NOT_FOUND = 127

/**
 * True when a shell result means the executable itself was missing (not when a
 * CLI ran and reported its own failure). bash/yash/zsh all use 127 for this, and
 * some sandbox wrappers only leave the message.
 * @param {object|undefined} result - ctx.shell execute result.
 * @returns {boolean}
 */
export function missingBinary(result) {
  if (result === undefined || result === null) return false
  if (result.exitCode === COMMAND_NOT_FOUND) return true
  const stderr = String(result.stderr?.text ?? '')
  return /command not found|: not found|No such file or directory/i.test(stderr)
}

/**
 * Append an actionable line to a failed shell result, keeping the CLI output.
 * @param {object} result - ctx.shell execute result.
 * @param {string} line - diagnostic appended to stderr.
 * @returns {object} a shallow copy with stderr.text extended.
 */
export function appendStderr(result, line) {
  const stderr = result.stderr ?? {}
  const text = String(stderr.text ?? '')
  const joined = text === '' ? line : text.replace(/\s+$/, '') + '\n' + line
  return { ...result, stderr: { ...stderr, text: joined } }
}

/**
 * Normalize `hive roles list --json` rows into the snapshot contract.
 * Unknown/malformed rows are dropped; adapter/model/prompt are nullable.
 * @param {unknown} rows - parsed CLI output.
 * @returns {Array<{ name: string, adapter: string|null, model: string|null, prompt: string|null, promptExists: boolean }>}
 */
export function normalizeRoleRows(rows) {
  if (!Array.isArray(rows)) return []
  const list = []
  const seen = new Set()
  for (const row of rows) {
    if (row === null || typeof row !== 'object') continue
    const name = typeof row.name === 'string' ? row.name : ''
    if (!ROLE_NAME_RE.test(name) || seen.has(name)) continue
    seen.add(name)
    list.push({
      name,
      adapter: typeof row.adapter === 'string' && row.adapter !== '' ? row.adapter : null,
      model: typeof row.model === 'string' && row.model !== '' ? row.model : null,
      prompt: typeof row.prompt === 'string' && row.prompt !== '' ? row.prompt : null,
      promptExists: row.promptExists === true,
    })
  }
  return list
}

/**
 * Read the persisted per-role concurrency map (`.hive/limits.json`).
 * Hive-runner applies config fallbacks on top; this only reports the file.
 * @param {string} cwd - repository root.
 * @returns {{ limits: Record<string, number>, error: string|null }}
 */
export function readRoleLimits(cwd) {
  const file = path.join(String(cwd), ROLE_LIMITS_FILE)
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') return { limits: {}, error: null }
    return { limits: {}, error: 'cannot read ' + ROLE_LIMITS_FILE + ': ' + String(error?.message ?? error) }
  }
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    return { limits: {}, error: 'invalid ' + ROLE_LIMITS_FILE + ': ' + String(error?.message ?? error) }
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { limits: {}, error: 'invalid ' + ROLE_LIMITS_FILE + ': expected an object of role -> integer' }
  }
  const limits = {}
  for (const [role, value] of Object.entries(parsed)) {
    if (!ROLE_NAME_RE.test(role)) {
      return { limits: {}, error: 'invalid ' + ROLE_LIMITS_FILE + ': role ' + JSON.stringify(role) + ' must match ' + String(ROLE_NAME_RE) }
    }
    if (!Number.isInteger(value) || value < 0 || value > ROLE_LIMIT_MAX) {
      return { limits: {}, error: 'invalid ' + ROLE_LIMITS_FILE + ': ' + role + ' must be an integer in 0..' + String(ROLE_LIMIT_MAX) }
    }
    limits[role] = value
  }
  return { limits, error: null }
}

/**
 * Resolve one last-run record path, validating the id and containment.
 * The card id is never trusted: anything that is not a single safe token
 * (separators, dots-only ids) resolves to null before touching the filesystem.
 * @param {string} cwd - repository root.
 * @param {unknown} cardId - card id from the task list.
 * @returns {string|null}
 */
export function lastRunPath(cwd, cardId) {
  if (typeof cwd !== 'string' || cwd === '') return null
  if (typeof cardId !== 'string' || !ID_RE.test(cardId)) return null
  const dir = path.resolve(cwd, RUNS_DIR)
  const file = path.resolve(dir, cardId + '.json')
  if (!file.startsWith(dir + path.sep)) return null
  return file
}

/**
 * Read one card's last-run record. Missing, unreadable, invalid or
 * out-of-contract files all degrade to null: a broken record never breaks the
 * snapshot. A record written by a worker activation also carries that worker's
 * `sessionId` (and its `agentName`); both are forwarded only when present so a
 * legacy record keeps its exact previous shape. hive-consensus `overlaps` and
 * the memory-recall `lessons` summary are forwarded verbatim for the shared
 * renderer to normalize, and are omitted from legacy records the same way.
 * @param {string} cwd - repository root.
 * @param {unknown} cardId - card id from the task list.
 * @returns {null|{ cardId: string, agent: string, startedAt: string|null, endedAt: string|null, status: 'done'|'failed'|'running', exitCode?: number, commit?: string, sessionId?: string, agentName?: string, overlaps?: Array<object>, lessons?: object, output: string }}
 */
export function readLastRun(cwd, cardId) {
  const file = lastRunPath(cwd, cardId)
  if (file === null) return null
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch {
    return null
  }
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    return null
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  if (!RUN_STATUSES.includes(parsed.status)) return null
  const record = {
    cardId: typeof parsed.cardId === 'string' && parsed.cardId !== '' ? parsed.cardId : cardId,
    agent: typeof parsed.agent === 'string' ? parsed.agent : '',
    startedAt: typeof parsed.startedAt === 'string' ? parsed.startedAt : null,
    endedAt: typeof parsed.endedAt === 'string' ? parsed.endedAt : null,
    status: parsed.status,
    output: typeof parsed.output === 'string' ? parsed.output.slice(0, MAX_RUN_OUTPUT_BYTES) : '',
  }
  if (Number.isInteger(parsed.exitCode)) record.exitCode = parsed.exitCode
  if (typeof parsed.commit === 'string' && parsed.commit !== '') record.commit = parsed.commit
  // Worker chat identity: forwarded verbatim, omitted on pre-0.6.4 records.
  if (typeof parsed.sessionId === 'string' && parsed.sessionId !== '') record.sessionId = parsed.sessionId
  if (typeof parsed.agentName === 'string' && parsed.agentName !== '') record.agentName = parsed.agentName
  // hive-consensus announcements and the memory-recall summary: forwarded
  // verbatim when present, normalized by the shared renderer. A malformed value
  // is dropped here and an older record gains no extra key.
  if (Array.isArray(parsed.overlaps)) record.overlaps = parsed.overlaps
  if (parsed.lessons !== null && typeof parsed.lessons === 'object' && !Array.isArray(parsed.lessons)) {
    record.lessons = parsed.lessons
  }
  return record
}

/**
 * Attach `lastRun` to every card of the current repository's task list.
 * Non-array input is returned untouched so the snapshot contract cannot change
 * shape because of a malformed CLI payload.
 * @param {string} cwd - repository root.
 * @param {unknown} tasks - parsed `hive-tasks list --json`.
 * @returns {unknown}
 */
export function attachLastRuns(cwd, tasks) {
  if (!Array.isArray(tasks)) return tasks
  return tasks.map(task => (
    task !== null && typeof task === 'object' && !Array.isArray(task)
      ? { ...task, lastRun: readLastRun(cwd, task.id) }
      : task
  ))
}

export const TASK_PAGE_LIMIT = 200;
/** Default rows per task-lane page. */
export const TASK_PAGE_SIZE = 50;

function taskSortTime(task) {
  const value = task && (task.stateChangedAt || task.updatedAt || task.createdAt)
  const time = Date.parse(value || '')
  if (Number.isFinite(time)) return time
  const id = String((task && task.id) || '')
  const numeric = id.match(/(\d+)$/)
  return numeric ? Number(numeric[1]) : Number.NaN
}

export function compareTaskRowsNewestFirst(left, right) {
  const leftTime = taskSortTime(left)
  const rightTime = taskSortTime(right)
  if (Number.isFinite(leftTime) && Number.isFinite(rightTime) && leftTime !== rightTime) {
    return rightTime - leftTime
  }
  if (Number.isFinite(leftTime) !== Number.isFinite(rightTime)) return Number.isFinite(leftTime) ? -1 : 1
  return String((right && right.id) || '').localeCompare(String((left && left.id) || ''))
}

/**
 * Page the snapshot task rows per lane. The response carries at most 200 rows
 * per lane plus aggregate totals; the browser asks for later pages by cursor.
 */
export function paginateTaskRows(tasks, stats, limit = TASK_PAGE_SIZE) {
  const rows = Array.isArray(tasks) ? tasks : []
  const byState = stats && typeof stats === 'object' && stats.byState && typeof stats.byState === 'object'
    ? stats.byState
    : null
  const size = Number.isFinite(limit) && limit > 0 ? Math.min(200, Math.floor(limit)) : TASK_PAGE_SIZE
  const lanePages = {}
  for (const state of ['pending', 'claimed', 'done', 'failed']) {
    const laneRows = rows
      .filter(task => task && (task.state || 'pending') === state)
      .sort(compareTaskRowsNewestFirst)
    const items = laneRows.slice(0, size)
    const value = byState ? Number(byState[state]) : Number.NaN
    const total = Number.isFinite(value) && value >= 0 ? value : laneRows.length
    lanePages[state] = { items, total, cursor: items.length, hasMore: items.length < total }
  }
  return lanePages
}

export function filterTaskRows(tasks, { state = '', search = '' } = {}) {
  let rows = Array.isArray(tasks) ? tasks : []
  if (state) rows = rows.filter(task => (task.state || 'pending') === state)
  const query = String(search || '').trim().toLowerCase()
  if (query) {
    rows = rows.filter(task =>
      String((task && task.id) || '').toLowerCase().includes(query) ||
      String((task && task.title) || '').toLowerCase().includes(query),
    )
  }
  return rows.sort(compareTaskRowsNewestFirst)
}

// ── action argument validation ──────────────────────────────────────────────

function invalid(field, rule) {
  return new HiveRequestError('hive/invalid-argument', 'action argument ' + field + ' ' + rule)
}

function optionalString(value, field, max = MAX_TEXT) {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string') throw invalid(field, 'must be a string')
  if (value.length > max) throw invalid(field, 'must be at most ' + String(max) + ' characters')
  if (value.includes('\u0000')) throw invalid(field, 'must not contain NUL bytes')
  return value
}

function requiredString(value, field, max = MAX_TEXT) {
  const text = optionalString(value, field, max)
  if (text === undefined || text.trim() === '') throw invalid(field, 'is required')
  return text
}

function optionalNumber(value, field, min, max, fallback) {
  if (value === undefined || value === null || value === '') return fallback
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isSafeInteger(number) || number < min || number > max) {
    throw invalid(field, 'must be an integer between ' + String(min) + ' and ' + String(max))
  }
  return number
}

/**
 * Plan size: a whole number of 0 or more; 0 means the planner has no card
 * cap, so it must reach `--max-cards` unchanged. Empty/omitted = 50.
 */
function planMaxCards(value) {
  if (value === undefined || value === null || value === '') return 50
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isSafeInteger(number) || number < 0) {
    throw invalid('maxCards', 'must be an integer of 0 or more (0 = unlimited)')
  }
  return number
}

function idArg(value, field = 'id') {
  const text = requiredString(value, field, 128)
  if (!ID_RE.test(text)) throw invalid(field, 'must match ' + String(ID_RE))
  return text
}

/** The destructive remove action takes a narrower, lowercase-hyphen card id. */
function removeIdArg(value) {
  const text = requiredString(value, 'id', 64)
  if (!REMOVE_ID_RE.test(text)) throw invalid('id', 'must match ' + String(REMOVE_ID_RE))
  return text
}

function agentArg(value, fallback = 'panel') {
  const text = optionalString(value, 'agent', 64)
  if (text === undefined || text === '') return fallback
  if (!AGENT_RE.test(text)) throw invalid('agent', 'must match ' + String(AGENT_RE))
  return text
}

function ttlArg(value, fallback = '5m') {
  const text = optionalString(value, 'ttl', 8)
  if (text === undefined || text === '') return fallback
  if (!TTL_RE.test(text)) throw invalid('ttl', 'must match ' + String(TTL_RE))
  return text
}

function shaArg(value, fallback = 'HEAD') {
  const text = optionalString(value, 'sha', 64)
  if (text === undefined || text === '') return fallback
  if (!SHA_RE.test(text)) throw invalid('sha', 'must match ' + String(SHA_RE))
  return text
}

function roleNameArg(value) {
  const text = requiredString(value, 'name', 32)
  if (!ROLE_NAME_RE.test(text)) throw invalid('name', 'must match ' + String(ROLE_NAME_RE))
  return text
}

function roleAdapterArg(value) {
  const text = optionalString(value, 'adapter', 16)
  if (text === undefined || text === '') return undefined
  if (!ROLE_ADAPTERS.includes(text)) {
    throw invalid('adapter', 'must be one of ' + ROLE_ADAPTERS.join(', '))
  }
  return text
}

function roleModelArg(value) {
  const text = optionalString(value, 'model', 64)
  if (text === undefined || text === '') return undefined
  if (!ROLE_MODEL_RE.test(text)) throw invalid('model', 'must match ' + String(ROLE_MODEL_RE))
  return text
}

/** Optional free-form role responsibility for `--description`; '' means omitted. */
function roleDescriptionArg(value) {
  const text = optionalString(value, 'description', 2000)
  return text === undefined || text === '' ? undefined : text
}

function stringList(value, field) {
  if (value === undefined || value === null) return []
  const items = Array.isArray(value) ? value : [value]
  if (items.length > MAX_LIST) throw invalid(field, 'accepts at most ' + String(MAX_LIST) + ' entries')
  return items.map((item, index) => {
    const name = field + '[' + String(index) + ']'
    if (typeof item !== 'string') throw invalid(name, 'must be a string')
    if (item === '' || item.trim() === '') throw invalid(name, 'must not be empty')
    if (item.length > MAX_LIST_ITEM) throw invalid(name, 'must be at most ' + String(MAX_LIST_ITEM) + ' characters')
    if (item.includes('\u0000')) throw invalid(name, 'must not contain NUL bytes')
    return item
  })
}

function pairs(flag, values) {
  return values.flatMap(value => [flag, value])
}

/**
 * Parse `hive gc` output (JSON when available, otherwise the human line) into
 * the archive counters surfaced by the action envelope.
 * @param {string} stdout
 * @returns {{ archivedTasks: number, archivedEventsBytes: number, keptTasks: number } | null}
 */
function parseGcOutput(stdout) {
  const text = String(stdout ?? '').trim()
  if (text === '') return null
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(text.slice(start, end + 1))
      if (parsed !== null && typeof parsed === 'object'
        && Number.isInteger(parsed.archivedTasks)
        && Number.isInteger(parsed.archivedEventsBytes)
        && Number.isInteger(parsed.keptTasks)) {
        return {
          archivedTasks: parsed.archivedTasks,
          archivedEventsBytes: parsed.archivedEventsBytes,
          keptTasks: parsed.keptTasks,
        }
      }
    } catch {
      // Fall through to the human-readable line.
    }
  }
  const match = text.match(/archived\s+(\d+)\s+task\(s\);\s*archived events:\s*(\d+)\s+byte\(s\);\s*kept\s+(\d+)\s+task\(s\)/i)
  if (match === null) return null
  return {
    archivedTasks: Number(match[1]),
    archivedEventsBytes: Number(match[2]),
    keptTasks: Number(match[3]),
  }
}

/** Validate a watch name/repo/ref token: non-empty, no control chars, no leading dash. */
function watchTextArg(value, field, max) {
  const text = requiredString(value, field, max)
  if (/[\u0000\r\n]/.test(text)) throw invalid(field, 'must not contain control characters')
  if (text.startsWith('-')) throw invalid(field, 'must not start with -')
  return text
}

/** Validate the optional createTasks switch (must be a boolean when present). */
function watchCreateTasksArg(value) {
  if (value === undefined || value === null) return false
  if (typeof value !== 'boolean') throw invalid('createTasks', 'must be a boolean')
  return value
}

/** Parse `hive watch list --json` (array or { watches: [...] }). */
function parseWatchList(stdout) {
  const text = String(stdout ?? '').trim()
  if (text === '') return []
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    return null
  }
  if (Array.isArray(parsed)) return parsed
  if (parsed !== null && typeof parsed === 'object' && Array.isArray(parsed.watches)) return parsed.watches
  return null
}

/**
 * The complete action allowlist. Each builder returns the trusted executable
 * key plus an argv array; no builder ever receives a raw command string.
 */
const ACTION_BUILDERS = Object.freeze({
  init: payload => ({
    bin: 'hive',
    argv: ['init', ...(payload.mode === 'stealth' || payload.stealth === true ? ['--stealth'] : []), ...(payload.force === true ? ['--force'] : [])],
  }),
  add: payload => {
    const argv = ['add', '--title', requiredString(payload.title, 'title', 2000)]
    const role = optionalString(payload.role, 'role', 128)
    if (role !== undefined && role !== '') argv.push('--role', role)
    argv.push(...pairs('--scope', stringList(payload.scope, 'scope')))
    argv.push(...pairs('--after', stringList(payload.after, 'after')))
    const acceptance = optionalString(payload.acceptance, 'acceptance', 2000)
    if (acceptance !== undefined && acceptance !== '') argv.push('--acceptance', acceptance)
    const priority = optionalNumber(payload.priority, 'priority', -1000, 1000, undefined)
    if (priority !== undefined) argv.push('--priority', String(priority))
    return { bin: 'tasks', argv }
  },
  plan: payload => {
    const argv = ['plan', '--goal', requiredString(payload.goal, 'goal', 4000), '--max-cards', String(planMaxCards(payload.maxCards))]
    if (payload.apply === true) argv.push('--apply')
    return { bin: 'run', argv }
  },
  claim: payload => ({
    bin: 'tasks',
    argv: ['claim', idArg(payload.id), '--agent', agentArg(payload.agent), '--ttl', ttlArg(payload.ttl)],
  }),
  done: payload => {
    const argv = ['done', idArg(payload.id)]
    const sha = optionalString(payload.sha, 'sha', 64)
    if (sha !== undefined && sha !== '') argv.push('--sha', shaArg(sha))
    const verdict = optionalString(payload.verdict, 'verdict', 8)
    if (verdict !== undefined && verdict !== '') {
      if (verdict !== 'pass' && verdict !== 'fail') throw invalid('verdict', 'must be "pass" or "fail"')
      argv.push('--verdict', verdict)
    }
    return { bin: 'tasks', argv }
  },
  fail: payload => ({
    bin: 'tasks',
    argv: ['fail', idArg(payload.id), '--reason', optionalString(payload.reason, 'reason', 2000) ?? 'failed from panel'],
  }),
  retry: payload => ({ bin: 'tasks', argv: ['retry', idArg(payload.id)] }),
  renew: payload => {
    const argv = ['renew', idArg(payload.id), '--ttl', ttlArg(payload.ttl)]
    const agent = optionalString(payload.agent, 'agent', 64)
    if (agent !== undefined && agent !== '') argv.push('--agent', agentArg(agent))
    return { bin: 'tasks', argv }
  },
  mode: payload => ({
    bin: 'hive',
    argv: ['mode', payload.mode === 'freeze' ? 'freeze' : 'free', '--reason', optionalString(payload.reason, 'reason', 2000) ?? 'panel'],
  }),
  learn: payload => ({
    bin: 'hive',
    argv: ['lesson', 'add', '--scope', optionalString(payload.scope, 'scope', 256) ?? '', requiredString(payload.text, 'text', 4000)],
  }),
  recall: payload => {
    const argv = ['recall', optionalString(payload.scope, 'scope', 512) ?? '']
    const limit = optionalNumber(payload.limit, 'limit', 1, 200, undefined)
    if (limit !== undefined) argv.push('--limit', String(limit))
    return { bin: 'hive', argv }
  },
  verdict: payload => {
    const argv = ['verdict', shaArg(payload.sha), '--result', payload.result === 'fail' ? 'fail' : 'pass']
    const note = optionalString(payload.note, 'note', 2000)
    if (note !== undefined && note !== '') argv.push('--note', note)
    return { bin: 'hive', argv }
  },
  run: payload => {
    const argv = [
      'run', '--once',
      '--agent', agentArg(payload.agent),
      '--concurrency', String(optionalNumber(payload.concurrency, 'concurrency', 1, 32, 3)),
    ]
    const budget = optionalString(payload.budget, 'budget', 64)
    if (budget !== undefined && budget !== '') argv.push('--budget', budget)
    if (payload.timeout !== undefined && payload.timeout !== null && payload.timeout !== '') argv.push('--timeout', ttlArg(payload.timeout))
    return { bin: 'run', argv }
  },
  commit: payload => {
    const argv = ['commit', '-m', optionalString(payload.message, 'message', 2000) ?? 'panel commit']
    argv.push(...pairs('--set', stringList(payload.set, 'set')))
    return { bin: 'moc', argv }
  },
  doctor: () => ({ bin: 'hive', argv: ['doctor'] }),
  'watch-add': payload => {
    const name = watchTextArg(payload.name, 'name', 128)
    const repo = watchTextArg(payload.repo, 'repo', 1024)
    const ref = watchTextArg(payload.ref, 'ref', 256)
    const paths = stringList(payload.paths, 'paths')
    if (paths.length === 0) throw invalid('paths', 'must contain at least one path')
    if (paths.some(item => item.startsWith('-'))) throw invalid('paths', 'entries must not start with -')
    if (paths.some(item => item.includes(','))) throw invalid('paths', 'entries must not contain commas (the CLI takes --paths a,b)')
    // hive watch add takes one comma-separated --paths value, not repeated --path flags.
    const argv = ['watch', 'add', '--name', name, '--repo', repo, '--ref', ref, '--paths', paths.join(',')]
    if (watchCreateTasksArg(payload.createTasks)) argv.push('--create-tasks')
    return { bin: 'hive', argv }
  },
  'watch-rm': payload => ({ bin: 'hive', argv: ['watch', 'rm', '--name', watchTextArg(payload.name, 'name', 128)] }),
  'watch-list': () => ({ bin: 'hive', argv: ['watch', 'list', '--json'] }),
  gc: payload => {
    // `hive gc --archive --before <ISO> --keep-events-mb 4`: beforeDays is the
    // only browser-controlled value; the ISO instant and 4 MiB event retention
    // are derived/trusted here.
    const days = optionalNumber(payload.beforeDays, 'beforeDays', 1, 3650, 90)
    const before = new Date(Date.now() - days * 86400 * 1000).toISOString()
    return { bin: 'hive', argv: ['gc', '--archive', '--before', before, '--keep-events-mb', '4'] }
  },
  // `hive roles add <name> [--adapter dsh|claude|codex] [--model M]
  // [--description TEXT]`; a role that already exists makes the CLI exit 2 with
  // an explanatory stderr, which the action envelope passes through unchanged
  // (no --force is ever sent).
  'roles-add': payload => {
    const argv = ['roles', 'add', roleNameArg(payload.name)]
    const adapter = roleAdapterArg(payload.adapter)
    if (adapter !== undefined) argv.push('--adapter', adapter)
    const model = roleModelArg(payload.model)
    if (model !== undefined) argv.push('--model', model)
    const description = roleDescriptionArg(payload.description)
    if (description !== undefined) argv.push('--description', description)
    return { bin: 'hive', argv }
  },
  // 'hive roles rm <name>': drops the role from .hive/roles.yaml. Neither
  // --force nor --keep-file is ever sent, so the CLI itself decides every
  // refusal (e.g. "role ... not found") and its stderr reaches the panel
  // unchanged. The host does not inspect cards/limits: hive roles rm does not
  // check in-flight work, and the contract file is kept by the CLI.
  'roles-remove': payload => ({
    bin: 'hive',
    argv: ['roles', 'rm', roleNameArg(payload.name)],
  }),
  // 'hive tasks rm <id>' goes through the hive router to hive-tasks. No --force
  // is ever sent: a claimed card is refused by the CLI, and that refusal (like
  // a second delete's "not found") reaches the panel in stderr unchanged.
  remove: payload => ({
    bin: 'hive',
    argv: ['tasks', 'rm', removeIdArg(payload.id)],
  }),
})

/** Allowlisted action names (the `/api/actions` catalog). */
export const ACTION_NAMES = Object.freeze(Object.keys(ACTION_BUILDERS))

/**
 * Build one allowlisted action as a `{ bin, argv }` pair.
 * @param {string} action - action name from {@link ACTION_NAMES}.
 * @param {object} [payload] - JSON body from the panel.
 * @returns {{ bin: string, argv: string[] }} trusted executable key plus validated argv tokens.
 */
export function actionInvocation(action, payload = {}) {
  const build = ACTION_BUILDERS[action]
  if (build === undefined) {
    throw new HiveRequestError('hive/unknown-action', 'unknown action ' + JSON.stringify(String(action)))
  }
  const body = payload !== null && typeof payload === 'object' && !Array.isArray(payload) ? payload : {}
  return build(body)
}

/**
 * Build one allowlisted action as a quoted `bash -c` command string.
 * @param {string} action - action name from {@link ACTION_NAMES}.
 * @param {object} [payload] - JSON body from the panel.
 * @param {object} [bins] - trusted executable overrides.
 * @returns {string} the command string handed to `ctx.shell.resolve`.
 */
export function commandForAction(action, payload = {}, bins = DEFAULT_BINS) {
  const invocation = actionInvocation(action, payload)
  return buildCommand(bins[invocation.bin], invocation.argv)
}

// ── host bridge ────────────────────────────────────────────────────────────

function serviceOf(ctx, name) {
  if (ctx === null || typeof ctx !== 'object') return undefined
  if (typeof ctx.get === 'function') {
    try {
      return ctx.get(name)
    } catch {
      return undefined
    }
  }
  return ctx[name]
}

/** A best-effort diagnostic logger that can never take the route down. */
function createLog(ctx) {
  return (message, error) => {
    try {
      if (typeof ctx?.logger?.warn === 'function') ctx.logger.warn('[hive-panel] ' + message, error)
      else if (error !== undefined) console.warn('[hive-panel] ' + message, error)
    } catch {
      // Diagnostics are not part of the contract.
    }
  }
}

/**
 * Build the registrar that tells the resident Hive runner which Session is the
 * queen and which repository it drives.
 *
 * The supervisor only dispatches repositories it tracks, so a Session that
 * becomes queen by prompt auto-injection (or a panel init/queen-on) must also
 * add its cwd. When the mounted supervisor exposes `addRepo(repo)` (the
 * `hiveSupervisor` service in dsh-hive-runner does; it is idempotent by
 * normalised path and its `status().repos` list then shows the repository) we
 * register the cwd first; otherwise the repo step is skipped and only the
 * queen Session is registered. Nothing is removed on unload/exit: the repo
 * registration is deliberately one-way.
 *
 * @param {object} ctx - host Cordis context (may expose `hiveSupervisor`).
 * @param {(message: string, error?: unknown) => void} [log] - diagnostics sink.
 * @returns {(sessionId: string, cwd?: string) => boolean} true when a runner accepted the id.
 */
export function createQueenSessionRegistrar(ctx, log = () => {}) {
  return function registerQueenSession(sessionId, cwd) {
    if (typeof sessionId !== 'string' || sessionId === '') return false
    let runner
    try {
      runner = ctx.get('hiveSupervisor')
    } catch (error) {
      log('hive-runner queen registration lookup failed', error)
      return false
    }
    if (runner === undefined) return false

    // Repository step: only an initialised repository (queen role file present)
    // is added; addRepo is idempotent, so repeated activations/snapshots are safe.
    if (typeof cwd === 'string' && cwd !== '' && hasQueenRole(cwd)) {
      if (typeof runner.addRepo === 'function') {
        try {
          runner.addRepo(cwd)
        } catch (error) {
          log('hive-runner repository registration failed: ' + cwd, error)
        }
      } else if (typeof runner.hasRepo === 'function' && runner.hasRepo(cwd) !== true) {
        log('hive-runner supervisor does not expose addRepo(); repository not registered: ' + cwd)
      }
    }

    if (typeof runner.setQueenSession !== 'function') return false
    try {
      // Pass the repository explicitly. Inference from a live Session only works
      // while its agent is loaded; after DSH restarts / idle disposal the panel
      // snapshot still activates queen mode but a one-argument call throws
      // (setQueenSession: repo is required), leaving the supervisor with no queen
      // and the swarm stopped until the agent happens to activate again.
      runner.setQueenSession(sessionId, typeof cwd === 'string' && cwd !== '' ? cwd : undefined)
      return true
    } catch (error) {
      log('hive-runner queen registration failed', error)
      return false
    }
  }
}

/**
 * Parse a request URL defensively: malformed percent escapes return a typed 400
 * instead of letting `URLSearchParams` throw out of the fetch handler.
 * @param {Request} request - incoming same-origin request.
 * @returns {{ url: URL, search: URLSearchParams, query: object }}
 * @throws {HiveRequestError} `hive/invalid-request` (400) for a bad URL/encoding.
 */
function parseHiveRequest(request) {
  const raw = typeof request?.url === 'string' ? request.url : ''
  if (raw === '') throw new HiveRequestError('hive/invalid-request', 'invalid request URL')
  // Every '%' must start a two-hex-digit escape; otherwise the browser sent a
  // malformed URL and the host must answer JSON 400, never crash.
  let rest = raw
  while (rest.includes('%')) {
    const index = rest.indexOf('%')
    const hex = rest.slice(index + 1, index + 3)
    if (!/^[0-9A-Fa-f]{2}$/.test(hex)) {
      throw new HiveRequestError('hive/invalid-request', 'malformed percent-encoding in the request URL')
    }
    rest = rest.slice(index + 3)
  }
  let url
  try {
    url = new URL(raw)
  } catch {
    throw new HiveRequestError('hive/invalid-request', 'invalid request URL')
  }
  let query
  try {
    query = Object.fromEntries(url.searchParams.entries())
  } catch {
    throw new HiveRequestError('hive/invalid-request', 'malformed percent-encoding in the request URL')
  }
  return { url, search: url.searchParams, query }
}
/**
 * Build the transport-independent host bridge: op + payload -> JSON outcome.
 *
 * @param {object} ctx - host Cordis context carrying
 *   connection/sessions/workingDirectory/shell (+ optional sandboxPolicy/sessionPersistence).
 * @param {{ writable?: boolean, autoQueen?: boolean, bins?: object, binSources?: object, queen?: object, contract?: object, registerQueenSession?: Function, timeoutMs?: number, actionTimeoutMs?: number, log?: Function }} [config]
 *   `autoQueen` (default true) lets an initialised snapshot mark the Session as queen;
 *   `registerQueenSession` registers the queen Session with the Hive supervisor.
 * @returns {{
 *   status: (sessionId: string, signal?: AbortSignal, params?: object) => Promise<object>,
 *   snapshot: (sessionId: string, signal?: AbortSignal, params?: object) => Promise<object>,
 *   actions: (sessionId: string, params?: object) => Promise<object>,
 *   action: (name: string, payload: object, sessionId: string, signal?: AbortSignal, params?: object) => Promise<{ status: number, body: object }>
 * }}
 */
export function createBridge(ctx, config = {}) {
  const writable = config.writable === true
  const autoQueen = config.autoQueen !== false
  const bins = normalizeBins(config.bins)
  const queen = config.queen
  const contract = config.contract
  const binSources = config.binSources !== null && typeof config.binSources === 'object' ? config.binSources : {}
  const queenExits = config.queenExits instanceof Map ? config.queenExits : new Map()
  const onQueenExit = typeof config.onQueenExit === 'function' ? config.onQueenExit : () => null
  const log = typeof config.log === 'function' ? config.log : () => {}
  const snapshotTimeoutMs = Number.isSafeInteger(config.timeoutMs) && config.timeoutMs > 0
    ? config.timeoutMs
    : DEFAULT_SNAPSHOT_TIMEOUT_MS
  const actionTimeoutMs = Number.isSafeInteger(config.actionTimeoutMs) && config.actionTimeoutMs > 0
    ? config.actionTimeoutMs
    : DEFAULT_ACTION_TIMEOUT_MS

  const shell = serviceOf(ctx, 'shell')
  if (shell === undefined || typeof shell.resolve !== 'function' || typeof shell.execute !== 'function') {
    // Fail loud instead of silently spawning child processes: child_process would
    // bypass the Session sandbox policy, credential scrubbing, and output caps.
    throw new Error('hive-panel: ctx.shell is unavailable; mount a bash executor (dsh-bash-sandbox / dsh-bash-local)')
  }
  const sandboxPolicy = serviceOf(ctx, 'sandboxPolicy')
  const sessionPersistence = serviceOf(ctx, 'sessionPersistence')

  /**
   * Tiny TTL cache: identical parameters inside {@link CACHE_TTL_MS} are served
   * from host memory instead of re-running the Hive CLI. This keeps the panel's
   * 3s poll from re-reading git refs, tasks, and events on every request and lets
   * the status and tasks routes share one `hive-tasks list --json` result.
   * @returns {{ get: (key: string) => unknown, set: (key: string, value: unknown) => void, clear: () => void }}
   */
  function createTtlCache() {
    const entries = new Map()
    return {
      get(key) {
        const entry = entries.get(key)
        if (entry === undefined) return undefined
        if (Date.now() - entry.at > CACHE_TTL_MS) {
          entries.delete(key)
          return undefined
        }
        return entry.value
      },
      set(key, value) {
        entries.set(key, { at: Date.now(), value })
      },
      clear() {
        entries.clear()
      },
    }
  }
  const probeCache = createTtlCache()
  const taskRowsCache = createTtlCache()
  const statusCache = createTtlCache()
  const snapshotCache = createTtlCache()
  /**
   * Parsed read cache keyed by repository + readonly. The signature is the
   * tasks ref SHA plus the events file size/mtime; an unchanged signature reuses
   * the already-parsed task/event rows and snapshot values without spawning or
   * deserialising anything. A changed signature clears the short TTL caches too,
   * so a new ref/events write is visible on the next request.
   */
  const parsedReadCache = new Map()
  const lastReadSignatures = new Map()
  function readCacheKey(cwd) {
    return String(cwd) + '|' + (writable ? 'read-write' : 'read-only')
  }
  function currentReadSignature(cwd) {
    return String(readTasksRefSha(cwd) ?? 'no-ref') + '|' + readEventsFileSignature(cwd)
  }
  function getParsedEntry(cwd) {
    const key = readCacheKey(cwd)
    const signature = currentReadSignature(cwd)
    const entry = parsedReadCache.get(key)
    if (entry === undefined || entry.signature !== signature) return null
    return entry
  }
  function setParsedEntry(cwd, patch) {
    const key = readCacheKey(cwd)
    const signature = currentReadSignature(cwd)
    let entry = parsedReadCache.get(key)
    if (entry === undefined || entry.signature !== signature) entry = { signature }
    Object.assign(entry, patch)
    parsedReadCache.set(key, entry)
    return entry
  }
  function noteReadSignature(cwd) {
    const key = readCacheKey(cwd)
    const signature = currentReadSignature(cwd)
    const previous = lastReadSignatures.get(key)
    if (previous !== undefined && previous !== signature) {
      statusCache.clear()
      snapshotCache.clear()
      taskRowsCache.clear()
    }
    lastReadSignatures.set(key, signature)
    return signature
  }
  /** Deduplicates concurrent task-list reads per repository. */
  const taskRowsLoading = new Map()

  /** Resolve one Session id to its effective cwd; the browser never supplies a path. */
  async function resolveSession(sessionId) {
    if (typeof sessionId !== 'string' || sessionId === '') {
      throw new HiveRequestError('hive/invalid-argument', 'sessionId is required')
    }
    let session
    try {
      session = ctx.sessions.get(sessionId)
    } catch (error) {
      throw new HiveRequestError('hive/session-unknown', 'cannot read Session ' + JSON.stringify(sessionId) + ': ' + String(error?.message ?? error))
    }
    if (session !== undefined) {
      let cwd
      try {
        cwd = ctx.workingDirectory.get(session)
      } catch (error) {
        throw new HiveRequestError('hive/cwd-unavailable', 'cannot resolve the Session working directory: ' + String(error?.message ?? error))
      }
      if (typeof cwd !== 'string' || cwd === '') {
        throw new HiveRequestError('hive/cwd-unavailable', 'the Session working directory is empty')
      }
      return { session, cwd }
    }
    // Cold Session: creation-time project only; a later `cd` lives in the live projection.
    if (sessionPersistence !== undefined && typeof sessionPersistence.stat === 'function') {
      let stored
      try {
        stored = await sessionPersistence.stat(sessionId)
      } catch {
        stored = undefined
      }
      if (stored !== undefined && stored !== null) {
        const cwd = stored.header?.cwd ?? ctx.workingDirectory?.defaultDirectory
        if (typeof cwd === 'string' && cwd !== '') return { session: undefined, cwd }
      }
    }
    throw new HiveRequestError('hive/session-unknown', 'no live or stored Session ' + JSON.stringify(sessionId))
  }

  /** Resolve one shell execution request under the Session's sandbox policy. */
  function makeRequest(command, { cwd, session, timeoutMs, signal }) {
    const request = { command, workdir: cwd, timeoutMs, stdoutMaxBytes: STDOUT_MAX_BYTES }
    if (signal !== undefined && signal !== null) request.signal = signal
    if (sandboxPolicy !== undefined && typeof sandboxPolicy.resolve === 'function') {
      try {
        request.sandboxPolicy = sandboxPolicy.resolve(session === undefined ? {} : { session })
      } catch (error) {
        throw new HiveRequestError('hive/sandbox-policy', 'cannot resolve the Session sandbox policy: ' + String(error?.message ?? error))
      }
    }
    return request
  }

  /** Execute one fixed command through the DSH shell seam. */
  async function execute(command, options) {
    const request = makeRequest(command, options)
    let execution
    try {
      const spec = shell.resolve(request)
      execution = await shell.execute(spec)
    } catch (error) {
      if (error instanceof HiveRequestError) throw error
      throw new HiveRequestError('hive/exec-unavailable', 'cannot execute ' + JSON.stringify(command) + ': ' + String(error?.message ?? error), 500)
    }
    let result
    try {
      result = await execution.result()
    } catch (error) {
      throw new HiveRequestError('hive/exec-failed', 'command failed to settle: ' + String(error?.message ?? error), 500)
    }
    if (result === undefined || result === null) {
      throw new HiveRequestError('hive/exec-failed', 'command returned no result', 500)
    }
    return result
  }

  /** Execute one fixed command, folding infrastructure failures into a null result. */
  async function tryExecute(command, options) {
    try {
      return await execute(command, options)
    } catch (error) {
      log('probe failed: ' + command, error)
      return undefined
    }
  }

  /** Actionable diagnostic for a bin whose PATH name and npx fallback both failed. */
  function missingBinHint(key) {
    const executable = typeof bins[key] === 'string' ? bins[key] : String(DEFAULT_BINS[key])
    const packages = BIN_PACKAGES[key] ?? []
    const install = packages.length === 0 ? 'npm i -g <package>' : 'npm i -g ' + packages.join(' ')
    return '[hive-panel] ' + String(key) + ' CLI ' + JSON.stringify(executable)
      + ' was not found on the PATH of the DSH shell and the npx fallback did not run it; install it once with "'
      + install + '" or set config.bins.' + String(key) + ' to an absolute path.'
  }

  /**
   * Execute one fixed command; when the bare PATH executable is missing, retry
   * the same argv once through `npx -y -p <package> ... <bin>`. An explicit
   * absolute bin (no npx fallback) fails with the same install hint.
   */
  async function executeWithFallback(command, fallback, options, key) {
    // The startup probe already established that neither PATH nor a linked repo
    // provides this bin: go straight to npx instead of paying the failed spawn.
    if (binSources[key] === 'npx' && typeof fallback === 'string') {
      const viaNpx = await execute(fallback, options)
      if (!missingBinary(viaNpx)) return viaNpx
      return appendStderr(viaNpx, missingBinHint(key))
    }
    const first = await execute(command, options)
    if (!missingBinary(first)) return first
    if (typeof fallback === 'string') {
      log('bin ' + String(key) + ' is not on the shell PATH; retrying through npx')
      const retried = await execute(fallback, options)
      if (!missingBinary(retried)) return retried
      return appendStderr(retried, missingBinHint(key))
    }
    return appendStderr(first, missingBinHint(key))
  }

  /** tryExecute + npx fallback (snapshot fan-out and per-command probes). */
  async function tryExecuteWithFallback(command, fallback, options, key) {
    try {
      return await executeWithFallback(command, fallback, options, key)
    } catch (error) {
      log('probe failed: ' + command, error)
      return undefined
    }
  }

  function readMode(result) {
    const parsed = result === undefined ? null : parseJson(result.stdout?.text, null)
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed
    return { mode: 'free' }
  }

  /** Report the current queen state in the snapshot contract. */
  function queenSnapshot(sessionId, cwd) {
    let state
    if (queen !== undefined && typeof queen.snapshotFor === 'function') {
      try {
        state = queen.snapshotFor(sessionId)
      } catch (error) {
        log('queen snapshot failed', error)
      }
    }
    const stored = state?.active === true ? null : (queenExits.get(sessionId) ?? null)
    // Only a meaningful exit (supervisor cleared, turn interrupted, or the stop
    // message delivered) is surfaced; a no-op exit keeps the old snapshot shape.
    const meaningful = stored !== null && stored !== undefined
      && (stored.supervisor?.cleared === true || stored.interrupted === true || stored.messageDelivered === true)
    return {
      active: state?.active === true,
      source: state?.active === true ? (state.source ?? null) : null,
      repo: cwd,
      ...(meaningful ? { exit: stored } : {}),
    }
  }

  /** Report the repository contract-refresh state in the snapshot contract. */
  function contractSnapshot(cwd) {
    let state
    if (contract !== undefined && typeof contract.statusFor === 'function') {
      try {
        state = contract.statusFor(cwd)
      } catch (error) {
        log('contract snapshot failed', error)
      }
    }
    return {
      version: Number.isSafeInteger(state?.version) ? state.version : CONTRACT_VERSION,
      repoVersion: Number.isSafeInteger(state?.repoVersion) ? state.repoVersion : null,
      status: typeof state?.status === 'string' ? state.status : 'unknown',
      error: typeof state?.error === 'string' && state.error !== '' ? state.error : null,
    }
  }

  /** The prompt auto-injection and the panel paths share one supervisor registrar. */
  const registerQueenSession = typeof config.registerQueenSession === 'function'
    ? config.registerQueenSession
    : createQueenSessionRegistrar(ctx, log)

  /**
   * Auto-activate queen mode for an initialised Session before a snapshot is
   * returned. Idempotent: the controller does not rewrite an active session and
   * refuses sessions the user explicitly closed.
   */
  function autoActivateQueen(sessionId, cwd) {
    if (!autoQueen || queen === undefined || typeof queen.autoMark !== 'function') return false
    try {
      return queen.autoMark({ sessionId, cwd }) === true
    } catch (error) {
      log('queen auto-activation failed', error)
      return false
    }
  }

  /**
   * Build the snapshot `roles` field: the role list from `hive roles list
   * --json` merged with the persisted per-role limits file. The panel settings
   * view reads this field, so a successful `roles-add` shows up on the next
   * poll without any explicit refresh endpoint.
   */
  function rolesSnapshot(cwd, result) {
    const errors = []
    let rows = []
    if (result === undefined) {
      errors.push('hive roles list did not run')
    } else if (result.exitCode !== 0) {
      const stderr = String(result.stderr?.text ?? '').trim()
      errors.push('hive roles list exited ' + String(result.exitCode) + (stderr === '' ? '' : ': ' + stderr))
    } else {
      rows = normalizeRoleRows(parseJson(result.stdout?.text, []))
    }
    const persisted = readRoleLimits(cwd)
    if (persisted.error !== null) errors.push(persisted.error)
    const list = rows.map(row => ({
      ...row,
      limit: Object.prototype.hasOwnProperty.call(persisted.limits, row.name) ? persisted.limits[row.name] : null,
    }))
    return {
      list,
      limits: persisted.limits,
      error: errors.length === 0 ? null : errors.join('; '),
    }
  }

  /**
   * Probe `refs/hive/v1` once per cache window and share the result across the
   * status, snapshot, and task routes (the CLI read is the slow part).
   * @param {string} cwd - repository root.
   * @param {object} session - live Session for the sandbox policy.
   * @param {AbortSignal} [signal] - caller cancellation.
   * @returns {Promise<boolean>} whether the repository is Hive-initialised.
   */
  async function probeInitialised(cwd, session, signal) {
    const cached = probeCache.get(cwd)
    if (cached !== undefined) return cached
    const refs = await tryExecute(SNAPSHOT_READS.refs, { cwd, session, timeoutMs: PROBE_TIMEOUT_MS, signal })
    const refsText = refs !== undefined && refs.exitCode === 0 ? String(refs.stdout?.text ?? '') : ''
    // hive init writes .hive/roles.yaml (and friends) and no refs yet: accept either signal.
    const initialised = isHiveInitialised(cwd, refsText)
    probeCache.set(cwd, initialised)
    return initialised
  }

  /**
   * One `hive-tasks list --json` result per cache window, shared by the status
   * counts and the paginated task route (no lastRun attached: that is the
   * separate id detail read).
   * @param {string} cwd - repository root.
   * @param {object} session - live Session for the sandbox policy.
   * @param {AbortSignal} [signal] - caller cancellation.
   * @returns {Promise<object[]>} raw task rows.
   */
  async function cachedTaskRows(cwd, session, signal) {
    const cacheKey = readCacheKey(cwd)
    const parsed = getParsedEntry(cwd)
    if (parsed !== null && Array.isArray(parsed.taskRows)) return parsed.taskRows
    const cached = taskRowsCache.get(cwd)
    if (cached !== undefined) return cached
    // One in-flight CLI read per repository: polling status while the warmup is
    // running must not spawn duplicate `hive-tasks list` commands.
    if (taskRowsLoading.has(cacheKey)) return taskRowsLoading.get(cacheKey)
    const commands = snapshotCliCommands(bins)
    const fallbacks = snapshotFallbackCommands(bins)
    const loading = (async () => {
      try {
        const tasksResult = await tryExecuteWithFallback(
          commands.tasks,
          fallbacks.tasks,
          { cwd, session, timeoutMs: snapshotTimeoutMs, signal },
          'tasks',
        )
        const rows = parseJson(tasksResult?.stdout?.text, [])
        const value = Array.isArray(rows) ? rows : []
        setParsedEntry(cwd, { taskRows: value })
        taskRowsCache.set(cwd, value)
        return value
      } finally {
        taskRowsLoading.delete(cacheKey)
      }
    })()
    taskRowsLoading.set(cacheKey, loading)
    return loading
  }

  /** Counts and lane totals derived from the shared task rows. */
  function taskCounts(rows) {
    const byState = {}
    const byRole = {}
    for (const row of rows) {
      if (row === null || typeof row !== 'object') continue
      const state = String(row.state ?? '')
      const role = String(row.role ?? '')
      if (state !== '') byState[state] = (byState[state] ?? 0) + 1
      if (role !== '') byRole[role] = (byRole[role] ?? 0) + 1
    }
    return { total: rows.length, byState, byRole }
  }

  /** Lightweight supervisor summary for the top bar (host service, no HTTP). */
  function supervisorSummary() {
    const supervisor = serviceOf(ctx, 'hiveSupervisor')
    if (supervisor === undefined || typeof supervisor.status !== 'function') {
      return { available: false, repos: [], queens: 0, waiting: null }
    }
    try {
      const state = supervisor.status()
      const repos = Array.isArray(state?.repos)
        ? state.repos.map(entry => ({
          repo: entry?.repo ?? null,
          state: entry?.state ?? null,
          paused: entry?.paused === true,
          running: entry?.running ?? null,
          queued: entry?.queued ?? null,
          lastCheckAt: entry?.lastCheckAt ?? null,
          lastError: entry?.lastError ?? null,
        }))
        : []
      return {
        available: true,
        queens: Array.isArray(state?.queens) ? state.queens.length : 0,
        waiting: state?.waiting ?? null,
        repos,
      }
    } catch (error) {
      log('supervisor summary failed', error)
      return { available: false, repos: [], queens: 0, waiting: null, error: 'supervisor status failed' }
    }
  }

  /**
   * `/api/status`: counts + supervisor summary only, never the board, lane rows,
   * roles, or full event list. Runs at most one refs probe and one tasks CLI read
   * per 2s window; the tasks route reuses the same cached rows.
   * @param {string} sessionId - live Session id.
   * @param {AbortSignal} [signal] - caller cancellation.
   * @param {object} [params] - query parameters (repo scope enforced).
   * @returns {Promise<object>} lightweight status payload.
   */
  async function status(sessionId, signal, params = {}) {
    const { session, cwd } = await resolveSession(sessionId)
    assertRepoScope(params, cwd, 'status')
    // Invalidate the short TTL caches immediately when the ref/events signature changed.
    noteReadSignature(cwd)
    const cached = statusCache.get(cwd)
    if (cached !== undefined) return { ...cached, cached: true }
    // First paint must never wait for the Hive CLI (the PATH bin can fall back
    // to a multi-second `npx` start). Marker files answer `initialised`
    // synchronously; a refs-only repository is probed with a short budget and
    // the snapshot path remains authoritative.
    let initialised = isHiveInitialised(cwd, '') || hasQueenRole(cwd)
    if (!initialised) {
      const known = probeCache.get(cwd)
      if (known !== undefined) initialised = known
    } else {
      probeCache.set(cwd, true)
    }
    if (initialised) autoActivateQueen(sessionId, cwd)
    // Contract refresh is an upgrade, not a queen action: a repo whose queen is
    // explicitly off must still receive the newer role contracts and planner role.
    if (initialised) contract.ensure(cwd, session)
    const queenState = queenSnapshot(sessionId, cwd)
    if (queenState.active) registerQueenSession(sessionId, cwd)
    // Counts come from the parsed read cache / shared task cache when warm;
    // otherwise the first request returns immediately with `warming: true` and
    // fills the cache in the background (the panel's next poll sees the counts).
    const parsedEntry = getParsedEntry(cwd)
    let tasks = { total: 0, byState: {}, byRole: {}, warming: false }
    if (initialised) {
      const warmRows = parsedEntry !== null && Array.isArray(parsedEntry.taskRows)
        ? parsedEntry.taskRows
        : taskRowsCache.get(cwd)
      if (warmRows !== undefined) {
        tasks = { ...taskCounts(warmRows), warming: false }
      } else {
        tasks = { total: null, byState: {}, byRole: {}, warming: true }
        // Never spawn the CLI on the status request path: the response is sent
        // first, then the macrotask warms the shared row cache for the next poll.
        setTimeout(() => {
          void cachedTaskRows(cwd, session, signal).catch(error => log('task warmup failed', error))
        }, 0)
      }
    }
    const eventRows = parsedEntry !== null && Array.isArray(parsedEntry.eventRows)
      ? parsedEntry.eventRows
      : readEventRows(cwd)
    const eventKinds = new Map()
    for (const event of eventRows) {
      const kind = String(event?.kind ?? '')
      if (kind === '') continue
      eventKinds.set(kind, (eventKinds.get(kind) ?? 0) + 1)
    }
    const kinds = [...eventKinds.entries()]
      .map(([kind, count]) => ({ kind, count }))
      .sort((left, right) => right.count - left.count || left.kind.localeCompare(right.kind))
      .slice(0, 12)
    setParsedEntry(cwd, { eventRows, eventKinds: kinds })
    const value = {
      at: new Date().toISOString(),
      repo: cwd,
      initialised,
      writable,
      queen: queenState,
      contract: contractSnapshot(cwd),
      counts: { tasks, events: { total: eventRows.length, kinds } },
      supervisor: supervisorSummary(),
      binSource: { ...binSources },
      cached: false,
    }
    // A warming response is never cached: the next poll must observe the counts.
    if (tasks.warming !== true) statusCache.set(cwd, value)
    return value
  }
  async function snapshot(sessionId, signal, params) {
    const { session, cwd } = await resolveSession(sessionId)
    assertRepoScope(params, cwd, 'snapshot')
    // Invalidate the short TTL caches immediately when the ref/events signature changed.
    noteReadSignature(cwd)
    // The cheap host-memory queen state is part of the key so an explicit
    // queen-off/queen-on (or /queen command) never gets a stale cached snapshot.
    const queenBeforeCache = queenSnapshot(sessionId, cwd)
    const cacheKey = cwd + '|' + sessionId + '|' + (queenBeforeCache.active ? (queenBeforeCache.source ?? 'active') : 'off')
    const cachedSnapshot = snapshotCache.get(cacheKey)
    if (cachedSnapshot !== undefined) return cachedSnapshot
    const payload = {
      at: new Date().toISOString(),
      repo: cwd,
      initialised: false,
      mode: { mode: 'free' },
      board: [],
      boardError: null,
      tasks: [],
      stats: null,
      events: [],
      eventTotal: 0,
      eventKinds: [],
      writable,
      queen: { active: false, source: null, repo: cwd },
      contract: { version: CONTRACT_VERSION, repoVersion: null, status: 'unknown', error: null },
      roles: { list: [], limits: {}, error: null },
    }
    const initialised = await probeInitialised(cwd, session, signal)
    if (initialised) contract.ensure(cwd, session)
    if (initialised) autoActivateQueen(sessionId, cwd)
    payload.queen = queenSnapshot(sessionId, cwd)
    if (payload.queen.active) registerQueenSession(sessionId, cwd)
    payload.contract = contractSnapshot(cwd)
    if (!initialised) {
      const eventRows = readEventRows(cwd)
      const eventKinds = readEventKinds(cwd)
      payload.events = eventRows.slice(0, MAX_EVENTS)
      payload.eventTotal = eventRows.length
      payload.eventKinds = eventKinds
      setParsedEntry(cwd, { eventRows, eventKinds })
      snapshotCache.set(cacheKey, payload)
      return payload
    }
    const parsedEntry = getParsedEntry(cwd)
    if (parsedEntry !== null && parsedEntry.snapshot !== undefined
      && Array.isArray(parsedEntry.taskRows) && Array.isArray(parsedEntry.eventRows)) {
      const data = parsedEntry.snapshot
      const cachedValue = {
        ...payload,
        initialised: true,
        mode: data.mode,
        board: data.board,
        boardError: data.boardError,
        tasks: data.tasks,
        lanePages: data.lanePages,
        stats: data.stats,
        events: parsedEntry.eventRows.slice(0, MAX_EVENTS),
        eventTotal: parsedEntry.eventRows.length,
        eventKinds: Array.isArray(parsedEntry.eventKinds) ? parsedEntry.eventKinds : [],
        roles: data.roles,
      }
      snapshotCache.set(cacheKey, cachedValue)
      return cachedValue
    }
    const commands = snapshotCliCommands(bins)
    const fallbacks = snapshotFallbackCommands(bins)
    // The task list feed is shared with /api/status and /api/tasks (2s window);
    // the remaining snapshot reads still run in parallel, never serially.
    const [board, stats, mode, roles, taskRows] = await Promise.all([
      tryExecuteWithFallback(commands.board, fallbacks.board, { cwd, session, timeoutMs: snapshotTimeoutMs, signal }, 'hive'),
      tryExecuteWithFallback(commands.stats, fallbacks.stats, { cwd, session, timeoutMs: snapshotTimeoutMs, signal }, 'tasks'),
      tryExecute(SNAPSHOT_READS.mode, { cwd, session, timeoutMs: PROBE_TIMEOUT_MS, signal }),
      tryExecuteWithFallback(commands.roles, fallbacks.roles, { cwd, session, timeoutMs: snapshotTimeoutMs, signal }, 'hive'),
      cachedTaskRows(cwd, session, signal),
    ])
    const boardRead = parseBoardSnapshot(board)
    const statsValue = parseJson(stats?.stdout?.text, null)
    // List payloads never carry lastRun: the drawer fetches the id detail
    // (`op=task&id=`) which attaches .hive/runs/<id>.json there.
    const lanePages = paginateTaskRows(taskRows, statsValue)
    const eventRows = readEventRows(cwd)
    const eventKinds = readEventKinds(cwd)
    const modeValue = readMode(mode)
    const rolesValue = rolesSnapshot(cwd, roles)
    const tasksValue = Object.values(lanePages).flatMap(page => page.items)
    setParsedEntry(cwd, {
      taskRows,
      eventRows,
      eventKinds,
      snapshot: {
        mode: modeValue,
        board: boardRead.board,
        boardError: boardRead.boardError,
        tasks: tasksValue,
        lanePages,
        stats: statsValue,
        roles: rolesValue,
      },
    })
    const value = {
      ...payload,
      initialised: true,
      mode: modeValue,
      board: boardRead.board,
      boardError: boardRead.boardError,
      tasks: tasksValue,
      lanePages,
      stats: statsValue,
      events: eventRows.slice(0, MAX_EVENTS),
      eventTotal: eventRows.length,
      eventKinds,
      roles: rolesValue,
    }
    snapshotCache.set(cacheKey, value)
    return value
  }

  async function actions(sessionId, params) {
    const { cwd } = await resolveSession(sessionId)
    assertRepoScope(params, cwd, 'actions')
    return {
      writable,
      autoQueen,
      actions: [...ACTION_NAMES, QUEEN_ON_ACTION, QUEEN_OFF_ACTION],
      repo: cwd,
    }
  }

  /** Normalize one shell result into the action contract `{ ok, code, stdout, stderr }`. */
  function actionBody(result) {
    const truncated = result.stdout?.truncated === true || result.stderr?.truncated === true
    const exitCode = typeof result.exitCode === 'number'
      ? result.exitCode
      : result.timedOut === true ? 124 : 1
    const notes = []
    if (result.timedOut === true) notes.push('[hive-panel] command timed out')
    if (result.aborted === true) notes.push('[hive-panel] command aborted')
    if (truncated) notes.push('[hive-panel] output truncated at ' + String(STDOUT_MAX_BYTES) + ' bytes')
    const stderr = [String(result.stderr?.text ?? ''), ...notes].filter(part => part !== '').join('\n')
    return {
      ok: exitCode === 0 && result.timedOut !== true && result.aborted !== true,
      code: exitCode,
      stdout: String(result.stdout?.text ?? ''),
      stderr,
    }
  }

  /** After a successful init, verify the repo markers/refs and mark the Session as queen. */
  async function activateQueen(sessionId, cwd, session, signal) {
    if (queen === undefined || typeof queen.mark !== 'function') return false
    // A persistent queen-off marker is only cleared by an explicit queen-on;
    // `init` must not silently revive queen mode.
    if (readQueenOffMarker(cwd) !== null) return false
    const refs = await tryExecute(SNAPSHOT_READS.refs, { cwd, session, timeoutMs: PROBE_TIMEOUT_MS, signal })
    const refsText = refs !== undefined && refs.exitCode === 0 ? String(refs.stdout?.text ?? '') : ''
    if (!isHiveInitialised(cwd, refsText)) return false
    try {
      queen.mark({ sessionId, cwd })
      // The explicit init just wrote the .hive files: record the current
      // contract instead of running a second `hive init --force`.
      if (contract !== undefined && typeof contract.markCurrent === 'function') contract.markCurrent(cwd)
      registerQueenSession(sessionId, cwd)
      return true
    } catch (error) {
      log('queen activation failed', error)
      return false
    }
  }

  async function action(actionName, payload, sessionId, signal, params) {
    if (typeof actionName !== 'string' || actionName === '') {
      throw new HiveRequestError('hive/invalid-argument', 'name is required', 400)
    }
    const { session, cwd } = await resolveSession(sessionId)
    assertRepoScope(params, cwd, 'action ' + String(actionName))
    // watch-add intentionally names a *target* repository in `repo`; it is not a
    // claim that the action runs in another Session repository.
    if (actionName === 'watch-add') {
      const localPayload = { ...payload }
      delete localPayload.repo
      assertRepoScope(localPayload, cwd, 'action ' + String(actionName))
    } else {
      assertRepoScope(payload, cwd, 'action ' + String(actionName))
    }
    // Queen mode is host memory, not a repository write: both actions work in
    // read-only mode. They are idempotent and return the standard envelope.
    if (actionName === QUEEN_ON_ACTION) {
      if (queen === undefined || typeof queen.mark !== 'function') {
        throw new HiveRequestError('hive/queen-unavailable', 'queen controller is unavailable', 500)
      }
      clearQueenOffMarker(cwd)
      queen.mark({ sessionId, cwd, source: 'manual' })
      registerQueenSession(sessionId, cwd)
      return { status: 200, body: { ok: true, code: 0, stdout: '', stderr: '' } }
    }
    if (actionName === QUEEN_OFF_ACTION) {
      if (queen !== undefined && typeof queen.disable === 'function') queen.disable(sessionId)
      let exit = null
      try {
        exit = onQueenExit(sessionId, cwd)
      } catch (error) {
        log('queen exit hook failed', error)
      }
      const lines = ['queen mode off']
      if (exit !== null) {
        lines.push(exit.supervisor.cleared
          ? 'supervisor queen cleared (' + String(exit.supervisor.method) + ')'
          : 'supervisor queen NOT cleared: ' + String(exit.supervisor.error ?? 'unknown'))
        lines.push(exit.interrupted
          ? 'current turn interrupted'
          : (exit.interruptSupported ? 'interrupt failed' : 'host does not support interrupting the current turn'))
        lines.push(exit.messageDelivered ? 'stop message delivered' : 'stop message NOT delivered')
        for (const notice of exit.notices) lines.push(notice)
      }
      return { status: 200, body: { ok: true, code: 0, stdout: lines.join('\n'), stderr: '' } }
    }
    // Validate the action name before the read-only gate so `hive/unknown-action`
    // is deterministic in both modes.
    if (!ACTION_NAMES.includes(actionName)) {
      throw new HiveRequestError('hive/unknown-action', 'unknown action ' + JSON.stringify(actionName))
    }
    if (!writable) {
      return {
        status: 403,
        body: { ok: false, code: 2, stdout: '', stderr: 'read-only: hive-panel writable=false' },
      }
    }
    const invocation = actionInvocation(actionName, payload)
    const command = buildCommand(bins[invocation.bin], invocation.argv)
    const fallback = fallbackCommandForBin(invocation.bin, invocation.argv, bins)
    const result = await executeWithFallback(command, fallback, { cwd, session, timeoutMs: actionTimeoutMs, signal }, invocation.bin)
    const body = actionBody(result)
    if (actionName === 'gc') {
      if (body.ok) {
        const parsed = parseGcOutput(body.stdout)
        if (parsed !== null) Object.assign(body, parsed)
      } else if (body.error === undefined) {
        // Keep the CLI's readable refusal (for example claimed tasks) available
        // to the panel instead of only a generic non-zero envelope.
        body.error = String(body.stderr ?? '').trim() || 'gc failed'
      }
    }
    if (actionName === 'watch-list' && body.ok) {
      const watches = parseWatchList(body.stdout)
      if (watches === null) {
        body.ok = false
        body.code = 1
        body.error = 'hive watch list returned invalid JSON'
      } else {
        body.watches = watches
      }
    } else if (actionName.startsWith('watch-') && !body.ok && body.error === undefined) {
      body.error = String(body.stderr ?? '').trim() || actionName + ' failed'
    }
    if (body.ok) {
      // A successful write invalidates the 2s windows so the next poll sees it.
      probeCache.clear()
      taskRowsCache.clear()
      statusCache.clear()
      snapshotCache.clear()
      parsedReadCache.clear()
      lastReadSignatures.clear()
    }
    if (actionName === 'init' && body.ok) {
      await activateQueen(sessionId, cwd, session, signal)
    }
    return { status: body.ok ? 200 : 400, body }
  }

  async function eventPage(sessionId, params = {}) {
    const { cwd } = await resolveSession(sessionId)
    assertRepoScope(params, cwd, 'events')
    // Server-side prune preview: the renderer asks for the exact number of events
    // strictly older than an ISO instant (no new event key involved).
    if (params.before !== undefined && params.before !== null && params.before !== '') {
      const before = String(params.before)
      const beforeMs = Date.parse(before)
      if (!Number.isFinite(beforeMs)) {
        throw new HiveRequestError('hive/invalid-argument', 'before must be an ISO date-time')
      }
      const rows = readEventRows(cwd)
      const count = rows.filter(event => {
        const ts = Date.parse(event && event.ts)
        return Number.isFinite(ts) && ts < beforeMs
      }).length
      return { count, before, total: rows.length }
    }
    if (params.after !== undefined && params.after !== null && params.after !== '') {
      const limit = Math.max(1, Math.min(200, Math.floor(Number(params.limit) || 50)))
      const kind = String(params.kind || '')
      const rows = readEventRows(cwd).filter(event => !kind || String(event.kind || '') === kind)
      const afterRaw = String(params.after)
      if (/^\d+$/.test(afterRaw)) {
        const after = Math.max(0, Math.floor(Number(afterRaw) || 0))
        const fresh = Math.max(0, rows.length - after)
        return {
          items: rows.slice(0, Math.min(fresh, limit)),
          total: rows.length,
          cursor: rows.length,
          hasMore: fresh > limit,
          kind,
        }
      }
      // Renderer polls by a stable event key: return the events newer than it.
      // A missing key means the tail was pruned/rewritten -> ask for a reload.
      const index = rows.findIndex(event => eventKeyForRow(event) === afterRaw)
      if (index < 0) {
        return { items: [], total: rows.length, cursor: afterRaw, hasMore: false, dropped: true, kind }
      }
      const freshRows = rows.slice(0, index)
      const cursor = rows.length > 0 ? eventKeyForRow(rows[0]) : afterRaw
      return {
        items: freshRows.slice(0, limit),
        total: rows.length,
        cursor,
        hasMore: freshRows.length > limit,
        dropped: freshRows.length > limit,
        kind,
      }
    }
    return readEventsPage(cwd, {
      cursor: params.cursor,
      limit: params.limit,
      kind: params.kind,
    })
  }

  async function taskPage(sessionId, params = {}, signal) {
    const { session, cwd } = await resolveSession(sessionId)
    assertRepoScope(params, cwd, 'tasks')
    const rows = await cachedTaskRows(cwd, session, signal)
    const filtered = filterTaskRows(rows, {
      state: String(params.state || ''),
      search: String(params.search || params.q || ''),
    })
    const offset = Math.max(0, Math.floor(Number(params.cursor) || 0))
    const limit = Math.max(1, Math.min(200, Math.floor(Number(params.limit) || 50)))
    const items = filtered.slice(offset, offset + limit)
    const cursor = offset + items.length
    return { items, total: filtered.length, cursor, hasMore: cursor < filtered.length, state: String(params.state || ''), search: String(params.search || params.q || '') }
  }

  async function taskById(sessionId, id, signal) {
    const { session, cwd } = await resolveSession(sessionId)
    assertRepoScope({ id }, cwd, 'task')
    const rows = attachLastRuns(cwd, await cachedTaskRows(cwd, session, signal))
    const task = Array.isArray(rows) ? rows.find(row => String((row && row.id) || '') === String(id || '')) : null
    return task || null
  }

  /** Stable event identity used by the degraded after-key poll (matches the renderer). */
function eventKeyForRow(event) {
  const raw = (event && event.raw !== null && typeof event.raw === 'object') ? event.raw : {}
  if (event && event.key !== undefined && event.key !== null && event.key !== '') return String(event.key)
  if (raw.key !== undefined && raw.key !== null && raw.key !== '') return String(raw.key)
  const task = raw.task !== undefined && raw.task !== null && raw.task !== '' ? raw.task : (event && event.task)
  return JSON.stringify([
    String(event && event.ts !== undefined ? event.ts : ''),
    String(event && event.kind !== undefined ? event.kind : ''),
    String(event && event.actor !== undefined ? event.actor : (raw.actor !== undefined ? raw.actor : '')),
    String(task !== undefined && task !== null ? task : ''),
  ])
}

/** Readable per-id error from one action envelope. */
  function batchError(outcome) {
    const stderr = String(outcome.stderr ?? '').trim()
    const stdout = String(outcome.stdout ?? '').trim()
    const text = stderr !== '' ? stderr : stdout
    return text !== '' ? text : 'command exited ' + String(outcome.code)
  }

  /**
   * Batched mutations for the panel: `tasks-rm`, `events-delete`, `events-prune`.
   * Tasks and event ids run one at a time; a failure is captured per id and never
   * aborts the remaining ids. Every batch appends one `panel_batch` audit event.
   * @param {string} sessionId - live Session id (its cwd is the only repository).
   * @param {object} payload - `{ op, ids?, before? }`; repo parameters are rejected.
   * @param {AbortSignal} [signal] - caller cancellation.
   * @param {object} [params] - query parameters (sessionId/repo scope).
   * @returns {Promise<object>} per-id results envelope.
   */
  async function batchAction(sessionId, payload, signal, params = {}) {
    const { session, cwd } = await resolveSession(sessionId)
    assertRepoScope(params, cwd, 'action-batch')
    if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new HiveRequestError('hive/invalid-body', 'batch body must be a JSON object')
    }
    assertRepoScope(payload, cwd, 'action-batch')
    if (!writable) throw new HiveRequestError('hive/read-only', 'batch mutations require writable=true', 403)
    const op = requiredString(payload.op, 'op', 32)
    if (!BATCH_OPS.includes(op)) {
      throw new HiveRequestError('hive/unknown-batch-op', 'unknown batch op ' + JSON.stringify(op))
    }
    const options = { cwd, session, timeoutMs: actionTimeoutMs, signal }
    const results = []
    let backup = null
    if (op === 'events-prune') {
      const before = requiredString(payload.before, 'before', 64)
      if (!Number.isFinite(Date.parse(before))) {
        throw new HiveRequestError('hive/invalid-argument', 'before must be an ISO date-time')
      }
      try {
        const argv = ['events', 'prune', '--before', before]
        const outcome = actionBody(await executeWithFallback(
          buildCommand(bins.consensus, argv),
          fallbackCommandForBin('consensus', argv, bins),
          options,
          'consensus',
        ))
        results.push(outcome.ok ? { id: before, ok: true } : { id: before, ok: false, error: batchError(outcome) })
        if (outcome.ok) resetEventCache()
      } catch (error) {
        results.push({ id: before, ok: false, error: error instanceof Error ? error.message : String(error) })
      }
    } else if (op === 'events-delete') {
      const ids = batchIds(payload.ids)
      const entries = ids.map(id => {
        try {
          return { id, key: normalizeEventIdentity(id) }
        } catch (error) {
          return { id, error: error instanceof Error ? error.message : String(error) }
        }
      })
      const keys = new Set(entries.filter(entry => typeof entry.key === 'string').map(entry => entry.key))
      // Rewrite in file order (oldest first) so the surviving events keep their order.
      const rows = readEventRows(cwd).slice().reverse()
      const removed = new Map()
      const kept = []
      for (const row of rows) {
        const key = eventIdentity(row)
        if (keys.has(key)) removed.set(key, (removed.get(key) ?? 0) + 1)
        else kept.push(row)
      }
      if (keys.size > 0) backup = rewriteEventsFile(cwd, kept)
      for (const entry of entries) {
        if (entry.error !== undefined) {
          results.push({ id: entry.id, ok: false, error: entry.error })
          continue
        }
        const count = removed.get(entry.key) ?? 0
        results.push(count > 0
          ? { id: entry.id, ok: true, removed: count }
          : { id: entry.id, ok: false, error: 'event not found' })
      }
    } else {
      const ids = batchIds(payload.ids)
      for (const id of ids) {
        try {
          const argv = ['tasks', 'rm', removeIdArg(id)]
          const outcome = actionBody(await executeWithFallback(
            buildCommand(bins.hive, argv),
            fallbackCommandForBin('hive', argv, bins),
            options,
            'hive',
          ))
          results.push(outcome.ok ? { id, ok: true } : { id, ok: false, error: batchError(outcome) })
        } catch (error) {
          results.push({ id, ok: false, error: error instanceof Error ? error.message : String(error) })
        }
      }
    }
    const okCount = results.filter(result => result.ok).length
    const failedCount = results.length - okCount
    const audit = {
      ts: new Date().toISOString(),
      kind: 'panel_batch',
      actor: 'panel',
      op,
      total: results.length,
      ok: okCount,
      failed: failedCount,
      results: results.slice(0, 50).map(result => ({
        id: typeof result.id === 'string' ? result.id : JSON.stringify(result.id),
        ok: result.ok,
        ...(typeof result.error === 'string' ? { error: result.error } : {}),
      })),
    }
    const eventWritten = appendAuditEvent(cwd, audit)
    return {
      at: new Date().toISOString(),
      repo: cwd,
      op,
      ok: failedCount === 0,
      total: results.length,
      okCount,
      failedCount,
      results,
      ...(backup === null ? {} : { backup }),
      eventWritten,
    }
  }
  return { status, snapshot, actions, action, batchAction, taskPage, taskById, eventPage, resolveSession }
}

// ── same-origin Connection Fetch route ─────────────────────────────────────

function actionFailure(error) {
  const message = error instanceof Error ? error.message : String(error)
  // Host-side failures carry a stable code in stderr: `hive/<code>: message`.
  const code = error instanceof HiveRequestError ? error.code + ': ' : ''
  return { ok: false, code: 2, stdout: '', stderr: code + message }
}

function errorResponse(error) {
  const status = error instanceof HiveRequestError ? error.status : 500
  const code = error instanceof HiveRequestError ? error.code : 'hive/internal'
  const message = error instanceof Error ? error.message : String(error)
  return Response.json({ ok: false, error: { code, message } }, { status })
}

async function readActionBody(request) {
  let text
  try {
    text = typeof request.text === 'function' ? await request.text() : ''
  } catch {
    throw new HiveRequestError('hive/invalid-body', 'cannot read the request body')
  }
  if (typeof text !== 'string' || text.trim() === '') return {}
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new HiveRequestError('hive/invalid-body', 'action body must be valid JSON')
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HiveRequestError('hive/invalid-body', 'action body must be a JSON object')
  }
  return parsed
}

/**
 * Build the Fetch handler registered on the shared `/api` channel.
 *
 * Wire contract:
 * - `GET  ?op=snapshot&sessionId=` -> snapshot JSON;
 * - `GET  ?op=actions&sessionId=`  -> `{ writable, actions, repo }`;
 * - `POST ?op=action&name=&sessionId=` -> `{ ok, code, stdout, stderr }`;
 * - anything else -> 400 JSON.
 *
 * @param {ReturnType<typeof createBridge>} bridge - the host bridge.
 * @returns {(request: Request) => Promise<Response>} exact-route handler.
 */
export function createFetchHandler(bridge) {
  return async function hiveFetch(request) {
    let search
    let query
    try {
      ({ search, query } = parseHiveRequest(request))
    } catch (error) {
      // Malformed percent-encoding and invalid URLs are JSON 400, never a crash.
      return errorResponse(error)
    }
    const op = search.get('op')
    const sessionId = search.get('sessionId') ?? ''
    const method = typeof request.method === 'string' ? request.method.toUpperCase() : 'GET'

    if (op === 'action') {
      try {
        if (method !== 'POST') {
          throw new HiveRequestError('hive/method-not-allowed', 'op=action requires POST', 405)
        }
        const payload = await readActionBody(request)
        const outcome = await bridge.action(search.get('name'), payload, sessionId, request.signal, query)
        return Response.json(outcome.body, { status: outcome.status })
      } catch (error) {
        const status = error instanceof HiveRequestError ? error.status : 500
        return Response.json(actionFailure(error), { status })
      }
    }

    try {
      if (op === 'events') {
        if (method !== 'GET') throw new HiveRequestError('hive/method-not-allowed', 'op=events requires GET', 405)
        // Reuse the exact /api/events handler so paging/after/kind/limit are identical.
        return createEventsHandler(bridge)(request)
      }
      if (op === 'batch') {
        if (method !== 'POST') throw new HiveRequestError('hive/method-not-allowed', 'op=batch requires POST', 405)
        // Reuse the exact /api/action batch handler (same validation/results shape).
        return createBatchHandler(bridge)(request)
      }
      if (op === 'status') {
        if (method !== 'GET') throw new HiveRequestError('hive/method-not-allowed', 'op=status requires GET', 405)
        // Reuse the exact /api/status handler so the legacy transport stays identical.
        return createStatusHandler(bridge)(request)
      }
      if (op === 'snapshot') {
        if (method !== 'GET') throw new HiveRequestError('hive/method-not-allowed', 'op=snapshot requires GET', 405)
        const snapshot = await bridge.snapshot(sessionId, request.signal, query)
        return Response.json(snapshot, { status: 200 })
      }
      if (op === 'tasks') {
        if (method !== 'GET') throw new HiveRequestError('hive/method-not-allowed', 'op=tasks requires GET', 405)
        const page = await bridge.taskPage(sessionId, query, request.signal)
        return Response.json(page, { status: 200 })
      }
      if (op === 'task') {
        if (method !== 'GET') throw new HiveRequestError('hive/method-not-allowed', 'op=task requires GET', 405)
        const task = await bridge.taskById(sessionId, query.id || '', request.signal)
        return Response.json(task ? { ok: true, task } : { ok: false, error: 'task not found' }, { status: task ? 200 : 404 })
      }
      if (op === 'actions') {
        if (method !== 'GET') throw new HiveRequestError('hive/method-not-allowed', 'op=actions requires GET', 405)
        const catalog = await bridge.actions(sessionId, query)
        return Response.json(catalog, { status: 200 })
      }
      throw new HiveRequestError('hive/unknown-op', 'unknown op ' + JSON.stringify(op))
    } catch (error) {
      return errorResponse(error)
    }
  }
}

/**
 * Wrap one bridge read method as a GET Connection Fetch handler.
 * @param {object} bridge - createBridge result.
 * @param {(sessionId: string, query: object, signal?: AbortSignal) => Promise<object>} read - bridge read.
 * @param {string} label - diagnostic label for errors.
 * @returns {(request: Request) => Promise<Response>} fetch handler.
 */
function createReadHandler(bridge, read, label) {
  return async function hiveReadFetch(request) {
    try {
      const method = typeof request.method === 'string' ? request.method.toUpperCase() : 'GET'
      if (method !== 'GET') throw new HiveRequestError('hive/method-not-allowed', label + ' requires GET', 405)
      const { search, query } = parseHiveRequest(request)
      const sessionId = search.get('sessionId') ?? ''
      const payload = await read(sessionId, query, request.signal)
      return Response.json(payload, { status: 200 })
    } catch (error) {
      return errorResponse(error)
    }
  }
}

/** `/api/status` — counts + supervisor summary only, no lane/board payload. */
export function createStatusHandler(bridge) {
  return createReadHandler(bridge, (sessionId, query, signal) => bridge.status(sessionId, signal, query), 'op=status')
}

/** `/api/tasks` — one lane window per request, lastRun omitted (detail is id-only). */
export function createTasksHandler(bridge) {
  return createReadHandler(bridge, (sessionId, query, signal) => bridge.taskPage(sessionId, query, signal), 'op=tasks')
}

/** `/api/events` — incremental cursor page over the byte-tail events cache. */
export function createEventsHandler(bridge) {
  return createReadHandler(bridge, (sessionId, query) => bridge.eventPage(sessionId, query), 'op=events')
}

/** `/api/action` — batched mutations with per-id results (partial failures allowed). */
export function createBatchHandler(bridge) {
  return async function hiveBatchFetch(request) {
    try {
      const method = typeof request.method === 'string' ? request.method.toUpperCase() : 'GET'
      if (method !== 'POST') throw new HiveRequestError('hive/method-not-allowed', 'op=batch requires POST', 405)
      const { search, query } = parseHiveRequest(request)
      const payload = await readActionBody(request)
      let sessionId = search.get('sessionId') ?? ''
      if (sessionId === '' && payload !== null && typeof payload === 'object' && !Array.isArray(payload)
        && typeof payload.sessionId === 'string') sessionId = payload.sessionId
      const body = await bridge.batchAction(sessionId, payload, request.signal, query)
      return Response.json(body, { status: 200 })
    } catch (error) {
      return errorResponse(error)
    }
  }
}
/**
 * Run `hive init --force` for the contract refresher through the DSH shell seam.
 * The command is fixed (no browser input); the Session sandbox policy applies when
 * a live Session is available.
 * @param {object} ctx - host Cordis context.
 * @param {(message: string, error?: unknown) => void} [log] - diagnostics sink.
 * @returns {(command: string, cwd: string, session?: object) => Promise<object>} shell runner.
 */
export function createHiveInitRunner(ctx, log = () => {}) {
  return async function runHiveInit(command, cwd, session) {
    const shell = serviceOf(ctx, 'shell')
    if (shell === undefined || typeof shell.resolve !== 'function' || typeof shell.execute !== 'function') {
      throw new Error('ctx.shell is unavailable for the contract refresh')
    }
    const request = { command, workdir: cwd, timeoutMs: 120_000, stdoutMaxBytes: 256 * 1024 }
    const sandboxPolicy = serviceOf(ctx, 'sandboxPolicy')
    if (sandboxPolicy !== undefined && typeof sandboxPolicy.resolve === 'function') {
      try {
        request.sandboxPolicy = sandboxPolicy.resolve(session === undefined || session === null ? {} : { session })
      } catch (error) {
        log('contract: cannot resolve the sandbox policy', error)
      }
    }
    const execution = await shell.execute(shell.resolve(request))
    const result = await execution.result()
    return {
      exitCode: typeof result?.exitCode === 'number' ? result.exitCode : null,
      timedOut: result?.timedOut === true,
      aborted: result?.aborted === true,
      stdout: String(result?.stdout?.text ?? ''),
      stderr: String(result?.stderr?.text ?? ''),
    }
  }
}
/**
 * Host plugin body: register the queen controller and the exact Fetch route.
 *
 * @param {object} ctx - host Cordis context.
 * @param {{ writable?: boolean, autoQueen?: boolean, bins?: object, timeoutMs?: number, actionTimeoutMs?: number }} [config]
 *   `writable` (default false) enables the mutating action allowlist;
 *   `autoQueen` (default true) lets an initialised Session auto-enter queen
 *   mode from the snapshot loop; `bins` overrides the four CLI executables
 *   (trusted host config only). Queen activation also refreshes an outdated
 *   `.hive/contract.json` once via `bins.hive init --force`.
 */
export function apply(ctx, config = {}) {
  const settings = config !== null && typeof config === 'object' ? config : {}
  const log = createLog(ctx)
  // One install is enough: mount the resident supervisor in-process when the
  // package is present. The import is async so apply() stays synchronous; a
  // missing optional dependency is logged and the panel half still works.
  // Mounting happens below, after the bin probe, so the supervisor receives the
  // exact executables this package resolved (PATH -> bundled deps -> npx).
  const autoQueen = settings.autoQueen !== false
  // Validate explicit overrides, then probe every executable once and cache the
  // plan: config.bins/env -> this package's dependency bins -> PATH -> npx.
  normalizeBins(settings.bins)
  const binPlan = probeBinPlan({ configBins: settings.bins })
  const bins = binPlan.bins
  // Mount the resident supervisor with the executables the panel just resolved.
  // Pin an absolute path when the probe found one; when the fallback is npx the
  // runner keeps its own PATH/npx resolution instead of inheriting a stale token.
  if (settings.supervisor !== false) {
    import('dsh-hive-runner').then((runner) => {
      try {
        const runnerConfig = settings.supervisor !== null && typeof settings.supervisor === 'object'
          ? { ...settings.supervisor }
          : {}
        const absolute = (key) => {
          if (binPlan.source[key] !== 'config' && binPlan.source[key] !== 'path') return null
          const resolved = binPlan.paths[key]
          return typeof resolved === 'string' && path.isAbsolute(resolved) ? resolved : null
        }
        if (runnerConfig.tasksBin === undefined) {
          const tasksBin = absolute('tasks')
          if (tasksBin !== null) runnerConfig.tasksBin = tasksBin
        }
        if (runnerConfig.hiveBin === undefined) {
          const hiveBin = absolute('hive')
          if (hiveBin !== null) runnerConfig.hiveBin = hiveBin
        }
        ctx.plugin(runner, runnerConfig)
      } catch (error) {
        log('supervisor not mounted: ' + (error && error.message ? error.message : String(error)))
      }
    }).catch((error) => {
      log('supervisor dependency missing: ' + (error && error.message ? error.message : String(error)))
    })
  }
  // Contract refresh: only already-initialised repos, once per process, via the
  // shell seam; a successful run writes .hive/contract.json. Failure is a status
  // field, never a prompt/action failure and never a UI element.
  const contract = createContractRefresher({
    version: CONTRACT_VERSION,
    command: binPlan.source.hive === 'npx'
      ? fallbackCommandForBin('hive', ['init', '--force'], bins)
      : buildCommand(bins.hive, ['init', '--force']),
    run: createHiveInitRunner(ctx, log),
    isInitialised: (cwd) => isHiveInitialised(cwd, '') || hasQueenRole(cwd),
    log,
  })
  // One registrar for both activation paths: the system-prompt section (works
  // without the panel open) and the panel snapshot/init actions. Queen
  // activation is also the point where an outdated repo contract is refreshed.
  const baseRegisterQueenSession = createQueenSessionRegistrar(ctx, log)
  const registerQueenSession = (sessionId, cwd) => {
    if (typeof cwd === 'string' && cwd !== '' && readQueenOffMarker(cwd) !== null) {
      // Persistent opt-out: never register the supervisor queen (or refresh the
      // contract) until an explicit queen-on clears the marker.
      return false
    }
    const registered = baseRegisterQueenSession(sessionId, cwd)
    if (typeof cwd === 'string' && cwd !== '') {
      let session
      try {
        session = ctx.sessions?.get?.(sessionId)
      } catch {
        session = undefined
      }
      contract.ensure(cwd, session)
    }
    return registered
  }
  const queenExits = new Map()
  const onQueenExit = (sessionId, cwd) => {
    const summary = performQueenExit(ctx, { sessionId, cwd, log })
    queenExits.set(sessionId, {
      at: new Date().toISOString(),
      supervisor: summary.supervisor,
      interrupted: summary.interrupted,
      interruptSupported: summary.interruptSupported,
      messageDelivered: summary.messageDelivered,
      marker: summary.marker,
      notices: summary.notices,
    })
    return summary
  }
  const queen = createQueen(ctx, {
    log,
    autoQueen,
    onAutoActivate: (sessionId, cwd) => { registerQueenSession(sessionId, cwd) },
    onExit: (sessionId, cwd) => onQueenExit(sessionId, cwd),
  })
  ctx.effect(() => () => { queen.dispose() }, 'hive-panel: queen state')
  const bridge = createBridge(ctx, {
    writable: settings.writable === true,
    autoQueen,
    bins,
    binSources: binPlan.source,
    queen,
    queenExits,
    onQueenExit,
    registerQueenSession,
    contract,
    log,
    timeoutMs: settings.timeoutMs,
    actionTimeoutMs: settings.actionTimeoutMs,
  })
  const routeDiagnostics = []
  // One-time registration diagnostics: a rejected/duplicate path is logged and
  // does not abort the remaining routes (the panel can degrade per route).
  const registerFetchRoute = (label, route) => ctx.effect(() => {
    const entry = { path: route.path, methods: [...route.methods], requestBody: route.requestBody ?? 'buffered' }
    try {
      const dispose = ctx.connection.fetch.register(route)
      entry.ok = true
      routeDiagnostics.push(entry)
      return dispose
    } catch (error) {
      entry.ok = false
      entry.error = String(error?.message ?? error)
      routeDiagnostics.push(entry)
      log('route registration failed: ' + JSON.stringify(entry))
      return () => {}
    }
  }, label)
  const fetch = createFetchHandler(bridge)
  registerFetchRoute('hive-panel: /api/hive Connection Fetch route', {
    path: FETCH_PATH,
    methods: ['GET', 'POST'],
    requestBody: 'buffered',
    fetch,
  })
  // Split light routes: the panel paints the top bar from /api/status, then
  // pages tasks and events independently instead of re-reading one big snapshot.
  const statusFetch = createStatusHandler(bridge)
  registerFetchRoute('hive-panel: /api/status Connection Fetch route', {
    path: STATUS_PATH,
    methods: ['GET'],
    fetch: statusFetch,
  })
  const tasksFetch = createTasksHandler(bridge)
  registerFetchRoute('hive-panel: /api/tasks Connection Fetch route', {
    path: TASKS_PATH,
    methods: ['GET'],
    fetch: tasksFetch,
  })
  const eventsFetch = createEventsHandler(bridge)
  registerFetchRoute('hive-panel: /api/events Connection Fetch route', {
    path: EVENTS_PATH,
    methods: ['GET'],
    fetch: eventsFetch,
  })
  // Batch mutations: one POST body, per-id ok/error, partial failures don't abort.
  const batchFetch = createBatchHandler(bridge)
  registerFetchRoute('hive-panel: /api/action Connection Fetch route', {
    path: ACTION_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: batchFetch,
  })
  // One-time diagnostic: which exact paths this process actually registered.
  log('[hive-panel v' + String(PACKAGE_VERSION ?? '?') + '] routes: ' + JSON.stringify(routeDiagnostics))
}
