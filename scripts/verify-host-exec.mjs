/**
 * scripts/verify-host-exec.mjs — runnable evidence for docs/RESEARCH.md.
 *
 * Drives scripts/hive-exec-demo.mjs with a Cordis-shaped shim:
 *   - ctx.connection.fetch.register('/api/hive-panel') captures the exact route;
 *   - ctx.connection.rpc.handle('/hive-panel') captures the alternative channel;
 *   - ctx.sessions / ctx.workingDirectory return per-Session cwds;
 *   - ctx.sandboxPolicy.resolve({ session }) is recorded;
 *   - ctx.shell.resolve/execute follow the dsh-shell contract and (optionally)
 *     really spawn `bash -c` in spec.workdir, exactly like dsh-bash-local.
 *
 * No DSH process is started or restarted. Run: node scripts/verify-host-exec.mjs
 */

import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { commandFor, inject, FETCH_PATH, RPC_CHANNEL, apply } from './hive-exec-demo.mjs'

const exec = promisify(execFile)
let checks = 0
const ok = (message) => { checks += 1; console.log('ok ' + checks + ' - ' + message) }
const skip = (message) => { console.log('# skip - ' + message) }

// Optional real-CLI evidence (check 10). Nothing here is required for the shim
// checks: point the env vars at your checkouts, or keep the sibling/PATH
// defaults. The demo repository must already contain Hive cards; without it the
// real-CLI check skips with a message instead of failing on an author path.
const SIBLINGS = path.resolve(import.meta.dirname, '..', '..')
const HIVE_BIN = process.env.HIVE_BIN || path.join(SIBLINGS, 'hive-consensus', 'bin', 'hive.js')
const HIVE_TASKS_BIN = process.env.HIVE_TASKS_BIN || path.join(SIBLINGS, 'hive-tasks', 'bin', 'hive-tasks.js')
const DEMO_REPO = process.env.HIVE_DEMO_REPO || path.join(os.tmpdir(), 'hive-demo')
const EMPTY_REPO = process.env.HIVE_EMPTY_REPO || process.cwd()

/**
 * Build the shim Context. `real: true` actually spawns bash; otherwise the
 * fake executor returns one canned JSON item carrying the resolved cwd so the
 * cwd/policy plumbing is observable without external binaries.
 */
function createCtx({ real = false } = {}) {
  const fetchRoutes = new Map()
  const rpcRoutes = new Map()
  const executions = []
  const policyCalls = []
  const live = new Map([
    ['s-demo', { id: 's-demo', header: { id: 's-demo', cwd: DEMO_REPO } }],
    ['s-empty', { id: 's-empty', header: { id: 's-empty', cwd: EMPTY_REPO } }],
  ])

  const shell = {
    resolve(request) {
      return {
        command: request.command,
        workdir: request.workdir ?? process.cwd(),
        timeoutMs: request.timeoutMs ?? 120_000,
        onExpiry: request.onExpiry ?? 'kill',
        stdoutMaxBytes: request.stdoutMaxBytes ?? 64_000,
        ...(request.signal === undefined ? {} : { signal: request.signal }),
        sandboxPolicy: request.sandboxPolicy,
      }
    },
    async execute(spec) {
      executions.push(spec)
      let exitCode = 0
      let stdout = ''
      let stderr = ''
      if (real) {
        try {
          const run = await exec('bash', ['-c', spec.command], {
            cwd: spec.workdir, timeout: spec.timeoutMs, maxBuffer: spec.stdoutMaxBytes,
          })
          stdout = run.stdout
          stderr = run.stderr
        } catch (error) {
          exitCode = typeof error.code === 'number' ? error.code : 1
          stdout = String(error.stdout ?? '')
          stderr = String(error.stderr ?? error.message)
        }
      } else {
        stdout = JSON.stringify([{ canned: true, cwd: spec.workdir, command: spec.command }])
      }
      return {
        result: async () => ({
          exitCode, signal: null, timedOut: false, aborted: false, timeoutMs: spec.timeoutMs,
          stdout: { text: stdout, truncated: false },
          stderr: { text: stderr, truncated: false },
          sandbox: spec.sandboxPolicy === undefined ? undefined : { mode: spec.sandboxPolicy.mode, denied: false },
        }),
      }
    },
  }

  const sandboxPolicy = {
    resolve(request = {}) {
      policyCalls.push(request)
      const workspaceRoot = request.session === undefined ? process.cwd() : request.session.header.cwd
      return { mode: 'danger-full-access', workspaceRoot, ...(request.session === undefined ? {} : { sessionId: request.session.id }) }
    },
  }

  const ctx = {
    services: { shell, sandboxPolicy },
    get(name) { return this.services[name] },
    sessions: { get(id) { return live.get(id) } },
    workingDirectory: {
      defaultDirectory: process.cwd(),
      get(session) { return session.header.cwd },
    },
    sandboxPolicy,
    connection: {
      fetch: {
        register(route) {
          fetchRoutes.set(route.path, route)
          return async () => { fetchRoutes.delete(route.path) }
        },
      },
      rpc: {
        handle(channel, handler) {
          rpcRoutes.set(channel, handler)
          return async () => { rpcRoutes.delete(channel) }
        },
      },
    },
  }
  return { ctx, fetchRoutes, rpcRoutes, executions, policyCalls }
}

/** Call one captured exact Fetch route the way the /api bridge would. */
async function callFetch(route, query, init = {}) {
  const url = 'http://127.0.0.1:61072' + route.path + '?' + new URLSearchParams(query)
  const request = new Request(url, init)
  const response = await route.fetch(request)
  return { status: response.status, body: await response.json() }
}

// ── 1. plugin shape ─────────────────────────────────────────────────────────
assert.deepEqual(inject, ['connection', 'sessions', 'workingDirectory', 'shell'])
assert.equal(FETCH_PATH, '/api/hive-panel')
assert.equal(RPC_CHANNEL, '/hive-panel')
ok('demo exports the expected inject list, /api/hive-panel Fetch route and /hive-panel RPC channel')

// ── 2. exact Fetch route registration ──────────────────────────────────────
{
  const { ctx, fetchRoutes } = createCtx()
  const dispose = apply(ctx, {})
  const route = fetchRoutes.get('/api/hive-panel')
  assert.ok(route !== undefined)
  assert.deepEqual(route.methods, ['GET', 'POST'])
  assert.equal(route.requestBody, 'buffered')
  await dispose()
  assert.equal(fetchRoutes.has('/api/hive-panel'), false)
  ok('apply() registers ctx.connection.fetch.register({ path: "/api/hive-panel" }) with its disposer')
}

// ── 3. per-session cwd reaches ctx.shell.resolve().workdir ──────────────────
{
  const { ctx, fetchRoutes, executions } = createCtx()
  apply(ctx, {})
  const route = fetchRoutes.get('/api/hive-panel')
  const first = await callFetch(route, { op: 'tasks', sessionId: 's-demo' })
  const second = await callFetch(route, { op: 'tasks', sessionId: 's-empty' })
  assert.equal(first.status, 200)
  assert.equal(second.status, 200)
  assert.equal(first.body.ok, true)
  assert.equal(first.body.value.cwd, DEMO_REPO)
  assert.equal(second.body.value.cwd, EMPTY_REPO)
  assert.equal(executions[0].workdir, DEMO_REPO)
  assert.equal(executions[1].workdir, EMPTY_REPO)
  assert.equal(first.body.value.data[0].cwd, DEMO_REPO, 'the command really saw the session cwd')
  assert.equal(second.body.value.data[0].cwd, EMPTY_REPO)
  ok('each session runs the CLI in its own working directory (two different cwds observed)')
}

// ── 4. session sandbox policy is attached per call ──────────────────────────
{
  const { ctx, fetchRoutes, executions, policyCalls } = createCtx()
  apply(ctx, {})
  const result = await callFetch(fetchRoutes.get('/api/hive-panel'), { op: 'board', sessionId: 's-demo' })
  assert.equal(result.status, 200)
  assert.equal(policyCalls.length, 1)
  assert.equal(policyCalls[0].session.header.cwd, DEMO_REPO)
  assert.deepEqual(executions[0].sandboxPolicy, { mode: 'danger-full-access', workspaceRoot: DEMO_REPO, sessionId: 's-demo' })
  assert.deepEqual(result.body.value.sandbox, { mode: 'danger-full-access', denied: false })
  ok('ctx.sandboxPolicy.resolve({ session }) is passed as ShellExecRequest.sandboxPolicy')
}

// ── 5. fail loud, never execFile fallback ──────────────────────────────────
{
  const { ctx } = createCtx()
  delete ctx.services.shell
  assert.throws(() => apply(ctx, {}), /ctx\.shell is unavailable/)
  ok('without ctx.shell the bridge throws instead of falling back to child_process')
}

// ── 6. command allowlist / argument validation ─────────────────────────────
{
  assert.throws(() => commandFor('claim', { id: 'x; rm -rf /' }), /claim\.id must match/)
  assert.throws(() => commandFor('claim', { id: 'ok-1', ttl: '5m; rm -rf /' }), /claim\.ttl must match/)
  assert.throws(() => commandFor('shell', { command: 'id' }), /unknown Hive endpoint/)
  const { ctx, fetchRoutes, executions } = createCtx()
  apply(ctx, {})
  const route = fetchRoutes.get('/api/hive-panel')
  const unknown = await callFetch(route, { op: 'shell', sessionId: 's-demo' })
  assert.equal(unknown.status, 404)
  assert.equal(unknown.body.error.code, 'hive/unknown-op')
  const rejected = await callFetch(route, { op: 'claim', sessionId: 's-demo' }, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: 'x; rm -rf /' }),
  })
  assert.equal(rejected.status, 400)
  assert.equal(rejected.body.error.code, 'hive/invalid-argument')
  assert.equal(executions.length, 0)
  ok('only allowlisted endpoints run; ids/agent/ttl are validated before any spawn')
}

// ── 7. unknown session + cold-session fallback ─────────────────────────────
{
  const { ctx, fetchRoutes } = createCtx()
  const stored = new Map([['cold-1', { header: { id: 'cold-1', cwd: DEMO_REPO } }]])
  ctx.services.sessionPersistence = { async stat(id) { return stored.get(id) } }
  apply(ctx, {})
  const route = fetchRoutes.get('/api/hive-panel')
  const missing = await callFetch(route, { op: 'tasks', sessionId: 'nope' })
  assert.equal(missing.status, 400)
  assert.equal(missing.body.error.code, 'hive/session-unknown')
  const cold = await callFetch(route, { op: 'tasks', sessionId: 'cold-1' })
  assert.equal(cold.status, 200)
  assert.equal(cold.body.value.cwd, DEMO_REPO)
  ok('unknown session fails cleanly; a cold session resolves cwd from sessionPersistence.stat().header.cwd')
}

// ── 8. snapshot fans out to both CLIs ──────────────────────────────────────
{
  const { ctx, fetchRoutes, executions } = createCtx()
  apply(ctx, {})
  const result = await callFetch(fetchRoutes.get('/api/hive-panel'), { op: 'snapshot', sessionId: 's-demo' })
  assert.equal(result.status, 200)
  assert.equal(executions.length, 2)
  assert.equal(executions[0].workdir, DEMO_REPO)
  assert.equal(executions[1].workdir, DEMO_REPO)
  assert.equal(Array.isArray(result.body.value.board), true)
  assert.equal(Array.isArray(result.body.value.tasks), true)
  ok('snapshot fans out to "hive board --json" + "hive-tasks list --json" in parallel')
}

// ── 9. alternative logical RPC channel ─────────────────────────────────────
{
  const { ctx, rpcRoutes } = createCtx()
  apply(ctx, { transport: 'rpc' })
  const call = rpcRoutes.get('/hive-panel')
  assert.equal(typeof call, 'function')
  const result = await call('tasks', { sessionId: 's-demo' }, new AbortController().signal, ctx.connection.rpc.peer)
  assert.equal(result.ok, true)
  assert.equal(result.value.cwd, DEMO_REPO)
  ok('transport:"rpc" registers ctx.connection.rpc.handle("/hive-panel") with the same bridge')
}

// ── 10. real Hive CLIs through the shim executor (optional) ────────────────
if (existsSync(HIVE_BIN) && existsSync(HIVE_TASKS_BIN) && existsSync(DEMO_REPO)) {
  const bins = {
    hive: 'node ' + JSON.stringify(HIVE_BIN),
    tasks: 'node ' + JSON.stringify(HIVE_TASKS_BIN),
  }
  const { ctx, fetchRoutes } = createCtx({ real: true })
  apply(ctx, { bins })
  const route = fetchRoutes.get('/api/hive-panel')
  const started = Date.now()
  const demo = await callFetch(route, { op: 'tasks', sessionId: 's-demo' })
  const elapsed = Date.now() - started
  assert.equal(demo.status, 200, JSON.stringify(demo))
  assert.ok(Array.isArray(demo.body.value.data))
  assert.ok(demo.body.value.data.length > 0, 'expected Hive cards in ' + DEMO_REPO)
  const empty = await callFetch(route, { op: 'tasks', sessionId: 's-empty' })
  assert.equal(empty.status, 200)
  assert.deepEqual(empty.body.value.data, [])
  assert.notDeepEqual(demo.body.value.data, empty.body.value.data)
  ok('real hive-tasks runs in cwd=' + DEMO_REPO + ' (' + demo.body.value.data.length + ' cards, ' + elapsed + ' ms) vs cwd=' + EMPTY_REPO + ' (0 cards)')
  console.log('   sample card: ' + JSON.stringify({ id: demo.body.value.data[0].id, title: demo.body.value.data[0].title }))
} else {
  skip('real Hive CLIs or ' + DEMO_REPO + ' not present; canned executor covered the plumbing')
}

console.log('\n' + checks + ' checks passed')
