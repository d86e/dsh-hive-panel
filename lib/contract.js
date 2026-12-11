/**
 * dsh-hive-panel — repository contract version tracking.
 *
 * A plugin upgrade may ship a newer queen/invariants contract than the
 * repository's `.hive/` files were initialised with. Instead of a manual
 * "re-initialise" button, the host compares `<cwd>/.hive/contract.json` with the
 * built-in {@link CONTRACT_VERSION} when a Session becomes queen and, when the
 * marker is missing or older, runs `hive init --force` once through the DSH
 * shell seam. A successful run writes `{ version, updatedAt }`; a failure is
 * logged and exposed as a snapshot status field without blocking the turn and
 * without any UI prompt.
 *
 * Rules:
 * - only already-initialised repositories are refreshed (a marker there would
 *   otherwise re-init an arbitrary project);
 * - one attempt per repository per process (success or failure) — a failed
 *   refresh is reported, never retried in a loop;
 * - a missing, unreadable or malformed marker counts as an old version, so the
 *   refresh itself is best-effort and never throws into prompt assembly;
 * - running `hive init` still goes through `ctx.shell` (sandbox policy,
 *   credential scrubbing, timeout, output caps), never `child_process`.
 *
 * @module dsh-hive-panel/contract
 */
import fs from 'node:fs'
import path from 'node:path'

/** Contract generation this plugin ships; bump when the injected contract changes. */
export const CONTRACT_VERSION = 2

/** Marker file `{ version, updatedAt }`; `.hive` is written by `hive init`. */
export const CONTRACT_FILE = path.join('.hive', 'contract.json')

/**
 * Read the repository's recorded contract version.
 * A missing, unreadable or malformed marker yields `null` (= old version).
 * @param {string} cwd - repository root.
 * @param {(message: string, error?: unknown) => void} [log] - diagnostics sink.
 * @returns {number|null} recorded version, or null when absent/invalid.
 */
export function readContractVersion(cwd, log = () => {}) {
  if (typeof cwd !== 'string' || cwd === '') return null
  try {
    const text = fs.readFileSync(path.join(cwd, CONTRACT_FILE), 'utf8')
    const parsed = JSON.parse(text)
    const version = parsed !== null && typeof parsed === 'object' ? parsed.version : undefined
    if (Number.isSafeInteger(version) && version >= 0) return version
    log('contract: invalid version in ' + path.join(cwd, CONTRACT_FILE))
    return null
  } catch (error) {
    if (error?.code !== 'ENOENT') log('contract: cannot read marker in ' + cwd, error)
    return null
  }
}

/**
 * Write the marker after a successful `hive init --force`.
 * @param {string} cwd - repository root.
 * @param {number} [version] - contract generation written.
 * @param {() => Date} [now] - clock (tests).
 * @returns {{ version: number, updatedAt: string }} the written marker.
 */
export function writeContractMarker(cwd, version = CONTRACT_VERSION, now = () => new Date()) {
  const file = path.join(String(cwd), CONTRACT_FILE)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const marker = { version, updatedAt: now().toISOString() }
  fs.writeFileSync(file, JSON.stringify(marker, null, 2) + '\n')
  return marker
}

/**
 * Build the per-repository contract refresher.
 *
 * @param {{
 *   version?: number,
 *   command: string,
 *   run: (command: string, cwd: string, session?: object) => Promise<{ exitCode?: number|null, timedOut?: boolean, aborted?: boolean, stdout?: string, stderr?: string }>,
 *   isInitialised: (cwd: string) => boolean,
 *   readVersion?: typeof readContractVersion,
 *   writeMarker?: typeof writeContractMarker,
 *   now?: () => Date,
 *   log?: (message: string, error?: unknown) => void
 * }} options
 * @returns {{
 *   ensure: (cwd: string, session?: object) => void,
 *   markCurrent: (cwd: string) => void,
 *   statusFor: (cwd: string) => { version: number, repoVersion: number|null, status: string, error: string|null },
 *   hasAttempted: (cwd: string) => boolean
 * }}
 */
export function createContractRefresher(options = {}) {
  const version = Number.isSafeInteger(options.version) && options.version > 0 ? options.version : CONTRACT_VERSION
  const command = typeof options.command === 'string' ? options.command : 'hive init --force'
  const run = typeof options.run === 'function' ? options.run : async () => ({ exitCode: 1, stderr: 'no shell runner' })
  const isInitialised = typeof options.isInitialised === 'function' ? options.isInitialised : () => false
  const readVersion = typeof options.readVersion === 'function' ? options.readVersion : readContractVersion
  const writeMarker = typeof options.writeMarker === 'function' ? options.writeMarker : writeContractMarker
  const now = typeof options.now === 'function' ? options.now : () => new Date()
  const log = typeof options.log === 'function' ? options.log : () => {}
  /** @type {Map<string, { status: string, repoVersion: number|null, error: string|null }>} */
  const states = new Map()

  function statusFor(cwd) {
    const state = typeof cwd === 'string' ? states.get(cwd) : undefined
    return {
      version,
      repoVersion: state?.repoVersion ?? null,
      status: state?.status ?? 'unknown',
      error: state?.error ?? null,
    }
  }

  function ensure(cwd, session) {
    if (typeof cwd !== 'string' || cwd === '') return
    if (states.has(cwd)) return
    if (!isInitialised(cwd)) {
      states.set(cwd, { status: 'skipped', repoVersion: null, error: null })
      return
    }
    const repoVersion = readVersion(cwd, log)
    if (repoVersion !== null && repoVersion >= version) {
      states.set(cwd, { status: 'current', repoVersion, error: null })
      return
    }
    states.set(cwd, { status: 'refreshing', repoVersion, error: null })
    // Defer the shell spawn: a queen activation that happens on the first
    // /api/status or /api/snapshot request must not pay the first-CLI cost.
    setTimeout(() => {
      void (async () => {
      try {
        const result = await run(command, cwd, session)
        const ok = result !== undefined && result !== null
          && result.timedOut !== true && result.aborted !== true
          && (result.exitCode === undefined || result.exitCode === 0)
        if (!ok) {
          const exitCode = result?.exitCode
          const detail = String(result?.stderr ?? result?.stdout ?? '').trim()
          const error = 'hive init --force exited ' + String(exitCode === null || exitCode === undefined ? 1 : exitCode)
            + (detail === '' ? '' : ': ' + detail)
          states.set(cwd, { status: 'failed', repoVersion, error })
          log('contract: refresh failed for ' + cwd + ' — ' + error)
          return
        }
        const marker = writeMarker(cwd, version, now)
        states.set(cwd, { status: 'current', repoVersion: marker.version, error: null })
        log('contract: refreshed ' + cwd + ' to v' + String(version))
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        states.set(cwd, { status: 'failed', repoVersion, error: message })
        log('contract: refresh failed for ' + cwd, error)
      }
      })()
    }, 0)
  }

  /** Record the current contract after an explicit successful `init` action. */
  function markCurrent(cwd) {
    if (typeof cwd !== 'string' || cwd === '') return
    try {
      const marker = writeMarker(cwd, version, now)
      states.set(cwd, { status: 'current', repoVersion: marker.version, error: null })
    } catch (error) {
      log('contract: cannot write marker after init in ' + cwd, error)
    }
  }

  return {
    ensure,
    markCurrent,
    statusFor,
    hasAttempted: cwd => typeof cwd === 'string' && states.has(cwd),
  }
}

export default createContractRefresher
