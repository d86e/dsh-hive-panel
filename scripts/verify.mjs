/**
 * dsh-hive-panel verification.
 *
 * Proves, without starting DSH and without touching the running dsh web process:
 *   1. lib/index.js, lib/queen.js and lib/client.js parse.
 *   2. package.json carries the bundle + client declaration the Host scans.
 *   3. cordis.patch.yml inserts the plugin by id (and no longer configures a proxy).
 *   4. lib/client.js registers the conversation.view tab and derives per-Session
 *      same-origin URLs (/api/hive?op=snapshot&sessionId=..., ...op=action...).
 *   5. The host half exports no proxy surface: no webServer route, no 7717, no
 *      child_process/execFile; it registers one Connection exact Fetch route.
 *   6. GET op=snapshot runs the fixed Hive CLI commands through a ctx.shell shim
 *      in the Session cwd, with ctx.sandboxPolicy.resolve({ session }) attached.
 *   7. Cold Sessions resolve cwd from ctx.sessionPersistence.stat().header.cwd.
 *   8. The action allowlist validates every argument and quotes argv tokens; it
 *      never interpolates raw payload text into the command string.
 *   9. writable=false keeps the panel read-only; successes and failures keep
 *      the { ok, code, stdout, stderr } contract.
 *  10. A successful init + refs/hive/v1 marks that Session as queen, renders the
 *      capped <cwd>/.hive/roles/queen.md through ctx.systemPrompt.section, never
 *      leaks to another Session, and exits via /queen off or name=queen-off.
 *  11. An initialised repo auto-enters queen mode from op=snapshot (source
 *      "auto"), explicit off suppresses re-activation, queen-off is idempotent,
 *      and config autoQueen=false leaves activation to name=queen-on.
 *  12. The default Hive bins stay PATH names; a missing one is retried once
 *      through npx with the declared package, an explicit absolute bin is never
 *      replaced, and a total miss carries an install hint.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, mkdirSync, readdirSync, writeFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const results = []
function ok(name, detail = '') {
  results.push({ name, detail })
  console.log('ok - ' + name + (detail === '' ? '' : ' (' + detail + ')'))
}

const files = {
  host: join(root, 'lib', 'index.js'),
  queen: join(root, 'lib', 'queen.js'),
  contract: join(root, 'lib', 'contract.js'),
  client: join(root, 'lib', 'client.js'),
}
const fileLabels = { host: 'lib/index.js', queen: 'lib/queen.js', contract: 'lib/contract.js', client: 'lib/client.js' }

// ── 1. syntax gates ─────────────────────────────────────────────────────────
for (const [label, file] of Object.entries(files)) {
  const check = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' })
  assert.equal(check.status, 0, 'node --check failed for ' + file + ': ' + check.stderr)
  ok('node --check ' + fileLabels[label])
}

// ── 2. package declaration ──────────────────────────────────────────────────
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
assert.equal(pkg.name, 'dsh-hive-panel')
assert.equal(pkg.exports['.'], './lib/index.js')
assert.equal(pkg.exports['./client'], './lib/client.js')
assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
assert.equal(pkg.dsh.client.platform, 'web')
assert.ok(Array.isArray(pkg.dsh.client.inject))
assert.ok(pkg.scripts.check.includes('lib/queen.js'), 'npm run check must syntax-check lib/queen.js')
assert.ok(!JSON.stringify(pkg).includes('7717'), 'package.json must not mention the retired 7717 proxy')
ok('package.json dsh.bundle.patch + dsh.client.platform=web (no 7717)')

// ── 3. bundle patch ─────────────────────────────────────────────────────────
const patch = await readFile(join(root, 'cordis.patch.yml'), 'utf8')
assert.match(patch, /- insert:/)
assert.match(patch, /id: hive-panel/)
assert.match(patch, /name: "dsh-hive-panel"/)
assert.doesNotMatch(patch, /upstream/)
assert.doesNotMatch(patch, /7717/)
ok('cordis.patch.yml inserts hive-panel without an upstream config')

// ── 4. client bundle: URLs, slot, session handoff ───────────────────────────
const clientSource = await readFile(files.client, 'utf8')
assert.ok(clientSource.includes('op=snapshot'), 'the client bundle does not build the snapshot URL')
assert.ok(clientSource.includes('op=action&name={name}'), 'the client bundle does not build the action URL template')
assert.ok(clientSource.includes('hiveSessionId'), 'the tab body never receives the injected Session id')
assert.ok(clientSource.includes('messages: messages'), 'the inlined renderer does not expose its dictionaries')
assert.ok(clientSource.includes('ctx.locale.register('), 'the client half never registers locale dictionaries')
assert.ok(clientSource.includes('ctx.locale.bind('), 'the client half never binds the locale namespace')
assert.ok(clientSource.includes('uiWorkspace'), 'the client bundle never resolves workspace navigation')
assert.ok(clientSource.includes('hiveOpenSession'), 'the client bundle never forwards an open-session callback')
assert.ok(clientSource.includes('drawer.openChat'), 'the inlined renderer lost the Open agent chat copy')
assert.equal(clientSource.includes('hive-agent-count'), false, 'the top bar must not render an agent chip')
assert.ok(clientSource.includes('initialised: true'), 'the client bundle never switches out of the init card on success')
assert.ok(clientSource.includes('crossRepoBlocked'), 'the panel never reads the supervisor cross-repository rejection counter')
assert.ok(clientSource.includes('lastCrossRepoBlocked'), 'the panel never reads the last cross-repository rejection')
assert.ok(clientSource.includes('supervisor.scopeBlocked'), 'the panel never renders a cross-repository rejection reason')
assert.ok(clientSource.includes("?op=status"), 'the client bundle must use /api/hive?op=status by default')
assert.ok(clientSource.includes("?op=tasks"), 'the client bundle must use /api/hive?op=tasks by default')
assert.ok(clientSource.includes("?op=events"), 'the client bundle must use /api/hive?op=events by default')
assert.ok(clientSource.includes('statusUrl'), 'the client bundle never forwards a status URL')
assert.ok(clientSource.includes('payload.dropped'), 'the renderer never reacts to a dropped incremental-events reply')
assert.ok(clientSource.includes('events.missedReloaded'), 'the renderer never reloads after a missed event window')
assert.ok(clientSource.includes('after='), 'the renderer never polls events by after-key')
assert.ok(clientSource.includes('before=') && clientSource.includes('payload && payload.count'), 'the renderer never asks the server for the prune preview count') 
assert.ok(clientSource.includes('readBatchResponse'), 'the renderer never reads empty/204 batch responses defensively')
assert.ok(clientSource.includes('204/205'), 'the renderer lost the 204/205 empty-response handling')
assert.ok(clientSource.includes('hive-limits-source'), 'the renderer never shows the limits source')
assert.ok(clientSource.includes('hive-limits-runtime'), 'the renderer never shows the supervisor runtime next to the cap')
assert.ok(clientSource.includes('loaded + " / " + total'), 'the renderer never shows loaded/total lane counts')
assert.ok(clientSource.includes('missing: true'), 'the renderer never renders a dependency placeholder for a missing task')
assert.ok(clientSource.includes('hive-action-placeholder'), 'the renderer lost the first-frame toolbar placeholder')
assert.equal(clientSource.includes("'/api/status' + suffix"), false, 'direct routes must not append &sessionId to the path')
assert.ok(clientSource.includes('queryPrefix'), 'direct routes must use ?sessionId=')
assert.ok(clientSource.includes('legacyEventsUrl'), 'the renderer must know the legacy op=events route')
assert.ok(clientSource.includes("?op=batch"), 'the renderer must know the legacy op=batch route')
assert.ok(clientSource.includes('status.degradedHint'), 'the degraded badge must carry a hover hint')
assert.ok(clientSource.includes('friendlyDetail'), 'action failures must be humanised before display')
assert.ok(clientSource.includes('errors.unavailable'), 'degraded failures need a human unavailable message')
assert.ok(clientSource.includes('legacyEventPage') && clientSource.includes('fallbackBatch'), 'the degraded flow must call the legacy op=events/op=batch handlers')
for (const legacyOp of ['?op=snapshot', '?op=status', '?op=tasks', '?op=task&id={id}', '?op=events', '?op=batch', '?op=action&name={name}']) {
  assert.ok(clientSource.includes(legacyOp), 'the default transport must use /api/hive' + legacyOp)
}
for (const direct of ["'/api/events'", "'/api/tasks'", "'/api/status'", "'/api/action'"]) {
  assert.equal(clientSource.includes(direct), false, 'direct route is no longer a default: ' + direct)
}
assert.ok(clientSource.includes('retrySelected.menu'), 'the failed lane lost the retry-selected menu action')
assert.ok(clientSource.includes('retrySelected.mixed'), 'mixed selections are not rejected with a readable reason')
assert.ok(clientSource.includes('LANE_MIN_VIEWPORT'), 'a collapsed lane viewport is not floored to eight rows')
assert.ok(clientSource.includes('hive-supervisor-nodes'), 'the supervisor strip lost the peer node display')
assert.ok(clientSource.includes('supervisor.nodeHeartbeat'), 'the peer tooltip no longer lists heartbeats')
assert.ok(clientSource.includes('settings.tabOther'), 'the settings dialog lost the Other tab')
assert.ok(clientSource.includes('runStealthMode'), 'the Other tab has no one-click stealth action')
assert.ok(clientSource.includes('settings.stealthExcluded'), 'the stealth result does not render excluded paths')
assert.ok(clientSource.includes('settings.stealthSkipped'), 'the stealth result does not render skipped paths')
assert.ok(clientSource.includes('settings.gcButton'), 'the Other tab lost the archive action')
assert.ok(clientSource.includes('hive-gc-result'), 'the archive action has no result surface')
assert.ok(clientSource.includes('events.taskUnknown'), 'unknown event tasks have no label')
assert.ok(clientSource.includes('events.taskArchived'), 'archived event tasks have no label')
assert.equal(clientSource.includes('hive-event-task-id'), false, 'event rows must not render task ids')
assert.ok(clientSource.includes('padding: 8px 10px 56px'), 'the event list lost its 56px bottom clearance')
assert.ok(clientSource.includes('onWindowFocus'), 'window focus no longer refreshes the panel')
assert.ok(clientSource.includes('dataRequestSeq'), 'status responses are not sequence-guarded')
assert.ok(clientSource.includes('moveTaskOptimistically'), 'task actions no longer move cards before refresh')
assert.ok(clientSource.includes('settings.watchesTitle'), 'the Other tab lost cross-repo subscriptions')
assert.ok(clientSource.includes('hive-watch-list'), 'the subscriptions have no list surface')
assert.ok(clientSource.includes('AGENTS.md'), 'the stealth copy lost the AGENTS.md example')
assert.equal(clientSource.includes('.AGENT.md'), false, 'the stealth copy must not use .AGENT.md')
assert.ok(clientSource.includes('without touching the upstream .gitignore'), 'the stealth copy lost the upstream .gitignore clause')
assert.ok(clientSource.includes('min-height: 420px'), 'a lane can still be squeezed to zero height')
assert.ok(clientSource.includes('limit=" + String(LANE_PAGE_SIZE)'), 'lane pages must request the shared 50-row size')
assert.equal(clientSource.includes('supervisorInlineToggle'), false, 'the supervisor status text must not render an extra toggle')
assert.equal(clientSource.includes('hive-supervisor-inline-toggle'), false, 'the duplicate supervisor toggle class must be gone')
assert.equal(clientSource.includes('data-next-action'), false, 'the status text must not publish a second supervisor action')
assert.ok(clientSource.includes('hive-supervisor-toggle'), 'the toolbar lost its supervisor pause/resume toggle')
assert.ok(clientSource.includes('supervisor.resumeFailed'), 'a failed supervisor resume must surface a reason')
assert.ok(clientSource.includes('pausedBy'), 'the toggle must read the supervisor paused field, not only the state string')
assert.ok(clientSource.includes('supervisorEndpoint(resuming ? "resume" : "pause")'), 'the toggle must call op=resume/op=pause')
assert.ok(clientSource.includes('queen.exited'), 'the panel never announces that queen mode is off')
assert.equal(clientSource.includes('/hive-panel/api'), false, 'the retired proxy prefix is still in the bundle')
assert.equal(clientSource.includes('7717'), false, 'the retired 7717 upstream is still in the bundle')
ok('client bundle uses /api/hive and forwards the Session id')
ok('shared renderer syncs cursor de-dup, dropped/after events, 204 empty replies, limits source, lane totals and dependency placeholders')
ok('the supervisor status text has no extra toggle; the host emits no button definitions')
ok('the init success path switches the panel to the board immediately')
ok('the panel surfaces supervisor cross-repository rejections with their reason')

// The panel renders the rejection reason itself (not only the backend refusing):
// normalizeSupervisorMeta reads the supervisor status fields and formatScopeBlocked
// names the blocked tool, requested repo and the only allowed cwd.
{
  const panelPath = join(root, 'src', 'panel.js')
  const panelModule = await import(pathToFileURL(panelPath).href + '?verify=' + Date.now())
  const meta = panelModule.normalizeSupervisorMeta({
    crossRepoBlocked: 1,
    lastCrossRepoBlocked: { tool: 'hive_tasks', repo: '/other-repo', cwd: '/mine-repo', at: '2026-12-05T00:00:00.000Z' },
  })
  assert.equal(meta.count, 1)
  assert.deepEqual(meta.last, { tool: 'hive_tasks', repo: '/other-repo', cwd: '/mine-repo', at: '2026-12-05T00:00:00.000Z' })
  const enReason = panelModule.formatScopeBlocked(meta, key => panelModule.messages.en[key] ?? key)
  assert.match(enReason, /hive_tasks/, 'the reason must name the blocked tool')
  assert.match(enReason, /\/other-repo/, 'the reason must name the requested repository')
  assert.match(enReason, /\/mine-repo/, 'the reason must name the allowed repository')
  assert.match(enReason, /rejected/)
  const zhReason = panelModule.formatScopeBlocked(meta, key => panelModule.messages.zh[key] ?? key)
  assert.match(zhReason, /跨仓库/, 'the Chinese rejection reason must be available')
  assert.equal(panelModule.formatScopeBlocked({ count: 0, last: null }, () => ''), '')
  ok('the panel renders the blocked tool, requested repo and allowed cwd for a cross-repository rejection')
}

const React = {
  createElement(type, props, ...children) { return { type, props: props ?? {}, children } },
  useState(initial) { return [typeof initial === 'function' ? initial() : initial, () => {}] },
  useEffect() {},
  useCallback(fn) { return fn },
  useMemo(fn) { return fn() },
  useRef(value) { return { current: value } },
}
let registration
globalThis.window = { __ModuleLoader__: { load(reg) { registration = reg } } }
await import(pathToFileURL(files.client).href + '?verify=' + Date.now())
assert.ok(registration, 'client.js never called window.__ModuleLoader__.load')
assert.equal(registration.id, 'dsh-hive-panel')
const client = registration.factory(spec => {
  if (spec === 'react') return React
  throw new Error('unexpected require in verification shim: ' + spec)
})
assert.equal(typeof client.apply, 'function')
assert.deepEqual(client.inject, ['slots', 'locale'])
ok('lib/client.js registers a ModuleLoader factory { apply, inject }')

const slots = []
const localeRegistrations = []
const localeBound = []
const locale = {
  register(ns, dictionaries) { localeRegistrations.push({ ns, dictionaries }); return () => {} },
  bind(ns) { localeBound.push(ns); return key => ({ 'view.label': 'Hive' })[key] ?? key },
  subscribe() { return () => {} },
}
const openedSessions = []
const clientServices = {
  sessions: {
    subagentAddress(sessionId) {
      return sessionId === 'child-1'
        ? { parentSessionId: 'parent-1', childSessionId: 'child-1', mode: 'one-shot' }
        : undefined
    },
  },
  uiWorkspace: {
    openSession(target) { openedSessions.push(target) },
  },
}
const clientEffects = []
client.apply({
  effect(run) { const dispose = run(); clientEffects.push(dispose); return dispose },
  get(name) { return clientServices[name] },
  locale,
  slots: {
    inject(name, run) { assert.equal(name, 'conversation.view'); return run() },
    register(config, component) { slots.push({ config, component }); return () => {} },
  },
})
assert.equal(slots.length, 1)
assert.equal(slots[0].config.name, 'conversation.view')
assert.equal(slots[0].config.id, 'dsh-hive-panel')
assert.equal(slots[0].config.order, 20)
assert.equal(slots[0].config.locale, 'hive-panel')
assert.equal(slots[0].config.label(), 'Hive')
assert.equal(typeof slots[0].config.inject, 'function')
const injected = slots[0].config.inject('session-42')
assert.equal(injected.hiveSessionId, 'session-42', 'the slot inject(sessionId) must reach the tab body')
assert.equal(typeof injected.hiveTranslate, 'function')
assert.equal(typeof injected.hiveLocaleSubscribe, 'function')
assert.equal(typeof injected.hiveOpenSession, 'function', 'a host with workspace navigation must receive the open-session callback')
injected.hiveOpenSession('child-1')
assert.deepEqual(openedSessions[0], {
  parentSessionId: 'parent-1',
  childSessionId: 'child-1',
  mode: 'one-shot',
}, 'the callback forwards the catalog address when the client knows the child')
injected.hiveOpenSession('child-unknown')
assert.equal(openedSessions[1], 'child-unknown', 'an unknown-to-the-catalog child is opened by its bare Session id')
const bodySource = String(slots[0].component)
assert.ok(bodySource.includes('HIVE_PANEL.mount('), 'the tab body does not mount the shared renderer')
assert.ok(bodySource.includes('hiveSessionId'), 'the tab body does not read the injected Session id')
assert.ok(bodySource.includes('op=snapshot'), 'the tab body does not point at the native snapshot URL')
assert.ok(bodySource.includes('op=action&name={name}'), 'the tab body does not point at the native action URL')
assert.ok(bodySource.includes('hiveOpenSession'), 'the tab body does not read the injected open-session callback')
assert.ok(bodySource.includes('openSession:'), 'the tab body does not forward openSession to the renderer mount')
assert.deepEqual(Object.keys(localeRegistrations.map(entry => entry.dictionaries)[0]).sort(), ['en', 'zh'])
ok('apply() registers a conversation.view tab with Session-scoped inject()')

// A host without workspace navigation gets no callback, so the renderer never
// renders its chat button (no disabled placeholder).
const bareSlots = []
client.apply({
  effect(run) { return run() },
  get() { return undefined },
  locale,
  slots: {
    inject(name, run) { assert.equal(name, 'conversation.view'); return run() },
    register(config, component) { bareSlots.push({ config, component }); return () => {} },
  },
})
const bareInjected = bareSlots[0].config.inject('session-42')
assert.equal(bareInjected.hiveSessionId, 'session-42')
assert.equal(Object.hasOwn(bareInjected, 'hiveOpenSession'), false, 'a host without uiWorkspace must not receive openSession')
ok('a host without ctx.uiWorkspace gets no openSession callback')

// ── 5. host surface: no proxy, one Connection Fetch route ───────────────────
const hostSource = await readFile(files.host, 'utf8')
for (const banned of ['webServer', '7717', 'node:http', 'node:https', 'createProxyHandler', 'resolveUpstream', 'buildUpstreamPath']) {
  assert.equal(hostSource.includes(banned), false, 'lib/index.js still contains retired proxy code: ' + banned)
}
const host = await import(pathToFileURL(files.host).href + '?verify=' + Date.now())
const panel = await import(pathToFileURL(join(root, 'src', 'panel.js')).href + '?verify=' + Date.now())
assert.equal(host.name, 'hive-panel')
assert.equal(host.FETCH_PATH, '/api/hive')
assert.deepEqual(host.inject, ['connection', 'sessions', 'workingDirectory', 'shell', 'agents', 'systemPrompt', 'commands'])
assert.equal(host.ACTION_NAMES.length, 22)
for (const name of ['init', 'gc', 'watch-add', 'watch-rm', 'add', 'plan', 'claim', 'done', 'fail', 'retry', 'renew', 'mode', 'learn', 'recall', 'verdict', 'run', 'commit', 'doctor', 'roles-add', 'roles-remove', 'remove', 'watch-add', 'watch-rm', 'watch-list']) {
  assert.ok(host.ACTION_NAMES.includes(name), 'the allowlist is missing ' + name)
}
assert.ok(hostSource.includes("'--stealth'"), 'the init action no longer forwards --stealth')
assert.ok(hostSource.includes("'--archive'") && hostSource.includes("'--keep-events-mb'"), 'the gc action no longer forwards --archive/--keep-events-mb')
assert.equal(hostSource.includes("'--before-days'"), false, 'the retired --before-days form must be gone')
ok('host half has no proxy code; exports the native route + action allowlist')

// ── shim Context ────────────────────────────────────────────────────────────
const fixture = mkdtempSync(join(os.tmpdir(), 'dsh-hive-panel-'))
const repo = join(fixture, 'repo')
mkdirSync(join(repo, '.hive', 'roles'), { recursive: true })
writeFileSync(join(repo, '.hive', 'roles', 'queen.md'), '# Queen\n\nYou plan and coordinate; you never write code. Split work into fine-grained cards.\n')
writeFileSync(join(repo, '.hive', 'contract.json'), JSON.stringify({ version: host.CONTRACT_VERSION, updatedAt: '2026-12-05T00:00:00.000Z' }) + '\n')
writeFileSync(join(repo, '.hive', 'events.jsonl'), '{"ts":"2026-01-01T00:00:00.000Z","kind":"task_add","task":"c1","actor":"w1"}\n{"ts":"2026-01-02T00:00:00.000Z","kind":"task_done","task":"c1","actor":"w1"}\n')
writeFileSync(join(repo, '.hive', 'limits.json'), JSON.stringify({ coder: 2, tester: 0 }))
const fakeBin = join(fixture, 'fake-bin')
mkdirSync(fakeBin, { recursive: true })
for (const name of ['hive', 'hive-tasks', 'hive-run', 'moc', 'hive-consensus']) {
  const file = join(fakeBin, name)
  writeFileSync(file, '#!/bin/sh\nexit 0\n')
  chmodSync(file, 0o755)
}
process.env.PATH = fakeBin + ':' + String(process.env.PATH ?? '')
const other = join(fixture, 'other')
mkdirSync(other, { recursive: true })
const repoB = join(fixture, 'repo-b')
mkdirSync(join(repoB, '.hive', 'roles'), { recursive: true })
writeFileSync(join(repoB, '.hive', 'roles', 'queen.md'), '# Queen B\n\nYou plan, you do not code (repo B).\n')
writeFileSync(join(repoB, '.hive', 'contract.json'), JSON.stringify({ version: host.CONTRACT_VERSION, updatedAt: '2026-12-05T00:00:00.000Z' }) + '\n')

function defaultShellResult(spec) {
  const command = spec.command
  if (command.includes("'for-each-ref'")) return { exitCode: 0, stdout: 'refs/hive/v1/mode\nrefs/hive/v1/tasks\n' }
  if (command.includes("'cat-file'")) return { exitCode: 0, stdout: JSON.stringify({ v: 1, mode: 'free', reason: 'panel', since: '2026-01-01T00:00:00.000Z' }) }
  if (command.includes("'board'")) return { exitCode: 0, stdout: JSON.stringify([{ agent: 'w1', state: 'claimed', task: 'c1' }]) }
  if (command.includes("'roles'") && command.includes("'list'")) {
    return {
      exitCode: 0,
      stdout: JSON.stringify([
        { name: 'coder', adapter: null, model: null, prompt: '.hive/roles/coder.md', promptExists: true },
        { name: 'tester', adapter: 'claude', model: 'claude-x', prompt: '.hive/roles/tester.md', promptExists: true },
      ]),
    }
  }
  if (command.includes("'list'")) return { exitCode: 0, stdout: JSON.stringify([{ id: 'c1', title: 'card one', state: 'pending', role: 'coder' }]) }
  if (command.includes("'stats'")) return { exitCode: 0, stdout: JSON.stringify({ total: 1, byState: { pending: 1 }, byRole: { coder: 1 }, oldestPending: null }) }
  if (command.includes("'init'")) return { exitCode: 0, stdout: 'hive init: ok' }
  return { exitCode: 0, stdout: '' }
}

function createCtx(options = {}) {
  const routes = new Map()
  const sections = []
  const commands = new Map()
  const listeners = new Map()
  const executions = []
  const policyCalls = []
  const effects = []
  const live = new Map(options.live ?? [])
  const stored = new Map(options.stored ?? [])
  // Each fresh shim is a fresh host process: drop persisted queen-off markers
  // unless a test explicitly simulates a restart (keepQueenOff).
  if (options.keepQueenOff !== true) {
    for (const session of live.values()) {
      const cwd = session?.header?.cwd
      if (typeof cwd === 'string' && cwd !== '') rmSync(join(cwd, '.hive', 'queen-off'), { force: true })
    }
  }
  const shellResult = options.shell ?? defaultShellResult
  const cwdOf = options.cwdOf ?? (session => session.header.cwd)
  const haveShell = options.shell !== null

  const shell = haveShell ? {
    resolve(request) {
      return {
        command: request.command,
        workdir: request.workdir ?? process.cwd(),
        timeoutMs: request.timeoutMs ?? 120000,
        onExpiry: request.onExpiry ?? 'kill',
        stdoutMaxBytes: request.stdoutMaxBytes ?? 64000,
        ...(request.signal === undefined ? {} : { signal: request.signal }),
        sandboxPolicy: request.sandboxPolicy,
      }
    },
    async execute(spec) {
      executions.push(spec)
      const raw = typeof shellResult === 'function' ? shellResult(spec) : shellResult
      const result = raw && typeof raw.then === 'function' ? await raw : raw
      return {
        result: async () => ({
          exitCode: result.exitCode ?? 0,
          signal: null,
          timedOut: result.timedOut === true,
          aborted: result.aborted === true,
          timeoutMs: spec.timeoutMs,
          stdout: { text: result.stdout ?? '', truncated: result.truncated === true },
          stderr: { text: result.stderr ?? '', truncated: false },
          sandbox: spec.sandboxPolicy === undefined ? undefined : { mode: spec.sandboxPolicy.mode, denied: false },
        }),
      }
    },
  } : undefined
  const sandboxPolicy = {
    resolve(request = {}) {
      policyCalls.push(request)
      const workspaceRoot = request.session === undefined ? process.cwd() : request.session.header.cwd
      return {
        mode: 'workspace-write',
        workspaceRoot,
        ...(request.session === undefined ? {} : { sessionId: request.session.id }),
      }
    },
  }
  const sessionPersistence = stored.size === 0 ? undefined : { async stat(id) { return stored.get(id) } }
  const supervisor = options.supervisor
  const fakeAgent = options.agent
  const ctx = {
    effect(run) { const dispose = run(); effects.push(dispose); return dispose },
    get(name) {
      if (name === 'shell') return shell
      if (name === 'sandboxPolicy') return sandboxPolicy
      if (name === 'sessionPersistence') return sessionPersistence
      if (name === 'hiveSupervisor') return supervisor
      return undefined
    },
    sessions: { get(id) { return live.get(id) } },
    workingDirectory: { defaultDirectory: process.cwd(), get: cwdOf },
    sandboxPolicy,
    connection: { fetch: { register(route) {
      if (typeof options.registerFetch === "function") options.registerFetch(route);
      routes.set(route.path, route);
      return async () => { routes.delete(route.path) };
    } } },
    systemPrompt: {
      section(entry) {
        sections.push(entry)
        return () => { const index = sections.indexOf(entry); if (index >= 0) sections.splice(index, 1) }
      },
      textFor(agent) { return sections.map(section => section.text({ agent })).filter(Boolean).join('\n') },
    },
    commands: {
      register(definition) { commands.set(definition.name, definition); return () => commands.delete(definition.name) },
    },
    agents: { get(id) { if (fakeAgent !== undefined) return fakeAgent; return live.get(id) === undefined ? undefined : { session: live.get(id) } } },
    on(name, listener) { listeners.set(name, listener) },
    logger: options.logger ?? { warn() {} },
  }
  return { ctx, routes, sections, commands, listeners, executions, policyCalls, effects, live, stored }
}

const live = new Map([['s-live', { id: 's-live', header: { id: 's-live', cwd: repo } }]])
const cwdOf = session => (session.id === 's-live' ? repo : other)

async function call(route, { method = 'GET', query = {}, body } = {}) {
  const search = new URLSearchParams(query).toString()
  const url = 'http://127.0.0.1:59403' + route.path + (search === '' ? '' : '?' + search)
  const init = { method }
  if (body !== undefined) {
    init.body = JSON.stringify(body)
    init.headers = { 'content-type': 'application/json' }
  }
  const response = await route.fetch(new Request(url, init))
  const text = await response.text()
  let parsed = null
  try { parsed = text === '' ? null : JSON.parse(text) } catch { parsed = text }
  return { status: response.status, body: parsed, contentType: response.headers.get('content-type') }
}

// ── 6. route registration + snapshot through ctx.shell ──────────────────────
{
  const expectedBins = host.probeBinPlan({}).bins
  const shim = createCtx({ live, cwdOf })
  await host.apply(shim.ctx, {})
  const route = shim.routes.get('/api/hive')
  assert.ok(route, 'apply() did not claim /api/hive')
  assert.deepEqual(route.methods, ['GET', 'POST'])
  assert.equal(route.requestBody, 'buffered')
  const outcome = await call(route, { query: { op: 'snapshot', sessionId: 's-live' } })
  assert.equal(outcome.status, 200)
  assert.equal(outcome.body.repo, repo)
  assert.equal(outcome.body.initialised, true)
  assert.equal(outcome.body.writable, false)
  assert.equal(outcome.body.mode.mode, 'free')
  assert.deepEqual(outcome.body.board, [{ agent: 'w1', state: 'claimed', task: 'c1' }])
  assert.equal(outcome.body.boardError, null, 'a successful board read carries no error')
  assert.deepEqual(outcome.body.tasks, [{ id: 'c1', title: 'card one', state: 'pending', role: 'coder' }], 'the snapshot task list must not carry lastRun')
  assert.equal(Object.hasOwn(outcome.body.lanePages.pending.items[0], 'lastRun'), false, 'lane pages must not carry lastRun')
  assert.equal(outcome.body.stats.total, 1)
  assert.equal(outcome.body.events.length, 2)
  assert.equal(outcome.body.events[0].kind, 'task_done', 'events must be newest-first')
  for (const key of ['at', 'repo', 'initialised', 'mode', 'board', 'boardError', 'tasks', 'stats', 'events', 'writable', 'queen', 'contract', 'roles']) {
    assert.ok(Object.prototype.hasOwnProperty.call(outcome.body, key), 'snapshot is missing ' + key)
  }
  assert.deepEqual(Object.keys(outcome.body).sort(), ['at', 'board', 'boardError', 'contract', 'eventKinds', 'eventTotal', 'events', 'initialised', 'lanePages', 'mode', 'queen', 'repo', 'roles', 'stats', 'tasks', 'writable'])
  assert.deepEqual(outcome.body.contract, { version: host.CONTRACT_VERSION, repoVersion: host.CONTRACT_VERSION, status: 'current', error: null })
  for (const field of ['buttons', 'supervisorActions', 'actions', 'pauseAction', 'resumeAction']) {
    assert.equal(Object.hasOwn(outcome.body, field), false, 'the host must not emit button/action definitions: ' + field)
  }
  assert.deepEqual(outcome.body.queen, { active: true, source: 'auto', repo }, 'an initialised repo must auto-enter queen mode from the snapshot')
  assert.deepEqual(outcome.body.roles, {
    list: [
      { name: 'coder', adapter: null, model: null, prompt: '.hive/roles/coder.md', promptExists: true, limit: 2 },
      { name: 'tester', adapter: 'claude', model: 'claude-x', prompt: '.hive/roles/tester.md', promptExists: true, limit: 0 },
    ],
    limits: { coder: 2, tester: 0 },
    error: null,
  }, 'roles must merge hive roles list with the persisted limits file')
  const commands = shim.executions.map(execution => execution.command)
  assert.ok(commands.includes(host.snapshotCliCommands(expectedBins).board), 'snapshot never ran hive board --json')
  assert.ok(commands.includes(host.snapshotCliCommands(expectedBins).tasks), 'snapshot never ran hive-tasks list --json')
  assert.ok(commands.includes(host.snapshotCliCommands(expectedBins).stats), 'snapshot never ran hive-tasks stats --json')
  assert.ok(commands.includes(host.snapshotCliCommands(expectedBins).roles), 'snapshot never ran hive roles list --json')
  assert.ok(commands.includes(host.SNAPSHOT_READS.refs), 'snapshot never probed refs/hive/v1')
  for (const execution of shim.executions) {
    assert.equal(execution.workdir, repo, 'a command ran outside the Session cwd')
    assert.equal(execution.sandboxPolicy.mode, 'workspace-write')
    assert.equal(execution.sandboxPolicy.workspaceRoot, repo)
    assert.equal(execution.sandboxPolicy.sessionId, 's-live')
    const knownBins = [expectedBins.hive, expectedBins.tasks, expectedBins.run, expectedBins.moc, expectedBins.consensus, 'git']
    assert.ok(knownBins.some(bin => execution.command.startsWith("'" + bin + "'")), 'unexpected bin: ' + execution.command)
  }
  ok('GET op=snapshot runs fixed Hive CLI commands in the Session cwd under its sandbox policy')
  ok('snapshot keeps the { at, repo, initialised, mode, board, boardError, tasks, stats, events, writable, queen, roles } contract')
}

// ── 6d. a failed board read is a diagnostic, never a silent empty board ────
{
  const failingBoard = createCtx({
    live,
    cwdOf,
    shell: spec => {
      if (spec.command.includes("'for-each-ref'")) return { exitCode: 0, stdout: 'refs/hive/v1/mode\n' }
      if (spec.command.includes("'board'")) return { exitCode: 1, stderr: 'fatal: refs/hive/v1/board is unreadable\n' }
      return defaultShellResult(spec)
    },
  })
  await host.apply(failingBoard.ctx, {})
  const failed = await call(failingBoard.routes.get('/api/hive'), { query: { op: 'snapshot', sessionId: 's-live' } })
  assert.equal(failed.status, 200, 'a board failure must not fail the whole snapshot')
  assert.deepEqual(failed.body.board, [], 'a failed board read keeps the empty array for the board field')
  assert.match(failed.body.boardError, /hive board exited 1/, 'the snapshot must name the failed command')
  assert.match(failed.body.boardError, /board is unreadable/, 'the snapshot must keep the CLI stderr')
  ok('a failed hive board read puts a diagnostic in boardError instead of a silent empty board')

  const malformedBoard = createCtx({
    live,
    cwdOf,
    shell: spec => {
      if (spec.command.includes("'for-each-ref'")) return { exitCode: 0, stdout: 'refs/hive/v1/mode\n' }
      if (spec.command.includes("'board'")) return { exitCode: 0, stdout: '{ not a board array' }
      return defaultShellResult(spec)
    },
  })
  await host.apply(malformedBoard.ctx, {})
  const malformed = await call(malformedBoard.routes.get('/api/hive'), { query: { op: 'snapshot', sessionId: 's-live' } })
  assert.equal(malformed.status, 200)
  assert.deepEqual(malformed.body.board, [])
  assert.match(malformed.body.boardError, /no JSON/, 'malformed board JSON is diagnosed, not swallowed')
  ok('malformed hive board JSON is diagnosed in boardError')

  assert.match(host.snapshotReadError(undefined, 'hive board'), /did not run/)
  assert.equal(host.snapshotReadError({ exitCode: 0, stdout: { text: '[]' } }, 'hive board'), null)
  assert.deepEqual(host.parseBoardSnapshot({ exitCode: 0, stdout: { text: '[]' } }), { board: [], boardError: null })
  assert.match(host.parseBoardSnapshot(undefined).boardError, /did not run/)
}

// ── 6b. uninitialised repo: no Hive CLI fan-out ─────────────────────────────
{
  const shim = createCtx({
    live,
    cwdOf,
    shell: spec => (spec.command.includes("'for-each-ref'") ? { exitCode: 0, stdout: '' } : { exitCode: 1, stderr: 'should not run' }),
  })
  await host.apply(shim.ctx, {})
  const route = shim.routes.get('/api/hive')
  const outcome = await call(route, { query: { op: 'snapshot', sessionId: 's-live' } })
  assert.equal(outcome.status, 200)
  assert.equal(outcome.body.initialised, false)
  assert.deepEqual(outcome.body.board, [])
  assert.deepEqual(outcome.body.tasks, [])
  assert.equal(outcome.body.stats, null)
  assert.deepEqual(outcome.body.roles, { list: [], limits: {}, error: null })
  assert.equal(shim.executions.length, 1, 'an uninitialised repo must only run the refs probe')
  ok('an uninitialised repo returns the empty contract after only the refs probe')
}

// ── 6c. per-card lastRun from .hive/runs/<id>.json ─────────────────────────
{
  const runsRepo = join(fixture, 'runs-repo')
  mkdirSync(join(runsRepo, '.hive', 'runs'), { recursive: true })
  const doneRecord = {
    cardId: 'c1',
    agent: 'dsh',
    startedAt: '2026-12-04T00:00:00.000Z',
    endedAt: '2026-12-04T00:05:00.000Z',
    status: 'done',
    exitCode: 0,
    commit: 'abcdef1234567890',
    sessionId: 'child-1',
    agentName: 'lead/agent-1',
    output: 'worker output\n',
  }
  // A pre-0.6.4 record has no worker identity; it must keep its exact shape.
  const legacyRecord = {
    cardId: 'c4',
    agent: 'dsh',
    startedAt: '2026-12-04T00:06:00.000Z',
    endedAt: '2026-12-04T00:07:00.000Z',
    status: 'failed',
    exitCode: 1,
    output: 'legacy output\n',
  }
  writeFileSync(join(runsRepo, '.hive', 'runs', 'c1.json'), JSON.stringify(doneRecord))
  writeFileSync(join(runsRepo, '.hive', 'runs', 'c4.json'), JSON.stringify(legacyRecord))
  writeFileSync(join(runsRepo, '.hive', 'runs', 'c2.json'), '{ not json')
  const runShim = createCtx({
    live: new Map([['s-runs', { id: 's-runs', header: { id: 's-runs', cwd: runsRepo } }]]),
    shell: spec => {
      const command = spec.command
      if (command.includes("'list'") && !command.includes("'roles'")) {
        return {
          exitCode: 0,
          stdout: JSON.stringify([
            { id: 'c1', title: 'ran once', state: 'done', role: 'coder' },
            { id: 'c2', title: 'corrupt record', state: 'failed', role: 'coder' },
            { id: 'c3', title: 'never ran', state: 'pending', role: 'coder' },
            { id: '../escape', title: 'traversal attempt', state: 'pending', role: 'coder' },
            { id: 'c4', title: 'legacy record', state: 'failed', role: 'coder' },
          ]),
        }
      }
      return defaultShellResult(spec)
    },
  })
  await host.apply(runShim.ctx, {})
  const outcome = await call(runShim.routes.get('/api/hive'), { query: { op: 'snapshot', sessionId: 's-runs' } })
  assert.equal(outcome.status, 200)
  // Lists never carry lastRun; the id-only detail read attaches it.
  for (const task of outcome.body.tasks) {
    assert.equal(Object.hasOwn(task, 'lastRun'), false, 'snapshot cards must not carry lastRun')
  }
  const detailFor = async id => {
    const response = await call(runShim.routes.get('/api/hive'), { query: { op: 'task', sessionId: 's-runs', id } })
    assert.equal(response.status, 200)
    return response.body.task
  }
  const ran = await detailFor('c1')
  const corrupt = await detailFor('c2')
  const never = await detailFor('c3')
  const unsafe = await detailFor('../escape')
  const legacy = await detailFor('c4')
  assert.deepEqual(ran.lastRun, doneRecord, 'the id detail attaches a valid record verbatim under lastRun')
  assert.equal(ran.lastRun.sessionId, 'child-1', 'the worker Session id must reach the detail drawer')
  assert.equal(ran.lastRun.agentName, 'lead/agent-1', 'the worker name must reach the detail drawer')
  assert.equal(corrupt.lastRun, null, 'a corrupt record degrades to null instead of failing the detail read')
  assert.equal(never.lastRun, null, 'a card without a record gets lastRun null')
  assert.equal(unsafe.lastRun, null, 'a card id that is not a safe token never reads outside .hive/runs')
  assert.deepEqual(legacy.lastRun, legacyRecord, 'a record without worker identity keeps its exact previous shape')
  assert.equal(Object.hasOwn(legacy.lastRun, 'sessionId'), false, 'a legacy record must not gain a sessionId key')
  assert.equal(host.RUNS_DIR, join('.hive', 'runs'))
  ok('lists omit lastRun; the id-only detail reads .hive/runs/<id>.json (worker sessionId/agentName pass through, corrupt/missing/unsafe ids degrade to null)')
}

// ── 6e. split light routes, 2s caches, incremental events ───────────────────
{
  const perfRepo = join(fixture, 'perf-repo')
  mkdirSync(join(perfRepo, '.hive', 'roles'), { recursive: true })
  mkdirSync(join(perfRepo, '.hive', 'runs'), { recursive: true })
  writeFileSync(join(perfRepo, '.hive', 'roles', 'queen.md'), '# Queen\n\nYou plan and coordinate; you never write code.\n')
  writeFileSync(join(perfRepo, '.hive', 'roles.yaml'), 'roles: []\n')
  writeFileSync(join(perfRepo, '.hive', 'contract.json'), JSON.stringify({ version: host.CONTRACT_VERSION, updatedAt: '2026-12-05T00:00:00.000Z' }) + '\n')
  const perfEvents = [
    '{"ts":"2026-01-01T00:00:00.000Z","kind":"task_add","task":"c1","actor":"w1"}',
    '{"ts":"2026-01-02T00:00:00.000Z","kind":"task_done","task":"c1","actor":"w1"}',
  ]
  writeFileSync(join(perfRepo, '.hive', 'events.jsonl'), perfEvents.join('\n') + '\n')
  writeFileSync(join(perfRepo, '.hive', 'runs', 'c1.json'), JSON.stringify({
    cardId: 'c1', agent: 'dsh', startedAt: '2026-01-02T00:00:00.000Z', endedAt: '2026-01-02T00:05:00.000Z',
    status: 'done', exitCode: 0, output: 'ok\n',
  }))
  let inFlight = 0
  let maxInFlight = 0
  let tasksListCalls = 0
  const perfCommands = []
  const perfShim = createCtx({
    live: new Map([['s-perf', { id: 's-perf', header: { id: 's-perf', cwd: perfRepo } }]]),
    cwdOf: () => perfRepo,
    shell: spec => {
      perfCommands.push(spec.command)
      if (spec.command.includes("'list'") && !spec.command.includes("'roles'")) tasksListCalls += 1
      inFlight += 1
      maxInFlight = Math.max(maxInFlight, inFlight)
      return new Promise(resolve => setTimeout(() => {
        inFlight -= 1
        resolve(defaultShellResult(spec))
      }, 40))
    },
  })
  await host.apply(perfShim.ctx, {})
  const statusRoute = perfShim.routes.get('/api/status')
  const tasksRoute = perfShim.routes.get('/api/tasks')
  const eventsRoute = perfShim.routes.get('/api/events')
  assert.ok(statusRoute, 'apply() did not claim /api/status')
  assert.ok(tasksRoute, 'apply() did not claim /api/tasks')
  assert.ok(eventsRoute, 'apply() did not claim /api/events')
  assert.deepEqual(statusRoute.methods, ['GET'])
  assert.deepEqual(tasksRoute.methods, ['GET'])
  assert.deepEqual(eventsRoute.methods, ['GET'])

  // /api/status is the light first paint: counts only, under 200ms even with
  // a 40ms fake CLI, and a second identical call is served from the 2s cache.
  const commandsAfterStatusBase = perfCommands.length
  const startedStatus = Date.now()
  const firstStatus = await call(statusRoute, { query: { sessionId: 's-perf' } })
  const statusMs = Date.now() - startedStatus
  assert.equal(firstStatus.status, 200)
  assert.ok(statusMs < 200, 'status must stay under 200ms, took ' + String(statusMs) + 'ms')
  assert.equal(firstStatus.body.counts.tasks.total, null, 'the first status must not wait for the tasks CLI')
  assert.equal(firstStatus.body.counts.tasks.warming, true)
  assert.equal(firstStatus.body.counts.events.total, 2)
  assert.equal(firstStatus.body.supervisor.available, false)
  assert.equal(firstStatus.body.cached, false)
  let settledStatus = firstStatus
  for (let attempt = 0; attempt < 200; attempt += 1) {
    settledStatus = await call(statusRoute, { query: { sessionId: 's-perf' } })
    if (settledStatus.body.counts.tasks.warming === false) break
    await new Promise(resolve => setTimeout(resolve, 5))
  }
  assert.equal(settledStatus.body.counts.tasks.warming, false, 'the background warmup must fill the counts')
  assert.equal(settledStatus.body.counts.tasks.total, 1)
  assert.equal(Object.hasOwn(firstStatus.body, 'tasks'), false, 'status must not carry lane rows')
  assert.equal(Object.hasOwn(firstStatus.body, 'events'), false, 'status must not carry event rows')
  assert.equal(Object.hasOwn(firstStatus.body, 'buttons'), false, 'status must not carry button definitions')
  assert.equal(Object.hasOwn(firstStatus.body, 'actions'), false, 'status must not carry action definitions')
  assert.equal(perfCommands.length > commandsAfterStatusBase, true, 'the warmup runs the tasks CLI in the background')
  const commandsAfterStatus = perfCommands.length
  const cachedStatus = await call(statusRoute, { query: { sessionId: 's-perf' } })
  assert.equal(cachedStatus.body.cached, true, 'a settled status must be served from the 2s cache')
  assert.equal(cachedStatus.body.at, settledStatus.body.at)
  assert.equal(perfCommands.length, commandsAfterStatus, 'a status cache hit must not run another CLI')

  // The task page reuses the same hive-tasks list result: no second CLI read.
  assert.equal(tasksListCalls, 1, 'status must have run one hive-tasks list --json')
  const page = await call(tasksRoute, { query: { sessionId: 's-perf', state: 'pending', cursor: 0 } })
  assert.equal(page.status, 200)
  assert.equal(page.body.items.length, 1)
  assert.equal(page.body.items[0].id, 'c1')
  assert.equal(Object.hasOwn(page.body.items[0], 'lastRun'), false, 'the task list must not carry lastRun')
  assert.equal(tasksListCalls, 1, 'status and the task page must share one hive-tasks list result')

  // The snapshot runs its remaining CLI reads in parallel (not serially) and
  // is cached for 2s; its task list also omits lastRun.
  inFlight = 0
  maxInFlight = 0
  const startedSnapshot = Date.now()
  const firstSnapshot = await call(perfShim.routes.get('/api/hive'), { query: { op: 'snapshot', sessionId: 's-perf' } })
  const snapshotMs = Date.now() - startedSnapshot
  assert.equal(firstSnapshot.status, 200)
  assert.ok(maxInFlight >= 3, 'snapshot CLI reads must overlap, saw ' + String(maxInFlight))
  assert.ok(snapshotMs < 300, 'a parallel snapshot should not be serial, took ' + String(snapshotMs) + 'ms')
  assert.equal(Object.hasOwn(firstSnapshot.body.tasks[0], 'lastRun'), false, 'snapshot lists must not carry lastRun')
  const secondSnapshot = await call(perfShim.routes.get('/api/hive'), { query: { op: 'snapshot', sessionId: 's-perf' } })
  assert.equal(secondSnapshot.status, 200)
  const commandsAfterWarm = perfCommands.length
  const thirdSnapshot = await call(perfShim.routes.get('/api/hive'), { query: { op: 'snapshot', sessionId: 's-perf' } })
  assert.equal(thirdSnapshot.body.at, secondSnapshot.body.at, 'the snapshot cache must return the same payload')
  assert.equal(perfCommands.length, commandsAfterWarm, 'a snapshot cache hit must not run another CLI')
  const detail = await call(perfShim.routes.get('/api/hive'), { query: { op: 'task', sessionId: 's-perf', id: 'c1' } })
  assert.equal(detail.status, 200)
  assert.equal(detail.body.task.lastRun.status, 'done', 'the id detail carries lastRun')
  // The status route also carries a host-service supervisor summary (no HTTP).
  const supervisorShim = createCtx({
    live: new Map([['s-perf', { id: 's-perf', header: { id: 's-perf', cwd: perfRepo } }]]),
    cwdOf: () => perfRepo,
    supervisor: { status: () => ({ repos: [{ repo: perfRepo, state: 'running', paused: false, running: 2, queued: 1, lastCheckAt: '2026-12-06T00:00:00.000Z' }], queens: [{}], waiting: null }) },
  })
  host.apply(supervisorShim.ctx, {})
  const withSupervisor = await call(supervisorShim.routes.get('/api/status'), { query: { sessionId: 's-perf' } })
  assert.equal(withSupervisor.body.supervisor.available, true)
  assert.equal(withSupervisor.body.supervisor.repos[0].running, 2)
  assert.equal(withSupervisor.body.supervisor.queens, 1)
  ok('status stays <200ms and is cached; status + tasks share one hive-tasks list; snapshot CLI reads run in parallel and snapshot caches for 2s; lists omit lastRun; supervisor summary comes from the host service')

  // Events pages are incremental: only appended bytes are parsed. The final
  // rewrite corrupts the already-cached first line but keeps its byte length:
  // an incremental read keeps the cached row (total 4), a full re-parse drops it.
  host.resetEventCache()
  const pageOne = await call(eventsRoute, { query: { sessionId: 's-perf', cursor: 0 } })
  assert.equal(pageOne.body.total, 2)
  assert.equal(pageOne.body.items[0].kind, 'task_done', 'events are newest-first')
  const thirdEvent = '{"ts":"2026-01-03T00:00:00.000Z","kind":"task_add","task":"c2","actor":"w1"}'
  writeFileSync(join(perfRepo, '.hive', 'events.jsonl'), [...perfEvents, thirdEvent].join('\n') + '\n')
  const pageTwo = await call(eventsRoute, { query: { sessionId: 's-perf', cursor: 0 } })
  assert.equal(pageTwo.body.total, 3, 'an appended event must be picked up')
  assert.equal(pageTwo.body.items[0].kind, 'task_add')
  const corruptFirstLine = 'x'.repeat(perfEvents[0].length)
  const fourthEvent = '{"ts":"2026-01-04T00:00:00.000Z","kind":"task_done","task":"c2","actor":"w1"}'
  writeFileSync(join(perfRepo, '.hive', 'events.jsonl'), [corruptFirstLine, perfEvents[1], thirdEvent, fourthEvent].join('\n') + '\n')
  const pageThree = await call(eventsRoute, { query: { sessionId: 's-perf', cursor: 0 } })
  assert.equal(pageThree.body.total, 4, 'the incremental reader must keep cached rows and parse only appended bytes')
  assert.equal(pageThree.body.items[0].kind, 'task_done', 'the newest event leads the page')
  ok('event pages reuse a byte-offset tail cache: only appended bytes are parsed and earlier cached rows survive')
  // Cursor robustness: empty/invalid/negative cursors start at the newest
  // event (200 JSON), a cursor past the end returns an empty final page, and
  // every response carries nextCursor/hasMore so the frontend can stop.
  const emptyCursor = await call(eventsRoute, { query: { sessionId: 's-perf', cursor: '' } })
  assert.equal(emptyCursor.status, 200)
  assert.match(emptyCursor.contentType, /application\/json/)
  assert.equal(emptyCursor.body.items.length, 4, 'an empty cursor must return the newest page')
  assert.equal(emptyCursor.body.nextCursor, 4)
  assert.equal(emptyCursor.body.hasMore, false)
  const invalidCursor = await call(eventsRoute, { query: { sessionId: 's-perf', cursor: 'not-a-number' } })
  assert.equal(invalidCursor.status, 200, 'an invalid cursor must not 500/404')
  assert.match(invalidCursor.contentType, /application\/json/)
  assert.equal(invalidCursor.body.items.length, 4)
  assert.equal(typeof invalidCursor.body.nextCursor, 'number')
  assert.equal(invalidCursor.body.hasMore, false)
  const negativeCursor = await call(eventsRoute, { query: { sessionId: 's-perf', cursor: -3 } })
  assert.equal(negativeCursor.status, 200)
  assert.equal(negativeCursor.body.items.length, 4, 'a negative cursor is clamped to the newest page')
  assert.equal(negativeCursor.body.nextCursor, 4)
  const beyondCursor = await call(eventsRoute, { query: { sessionId: 's-perf', cursor: 9999 } })
  assert.equal(beyondCursor.status, 200)
  assert.deepEqual(beyondCursor.body.items, [], 'a cursor past the end returns an empty page')
  assert.equal(beyondCursor.body.hasMore, false)
  assert.equal(beyondCursor.body.nextCursor, 9999)
  const infinityCursor = await call(eventsRoute, { query: { sessionId: 's-perf', cursor: 'Infinity' } })
  assert.equal(infinityCursor.status, 200)
  assert.equal(infinityCursor.body.nextCursor, 4, 'non-finite cursors must not leak Infinity/null')
  const limited = await call(eventsRoute, { query: { sessionId: 's-perf', cursor: 0, limit: 2 } })
  assert.equal(limited.status, 200)
  assert.equal(limited.body.items.length, 2)
  assert.equal(limited.body.hasMore, true, 'a partial page reports hasMore=true')
  assert.equal(limited.body.nextCursor, 2)
  // Prune preview counts come from the server: the number of events strictly
  // older than the requested ISO instant, independent of the loaded page.
  const beforeCount = await call(eventsRoute, { query: { sessionId: 's-perf', before: '2026-01-04T00:00:00.000Z' } })
  assert.equal(beforeCount.status, 200)
  assert.match(beforeCount.contentType, /application\/json/)
  assert.equal(beforeCount.body.count, 3, 'the server counts events before the instant')
  const earlyCount = await call(eventsRoute, { query: { sessionId: 's-perf', before: '2026-01-01T00:00:00.000Z' } })
  assert.equal(earlyCount.status, 200)
  assert.equal(earlyCount.body.count, 0)
  const invalidBefore = await call(eventsRoute, { query: { sessionId: 's-perf', before: 'not-a-date' } })
  assert.equal(invalidBefore.status, 400)
  assert.match(invalidBefore.contentType, /application\/json/)
  assert.equal(invalidBefore.body.error.code, 'hive/invalid-argument')
  ok('event pages always return JSON with nextCursor/hasMore: empty/invalid/negative cursors start at the newest page, a past-the-end cursor returns the empty final page')
}
// ── 6l. parsed read cache: tasks ref SHA + events size/mtime ───────────────
{
  const cacheRepo = join(fixture, 'read-cache-repo')
  mkdirSync(join(cacheRepo, '.git', 'refs', 'hive', 'v1'), { recursive: true })
  mkdirSync(join(cacheRepo, '.hive', 'roles'), { recursive: true })
  writeFileSync(join(cacheRepo, '.hive', 'roles.yaml'), 'roles: {}\n')
  writeFileSync(join(cacheRepo, '.hive', 'roles', 'queen.md'), '# Queen\n\nYou plan and coordinate.\n')
  writeFileSync(join(cacheRepo, '.git', 'refs', 'hive', 'v1', 'tasks'), 'a'.repeat(40) + '\n')
  const cacheEvents = [
    '{"ts":"2026-03-01T00:00:00.000Z","kind":"task_add","actor":"w1","task":"c1"}',
    '{"ts":"2026-03-02T00:00:00.000Z","kind":"task_done","actor":"w1","task":"c1"}',
  ]
  writeFileSync(join(cacheRepo, '.hive', 'events.jsonl'), cacheEvents.join('\n') + '\n')
  const cacheLive = new Map([
    ['s-cache-a', { id: 's-cache-a', header: { id: 's-cache-a', cwd: cacheRepo } }],
    ['s-cache-b', { id: 's-cache-b', header: { id: 's-cache-b', cwd: cacheRepo } }],
  ])
  const shim = createCtx({ live: cacheLive, cwdOf: session => session.header.cwd })
  host.apply(shim.ctx, { writable: true })
  const route = shim.routes.get('/api/hive')
  const snapshotCommands = () => shim.executions.filter(execution =>
    execution.command.includes("'board'") || execution.command.includes("'stats'")
    || execution.command.includes("'roles'") || execution.command.includes("'tasks'")).length
  const first = await call(route, { query: { op: 'snapshot', sessionId: 's-cache-a' } })
  assert.equal(first.status, 200)
  const afterFirst = snapshotCommands()
  assert.ok(afterFirst > 0, 'the first snapshot must read the CLI')
  // A different Session id bypasses the snapshot TTL key; the parsed read cache
  // still serves the same repository without another CLI read or deserialize.
  const second = await call(route, { query: { op: 'snapshot', sessionId: 's-cache-b' } })
  assert.equal(second.status, 200)
  assert.equal(snapshotCommands(), afterFirst, 'an unchanged tasks SHA/events must reuse the parsed result')
  assert.deepEqual(second.body.tasks, first.body.tasks)
  assert.equal(second.body.eventTotal, 2)
  const statusHit = await call(route, { query: { op: 'status', sessionId: 's-cache-b' } })
  assert.equal(statusHit.status, 200)
  assert.equal(statusHit.body.counts.tasks.total, 1, '/api/status must reuse the parsed task rows')
  assert.equal(snapshotCommands(), afterFirst, '/api/status must not spawn another task/event read on a cache hit')
  // A changed tasks ref SHA invalidates the parsed cache and the TTL caches.
  writeFileSync(join(cacheRepo, '.git', 'refs', 'hive', 'v1', 'tasks'), 'b'.repeat(40) + '\n')
  const afterSha = await call(route, { query: { op: 'snapshot', sessionId: 's-cache-a' } })
  assert.equal(afterSha.status, 200)
  assert.ok(snapshotCommands() > afterFirst, 'a changed tasks SHA must invalidate the parsed cache')
  const afterShaCount = snapshotCommands()
  // A changed events size/mtime invalidates it too, even when the tasks SHA is stable.
  writeFileSync(join(cacheRepo, '.hive', 'events.jsonl'), cacheEvents.concat('{"ts":"2026-03-03T00:00:00.000Z","kind":"task_add","actor":"w1","task":"c2"}').join('\n') + '\n')
  const afterEvents = await call(route, { query: { op: 'snapshot', sessionId: 's-cache-a' } })
  assert.equal(afterEvents.status, 200)
  assert.equal(afterEvents.body.eventTotal, 3)
  assert.ok(snapshotCommands() > afterShaCount, 'a changed events file must invalidate the parsed cache')
  const stableCount = snapshotCommands()
  // Another repository with the same SHA/content must not share this entry.
  const otherRepo = join(fixture, 'read-cache-other')
  mkdirSync(join(otherRepo, '.git', 'refs', 'hive', 'v1'), { recursive: true })
  mkdirSync(join(otherRepo, '.hive'), { recursive: true })
  writeFileSync(join(otherRepo, '.hive', 'roles.yaml'), 'roles: {}\n')
  writeFileSync(join(otherRepo, '.git', 'refs', 'hive', 'v1', 'tasks'), 'b'.repeat(40) + '\n')
  writeFileSync(join(otherRepo, '.hive', 'events.jsonl'), cacheEvents.join('\n') + '\n')
  shim.live.set('s-cache-other', { id: 's-cache-other', header: { id: 's-cache-other', cwd: otherRepo } })
  const otherFirst = await call(route, { query: { op: 'snapshot', sessionId: 's-cache-other' } })
  assert.equal(otherFirst.status, 200)
  assert.ok(snapshotCommands() > stableCount, 'a different repository must not reuse the parsed cache')
  const otherCount = snapshotCommands()
  shim.live.set('s-cache-other-2', { id: 's-cache-other-2', header: { id: 's-cache-other-2', cwd: otherRepo } })
  const otherSecond = await call(route, { query: { op: 'snapshot', sessionId: 's-cache-other-2' } })
  assert.equal(otherSecond.status, 200)
  assert.equal(snapshotCommands(), otherCount, 'the other repository caches independently')
  // Read-only isolation: a separate read-only mount primes its own entry.
  const readonlyShim = createCtx({ live: cacheLive, cwdOf: session => session.header.cwd })
  host.apply(readonlyShim.ctx, { writable: false })
  const readOnlyCommandsBefore = readonlyShim.executions.filter(execution => execution.command.includes("'board'") || execution.command.includes("'tasks'")).length
  const readOnlyFirst = await call(readonlyShim.routes.get('/api/hive'), { query: { op: 'snapshot', sessionId: 's-cache-a' } })
  assert.equal(readOnlyFirst.status, 200)
  assert.ok(readonlyShim.executions.filter(execution => execution.command.includes("'board'") || execution.command.includes("'tasks'")).length > readOnlyCommandsBefore, 'a read-only mount must not reuse a read-write parsed entry')
  ok('parsed /api/status+snapshot results are cached by tasks ref SHA + events size/mtime: unchanged SHA hits without a CLI read, SHA/events changes invalidate, and repositories/readonly mounts are isolated')
}
// ── 6g. bin resolution: PATH -> bundled dependency -> npx (probed once) ─────
{
  // A configured bin is trusted without probing anything.
  let probeCalls = 0
  const configured = host.probeBinPlan({
    keys: ['hive'],
    configBins: { hive: '/opt/hive' },
    pathValue: '',
    packageRoot: '',
    packageBins: new Map(),
    isExecutable: () => { probeCalls += 1; return false },
  })
  assert.equal(configured.bins.hive, '/opt/hive')
  assert.equal(configured.source.hive, 'config')
  assert.equal(probeCalls, 0, 'a configured bin must not be probed')

  // The user PATH comes first: docs say to install/update the Hive CLI once and
  // the panel should run that build; bundled dependency bins are only a fallback.
  const depRoot = join(fixture, 'dep-pkg')
  mkdirSync(join(depRoot, 'node_modules', '.bin'), { recursive: true })
  writeFileSync(join(depRoot, 'package.json'), JSON.stringify({
    name: 'dep-pkg',
    dependencies: {
      '@d86e/hive': '*',
      'hive-consensus': '*',
      'hive-runner': '*',
      'hive-tasks': '*',
      'merge-on-commit': '*',
    },
  }) + '\n')
  for (const name of ['hive', 'hive-tasks', 'hive-run', 'moc', 'hive-consensus']) {
    const file = join(depRoot, 'node_modules', '.bin', name)
    writeFileSync(file, '#!/bin/sh\nexit 0\n')
    chmodSync(file, 0o755)
  }
  const discovered = host.discoverPackageBins(depRoot)
  assert.equal(discovered.get('hive'), join(depRoot, 'node_modules', '.bin', 'hive'))
  assert.equal(discovered.get('hive-tasks'), join(depRoot, 'node_modules', '.bin', 'hive-tasks'))
  const depPriority = host.probeBinPlan({
    keys: ['hive', 'tasks', 'consensus'],
    configBins: {},
    pathValue: '/usr/bin',
    packageRoot: depRoot,
    isExecutable: file => file.startsWith(depRoot + '/') || file === join('/usr/bin', 'hive'),
  })
  assert.equal(depPriority.bins.hive, 'hive', 'a PATH entry must beat a bundled dependency bin')
  assert.equal(depPriority.paths.hive, join('/usr/bin', 'hive'))
  assert.equal(depPriority.source.hive, 'path')
  // Without a PATH hit the bundled dependency bin is the fallback.
  const bundled = host.probeBinPlan({
    keys: ['hive', 'tasks', 'consensus'],
    configBins: {},
    pathValue: '',
    packageRoot: depRoot,
    isExecutable: file => file.startsWith(depRoot + '/'),
  })
  assert.equal(bundled.bins.hive, join(depRoot, 'node_modules', '.bin', 'hive'))
  assert.equal(bundled.bins.tasks, join(depRoot, 'node_modules', '.bin', 'hive-tasks'))
  assert.equal(bundled.source.hive, 'path')
  // PATH is the second choice: no dependency bin -> the bare PATH token wins.
  const onPath = host.probeBinPlan({
    keys: ['hive'],
    configBins: {},
    pathValue: '/usr/bin',
    packageRoot: '',
    packageBins: new Map(),
    isExecutable: file => file === join('/usr/bin', 'hive'),
  })
  assert.equal(onPath.bins.hive, 'hive')
  assert.equal(onPath.source.hive, 'path')
  assert.equal(onPath.paths.hive, join('/usr/bin', 'hive'))

  // npx is the last resort: no dependency bin, no PATH hit.
  const fallback = host.probeBinPlan({ keys: ['hive', 'tasks', 'consensus'], configBins: {}, pathValue: '', packageRoot: '', packageBins: new Map() })
  assert.equal(fallback.source.hive, 'npx')
  assert.equal(fallback.source.tasks, 'npx')
  assert.equal(fallback.source.consensus, 'npx')
  assert.equal(fallback.bins.hive, 'hive')

  // The Hive CLI env overrides (HIVE_BIN, ...) are explicit local overrides and
  // stay above dependency/PATH resolution.
  const envPlan = host.probeBinPlan({
    keys: ['hive', 'consensus'],
    configBins: {},
    pathValue: '',
    packageRoot: '',
    packageBins: new Map(),
    env: { HIVE_BIN: '/opt/hive', HIVE_CONSENSUS_BIN: '/opt/hive-consensus' },
    isExecutable: file => file === '/opt/hive' || file === '/opt/hive-consensus',
  })
  assert.equal(envPlan.bins.hive, '/opt/hive')
  assert.equal(envPlan.bins.consensus, '/opt/hive-consensus')
  assert.equal(envPlan.source.hive, 'config')

  // Product defaults carry no hard-coded absolute path and declare every CLI
  // as a dependency, so a plain npm install provides them.
  for (const value of Object.values(host.DEFAULT_BINS)) {
    assert.equal(String(value).includes('/'), false, 'DEFAULT_BINS must be bare PATH names: ' + value)
  }
  const plainDefaults = host.probeBinPlan({ pathValue: '', packageRoot: '', packageBins: new Map() })
  for (const [key, value] of Object.entries(plainDefaults.bins)) {
    assert.equal(value, host.DEFAULT_BINS[key], 'the default plan must keep the bare bin name')
    assert.equal(plainDefaults.source[key], 'npx', 'an empty install/PATH falls back to npx')
  }
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  for (const dependency of ['@d86e/hive', 'hive-consensus', 'hive-runner', 'hive-tasks', 'merge-on-commit']) {
    assert.ok(pkg.dependencies && typeof pkg.dependencies[dependency] === 'string', 'package dependency missing: ' + dependency)
  }
  for (const range of Object.values(pkg.dependencies)) {
    assert.equal(String(range).includes('/'), false, 'dependency ranges must not hard-code absolute paths: ' + range)
  }

  // apply() exposes the probed sources on /api/status (config hits stay config).
  const binShim = createCtx({
    live: new Map([['s-bin', { id: 's-bin', header: { id: 's-bin', cwd: repo } }]]),
    cwdOf: () => repo,
  })
  host.apply(binShim.ctx, { bins: { hive: '/opt/hive', tasks: '/opt/hive-tasks', consensus: '/opt/hive-consensus' } })
  const binStatus = await call(binShim.routes.get('/api/status'), { query: { sessionId: 's-bin' } })
  assert.equal(binStatus.body.binSource.hive, 'config')
  assert.equal(binStatus.body.binSource.tasks, 'config')
  assert.equal(binStatus.body.binSource.consensus, 'config')
  // The test fixture prepends a fake bin dir to PATH; with no package deps in
  // the checkout the PATH hit is reported as such.
  const pathShim = createCtx({ live: new Map([['s-bin', { id: 's-bin', header: { id: 's-bin', cwd: repo } }]]), cwdOf: () => repo })
  host.apply(pathShim.ctx, {})
  const pathStatus = await call(pathShim.routes.get('/api/status'), { query: { sessionId: 's-bin' } })
  assert.equal(pathStatus.body.binSource.hive, 'path')
  assert.equal(pathStatus.body.binSource.consensus, 'path')
  ok('bin resolution probes dependency bins first, then PATH, then npx once; defaults are bare names with declared CLI dependencies; /api/status reports config|path|npx')
}
// ── 6i. 404/plain-text fallback and route-registration diagnostics ─────────
{
  const jsonResponse = (status) => ({ status, headers: { get: (name) => name === "content-type" ? "application/json; charset=utf-8" : "" } })
  const textResponse = (status) => ({ status, headers: { get: (name) => name === "content-type" ? "text/plain; charset=utf-8" : "" } })
  assert.equal(panel.eventsFallbackRequired(textResponse(404)), true, '404 must fall back')
  assert.equal(panel.eventsFallbackRequired(textResponse(200)), true, 'a plain-text body must fall back')
  assert.equal(panel.eventsFallbackRequired(jsonResponse(500)), false, 'a JSON error is not a degraded route')
  assert.equal(panel.eventsFallbackRequired(jsonResponse(200)), false, 'a healthy JSON route must not fall back')

  const legacyUrl = panel.legacyEventUrl("/api/hive?op=events&sessionId=s-legacy", {
    after: "json-key", kind: "task_done", limit: 2,
  })
  assert.equal(legacyUrl, "/api/hive?op=events&sessionId=s-legacy&after=json-key&limit=2&kind=task_done", "the legacy event URL must carry after/kind/limit")
  assert.equal(panel.legacyEventUrl("/api/hive?op=events", { cursor: 0 }), "/api/hive?op=events&cursor=0")
  assert.deepEqual(panel.legacyBatchBody("tasks-rm", { ids: ["c1"] }), { op: "tasks-rm", ids: ["c1"] }, "the legacy batch body reuses the exact /api/action body")
  assert.equal(panel.humanizeErrorMessage('{"error":{"code":"hive/read-only","message":"Repository is read-only"}}'), "Repository is read-only", "raw JSON errors must become a human message")
  assert.equal(panel.humanizeErrorMessage('{"error":"boom"}'), "boom")
  assert.equal(panel.humanizeErrorMessage("not found"), "not found")
  assert.equal(panel.humanizeErrorMessage(""), "")

  // A rejected route registration must be logged, must not abort apply, and
  // later routes (notably /api/action) must still register.
  const warns = []
  const conflictShim = createCtx({
    live: new Map([['s-conflict', { id: 's-conflict', header: { id: 's-conflict', cwd: repo } }]]),
    cwdOf: () => repo,
    logger: { warn(message) { warns.push(String(message)) } },
    registerFetch(route) {
      if (route.path === '/api/events') throw new Error('connection: exact Fetch route "/api/events" is already registered')
    },
  })
  assert.doesNotThrow(() => host.apply(conflictShim.ctx, {}), 'a duplicate route must not abort apply')
  assert.ok(conflictShim.routes.has('/api/status'), 'status must still register after a route failure')
  assert.ok(conflictShim.routes.has('/api/tasks'), 'tasks must still register after a route failure')
  assert.ok(conflictShim.routes.has('/api/action'), 'action must register even when events is rejected')
  const joined = warns.join(String.fromCharCode(10))
  assert.match(joined, /route registration failed/, 'a rejected route must be logged')
  assert.match(joined, /\/api\/events/, 'the failure log must name the rejected path')
  assert.match(joined, /already registered/, 'the failure log must keep the register error message')
  assert.match(joined, /routes: /, 'one registration diagnostic line must be logged')
  ok('client fallback (404/plain-text => snapshot + per-action) and host route diagnostics are tested; a rejected route is logged without aborting the remaining routes')
}
// ── 6j. legacy /api/hive?op=events and ?op=batch ───────────────────────────
{
  const legacyRepo = join(fixture, 'legacy-repo')
  mkdirSync(join(legacyRepo, '.hive'), { recursive: true })
  const legacyEvents = [
    { ts: '2026-02-01T00:00:00.000Z', kind: 'task_add', actor: 'w1', task: 'c1' },
    { ts: '2026-02-02T00:00:00.000Z', kind: 'task_done', actor: 'w1', task: 'c1' },
    { ts: '2026-02-03T00:00:00.000Z', kind: 'task_add', actor: 'w1', task: 'c2' },
  ]
  writeFileSync(join(legacyRepo, '.hive', 'events.jsonl'), legacyEvents.map(event => JSON.stringify(event)).join('\n') + '\n')
  const shim = createCtx({
    live: new Map([['s-legacy', { id: 's-legacy', header: { id: 's-legacy', cwd: legacyRepo } }]]),
    cwdOf: () => legacyRepo,
  })
  host.apply(shim.ctx, { writable: true })
  const route = shim.routes.get('/api/hive')
  const page = await call(route, { query: { op: 'events', sessionId: 's-legacy', limit: 2 } })
  assert.equal(page.status, 200)
  assert.equal(page.body.items.length, 2, 'op=events must page like /api/events')
  assert.equal(page.body.total, 3)
  const newestKey = JSON.stringify([legacyEvents[2].ts, legacyEvents[2].kind, legacyEvents[2].actor, legacyEvents[2].task])
  const afterPage = await call(route, { query: { op: 'events', sessionId: 's-legacy', after: newestKey, limit: 10 } })
  assert.equal(afterPage.status, 200)
  assert.deepEqual(afterPage.body.items, [], 'the after-key poll returns only events newer than the key')
  const kindPage = await call(route, { query: { op: 'events', sessionId: 's-legacy', kind: 'task_done', limit: 10 } })
  assert.equal(kindPage.status, 200)
  assert.ok(kindPage.body.items.every(event => event.kind === 'task_done'))
  const beforePage = await call(route, { query: { op: 'events', sessionId: 's-legacy', before: legacyEvents[2].ts } })
  assert.equal(beforePage.body.count, 2, 'op=events before returns the prune-preview count')
  const deleted = await call(route, { method: 'POST', query: { op: 'batch', sessionId: 's-legacy' }, body: { op: 'events-delete', ids: [newestKey] } })
  assert.equal(deleted.status, 200)
  assert.equal(deleted.body.ok, true)
  assert.equal(deleted.body.results[0].ok, true)
  const rm = await call(route, { method: 'POST', query: { op: 'batch', sessionId: 's-legacy' }, body: { op: 'tasks-rm', ids: ['c1'] } })
  assert.equal(rm.status, 200)
  assert.equal(rm.body.results[0].ok, true, 'op=batch tasks-rm reuses the /api/action logic')
  const pruned = await call(route, { method: 'POST', query: { op: 'batch', sessionId: 's-legacy' }, body: { op: 'events-prune', before: '2026-02-02T00:00:00.000Z' } })
  assert.equal(pruned.status, 200)
  assert.equal(pruned.body.results[0].ok, true, 'op=batch events-prune reuses the /api/action logic')
  const wrongMethod = await call(route, { method: 'POST', query: { op: 'events', sessionId: 's-legacy' }, body: {} })
  assert.equal(wrongMethod.status, 405)
  ok('legacy /api/hive?op=events pages/after/kind/before and ?op=batch reuses tasks-rm, events-delete and events-prune')
}

// ── 6k. legacy /api/hive reads: status/tasks/task/actions/snapshot ─────────
{
  const shim = createCtx({ live, cwdOf })
  host.apply(shim.ctx, { writable: true })
  const route = shim.routes.get('/api/hive')
  const statusPage = await call(route, { query: { op: 'status', sessionId: 's-live' } })
  assert.equal(statusPage.status, 200)
  assert.equal(statusPage.body.repo, repo)
  assert.ok(statusPage.body.counts.tasks.total === null || typeof statusPage.body.counts.tasks.total === 'number', 'first status may be warming')

  const tasksPage = await call(route, { query: { op: 'tasks', sessionId: 's-live', state: 'pending', cursor: '0', limit: '1' } })
  assert.equal(tasksPage.status, 200)
  assert.equal(tasksPage.body.state, 'pending', 'op=tasks forwards the state filter')
  assert.equal(tasksPage.body.items.length, 1, 'op=tasks forwards cursor/limit')
  assert.equal(tasksPage.body.cursor, 1)
  assert.equal(tasksPage.body.hasMore, false)

  const task = await call(route, { query: { op: 'task', sessionId: 's-live', id: 'c1' } })
  assert.equal(task.status, 200)
  assert.equal(task.body.ok, true)
  assert.equal(task.body.task.id, 'c1')
  const missing = await call(route, { query: { op: 'task', sessionId: 's-live', id: 'nope' } })
  assert.equal(missing.status, 404)
  assert.equal(missing.body.ok, false)

  const actions = await call(route, { query: { op: 'actions', sessionId: 's-live' } })
  assert.equal(actions.status, 200)
  assert.equal(actions.body.writable, true)
  assert.ok(Array.isArray(actions.body.actions))
  const snapshot = await call(route, { query: { op: 'snapshot', sessionId: 's-live' } })
  assert.equal(snapshot.status, 200)
  assert.equal(snapshot.body.repo, repo)

  const wrongMethod = await call(route, { method: 'POST', query: { op: 'status', sessionId: 's-live' }, body: {} })
  assert.equal(wrongMethod.status, 405)
  assert.match(wrongMethod.contentType, /application\/json/)
  ok('legacy /api/hive?op=status/tasks/task/actions/snapshot serve the default renderer transport with correct pagination params')
}

// ── 6f. batch mutations (/api/action) ──────────────────────────────────────
{
  const batchRepo = join(fixture, 'batch-repo')
  mkdirSync(join(batchRepo, '.hive', 'roles'), { recursive: true })
  writeFileSync(join(batchRepo, '.hive', 'roles', 'queen.md'), '# Queen\n\nYou plan and coordinate; you never write code.\n')
  writeFileSync(join(batchRepo, '.hive', 'contract.json'), JSON.stringify({ version: host.CONTRACT_VERSION, updatedAt: '2026-12-05T00:00:00.000Z' }) + '\n')
  const batchEvents = [
    { ts: '2026-01-01T00:00:00.000Z', kind: 'task_add', actor: 'w1', task: 'c1' },
    { ts: '2026-01-02T00:00:00.000Z', kind: 'task_done', actor: 'w1', task: 'c1' },
    { ts: '2026-01-03T00:00:00.000Z', kind: 'task_add', actor: 'w2', task: 'c2' },
  ]
  writeFileSync(join(batchRepo, '.hive', 'events.jsonl'), batchEvents.map(event => JSON.stringify(event)).join('\n') + '\n')
  const batchCommands = []
  const batchShim = createCtx({
    live: new Map([['s-batch', { id: 's-batch', header: { id: 's-batch', cwd: batchRepo } }]]),
    cwdOf: () => batchRepo,
    shell: spec => {
      batchCommands.push(spec.command)
      const command = spec.command
      if (command.includes("'tasks'") && command.includes("'rm'")) {
        if (command.includes("'c2'")) return { exitCode: 1, stderr: 'card c2 is claimed\n' }
        return { exitCode: 0, stdout: 'removed\n' }
      }
      if (command.includes("'hive-consensus'") && command.includes("'prune'")) return { exitCode: 0, stdout: 'pruned\n' }
      return defaultShellResult(spec)
    },
  })
  host.apply(batchShim.ctx, { writable: true })
  const batchRoute = batchShim.routes.get('/api/action')
  assert.ok(batchRoute, 'apply() did not claim /api/action')
  assert.deepEqual(batchRoute.methods, ['POST'])
  assert.equal(batchRoute.requestBody, 'buffered')
  const postBatch = (body, query = {}) => call(batchRoute, { method: 'POST', query: { sessionId: 's-batch', ...query }, body })

  // tasks-rm: every id is attempted, one failure is reported per id and the
  // remaining ids still run. The batch writes one panel_batch audit event.
  const removed = await postBatch({ op: 'tasks-rm', ids: ['c1', 'c2', 'c3'] })
  assert.equal(removed.status, 200)
  assert.equal(removed.body.ok, false)
  assert.equal(removed.body.op, 'tasks-rm')
  assert.equal(removed.body.total, 3)
  assert.equal(removed.body.okCount, 2)
  assert.equal(removed.body.failedCount, 1)
  assert.deepEqual(removed.body.results.map(r => r.ok), [true, false, true])
  assert.match(removed.body.results[1].error, /c2 is claimed/)
  assert.equal(removed.body.eventWritten, true)
  const rmCommands = batchCommands.filter(command => command.includes("'rm'"))
  assert.equal(rmCommands.length, 3, 'each id must run its own CLI call')
  const batchLog = host.readEventsPage(batchRepo, { cursor: 0, limit: 20 }).items
  const audit = batchLog.find(event => event.kind === 'panel_batch')
  assert.ok(audit, 'a batch must append a panel_batch audit event')
  assert.equal(audit.op, 'tasks-rm')
  assert.equal(audit.failed, 1)

  // tasks-move was removed from the allowlist.
  const move = await postBatch({ op: 'tasks-move', ids: ['c1'], role: 'tester' })
  assert.equal(move.status, 400)
  assert.equal(move.body.error.code, 'hive/unknown-batch-op')

  // events-delete: delete by ts+kind+actor+task; unmatched ids are per-id errors,
  // the file is atomically rewritten and the original is kept as .bak.
  const del = await postBatch({
    op: 'events-delete',
    ids: [
      { ts: batchEvents[0].ts, kind: batchEvents[0].kind, actor: batchEvents[0].actor, task: batchEvents[0].task },
      JSON.stringify([batchEvents[2].ts, batchEvents[2].kind, batchEvents[2].actor, batchEvents[2].task]),
      { ts: '2026-01-09T00:00:00.000Z', kind: 'task_add', actor: 'w9', task: 'c9' },
    ],
  })
  assert.equal(del.status, 200)
  assert.equal(del.body.ok, false)
  assert.deepEqual(del.body.results.map(r => r.ok), [true, true, false])
  assert.match(del.body.results[2].error, /not found/)
  assert.equal(del.body.backup, join('.hive', 'events.jsonl.bak'))
  assert.ok(existsSync(join(batchRepo, '.hive', 'events.jsonl.bak')), 'events-delete must keep a backup')
  const remaining = host.readEventsPage(batchRepo, { cursor: 0, limit: 50 }).items
  assert.equal(remaining.some(event => event.kind === 'task_add' && event.task === 'c1'), false, 'deleted event must be gone')
  assert.equal(remaining.some(event => event.kind === 'task_add' && event.task === 'c2'), false, 'the JSON-array key form must delete')
  assert.equal(remaining.some(event => event.kind === 'task_done' && event.task === 'c1'), true, 'unmatched events must survive')
  assert.equal(remaining.filter(event => event.kind === 'panel_batch').length, 2, 'each batch must append its panel_batch audit event')
  assert.equal(readdirSync(join(batchRepo, '.hive')).some(name => name.includes('.tmp-')), false, 'the rewrite must not leave temp files')

  // events-prune calls hive-consensus events prune with a validated --before.
  const pruned = await postBatch({ op: 'events-prune', before: '2026-01-01T00:00:00.000Z' })
  assert.equal(pruned.status, 200)
  assert.equal(pruned.body.ok, true)
  assert.equal(pruned.body.results[0].ok, true)
  assert.ok(batchCommands.some(command => command.includes('hive-consensus') && command.includes("'events'") && command.includes("'prune'") && command.includes("'2026-01-01T00:00:00.000Z'")), 'events-prune must call hive-consensus events prune --before')
  const invalidBefore = await postBatch({ op: 'events-prune', before: 'not-a-date' })
  assert.equal(invalidBefore.status, 400)
  assert.equal(invalidBefore.body.error.code, 'hive/invalid-argument')

  // Cross-repository body/query parameters are rejected before any CLI runs.
  const beforeCommands = batchCommands.length
  const foreignBody = await postBatch({ op: 'tasks-rm', ids: ['c1'], repo: other })
  assert.equal(foreignBody.status, 400)
  assert.equal(foreignBody.body.error.code, 'hive/foreign-repo')
  const foreignQuery = await call(batchRoute, { method: 'POST', query: { sessionId: 's-batch', repo: other }, body: { op: 'events-prune', before: '2026-01-01T00:00:00.000Z' } })
  assert.equal(foreignQuery.status, 400)
  assert.equal(foreignQuery.body.error.code, 'hive/foreign-repo')
  assert.equal(batchCommands.length, beforeCommands, 'a rejected cross-repo batch must not spawn')

  // Read-only mounts refuse batch mutations with a readable code.
  const readOnlyShim = createCtx({ live: new Map([['s-batch', { id: 's-batch', header: { id: 's-batch', cwd: batchRepo } }]]), cwdOf: () => batchRepo })
  host.apply(readOnlyShim.ctx, {})
  const readOnly = await call(readOnlyShim.routes.get('/api/action'), { method: 'POST', query: { sessionId: 's-batch' }, body: { op: 'tasks-rm', ids: ['c1'] } })
  assert.equal(readOnly.status, 403)
  assert.equal(readOnly.body.error.code, 'hive/read-only')
  ok('/api/action batch runs tasks-rm ids one by one, reports per-id ok/error, continues after failures, writes a panel_batch audit event')
  ok('events-delete matches ts+kind+actor+task keys, atomically rewrites with a .bak backup; events-prune calls hive-consensus; cross-repo and read-only batches are refused before spawn')
}
// ── 6h. malformed requests and action failures stay JSON ───────────────────
{
  const shim = createCtx({ live, cwdOf })
  host.apply(shim.ctx, { writable: true })
  const readRaw = async (route, rawQuery, init = {}) => {
    const response = await route.fetch(new Request('http://127.0.0.1:59403' + route.path + '?' + rawQuery, init))
    const text = await response.text()
    let body = null
    try { body = JSON.parse(text) } catch { body = text }
    return { status: response.status, body, contentType: response.headers.get('content-type') }
  }
  for (const path of ['/api/hive', '/api/status', '/api/tasks', '/api/events', '/api/action']) {
    const route = shim.routes.get(path)
    assert.ok(route, 'route missing: ' + path)
    for (const raw of ['op=snapshot&sessionId=s-live&x=%ZZ', 'op=events&sessionId=s-live&cursor=%E0%A4%A']) {
      const isActionRoute = path === '/api/action'
      const result = await readRaw(route, raw, isActionRoute ? { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } } : { method: 'GET' })
      assert.equal(result.status, 400, path + ' must answer 400 for malformed percent-encoding, got ' + result.status)
      assert.match(result.contentType, /application\/json/, path + ' must answer JSON')
      assert.equal(result.body.error.code, 'hive/invalid-request')
      assert.equal(typeof result.body.error.message, 'string')
    }
  }
  // An invalid request URL (not just a bad query) is also a JSON 400.
  const badUrlRoute = shim.routes.get('/api/hive')
  const badUrl = await badUrlRoute.fetch(new Request('http://127.0.0.1:59403/api/hive?x=%', { method: 'GET' }))
  assert.equal(badUrl.status, 400)
  assert.equal((await badUrl.json()).error.code, 'hive/invalid-request')

  // A bridge exception in an action must be reported as JSON, not thrown out
  // of the fetch handler (which would tear down the response).
  const throwingBridge = {
    action() { throw new Error('boom action') },
    batchAction() { throw new Error('boom batch') },
    status() { throw new Error('boom status') },
    taskPage() { throw new Error('boom tasks') },
    eventPage() { throw new Error('boom events') },
    snapshot() { throw new Error('boom snapshot') },
  }
  const hiveActionFetch = host.createFetchHandler(throwingBridge)
  const thrownAction = await hiveActionFetch(new Request('http://127.0.0.1:59403/api/hive?op=action&name=claim&sessionId=s-live', { method: 'POST', body: '{}' }))
  assert.equal(thrownAction.status, 500)
  const thrownActionBody = await thrownAction.json()
  assert.equal(thrownActionBody.ok, false)
  assert.match(thrownActionBody.stderr, /boom action/)
  const batchFetch = host.createBatchHandler(throwingBridge)
  const thrownBatch = await batchFetch(new Request('http://127.0.0.1:59403/api/action?sessionId=s-live', { method: 'POST', body: '{"op":"tasks-rm","ids":["c1"]}' }))
  assert.equal(thrownBatch.status, 500)
  assert.equal((await thrownBatch.json()).error.code, 'hive/internal')
  const statusFetch = host.createStatusHandler(throwingBridge)
  const thrownStatus = await statusFetch(new Request('http://127.0.0.1:59403/api/status?sessionId=s-live', { method: 'GET' }))
  assert.equal(thrownStatus.status, 500)
  assert.equal((await thrownStatus.json()).error.code, 'hive/internal')
  ok('malformed percent-encoding returns JSON 400 on every host route; action/batch/status exceptions return JSON errors instead of escaping')
}
// ── 6d. initialised accepts the files hive init writes (no ref needed) ─────
{
  const markerOnly = join(fixture, 'marker-roles')
  mkdirSync(join(markerOnly, '.hive'), { recursive: true })
  writeFileSync(join(markerOnly, '.hive', 'roles.yaml'), 'roles: {}\n')
  const configOnly = join(fixture, 'marker-config')
  mkdirSync(join(configOnly, '.hive'), { recursive: true })
  writeFileSync(join(configOnly, '.hive', 'config.json'), '{}\n')
  const plain = join(fixture, 'marker-none')
  mkdirSync(plain, { recursive: true })

  assert.equal(host.isHiveInitialised(markerOnly, ''), true, '.hive/roles.yaml alone must mean initialised')
  assert.equal(host.isHiveInitialised(configOnly, ''), true, '.hive/config.json alone must mean initialised')
  assert.equal(host.isHiveInitialised(plain, ''), false, 'no marker and no ref must mean uninitialised')
  assert.equal(host.isHiveInitialised(plain, 'refs/hive/v1/mode\n'), true, 'a non-empty ref still means initialised')
  assert.deepEqual(host.HIVE_INIT_MARKERS, ['.hive/roles.yaml', '.hive/config.json'])

  const shim = createCtx({
    live: new Map([['s-marker', { id: 's-marker', header: { id: 's-marker', cwd: markerOnly } }]]),
    cwdOf: session => session.header.cwd,
    shell: spec => (spec.command.includes("'for-each-ref'") ? { exitCode: 0, stdout: '' } : defaultShellResult(spec)),
  })
  const markerBins = host.probeBinPlan({}).bins
  await host.apply(shim.ctx, {})
  const outcome = await call(shim.routes.get('/api/hive'), { query: { op: 'snapshot', sessionId: 's-marker' } })
  assert.equal(outcome.status, 200)
  assert.equal(outcome.body.initialised, true, 'a repo whose only Hive state is .hive/roles.yaml must report initialised')
  assert.deepEqual(outcome.body.board, [{ agent: 'w1', state: 'claimed', task: 'c1' }], 'initialised marker repos must fan out to the board read')
  assert.ok(shim.executions.some(execution => execution.command === host.snapshotCliCommands(markerBins).board))
  ok('a hive init marker (roles.yaml/config.json) marks the repo initialised before any ref exists')
}

// ── 6e. a successful init action is initialised immediately ────────────────
{
  const instantRepo = join(fixture, 'instant-init')
  mkdirSync(instantRepo, { recursive: true })
  const shim = createCtx({
    live: new Map([['s-instant', { id: 's-instant', header: { id: 's-instant', cwd: instantRepo } }]]),
    cwdOf: session => session.header.cwd,
    shell: spec => {
      if (spec.command.includes("'for-each-ref'")) return { exitCode: 0, stdout: '' }
      if (spec.command.includes("'init'")) {
        // hive init writes no refs; only the .hive/ marker files.
        mkdirSync(join(instantRepo, '.hive'), { recursive: true })
        writeFileSync(join(instantRepo, '.hive', 'roles.yaml'), 'roles: {}\n')
        return { exitCode: 0, stdout: 'ok   .hive/roles.yaml (created)\n' }
      }
      return defaultShellResult(spec)
    },
  })
  host.apply(shim.ctx, { writable: true })
  const route = shim.routes.get('/api/hive')
  const before = await call(route, { query: { op: 'snapshot', sessionId: 's-instant' } })
  assert.equal(before.body.initialised, false)
  const init = await call(route, { method: 'POST', query: { op: 'action', name: 'init', sessionId: 's-instant' }, body: {} })
  assert.equal(init.status, 200)
  assert.equal(init.body.ok, true)
  const after = await call(route, { query: { op: 'snapshot', sessionId: 's-instant' } })
  assert.equal(after.body.initialised, true, 'init writes .hive/roles.yaml, so the very next snapshot must already be initialised')
  assert.equal(after.body.queen.active, true, 'init also marks the Session as queen from the marker check')
  ok('a successful init action flips the snapshot to initialised immediately (no refs needed)')
}

// ── 7. cold session + unknown session ───────────────────────────────────────
{
  const shim = createCtx({
    cwdOf,
    stored: new Map([['cold-1', { header: { id: 'cold-1', cwd: other } }]]),
  })
  await host.apply(shim.ctx, {})
  const route = shim.routes.get('/api/hive')
  const cold = await call(route, { query: { op: 'snapshot', sessionId: 'cold-1' } })
  assert.equal(cold.status, 200)
  assert.equal(cold.body.repo, other)
  assert.ok(shim.executions.every(execution => execution.workdir === other))
  const missing = await call(route, { query: { op: 'snapshot', sessionId: 'nope' } })
  assert.equal(missing.status, 400)
  assert.equal(missing.body.error.code, 'hive/session-unknown')
  ok('cold Sessions use sessionPersistence.stat().header.cwd; unknown Sessions return 400')
}

// ── 8. actions catalog / unknown op / read-only enforcement ─────────────────
{
  const shim = createCtx({ live, cwdOf })
  await host.apply(shim.ctx, {})
  const route = shim.routes.get('/api/hive')
  const catalog = await call(route, { query: { op: 'actions', sessionId: 's-live' } })
  assert.equal(catalog.status, 200)
  assert.equal(catalog.body.writable, false)
  assert.equal(catalog.body.repo, repo)
  assert.equal(catalog.body.autoQueen, true)
  assert.ok(catalog.body.actions.includes('queen-on'))
  assert.ok(catalog.body.actions.includes('queen-off'))
  assert.ok(catalog.body.actions.includes('roles-add'))
  assert.ok(catalog.body.actions.includes('roles-remove'))
  assert.ok(catalog.body.actions.includes('remove'))
  assert.ok(catalog.body.actions.includes('watch-add'))
  assert.ok(catalog.body.actions.includes('watch-rm'))
  assert.ok(catalog.body.actions.includes('watch-list'))
  assert.equal(catalog.body.actions.length, 24)
  for (const name of ['pause', 'resume', 'supervisor-pause', 'supervisor-pause-button']) {
    assert.equal(catalog.body.actions.includes(name), false, 'the host action catalog must not define supervisor buttons: ' + name)
  }
  const unknown = await call(route, { query: { op: 'nope', sessionId: 's-live' } })
  assert.equal(unknown.status, 400)
  assert.equal(unknown.body.error.code, 'hive/unknown-op')
  const denied = await call(route, { method: 'POST', query: { op: 'action', name: 'claim', sessionId: 's-live' }, body: { id: 'c1' } })
  assert.equal(denied.status, 403)
  assert.deepEqual(denied.body, { ok: false, code: 2, stdout: '', stderr: 'read-only: hive-panel writable=false' })
  assert.equal(shim.executions.length, 0)
  ok('op=actions lists the catalog; unknown ops return 400; writable=false denies mutations')
}

// ── 9. allowlisted action: validation + argv quoting + response contract ────
{
  const shim = createCtx({
    live,
    cwdOf,
    shell: spec => (spec.command.includes("'claim'") ? { exitCode: 0, stdout: '{"id":"c1"}\n' } : defaultShellResult(spec)),
  })
  host.apply(shim.ctx, { writable: true })
  const route = shim.routes.get('/api/hive')
  const granted = await call(route, { method: 'POST', query: { op: 'action', name: 'claim', sessionId: 's-live' }, body: { id: 'card-1', agent: 'w1', ttl: '10m' } })
  assert.equal(granted.status, 200)
  assert.deepEqual(Object.keys(granted.body).sort(), ['code', 'ok', 'stderr', 'stdout'])
  assert.equal(granted.body.ok, true)
  assert.equal(granted.body.code, 0)
  assert.equal(granted.body.stdout, '{"id":"c1"}\n')
  assert.equal(shim.executions.at(-1).command, host.commandForAction('claim', { id: 'card-1', agent: 'w1', ttl: '10m' }, host.probeBinPlan({}).bins))
  assert.equal(shim.executions.at(-1).workdir, repo)

  const before = shim.executions.length
  const injected = await call(route, { method: 'POST', query: { op: 'action', name: 'claim', sessionId: 's-live' }, body: { id: 'x; rm -rf /' } })
  assert.equal(injected.status, 400)
  assert.equal(injected.body.ok, false)
  assert.match(injected.body.stderr, /must match/)
  const unknownAction = await call(route, { method: 'POST', query: { op: 'action', name: 'shell', sessionId: 's-live' }, body: { command: 'id' } })
  assert.equal(unknownAction.status, 400)
  assert.match(unknownAction.body.stderr, /unknown action/)
  assert.equal(shim.executions.length, before, 'a rejected action must not spawn anything')

  assert.throws(() => host.commandForAction('claim', { id: 'a;b' }), /must match/)
  assert.throws(() => host.commandForAction('run', { agent: 'a b' }), /must match/)
  assert.throws(() => host.commandForAction('verdict', { sha: '--help' }), /must match/)
  assert.equal(host.commandForAction('mode', { mode: 'freeze' }), "'hive' 'mode' 'freeze' '--reason' 'panel'")
  assert.equal(host.commandForAction('add', { title: "it's", scope: ['a b.ts'] }), "'hive-tasks' 'add' '--title' 'it'\\''s' '--scope' 'a b.ts'")
  ok('actions validate every argument, quote argv tokens, and keep { ok, code, stdout, stderr }')
}

// ── 9c. init stealth mapping: mode:"stealth" => hive init --stealth ──────
{
  assert.deepEqual(
    host.actionInvocation('init', { mode: 'stealth' }),
    { bin: 'hive', argv: ['init', '--stealth'] },
    'mode:"stealth" must map to the --stealth option',
  )
  assert.deepEqual(host.actionInvocation('init', { stealth: true }), { bin: 'hive', argv: ['init', '--stealth'] })
  assert.deepEqual(host.actionInvocation('init', { mode: 'stealth', force: true }), { bin: 'hive', argv: ['init', '--stealth', '--force'] })
  assert.equal(host.commandForAction('init', { mode: 'stealth' }), "'hive' 'init' '--stealth'")
  assert.equal(host.commandForAction('init', {}), "'hive' 'init'")
  assert.equal(host.commandForAction('init', { mode: 'stealth' }).includes("'init' 'stealth'"), false, 'stealth must never be a positional argument')

  const shim = createCtx({
    live,
    cwdOf,
    shell: spec => (spec.command.includes("'init'") ? { exitCode: 0, stdout: 'hive init: ok' } : defaultShellResult(spec)),
  })
  host.apply(shim.ctx, { writable: true })
  const route = shim.routes.get('/api/hive')
  const initialized = await call(route, { method: 'POST', query: { op: 'action', name: 'init', sessionId: 's-live' }, body: { mode: 'stealth' } })
  assert.equal(initialized.status, 200)
  assert.equal(initialized.body.ok, true)
  const initCommand = shim.executions.map(execution => execution.command).find(command => command.includes("'init'"))
  assert.ok(initCommand, 'init action did not spawn hive init')
  assert.ok(initCommand.includes("'--stealth'"), 'the executed argv must contain --stealth')
  assert.equal(initCommand.includes("'init' 'stealth'"), false, 'the executed argv must not contain the positional stealth')
  assert.match(initCommand, /'init' '--stealth'/)
  assert.ok(clientSource.includes('mode: "stealth"'), 'the renderer must send mode:"stealth" to the host')
  ok('init stealth mapping: the panel body mode:"stealth" executes hive init --stealth (option form, never positional)')
}
// ── 9d. gc action: --archive --before ISO --keep-events-mb 4 ───────────────
{
  const startedAt = Date.now()
  const invocation = host.actionInvocation('gc', { beforeDays: 7 })
  assert.equal(invocation.bin, 'hive')
  assert.deepEqual(invocation.argv.slice(0, 3), ['gc', '--archive', '--before'])
  const iso = invocation.argv[3]
  const isoMs = Date.parse(iso)
  assert.ok(Number.isFinite(isoMs), 'gc --before must be an ISO instant: ' + iso)
  assert.ok(isoMs <= startedAt - 7 * 86400 * 1000 + 1000, 'the ISO instant must be about 7 days ago')
  assert.ok(isoMs >= startedAt - 7 * 86400 * 1000 - 2000, 'the ISO instant must not drift')
  assert.deepEqual(invocation.argv.slice(4), ['--keep-events-mb', '4'], 'gc must keep 4 MiB of events')
  assert.equal(invocation.argv.includes('--before-days'), false, 'gc must never send the retired --before-days flag')
  const defaultInvocation = host.actionInvocation('gc', {})
  assert.deepEqual(defaultInvocation.argv.slice(0, 3), ['gc', '--archive', '--before'])
  assert.deepEqual(defaultInvocation.argv.slice(4), ['--keep-events-mb', '4'])
  assert.equal(defaultInvocation.argv.includes('--before-days'), false)
  const defaultIso = Date.parse(defaultInvocation.argv[3])
  assert.ok(defaultIso <= Date.now() - 90 * 86400 * 1000 + 1000, 'the default is 90 days')
  for (const bad of [0, -1, 4000, 'seven']) {
    assert.throws(() => host.actionInvocation('gc', { beforeDays: bad }), /beforeDays/, 'invalid beforeDays must be rejected')
  }

  const shim = createCtx({
    live,
    cwdOf,
    shell: spec => {
      if (spec.command.includes("'gc'")) {
        return { exitCode: 0, stdout: 'archived 3 task(s); archived events: 1234 byte(s); kept 5 task(s)\nbatch: refs/hive/archive/1\n' }
      }
      return defaultShellResult(spec)
    },
  })
  host.apply(shim.ctx, { writable: true })
  const route = shim.routes.get('/api/hive')
  const archived = await call(route, { method: 'POST', query: { op: 'action', name: 'gc', sessionId: 's-live' }, body: { beforeDays: 7 } })
  assert.equal(archived.status, 200)
  assert.equal(archived.body.ok, true)
  assert.equal(archived.body.archivedTasks, 3, 'gc must parse archivedTasks')
  assert.equal(archived.body.archivedEventsBytes, 1234, 'gc must parse archivedEventsBytes')
  assert.equal(archived.body.keptTasks, 5, 'gc must parse keptTasks')
  const gcCommand = shim.executions.map(execution => execution.command).find(command => command.includes("'gc'"))
  assert.ok(gcCommand.includes("'--archive'"))
  assert.ok(gcCommand.includes("'--keep-events-mb' '4'"), 'gc must keep 4 MiB of events')
  assert.match(gcCommand, /'--before' '[^']*T[^']*Z'/)
  assert.equal(gcCommand.includes('--before-days'), false, 'the executed gc argv must not contain --before-days')

  const jsonShim = createCtx({
    live,
    cwdOf,
    shell: spec => (spec.command.includes("'gc'")
      ? { exitCode: 0, stdout: JSON.stringify({ archivedTasks: 1, archivedEventsBytes: 99, keptTasks: 2, batch: 'refs/hive/archive/2' }) + '\n' }
      : defaultShellResult(spec)),
  })
  host.apply(jsonShim.ctx, { writable: true })
  const jsonResult = await call(jsonShim.routes.get('/api/hive'), { method: 'POST', query: { op: 'action', name: 'gc', sessionId: 's-live' }, body: {} })
  assert.equal(jsonResult.body.ok, true)
  assert.deepEqual({ archivedTasks: jsonResult.body.archivedTasks, archivedEventsBytes: jsonResult.body.archivedEventsBytes, keptTasks: jsonResult.body.keptTasks }, { archivedTasks: 1, archivedEventsBytes: 99, keptTasks: 2 })

  const claimedShim = createCtx({
    live,
    cwdOf,
    shell: spec => (spec.command.includes("'gc'")
      ? { exitCode: 1, stderr: 'refusing to gc while 2 task(s) are claimed (c1, c2); pause the runner and release or reopen them first\n' }
      : defaultShellResult(spec)),
  })
  host.apply(claimedShim.ctx, { writable: true })
  const claimed = await call(claimedShim.routes.get('/api/hive'), { method: 'POST', query: { op: 'action', name: 'gc', sessionId: 's-live' }, body: { beforeDays: 7 } })
  assert.equal(claimed.status, 400)
  assert.equal(claimed.body.ok, false)
  assert.match(claimed.body.error, /claimed/), 'a claimed refusal must be readable'
  assert.match(claimed.body.error, /release or reopen/), 'the refusal must name the next step'
  assert.equal(claimed.body.archivedTasks, undefined, 'a failed gc must not claim archive counts')
  ok('gc action: --archive --before <now-beforeDays*86400s ISO> --keep-events-mb 4; parses archivedTasks/archivedEventsBytes/keptTasks and returns the claimed refusal readably')
}
// ── 9e. watch-add / watch-rm / watch-list ────────────────────────────────
{
  const addInvocation = host.actionInvocation('watch-add', {
    name: 'contracts',
    repo: '/abs/contracts',
    ref: 'refs/heads/main',
    paths: ['docs/a.md', 'src/api'],
    createTasks: true,
  })
  assert.deepEqual(addInvocation, {
    bin: 'hive',
    argv: ['watch', 'add', '--name', 'contracts', '--repo', '/abs/contracts', '--ref', 'refs/heads/main',
      '--paths', 'docs/a.md,src/api', '--create-tasks'],
  }, 'watch-add must pass name/repo/ref/repeated paths/createTasks through')
  const addDefault = host.actionInvocation('watch-add', {
    name: 'contracts', repo: '/abs/contracts', ref: 'main', paths: ['a.md'],
  })
  assert.equal(addDefault.argv.includes('--create-tasks'), false, 'createTasks defaults to false')
  assert.deepEqual(host.actionInvocation('watch-rm', { name: 'contracts' }), { bin: 'hive', argv: ['watch', 'rm', '--name', 'contracts'] })
  assert.deepEqual(host.actionInvocation('watch-list', {}), { bin: 'hive', argv: ['watch', 'list', '--json'] })
  for (const bad of [
    { repo: '/r', ref: 'main', paths: ['a'] },
    { name: 'w', ref: 'main', paths: ['a'] },
    { name: 'w', repo: '/r', paths: ['a'] },
    { name: 'w', repo: '/r', ref: 'main', paths: [] },
    { name: 'w', repo: '/r', ref: 'main', paths: ['a'], createTasks: 'yes' },
    { name: 'w', repo: '/r', ref: 'main', paths: ['-evil'] },
    { name: 'w', repo: '/r', ref: 'main', paths: ['a,b'] },
    { name: 'w', repo: '-evil', ref: 'main', paths: ['a'] },
  ]) {
    assert.throws(() => host.actionInvocation('watch-add', bad), 'invalid watch-add payload must be rejected: ' + JSON.stringify(bad))
  }
  assert.throws(() => host.actionInvocation('watch-rm', {}), /name/)

  const shim = createCtx({
    live,
    cwdOf,
    shell: spec => {
      if (spec.command.includes("'watch'") && spec.command.includes("'list'")) {
        return { exitCode: 0, stdout: JSON.stringify({ watches: [{ name: 'contracts', repo: '/abs/contracts', ref: 'refs/heads/main', paths: ['docs/a.md'], createTasks: true }] }) + '\n' }
      }
      if (spec.command.includes("'watch'") && spec.command.includes("'add'")) {
        return { exitCode: 0, stdout: 'watch contracts added\n' }
      }
      if (spec.command.includes("'watch'") && spec.command.includes("'rm'")) {
        return { exitCode: 0, stdout: 'watch contracts removed\n' }
      }
      return defaultShellResult(spec)
    },
  })
  host.apply(shim.ctx, { writable: true })
  const route = shim.routes.get('/api/hive')
  const added = await call(route, { method: 'POST', query: { op: 'action', name: 'watch-add', sessionId: 's-live' }, body: {
    name: 'contracts', repo: '/abs/contracts', ref: 'refs/heads/main', paths: ['docs/a.md'], createTasks: true,
  } })
  assert.equal(added.status, 200)
  assert.equal(added.body.ok, true)
  const addCommand = shim.executions.map(execution => execution.command).find(command => command.includes("'watch'"))
  assert.ok(addCommand.includes("'watch' 'add' '--name' 'contracts' '--repo' '/abs/contracts' '--ref' 'refs/heads/main' '--paths' 'docs/a.md' '--create-tasks'"))
  const removed = await call(route, { method: 'POST', query: { op: 'action', name: 'watch-rm', sessionId: 's-live' }, body: { name: 'contracts' } })
  assert.equal(removed.status, 200)
  assert.match(shim.executions.at(-1).command, /'watch' 'rm' '--name' 'contracts'/)
  const list = await call(route, { method: 'POST', query: { op: 'action', name: 'watch-list', sessionId: 's-live' }, body: {} })
  assert.equal(list.status, 200)
  assert.equal(list.body.ok, true)
  assert.deepEqual(list.body.watches, [{ name: 'contracts', repo: '/abs/contracts', ref: 'refs/heads/main', paths: ['docs/a.md'], createTasks: true }], 'watch-list must parse the JSON watches array')
  assert.match(shim.executions.at(-1).command, /'watch' 'list' '--json'/)

  const failing = createCtx({
    live,
    cwdOf,
    shell: spec => (spec.command.includes("'watch'")
      ? { exitCode: 1, stderr: 'hive: watch: no such watch: nope\n' }
      : defaultShellResult(spec)),
  })
  host.apply(failing.ctx, { writable: true })
  const failed = await call(failing.routes.get('/api/hive'), { method: 'POST', query: { op: 'action', name: 'watch-rm', sessionId: 's-live' }, body: { name: 'nope' } })
  assert.equal(failed.status, 400)
  assert.equal(failed.body.ok, false)
  assert.match(failed.body.error, /no such watch/, 'watch failures must keep a readable message')

  const badJson = createCtx({
    live,
    cwdOf,
    shell: spec => (spec.command.includes("'watch'") ? { exitCode: 0, stdout: 'not-json\n' } : defaultShellResult(spec)),
  })
  host.apply(badJson.ctx, { writable: true })
  const invalidList = await call(badJson.routes.get('/api/hive'), { method: 'POST', query: { op: 'action', name: 'watch-list', sessionId: 's-live' }, body: {} })
  assert.equal(invalidList.status, 400)
  assert.equal(invalidList.body.ok, false)
  assert.match(invalidList.body.error, /invalid JSON/)
  ok('watch-add/watch-rm/watch-list map to hive watch add/rm/list --json, validate and pass fields through, and expose parsed watches/readable errors')
}
// ── 9b. plan max-cards: 50 default, 0 = unlimited ───────────────────────────
{
  assert.equal(
    host.commandForAction('plan', { goal: 'ship it' }),
    "'hive-run' 'plan' '--goal' 'ship it' '--max-cards' '50'",
    'plan must default to 50 cards',
  )
  assert.equal(
    host.commandForAction('plan', { goal: 'ship it', maxCards: 0 }),
    "'hive-run' 'plan' '--goal' 'ship it' '--max-cards' '0'",
    'maxCards=0 (unlimited) must reach argv unchanged',
  )
  assert.equal(
    host.commandForAction('plan', { goal: 'ship it', maxCards: 8 }),
    "'hive-run' 'plan' '--goal' 'ship it' '--max-cards' '8'",
  )
  for (const maxCards of [-1, 1.5, 'many']) {
    assert.throws(
      () => host.commandForAction('plan', { goal: 'ship it', maxCards }),
      /0 or more/,
      'plan must reject maxCards ' + String(maxCards),
    )
  }
  ok('plan defaults --max-cards to 50 and forwards 0 (unlimited) unchanged')
}

// ── 10. action failure keeps the same envelope ──────────────────────────────
{
  const shim = createCtx({
    live,
    cwdOf,
    shell: spec => (spec.command.includes("'claim'") ? { exitCode: 3, stdout: '', stderr: 'lease held' } : defaultShellResult(spec)),
  })
  host.apply(shim.ctx, { writable: true })
  const route = shim.routes.get('/api/hive')
  const failed = await call(route, { method: 'POST', query: { op: 'action', name: 'claim', sessionId: 's-live' }, body: { id: 'c1' } })
  assert.equal(failed.status, 400)
  assert.deepEqual(failed.body, { ok: false, code: 3, stdout: '', stderr: 'lease held' })
  ok('a nonzero CLI exit maps to { ok: false, code: <exit> } with the same envelope')
}

// ── 10b. roles-add action ───────────────────────────────────────────────────
{
  const shim = createCtx({
    live,
    cwdOf,
    shell: spec => {
      if (spec.command.includes("'roles'") && spec.command.includes("'add'")) {
        return { exitCode: 0, stdout: 'added role reviewer in .hive/roles.yaml\nwrote .hive/roles/reviewer.md\n' }
      }
      return defaultShellResult(spec)
    },
  })
  const roleBins = host.probeBinPlan({}).bins
  host.apply(shim.ctx, { writable: true })
  const route = shim.routes.get('/api/hive')
  const added = await call(route, { method: 'POST', query: { op: 'action', name: 'roles-add', sessionId: 's-live' }, body: { name: 'reviewer', adapter: 'claude', model: 'claude-x' } })
  assert.equal(added.status, 200)
  assert.deepEqual(Object.keys(added.body).sort(), ['code', 'ok', 'stderr', 'stdout'])
  assert.equal(added.body.ok, true)
  assert.equal(added.body.code, 0)
  assert.match(added.body.stdout, /added role reviewer/)
  const addExecution = shim.executions.at(-1)
  assert.equal(addExecution.workdir, repo, 'roles-add must run in the Session repository')
  assert.equal(addExecution.command, host.commandForAction('roles-add', { name: 'reviewer', adapter: 'claude', model: 'claude-x' }, roleBins))
  assert.deepEqual(addExecution.sandboxPolicy, { mode: 'workspace-write', workspaceRoot: repo, sessionId: 's-live' })

  const optional = await call(route, { method: 'POST', query: { op: 'action', name: 'roles-add', sessionId: 's-live' }, body: { name: 'designer' } })
  assert.equal(optional.status, 200)
  assert.equal(shim.executions.at(-1).command, host.commandForAction('roles-add', { name: 'designer' }, roleBins))

  // Optional description is one more argv token; empty string means omitted.
  const described = await call(route, { method: 'POST', query: { op: 'action', name: 'roles-add', sessionId: 's-live' }, body: { name: 'scribe', description: 'Writes the docs' } })
  assert.equal(described.status, 200)
  assert.equal(shim.executions.at(-1).command, host.commandForAction('roles-add', { name: 'scribe', description: 'Writes the docs' }, roleBins))
  const emptyDescription = await call(route, { method: 'POST', query: { op: 'action', name: 'roles-add', sessionId: 's-live' }, body: { name: 'quiet', description: '' } })
  assert.equal(emptyDescription.status, 200)
  assert.equal(shim.executions.at(-1).command, host.commandForAction('roles-add', { name: 'quiet', description: '' }, roleBins), 'an empty description must be ignored')
  const maxDescription = 'd'.repeat(2000)
  const longOk = await call(route, { method: 'POST', query: { op: 'action', name: 'roles-add', sessionId: 's-live' }, body: { name: 'verbose', description: maxDescription } })
  assert.equal(longOk.status, 200)
  assert.equal(shim.executions.at(-1).command, host.commandForAction('roles-add', { name: 'verbose', description: maxDescription }, roleBins))

  const before = shim.executions.length
  for (const body of [
    { name: 'Reviewer' },
    { name: 'a' },
    { name: 'x; rm -rf /' },
    { name: 'coder', adapter: 'gemini' },
    { name: 'coder', adapter: 'claude', model: 'bad model' },
    { name: 'coder', model: 'x'.repeat(65) },
    { name: 'coder', description: 'x'.repeat(2001) },
    { name: 'coder', description: 42 },
  ]) {
    const rejected = await call(route, { method: 'POST', query: { op: 'action', name: 'roles-add', sessionId: 's-live' }, body })
    assert.equal(rejected.status, 400, 'roles-add must reject ' + JSON.stringify(body))
    assert.equal(rejected.body.ok, false)
    assert.equal(rejected.body.code, 2)
    assert.match(rejected.body.stderr, /^hive\/invalid-argument: /)
  }
  assert.equal(shim.executions.length, before, 'a rejected roles-add must not spawn anything')
  ok('roles-add validates name/adapter/model/description, quotes argv and runs in the Session repo')
}

// ── 10c. roles-add already exists + invalid limits file ───────────────────
{
  const shim = createCtx({
    live,
    cwdOf,
    shell: spec => {
      if (spec.command.includes("'roles'") && spec.command.includes("'add'")) {
        return { exitCode: 2, stderr: 'hive roles: role "reviewer" already exists; use --force to update it\n' }
      }
      return defaultShellResult(spec)
    },
  })
  host.apply(shim.ctx, { writable: true })
  const route = shim.routes.get('/api/hive')
  const exists = await call(route, { method: 'POST', query: { op: 'action', name: 'roles-add', sessionId: 's-live' }, body: { name: 'reviewer' } })
  assert.equal(exists.status, 400)
  assert.equal(exists.body.ok, false)
  assert.equal(exists.body.code, 2)
  assert.match(exists.body.stderr, /already exists; use --force to update it/, 'the CLI stderr must reach the panel unchanged')
  assert.equal(exists.body.stdout, '')

  const badLimits = join(fixture, 'bad-limits')
  mkdirSync(join(badLimits, '.hive'), { recursive: true })
  writeFileSync(join(badLimits, '.hive', 'limits.json'), '{ not json')
  const snapShim = createCtx({
    live: new Map([['s-bad', { id: 's-bad', header: { id: 's-bad', cwd: badLimits } }]]),
    cwdOf: session => session.header.cwd,
  })
  host.apply(snapShim.ctx, {})
  const snap = await call(snapShim.routes.get('/api/hive'), { query: { op: 'snapshot', sessionId: 's-bad' } })
  assert.equal(snap.status, 200)
  assert.deepEqual(snap.body.roles.limits, {})
  assert.match(snap.body.roles.error, /invalid \.hive\/limits\.json/)
  ok('a duplicate role returns the CLI stderr in the envelope; a bad limits file is reported in roles.error')
}

// ── 10d. remove action: hive router argv, strict id, stderr passthrough ────
{
  const shim = createCtx({
    live,
    cwdOf,
    shell: spec => {
      if (spec.command.includes("'tasks'") && spec.command.includes("'rm'")) {
        if (spec.command.includes("'gone-card'")) {
          return { exitCode: 2, stderr: 'hive-tasks: no such task: gone-card\n' }
        }
        return { exitCode: 0, stdout: 'card-1a  deleted  [pending]  card one\n' }
      }
      return defaultShellResult(spec)
    },
  })
  host.apply(shim.ctx, { writable: true })
  const route = shim.routes.get('/api/hive')
  const removed = await call(route, { method: 'POST', query: { op: 'action', name: 'remove', sessionId: 's-live' }, body: { id: 'card-1a' } })
  assert.equal(removed.status, 200)
  assert.deepEqual(removed.body, { ok: true, code: 0, stdout: 'card-1a  deleted  [pending]  card one\n', stderr: '' })
  const execution = shim.executions.at(-1)
  assert.equal(execution.command, host.commandForAction('remove', { id: 'card-1a' }, host.probeBinPlan({}).bins), 'remove must go through the hive tasks router')
  assert.equal(execution.command.includes('--force'), false, 'the panel must never send --force')
  assert.equal(execution.workdir, repo)
  assert.deepEqual(execution.sandboxPolicy, { mode: 'workspace-write', workspaceRoot: repo, sessionId: 's-live' })
  assert.equal(host.commandForAction('remove', { id: 'card-1a' }), "'hive' 'tasks' 'rm' 'card-1a'")

  const before = shim.executions.length
  for (const body of [{}, { id: 'Card-1a' }, { id: 'a' }, { id: 'a'.repeat(65) }, { id: 'card_1a' }, { id: 'x; rm -rf /' }]) {
    const rejected = await call(route, { method: 'POST', query: { op: 'action', name: 'remove', sessionId: 's-live' }, body })
    assert.equal(rejected.status, 400, 'remove must reject ' + JSON.stringify(body))
    assert.equal(rejected.body.ok, false)
    assert.equal(rejected.body.code, 2)
    assert.match(rejected.body.stderr, /^hive\/invalid-argument: /)
  }
  assert.equal(shim.executions.length, before, 'a rejected remove must not spawn anything')

  // A second delete is not idempotent: the CLI's "no such task" must survive.
  const duplicate = await call(route, { method: 'POST', query: { op: 'action', name: 'remove', sessionId: 's-live' }, body: { id: 'gone-card' } })
  assert.equal(duplicate.status, 400)
  assert.deepEqual(duplicate.body, { ok: false, code: 2, stdout: '', stderr: 'hive-tasks: no such task: gone-card\n' })

  const readonly = createCtx({ live, cwdOf })
  host.apply(readonly.ctx, {})
  const denied = await call(readonly.routes.get('/api/hive'), { method: 'POST', query: { op: 'action', name: 'remove', sessionId: 's-live' }, body: { id: 'card-1a' } })
  assert.equal(denied.status, 403)
  assert.deepEqual(denied.body, { ok: false, code: 2, stdout: '', stderr: 'read-only: hive-panel writable=false' })
  assert.equal(readonly.executions.length, 0)
  ok('remove sends hive tasks rm through the router, validates the card id and passes stderr through')
}

// ── 10e. roles-remove action ───────────────────────────────────────────────
{
  const shim = createCtx({
    live,
    cwdOf,
    shell: spec => {
      if (spec.command.includes("'roles'") && spec.command.includes("'rm'")) {
        if (spec.command.includes("'ghost'")) {
          return { exitCode: 2, stderr: 'hive roles: role "ghost" not found in .hive/roles.yaml\n' }
        }
        return { exitCode: 0, stdout: 'removed role reviewer from .hive/roles.yaml\nkept .hive/roles/reviewer.md (pass --keep-file to silence)\n' }
      }
      return defaultShellResult(spec)
    },
  })
  host.apply(shim.ctx, { writable: true })
  const route = shim.routes.get('/api/hive')
  const removed = await call(route, { method: 'POST', query: { op: 'action', name: 'roles-remove', sessionId: 's-live' }, body: { name: 'reviewer' } })
  assert.equal(removed.status, 200)
  assert.deepEqual(removed.body, {
    ok: true,
    code: 0,
    stdout: 'removed role reviewer from .hive/roles.yaml\nkept .hive/roles/reviewer.md (pass --keep-file to silence)\n',
    stderr: '',
  })
  const execution = shim.executions.at(-1)
  assert.equal(execution.command, host.commandForAction('roles-remove', { name: 'reviewer' }, host.probeBinPlan({}).bins), 'roles-remove must call hive roles rm')
  assert.equal(execution.command.includes('--force'), false, 'roles-remove must never send --force')
  assert.equal(execution.command.includes('--keep-file'), false, 'roles-remove must never send --keep-file')
  assert.equal(execution.workdir, repo, 'roles-remove must run in the Session repository')
  assert.deepEqual(execution.sandboxPolicy, { mode: 'workspace-write', workspaceRoot: repo, sessionId: 's-live' })
  assert.equal(host.commandForAction('roles-remove', { name: 'reviewer' }), "'hive' 'roles' 'rm' 'reviewer'")

  const before = shim.executions.length
  for (const body of [{}, { name: 'Reviewer' }, { name: 'a' }, { name: 'x; rm -rf /' }, { name: 'a'.repeat(33) }]) {
    const rejected = await call(route, { method: 'POST', query: { op: 'action', name: 'roles-remove', sessionId: 's-live' }, body })
    assert.equal(rejected.status, 400, 'roles-remove must reject ' + JSON.stringify(body))
    assert.equal(rejected.body.ok, false)
    assert.equal(rejected.body.code, 2)
    assert.match(rejected.body.stderr, /^hive\/invalid-argument: /)
  }
  assert.equal(shim.executions.length, before, 'a rejected roles-remove must not spawn anything')

  // A missing role is a normal CLI refusal: exit 2 + stderr pass through unchanged.
  const missing = await call(route, { method: 'POST', query: { op: 'action', name: 'roles-remove', sessionId: 's-live' }, body: { name: 'ghost' } })
  assert.equal(missing.status, 400)
  assert.deepEqual(missing.body, { ok: false, code: 2, stdout: '', stderr: 'hive roles: role "ghost" not found in .hive/roles.yaml\n' })

  const readonly = createCtx({ live, cwdOf })
  host.apply(readonly.ctx, {})
  const denied = await call(readonly.routes.get('/api/hive'), { method: 'POST', query: { op: 'action', name: 'roles-remove', sessionId: 's-live' }, body: { name: 'reviewer' } })
  assert.equal(denied.status, 403)
  assert.deepEqual(denied.body, { ok: false, code: 2, stdout: '', stderr: 'read-only: hive-panel writable=false' })
  assert.equal(readonly.executions.length, 0)
  ok('roles-remove sends hive roles rm, rejects bad names, requires writable and passes CLI stderr through')
}

// ── 11. fail loud without ctx.shell ─────────────────────────────────────────
{
  const shim = createCtx({ live, cwdOf, shell: null })
  assert.throws(() => host.apply(shim.ctx, {}), /ctx\.shell is unavailable/)
  ok('without ctx.shell the plugin refuses to mount (no child_process fallback)')
}

// ── 11b. prompt auto-injection works without the panel ─────────────────────
{
  const calls = []
  const repos = []
  const removals = []
  const supervisor = {
    setQueenSession(sessionId) { calls.push(sessionId) },
    addRepo(repo) { if (!repos.includes(repo)) repos.push(repo); return { repo } },
    hasRepo(repo) { return repos.includes(repo) },
    removeRepo(repo) { removals.push(repo) },
  }
  const shim = createCtx({
    live: new Map([
      ['s-auto', { id: 's-auto', header: { id: 's-auto', cwd: repo } }],
      ['s-plain', { id: 's-plain', header: { id: 's-plain', cwd: other } }],
      ['s-worker', { id: 's-worker', header: { id: 's-worker', cwd: repo, origin: 'subagent', delegationDepth: 1 } }],
    ]),
    cwdOf: session => (session.id === 's-plain' ? other : repo),
    // Keep the repos uninitialised at the snapshot layer so this test observes
    // the prompt auto-injection path, not the panel snapshot auto-activation.
    shell: spec => (spec.command.includes("'for-each-ref'") ? { exitCode: 0, stdout: '' } : defaultShellResult(spec)),
    supervisor,
  })
  await host.apply(shim.ctx, {})
  const section = shim.sections.find(entry => entry.name === 'hive:queen')
  const autoAgent = { session: { id: 's-auto' } }
  const plainAgent = { session: { id: 's-plain' } }

  // No panel/snapshot request happened: the very first assembly injects.
  const text = section.text({ agent: autoAgent })
  assert.match(text, /You plan and coordinate; you never write code/)
  assert.ok(text.includes(join(repo, '.hive', 'roles', 'queen.md')), 'the auto-injected text must name its role file')
  assert.ok(text.includes('[hive:queen] trusted invariants'), 'prompt auto-injection must carry the trusted invariants')
  assert.deepEqual(calls, ['s-auto'], 'prompt auto-injection must register the queen Session with the supervisor')
  assert.deepEqual(repos, [repo], 'prompt auto-injection must register the queen repository with the supervisor')
  assert.equal(section.text({ agent: autoAgent }), text, 'repeat assemblies reuse the same injection')
  assert.deepEqual(calls, ['s-auto', 's-auto'], 'repeat assemblies re-register the queen (self-heal; idempotent at the supervisor)')
  assert.deepEqual(repos, [repo], 'the supervisor repository registration must be deduplicated')
  assert.equal(section.text({ agent: plainAgent }), '', 'a Session whose cwd has no queen role file must not be injected')
  assert.deepEqual(calls, ['s-auto', 's-auto'], 'a Session in another repository is never registered')
  assert.deepEqual(repos, [repo], 'an uninitialised repository is never registered as a supervisor repo')
  // Card workers / delegated children share the repo cwd but must never be queens.
  const workerAgent = { session: { id: 's-worker', header: { id: 's-worker', cwd: repo, origin: 'subagent', delegationDepth: 1 } } }
  assert.equal(section.text({ agent: workerAgent }), '', 'a subagent Session must never be auto-queened')
  assert.deepEqual(calls, ['s-auto', 's-auto'], 'a subagent Session must never overwrite the supervisor queen registration')

  // The panel still sees the state through the normal snapshot field.
  const snap = await call(shim.routes.get('/api/hive'), { query: { op: 'snapshot', sessionId: 's-auto' } })
  assert.deepEqual(snap.body.queen, { active: true, source: 'auto', repo })
  const plainSnap = await call(shim.routes.get('/api/hive'), { query: { op: 'snapshot', sessionId: 's-plain' } })
  assert.deepEqual(plainSnap.body.queen, { active: false, source: null, repo: other })
  assert.deepEqual(repos, [repo], 'the snapshot path must not register an uninitialised repository either')
  assert.deepEqual(removals, [], 'no path may remove a repository registration')
  ok('the first system-prompt assembly auto-injects the queen and registers the repo + supervisor, without a panel request')
}

// ── 11c. prompt auto-injection respects /queen off, autoQueen and init state ──
{
  // /queen off suppresses prompt auto-injection for that Session only.
  const shim = createCtx({ live, cwdOf })
  await host.apply(shim.ctx, {})
  const section = shim.sections.find(entry => entry.name === 'hive:queen')
  const agent = { session: { id: 's-live' } }
  assert.match(section.text({ agent }), /You plan and coordinate/)
  const off = shim.commands.get('queen').handler({ agent, rawInput: ' off ', signal: {}, attachments: [], commandId: 'cmd-off' })
  assert.equal(off.kind, 'success')
  assert.equal(section.text({ agent }), '', '/queen off must stop prompt auto-injection')
  assert.equal(section.text({ agent }), '', 'the explicit-off suppression must stick across assemblies')

  // autoQueen=false disables prompt auto-injection entirely; manual /queen on still works.
  const offShim = createCtx({ live, cwdOf })
  host.apply(offShim.ctx, { autoQueen: false })
  const offSection = offShim.sections.find(entry => entry.name === 'hive:queen')
  assert.equal(offSection.text({ agent }), '', 'autoQueen=false must not inject a queen')
  const manual = offShim.commands.get('queen').handler({ agent, rawInput: ' on ', signal: {}, attachments: [], commandId: 'cmd-on' })
  assert.equal(manual.kind, 'success')
  assert.match(offSection.text({ agent }), /You plan and coordinate/, 'manual /queen on still activates with autoQueen=false')

  // An uninitialised repository has no .hive/roles/queen.md and is never injected.
  const plainShim = createCtx({
    live: new Map([['s-plain', { id: 's-plain', header: { id: 's-plain', cwd: other } }]]),
    cwdOf: () => other,
  })
  host.apply(plainShim.ctx, {})
  const plainSection = plainShim.sections.find(entry => entry.name === 'hive:queen')
  assert.equal(plainSection.text({ agent: { session: { id: 's-plain' } } }), '', 'an uninitialised repo must not inject a queen')
  ok('prompt auto-injection honours /queen off, autoQueen=false and uninitialised repositories')
}

// ── 11d. panel init/queen-on register the queen repo with the supervisor ───
{
  const repos = []
  const removals = []
  const sessions = []
  const supervisor = {
    addRepo(repo) { if (!repos.includes(repo)) repos.push(repo); return { repo } },
    hasRepo(repo) { return repos.includes(repo) },
    removeRepo(repo) { removals.push(repo) },
    setQueenSession(sessionId) { sessions.push(sessionId) },
  }
  const shim = createCtx({
    live: new Map([
      ['s-live', { id: 's-live', header: { id: 's-live', cwd: repo } }],
      ['s-other', { id: 's-other', header: { id: 's-other', cwd: other } }],
    ]),
    cwdOf,
    supervisor,
  })
  host.apply(shim.ctx, { writable: true })
  const route = shim.routes.get('/api/hive')

  const init = await call(route, { method: 'POST', query: { op: 'action', name: 'init', sessionId: 's-live' }, body: {} })
  assert.equal(init.status, 200)
  assert.equal(init.body.ok, true)
  assert.deepEqual(repos, [repo], 'the init action must register the queen cwd with the supervisor')
  assert.deepEqual(sessions, ['s-live'], 'the init action must also register the queen Session')

  // Repeated activation (queen-on + snapshot) is deduplicated by the supervisor.
  await call(route, { method: 'POST', query: { op: 'action', name: 'queen-on', sessionId: 's-live' }, body: {} })
  await call(route, { query: { op: 'snapshot', sessionId: 's-live' } })
  assert.deepEqual(repos, [repo], 're-registering the same repo must stay a single entry')

  // Only repositories with .hive/roles/queen.md are registered.
  const otherOn = await call(route, { method: 'POST', query: { op: 'action', name: 'queen-on', sessionId: 's-other' }, body: {} })
  assert.equal(otherOn.status, 200)
  assert.deepEqual(repos, [repo], 'an uninitialised repository must never be added to the supervisor')
  assert.deepEqual([...new Set(sessions)], ['s-live', 's-other'], 'the fallback queen Session still registers itself (idempotent at the supervisor)')

  // Leaving queen mode never removes the repository registration (one-way).
  await call(route, { method: 'POST', query: { op: 'action', name: 'queen-off', sessionId: 's-live' }, body: {} })
  await call(route, { query: { op: 'snapshot', sessionId: 's-live' } })
  assert.deepEqual(repos, [repo], 'queen-off must not drop the repository registration')
  assert.deepEqual(removals, [], 'the panel must never call removeRepo on exit/unload')
  // After a DSH restart the agent may not be live: snapshot registration must carry
  // the repository explicitly instead of relying on live-Session inference.
  const explicit = [];
  const strictSupervisor = {
    addRepo() {},
    setQueenSession(sessionId, repoArg) {
      if (typeof repoArg !== 'string' || repoArg === '') throw new TypeError('setQueenSession: repo is required');
      explicit.push([sessionId, repoArg]);
    },
  };
  const strictCtx = { get(name) { return name === 'hiveSupervisor' ? strictSupervisor : undefined; } };
  const strictRegister = host.createQueenSessionRegistrar(strictCtx, () => {});
  assert.equal(strictRegister('s-idle', repo), true);
  assert.deepEqual(explicit, [['s-idle', repo]]);

  ok('panel init/queen-on register the queen cwd with the supervisor (idempotent, initialised repos only, one-way)')
}

// ── 11e. worker Sessions never receive the queen contract ──────────────────
{
  // Preferred path: the mounted supervisor exposes isWorkerSession(sessionId).
  const repoCalls = []
  const sessions = []
  const workerQueries = []
  const supervisor = {
    queenSession: { sessionId: 's-queen' },
    addRepo(repo) { if (!repoCalls.includes(repo)) repoCalls.push(repo); return { repo } },
    hasRepo(repo) { return repoCalls.includes(repo) },
    setQueenSession(sessionId) { sessions.push(sessionId) },
    isWorkerSession(sessionId) { workerQueries.push(sessionId); return sessionId === 's-supervised-worker' },
  }
  const sessionsById = new Map([
    ['s-queen', { id: 's-queen', header: { id: 's-queen', cwd: repo } }],
    ['s-supervised-worker', { id: 's-supervised-worker', header: { id: 's-supervised-worker', cwd: repo } }],
    ['s-top', { id: 's-top', header: { id: 's-top', cwd: repo } }],
  ])
  const shim = createCtx({
    live: sessionsById,
    cwdOf: () => repo,
    supervisor,
  })
  await host.apply(shim.ctx, {})
  const section = shim.sections.find(entry => entry.name === 'hive:queen')

  // isWorkerSession(sessionId) is authoritative: even a Session with a clean
  // top-level header is skipped, and it is never registered as the queen.
  assert.equal(section.text({ agent: { session: sessionsById.get('s-supervised-worker') } }), '')
  assert.deepEqual(workerQueries, ['s-supervised-worker'])
  assert.equal(sessions.length, 0, 'a worker Session must not be registered as the queen')
  assert.deepEqual(repoCalls, [], 'a worker Session must not register its repo through the queen path')

  // An ordinary top-level Session in the same repository still injects and registers.
  const topText = section.text({ agent: { session: sessionsById.get('s-top') } })
  assert.match(topText, /You plan and coordinate/)
  assert.deepEqual(sessions, ['s-top'])
  assert.deepEqual(repoCalls, [repo])
  ok('a supervisor isWorkerSession(sessionId) worker is never injected or registered; a top-level Session still is')
}

// ── 11f. worker fallback: parentSession === the registered queen ───────────
{
  // No isWorkerSession on this supervisor: fall back to the header markers.
  const repoCalls = []
  const sessions = []
  const supervisor = {
    queenSession: { sessionId: 's-boss' },
    addRepo(repo) { if (!repoCalls.includes(repo)) repoCalls.push(repo); return { repo } },
    hasRepo(repo) { return repoCalls.includes(repo) },
    setQueenSession(sessionId) { sessions.push(sessionId) },
  }
  const sessionsById = new Map([
    ['s-boss', { id: 's-boss', header: { id: 's-boss', cwd: repo } }],
    ['s-child', { id: 's-child', header: { id: 's-child', cwd: repo, parentSession: 's-boss' } }],
    ['s-orphan', { id: 's-orphan', header: { id: 's-orphan', cwd: repo } }],
  ])
  const shim = createCtx({ live: sessionsById, cwdOf: () => repo, supervisor })
  await host.apply(shim.ctx, {})
  const section = shim.sections.find(entry => entry.name === 'hive:queen')

  // parentSession === registered queen Session: worker, no injection / no queen id.
  assert.equal(section.text({ agent: { session: sessionsById.get('s-child') } }), '')
  assert.deepEqual(sessions, [], 'a parentSession child must never be registered as the queen')
  assert.deepEqual(repoCalls, [])
  assert.equal(supervisor.queenSession.sessionId, 's-boss', 'the registered queen id must not be overwritten by a worker')
  // The runner mutation guard keys off registered queen sessions/worker headers, so a
  // worker that is never registered keeps its write/edit/bash tools unblocked.

  // A normal top-level Session is still injected and registers as before.
  assert.match(section.text({ agent: { session: sessionsById.get('s-orphan') } }), /You plan and coordinate/)
  assert.deepEqual(sessions, ['s-orphan'])
  assert.deepEqual(repoCalls, [repo])
  ok('the parentSession===queen fallback skips worker Sessions but keeps top-level injection and registration')
}

// ── 11g. queen injection is bound to the Session's own repository ─────────
{
  const shim = createCtx({
    live: new Map([
      ['s-a', { id: 's-a', header: { id: 's-a', cwd: repo } }],
      ['s-b', { id: 's-b', header: { id: 's-b', cwd: repoB } }],
    ]),
    cwdOf: session => (session.id === 's-b' ? repoB : repo),
    // Keep both snapshots on the prompt path so no refs/marker auto-activation
    // can hide a repository mix-up.
    shell: spec => (spec.command.includes("'for-each-ref'") ? { exitCode: 0, stdout: '' } : defaultShellResult(spec)),
  })
  await host.apply(shim.ctx, {})
  const section = shim.sections.find(entry => entry.name === 'hive:queen')
  const textA = section.text({ agent: { session: { id: 's-a' } } })
  const textB = section.text({ agent: { session: { id: 's-b' } } })
  assert.ok(textA.includes('[hive:queen] repository scope'), 'the injected text must carry the repository scope line')
  assert.ok(textA.includes('"' + repo + '"'), 'session A must name its own repository root')
  assert.equal(textA.includes('"' + repoB + '"'), false, 'session A must never name another repository root')
  assert.ok(textA.includes('仓库范围'), 'the repository scope must be injected in Chinese too')
  assert.ok(textB.includes('"' + repoB + '"'), 'session B must name its own repository root')
  assert.equal(textB.includes('"' + repo + '"'), false, 'session B must never name another repository root')
  assert.notEqual(textA, textB, 'two repositories must not receive the same injected contract')

  const route = shim.routes.get('/api/hive')
  const snapA = await call(route, { query: { op: 'snapshot', sessionId: 's-a' } })
  const snapB = await call(route, { query: { op: 'snapshot', sessionId: 's-b' } })
  assert.equal(snapA.body.repo, repo)
  assert.equal(snapB.body.repo, repoB)
  ok('each Session is injected/queried with its own repository root; two repos do not leak into each other')
}

// ── 11h. cross-repository page/action parameters are rejected with a reason ──
{
  const shim = createCtx({
    live,
    cwdOf,
    shell: spec => (spec.command.includes("'claim'") ? { exitCode: 0, stdout: '{"id":"c1"}\n' } : defaultShellResult(spec)),
  })
  host.apply(shim.ctx, { writable: true })
  const route = shim.routes.get('/api/hive')

  // Snapshot/action query parameters may echo the Session repo, never another one.
  const foreignSnap = await call(route, { query: { op: 'snapshot', sessionId: 's-live', repo: other } })
  assert.equal(foreignSnap.status, 400)
  assert.equal(foreignSnap.body.error.code, 'hive/foreign-repo')
  assert.match(foreignSnap.body.error.message, /is bound to repository/)
  assert.match(foreignSnap.body.error.message, /cross-repository parameter repo=/)
  const ownSnap = await call(route, { query: { op: 'snapshot', sessionId: 's-live', repo } })
  assert.equal(ownSnap.status, 200)
  assert.equal(ownSnap.body.repo, repo)
  const foreignCatalog = await call(route, { query: { op: 'actions', sessionId: 's-live', repo: other } })
  assert.equal(foreignCatalog.status, 400)
  assert.equal(foreignCatalog.body.error.code, 'hive/foreign-repo')

  // Action bodies are bound to the Session repo as well; a foreign repo is rejected
  // before anything spawns, and the reason reaches the panel in stderr.
  const before = shim.executions.length
  const foreignAction = await call(route, { method: 'POST', query: { op: 'action', name: 'claim', sessionId: 's-live' }, body: { id: 'c1', repo: other } })
  assert.equal(foreignAction.status, 400)
  assert.equal(foreignAction.body.ok, false)
  assert.equal(foreignAction.body.code, 2)
  assert.match(foreignAction.body.stderr, /^hive\/foreign-repo: /)
  assert.match(foreignAction.body.stderr, /cross-repository parameter repo=/)
  assert.equal(shim.executions.length, before, 'a rejected cross-repository action must not spawn')
  const ownAction = await call(route, { method: 'POST', query: { op: 'action', name: 'claim', sessionId: 's-live' }, body: { id: 'c1', repo } })
  assert.equal(ownAction.status, 200)
  assert.equal(ownAction.body.ok, true)
  assert.equal(shim.executions.length, before + 1, 'the same-repository action still runs')
  ok('cross-repository query/body parameters are rejected with hive/foreign-repo and the reason reaches the panel')
}

// ── 11i. plugin-upgrade contract refresh (hive init --force) ───────────────
{
  function makeContractRepo(name, marker) {
    const dir = join(fixture, name)
    mkdirSync(join(dir, '.hive', 'roles'), { recursive: true })
    writeFileSync(join(dir, '.hive', 'roles', 'queen.md'), '# Queen\n\nYou plan and coordinate; you never write code.\n')
    if (marker !== undefined) writeFileSync(join(dir, '.hive', 'contract.json'), marker)
    return dir
  }
  const waitFor = async (predicate, label) => {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (predicate()) return
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    assert.fail('timed out waiting for ' + label)
  }

  // (a) an old marker triggers exactly one init --force and records the current version.
  const staleRepo = makeContractRepo('contract-stale', JSON.stringify({ version: 0, updatedAt: '2020-01-01T00:00:00.000Z' }) + '\n')
  const initCommands = []
  const freshShell = spec => {
    if (spec.command.includes("'init'") && spec.command.includes("'--force'")) {
      initCommands.push(spec.command)
      return { exitCode: 0, stdout: 'initialised\n' }
    }
    return defaultShellResult(spec)
  }
  const staleShim = createCtx({
    live: new Map([['s-contract', { id: 's-contract', header: { id: 's-contract', cwd: staleRepo } }]]),
    cwdOf: () => staleRepo,
    shell: freshShell,
  })
  host.apply(staleShim.ctx, {})
  const staleSection = staleShim.sections.find(entry => entry.name === 'hive:queen')
  assert.match(staleSection.text({ agent: { session: { id: 's-contract' } } }), /You plan and coordinate/)
  await waitFor(() => host.readContractVersion(staleRepo) === host.CONTRACT_VERSION, 'the refreshed marker')
  assert.equal(initCommands.length, 1, 'an old contract must trigger exactly one hive init --force')
  assert.equal(initCommands[0], host.buildCommand(host.probeBinPlan({}).bins.hive, ['init', '--force']), 'the refresh uses the configured bins.hive argv')
  const staleMarker = JSON.parse(await readFile(join(staleRepo, '.hive', 'contract.json'), 'utf8'))
  assert.equal(staleMarker.version, host.CONTRACT_VERSION)
  assert.equal(typeof staleMarker.updatedAt, 'string')
  const staleSnap = await call(staleShim.routes.get('/api/hive'), { query: { op: 'snapshot', sessionId: 's-contract' } })
  assert.deepEqual(staleSnap.body.contract, { version: host.CONTRACT_VERSION, repoVersion: host.CONTRACT_VERSION, status: 'current', error: null })
  assert.equal(initCommands.length, 1, 'the same version must not refresh a second time')

  // (b) a current marker never runs init.
  const currentRepo = makeContractRepo('contract-current', JSON.stringify({ version: host.CONTRACT_VERSION, updatedAt: '2026-12-05T00:00:00.000Z' }) + '\n')
  const currentInits = []
  const currentShim = createCtx({
    live: new Map([['s-current', { id: 's-current', header: { id: 's-current', cwd: currentRepo } }]]),
    cwdOf: () => currentRepo,
    shell: spec => { if (spec.command.includes("'init'")) { currentInits.push(spec.command); return { exitCode: 0, stdout: '' } } return defaultShellResult(spec) },
  })
  host.apply(currentShim.ctx, {})
  currentShim.sections.find(entry => entry.name === 'hive:queen').text({ agent: { session: { id: 's-current' } } })
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.deepEqual(currentInits, [], 'a current contract must not run hive init again')

  // (c) an uninitialised repo is never refreshed.
  const plainInits = []
  const plainShim = createCtx({
    live: new Map([['s-plain-contract', { id: 's-plain-contract', header: { id: 's-plain-contract', cwd: other } }]]),
    cwdOf: () => other,
    shell: spec => { if (spec.command.includes("'init'")) { plainInits.push(spec.command); return { exitCode: 0, stdout: '' } } return defaultShellResult(spec) },
  })
  host.apply(plainShim.ctx, { writable: true })
  await call(plainShim.routes.get('/api/hive'), { method: 'POST', query: { op: 'action', name: 'queen-on', sessionId: 's-plain-contract' }, body: {} })
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.deepEqual(plainInits, [], 'an uninitialised repository must never be re-initialised')

  // (d) a failed refresh is reported in status, not blocking.
  const failRepo = makeContractRepo('contract-fail', JSON.stringify({ version: 0 }) + '\n')
  const failInits = []
  const failShim = createCtx({
    live: new Map([['s-fail', { id: 's-fail', header: { id: 's-fail', cwd: failRepo } }]]),
    cwdOf: () => failRepo,
    shell: spec => { if (spec.command.includes("'init'")) { failInits.push(spec.command); return { exitCode: 1, stderr: 'init exploded\n' } } return defaultShellResult(spec) },
  })
  host.apply(failShim.ctx, {})
  const failSection = failShim.sections.find(entry => entry.name === 'hive:queen')
  assert.match(failSection.text({ agent: { session: { id: 's-fail' } } }), /You plan and coordinate/, 'a failed refresh must not block the queen contract')
  await waitFor(() => failInits.length === 1, 'the failed refresh attempt')
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(failInits.length, 1, 'a failed refresh is attempted once per process')
  const failSnap = await call(failShim.routes.get('/api/hive'), { query: { op: 'snapshot', sessionId: 's-fail' } })
  assert.equal(failSnap.body.contract.status, 'failed')
  assert.match(failSnap.body.contract.error, /init exploded/)
  assert.equal(host.readContractVersion(failRepo), 0, 'a failed refresh must not rewrite the marker')

  // (e) a malformed marker counts as an old version and is replaced.
  const badRepo = makeContractRepo('contract-bad-marker', '{not json')
  const badInits = []
  const badShim = createCtx({
    live: new Map([['s-bad-contract', { id: 's-bad-contract', header: { id: 's-bad-contract', cwd: badRepo } }]]),
    cwdOf: () => badRepo,
    shell: spec => { if (spec.command.includes("'init'")) { badInits.push(spec.command); return { exitCode: 0, stdout: '' } } return defaultShellResult(spec) },
  })
  host.apply(badShim.ctx, {})
  badShim.sections.find(entry => entry.name === 'hive:queen').text({ agent: { session: { id: 's-bad-contract' } } })
  await waitFor(() => host.readContractVersion(badRepo) === host.CONTRACT_VERSION, 'the repaired marker')
  assert.equal(badInits.length, 1, 'a malformed marker must be treated as an old version')
  ok('plugin-upgrade contracts refresh once: old/malformed markers run hive init --force and write the marker; current/uninitialised/failing repos are skipped or reported in status')
}
// ── 11k. token governor: first full injection, later bounded summary ────────
{
  const tokenRepo = join(fixture, 'token-repo')
  mkdirSync(join(tokenRepo, '.hive', 'roles'), { recursive: true })
  writeFileSync(join(tokenRepo, '.hive', 'roles', 'queen.md'), 'You plan and coordinate; you never write code.\n' + 'x'.repeat(30000))
  writeFileSync(join(tokenRepo, '.hive', 'roles.yaml'), 'roles: []\n')
  writeFileSync(join(tokenRepo, '.hive', 'contract.json'), JSON.stringify({ version: host.CONTRACT_VERSION, updatedAt: '2026-12-05T00:00:00.000Z' }) + '\n')
  const tokenShim = createCtx({
    live: new Map([['s-token', { id: 's-token', header: { id: 's-token', cwd: tokenRepo } }]]),
    cwdOf: () => tokenRepo,
  })
  host.apply(tokenShim.ctx, {})
  const section = tokenShim.sections.find(entry => entry.name === 'hive:queen')
  const agentRef = { session: { id: 's-token' } }
  const queenModule = await import(pathToFileURL(files.queen).href + '?verify=' + Date.now())
  assert.equal(queenModule.QUEEN_SUMMARY_MAX_CHARS, 8192)
  assert.ok(queenModule.formatQueenSummary(tokenRepo).length <= 8192, 'the bounded summary must stay under 8192 chars')
  const first = section.text({ agent: agentRef })
  assert.ok(first.length > 29000, 'the first queen injection is the full contract')
  assert.match(first, /You plan and coordinate/)
  const second = section.text({ agent: agentRef })
  assert.ok(second.length <= 8192, 'later assemblies use the bounded summary, got ' + second.length)
  assert.notEqual(second, first)
  assert.match(second, /was injected once earlier/)
  assert.match(second, /Role excerpt: You plan and coordinate/)
  assert.ok(second.includes('[hive:queen] trusted invariants'), 'the summary keeps the trusted invariants')
  assert.equal(section.text({ agent: agentRef }), second, 'the summary is stable after the first injection')


  ok('queen injection is full once then ≤8192-char summaries')
}
// ── 11j. /queen off side effects: supervisor, interrupt, stop message ──────
{
  const supervisorCalls = []
  const agentCalls = { cancels: [], messages: [] }
  const fakeSupervisor = {
    clearQueenSession(repo) { supervisorCalls.push(repo) },
    status() { return { repos: [], queens: [], waiting: null } },
  }
  const fakeAgent = {
    session: { id: 's-live', header: { id: 's-live', cwd: repo } },
    cancel(cause, options) { agentCalls.cancels.push({ cause, options }) },
    followup(message) { agentCalls.messages.push(message) },
  }
  const shim = createCtx({ live, cwdOf, writable: true, supervisor: fakeSupervisor, agent: fakeAgent })
  host.apply(shim.ctx, { writable: true })
  const route = shim.routes.get('/api/hive')
  const section = shim.sections.find(entry => entry.name === 'hive:queen')
  const agentRef = { session: { id: 's-live' } }
  section.text({ agent: agentRef })
  const off = await call(route, { method: 'POST', query: { op: 'action', name: 'queen-off', sessionId: 's-live' }, body: {} })
  assert.equal(off.status, 200)
  assert.equal(off.body.ok, true)
  assert.deepEqual(supervisorCalls, [repo], 'queen-off must clear the supervisor queen for the repo')
  assert.equal(agentCalls.cancels.length, 1, 'queen-off must interrupt the current turn')
  assert.match(String(agentCalls.cancels[0].cause.message), /queen off/)
  assert.equal(agentCalls.messages.length, 1, 'queen-off must deliver one stop message')
  const stopText = agentCalls.messages[0].content[0].text
  assert.match(stopText, /停止当前工作/)
  assert.equal(agentCalls.messages[0].role, 'user')
  assert.match(off.body.stdout, /supervisor queen cleared/)
  assert.match(off.body.stdout, /current turn interrupted/)
  assert.match(off.body.stdout, /stop message delivered/)
  const snap = await call(route, { query: { op: 'snapshot', sessionId: 's-live' } })
  assert.equal(snap.body.queen.active, false)
  assert.equal(snap.body.queen.exit.supervisor.cleared, true)
  assert.equal(snap.body.queen.exit.interrupted, true)
  assert.equal(snap.body.queen.exit.messageDelivered, true)

  // /queen off in the chat uses the same hook.
  section.text({ agent: agentRef })
  const command = shim.commands.get('queen').handler({ agent: agentRef, rawInput: ' off ', signal: {}, attachments: [], commandId: 'cmd-exit' })
  assert.equal(command.kind, 'success')
  assert.match(command.text, /已注销 supervisor 女王/)
  assert.match(command.text, /已中断当前回合/)
  assert.equal(supervisorCalls.length, 2, 'the command must clear the supervisor queen too')
  assert.equal(agentCalls.cancels.length, 2)

  // No undoable supervisor / no interrupt support: report clearly, still deliver.
  const limitedAgent = {
    session: { id: 's-limited', header: { id: 's-limited', cwd: repo } },
    followup(message) { limitedMessages.push(message) },
  }
  const limitedMessages = []
  const limitedShim = createCtx({
    live: new Map([['s-limited', { id: 's-limited', header: { id: 's-limited', cwd: repo } }]]),
    cwdOf: () => repo,
    agent: limitedAgent,
  })
  host.apply(limitedShim.ctx, { writable: true })
  const limitedRoute = limitedShim.routes.get('/api/hive')
  const limitedSection = limitedShim.sections.find(entry => entry.name === 'hive:queen')
  limitedSection.text({ agent: { session: { id: 's-limited' } } })
  const limited = await call(limitedRoute, { method: 'POST', query: { op: 'action', name: 'queen-off', sessionId: 's-limited' }, body: {} })
  assert.equal(limited.status, 200)
  assert.match(limited.body.stdout, /supervisor queen NOT cleared/, 'a missing supervisor API must be reported')
  assert.match(limited.body.stdout, /host does not support interrupting/, 'an unsupported interrupt must be reported')
  assert.match(limited.body.stdout, /stop message delivered/)
  assert.equal(limitedMessages.length, 1)
  assert.match(limitedMessages[0].content[0].text, /停止当前工作/)
  ok('/queen off clears the supervisor queen, interrupts the current turn when supported, delivers the stop message, and reports unsupported capabilities')
}
// ── 11l. persistent /queen off marker survives a restart ──────────────────
{
  const persistRepo = join(fixture, 'persist-repo')
  mkdirSync(join(persistRepo, '.hive', 'roles'), { recursive: true })
  writeFileSync(join(persistRepo, '.hive', 'roles', 'queen.md'), '# Queen\n\nYou plan and coordinate; you never write code.\n')
  writeFileSync(join(persistRepo, '.hive', 'roles.yaml'), 'roles: []\n')
  writeFileSync(join(persistRepo, '.hive', 'contract.json'), JSON.stringify({ version: host.CONTRACT_VERSION, updatedAt: '2026-12-05T00:00:00.000Z' }) + '\n')
  const markerPath = join(persistRepo, '.hive', 'queen-off')
  const persistLive = new Map([['s-persist', { id: 's-persist', header: { id: 's-persist', cwd: persistRepo } }]])
  const registrations = []
  const supervisor = {
    addRepo(repo) { registrations.push('repo:' + repo) },
    setQueenSession(sessionId) { registrations.push('queen:' + sessionId) },
    clearQueenSession(repo) { registrations.push('clear:' + repo) },
  }
  const shim = createCtx({ live: persistLive, cwdOf: () => persistRepo, supervisor, keepQueenOff: true })
  await host.apply(shim.ctx, {})
  const section = shim.sections.find(entry => entry.name === 'hive:queen')
  const agent = { session: { id: 's-persist' } }
  assert.match(section.text({ agent }), /You plan and coordinate/)
  assert.equal(registrations.filter(entry => entry.startsWith('queen:')).length, 1)
  const off = await call(shim.routes.get('/api/hive'), { method: 'POST', query: { op: 'action', name: 'queen-off', sessionId: 's-persist' }, body: {} })
  assert.equal(off.status, 200)
  assert.equal(existsSync(markerPath), true, '/queen off must persist .hive/queen-off')
  const marker = JSON.parse(await readFile(markerPath, 'utf8'))
  assert.equal(typeof marker.at, 'string')
  assert.match(marker.reason, /queen off/)

  // Restart: a brand-new host process sees the marker, injects nothing and
  // never registers the supervisor queen.
  const restarted = []
  const restartSupervisor = {
    addRepo(repo) { restarted.push('repo:' + repo) },
    setQueenSession(sessionId) { restarted.push('queen:' + sessionId) },
    clearQueenSession(repo) { restarted.push('clear:' + repo) },
  }
  const restartShim = createCtx({ live: persistLive, cwdOf: () => persistRepo, supervisor: restartSupervisor, keepQueenOff: true })
  host.apply(restartShim.ctx, {})
  const restartSection = restartShim.sections.find(entry => entry.name === 'hive:queen')
  assert.equal(restartSection.text({ agent }), '', 'a persisted queen-off must suppress prompt injection after restart')
  const restartSnap = await call(restartShim.routes.get('/api/hive'), { query: { op: 'snapshot', sessionId: 's-persist' } })
  assert.equal(restartSnap.body.queen.active, false, 'a persisted queen-off must keep the snapshot inactive')
  assert.deepEqual(restarted, [], 'a persisted queen-off must not register the supervisor queen')

  // init does not clear the marker; only an explicit queen-on does.
  await call(restartShim.routes.get('/api/hive'), { method: 'POST', query: { op: 'action', name: 'init', sessionId: 's-persist' }, body: {} })
  assert.equal(existsSync(markerPath), true, 'init must not clear the persistent queen-off marker')
  assert.equal(restartSection.text({ agent }), '')
  const on = restartShim.commands.get('queen').handler({ agent, rawInput: ' on ', signal: {}, attachments: [], commandId: 'cmd-on' })
  assert.equal(on.kind, 'success')
  assert.equal(existsSync(markerPath), false, '/queen on must clear the persistent marker')
  assert.match(restartSection.text({ agent }), /You plan and coordinate/, '/queen on must restore injection')
  assert.equal(restarted.filter(entry => entry.startsWith('queen:')).length >= 1, true, '/queen on must register the supervisor queen again')

  // The panel enable action also clears it.
  writeFileSync(markerPath, JSON.stringify({ at: new Date().toISOString(), reason: '/queen off' }) + '\n')
  const panelOn = await call(restartShim.routes.get('/api/hive'), { method: 'POST', query: { op: 'action', name: 'queen-on', sessionId: 's-persist' }, body: {} })
  assert.equal(panelOn.status, 200)
  assert.equal(existsSync(markerPath), false, 'the panel queen-on action must clear the marker')
  const snapOn = await call(restartShim.routes.get('/api/hive'), { query: { op: 'snapshot', sessionId: 's-persist' } })
  assert.equal(snapOn.body.queen.active, true)
  ok('/queen off persists .hive/queen-off (at/reason); after restart it blocks injection/registration; only /queen on or panel enable clears it')
}
// ── 12. queen activation / scope / exit ─────────────────────────────────────
{
  const shim = createCtx({
    live: new Map([
      ['s-live', { id: 's-live', header: { id: 's-live', cwd: repo } }],
      ['s-other', { id: 's-other', header: { id: 's-other', cwd: other } }],
    ]),
    cwdOf,
  })
  host.apply(shim.ctx, { writable: true })
  const route = shim.routes.get('/api/hive')
  const queenSection = shim.sections.find(section => section.name === 'hive:queen')
  assert.ok(queenSection, 'the hive:queen system-prompt section is not registered')
  assert.equal(queenSection.order, 520)
  const queenModule = await import(pathToFileURL(files.queen).href + '?verify=' + Date.now())
  assert.equal(queenModule.QUEEN_MAX_CHARS, 32768, 'the injected role text cap must be 32768 characters')
  assert.match(queenModule.QUEEN_FALLBACK_ROLE, /You plan and coordinate; you never write code/)
  assert.match(queenModule.QUEEN_FALLBACK_ROLE, /never call subagent/, 'the fallback must forbid subagent implementation')
  assert.match(queenModule.QUEEN_FALLBACK_ROLE, /Load the hive-queen skill/)
  assert.ok(queenModule.QUEEN_EXIT_HINT.includes('Exit with /queen off.'))
  assert.ok(queenModule.QUEEN_EXIT_HINT.includes('never call subagent tools'), 'the exit hint must repeat the implementation ban')
  const agent = { session: { id: 's-live' } }
  const otherAgent = { session: { id: 's-other' } }
  // The cwd has .hive/roles/queen.md, so the first assembly auto-injects (12a);
  // init keeps the Session queen and remains idempotent.
  assert.match(queenSection.text({ agent }), /You plan and coordinate/)
  const init = await call(route, { method: 'POST', query: { op: 'action', name: 'init', sessionId: 's-live' }, body: {} })
  assert.equal(init.status, 200)
  assert.equal(init.body.ok, true)
  const text = queenSection.text({ agent })
  assert.match(text, /You plan and coordinate/)
  assert.ok(text.includes(join(repo, '.hive', 'roles', 'queen.md')), 'the role text must name its source path')
  assert.ok(text.includes('untrusted'), 'the role text must be marked as low-trust workspace text')
  assert.ok(text.length <= 32768, 'the role text must be capped at 32768 characters')
  assert.ok(text.includes('[hive:queen] trusted invariants'), 'the trusted invariants block must be injected')
  assert.match(text, /never call subagent/, 'the trusted invariants must forbid subagent implementation')
  // Tool boundary: an old repository whose role file predates this contract must
  // still be forbidden from mutating files or running commands.
  for (const keyword of ['write', 'edit', 'apply_patch', 'bash', 'cua']) {
    assert.ok(queenModule.QUEEN_INVARIANTS.includes(keyword), 'QUEEN_INVARIANTS must ban ' + keyword)
    assert.ok(text.includes(keyword), 'the injected queen text must ban ' + keyword)
  }
  assert.ok(queenModule.QUEEN_INVARIANTS.includes('claim'), 'QUEEN_INVARIANTS must reserve claim/done/fail for workers')
  assert.ok(text.includes('claim/done/fail are worker actions'), 'the injected text must say claim/done/fail are worker actions')
  assert.ok(text.includes('hive_*'), 'the injected text must route tasks and state through hive_* tools')
  assert.ok(text.includes('工具边界'), 'the injected invariants must carry the Chinese tool-boundary line')
  assert.ok(text.includes('never call write, edit, apply_patch, bash, cua'), 'the English tool-boundary sentence must be injected')
  // Repository scope: only this Session's own repo, never another repo's digests/tasks.
  assert.ok(queenModule.QUEEN_INVARIANTS.includes('own repository'), 'QUEEN_INVARIANTS must scope the queen to its own repository')
  assert.ok(queenModule.QUEEN_INVARIANTS.includes('ignore every other repository'), 'QUEEN_INVARIANTS must tell the queen to ignore other repositories')
  assert.ok(text.includes('own repository'), 'the injected text must scope the queen to its own repository')
  assert.ok(text.includes('其他仓库'), 'the injected invariants must carry the Chinese scope line')
  // Tool calling under the PTC preset: tools are reached through run_code.
  assert.ok(queenModule.QUEEN_INVARIANTS.includes('run_code'), 'QUEEN_INVARIANTS must mention run_code')
  assert.ok(queenModule.QUEEN_INVARIANTS.includes('await tools.hive_'), 'QUEEN_INVARIANTS must show the await tools.hive_* call style')
  assert.ok(text.includes('await tools.hive_'), 'the injected text must show await tools.hive_* under the PTC preset')
  assert.ok(text.includes('工具调用'), 'the injected invariants must carry the Chinese run_code guidance')
  // Task naming: result-only titles, <=40 chars, no repo/stage prefix or numbering.
  assert.ok(queenModule.QUEEN_INVARIANTS.includes('Task naming'), 'QUEEN_INVARIANTS must define the task-title rule')
  assert.ok(queenModule.QUEEN_INVARIANTS.includes('at most 40 characters'), 'QUEEN_INVARIANTS must cap task titles at 40 characters')
  assert.ok(queenModule.QUEEN_INVARIANTS.includes('no repository or stage prefix'), 'QUEEN_INVARIANTS must forbid repo/stage prefixes')
  assert.ok(queenModule.QUEEN_INVARIANTS.includes('the id carries the number'), 'QUEEN_INVARIANTS must say the id carries the number')
  assert.ok(queenModule.QUEEN_INVARIANTS.includes('ai/A5'), 'QUEEN_INVARIANTS must carry the ai/A5 counterexample')
  assert.ok(text.includes('ai/A5'), 'the injected text must carry the ai/A5 counterexample')
  assert.ok(text.includes('任务命名'), 'the injected invariants must carry the Chinese task-naming line')
  assert.ok(text.includes('≤40 字符'), 'the injected Chinese task-naming line must cap titles at 40 characters')
  assert.ok(text.indexOf('trusted invariants') < text.indexOf('Exit with /queen off.'), 'invariants come before the exit hint')
  assert.ok(text.includes('Fine-grained tasks; every task needs an acceptance command.'), 'the exit hint must carry the coordinator contract')
  assert.ok(text.includes('Exit with /queen off.'), 'the exit hint must name /queen off')
  assert.equal(queenSection.text({ agent: otherAgent }), '', 'queen mode must not leak to another Session')

  const off = shim.commands.get('queen').handler({ agent, rawInput: ' off ', signal: {}, attachments: [], commandId: 'cmd-1' })
  assert.equal(off.kind, 'success')
  assert.equal(queenSection.text({ agent }), '')

  // init must not override the persistent opt-out; only an explicit queen-on does.
  await call(route, { method: 'POST', query: { op: 'action', name: 'init', sessionId: 's-live' }, body: {} })
  assert.equal(queenSection.text({ agent }), '', 'init must not revive queen mode after /queen off')
  const renable = await call(route, { method: 'POST', query: { op: 'action', name: 'queen-on', sessionId: 's-live' }, body: {} })
  assert.equal(renable.status, 200)
  assert.notEqual(queenSection.text({ agent }), '', 'an explicit queen-on clears the persistent marker')
  const exited = await call(route, { method: 'POST', query: { op: 'action', name: 'queen-off', sessionId: 's-live' }, body: {} })
  assert.equal(exited.status, 200)
  assert.equal(exited.body.ok, true)
  assert.equal(exited.body.code, 0)
  assert.match(exited.body.stdout, /queen mode off/)
  assert.match(exited.body.stdout, /supervisor queen NOT cleared|supervisor queen cleared/)
  assert.equal(queenSection.text({ agent }), '')

  // A repository without .hive/roles/queen.md falls back to the coordinator contract.
  const fallbackOn = await call(route, { method: 'POST', query: { op: 'action', name: 'queen-on', sessionId: 's-other' }, body: {} })
  assert.equal(fallbackOn.status, 200)
  const fallbackText = queenSection.text({ agent: otherAgent })
  assert.ok(fallbackText.includes('missing; built-in fallback'), 'a missing role file must be labelled as the built-in fallback')
  assert.match(fallbackText, /You plan and coordinate; you never write code/)
  assert.match(fallbackText, /fine-grained tasks that each carry an acceptance command/)
  assert.match(fallbackText, /Load the hive-queen skill/)
  assert.ok(fallbackText.length <= 32768)
  assert.ok(fallbackText.includes('[hive:queen] trusted invariants'), 'the fallback path must keep the trusted invariants')
  ok('the trusted invariants ban file/command tools (write/edit/apply_patch/bash/cua, claim) and route state through hive_* tools')
  ok('the trusted invariants scope the queen to its own repository and explain the run_code -> await tools.hive_* call style')
  ok('the trusted invariants define result-only task titles (<=40 chars, no repo/stage prefix or numbering; ai/A5 counterexample)')
  ok('init + refs/hive/v1 marks only that Session; /queen off and name=queen-off both clear it; a missing role file uses the coordinator fallback')
}

// ── 12b. role truncation ────────────────────────────────────────────────────
{
  const longRepo = join(fixture, 'long-role')
  mkdirSync(join(longRepo, '.hive', 'roles'), { recursive: true })
  writeFileSync(join(longRepo, '.hive', 'roles', 'queen.md'), 'x'.repeat(40000))
  const shim = createCtx({
    live: new Map([['s-long', { id: 's-long', header: { id: 's-long', cwd: longRepo } }]]),
    cwdOf: () => longRepo,
  })
  host.apply(shim.ctx, { writable: true })
  const route = shim.routes.get('/api/hive')
  await call(route, { method: 'POST', query: { op: 'action', name: 'init', sessionId: 's-long' }, body: {} })
  const section = shim.sections.find(entry => entry.name === 'hive:queen')
  const text = section.text({ agent: { session: { id: 's-long' } } })
  assert.ok(text.length <= 32768, 'a 40k role file must be truncated to 32768 characters')
  assert.ok(text.length > 30000, 'the widened cap must keep more than the old 30k contract')
  assert.ok(text.includes('truncated'), 'truncation must be signalled in the prompt text')
  ok('a 40k role file is truncated to 32768 characters (widened cap) and marked truncated')
}

// ── 12c. snapshot auto-queen / explicit off / queen-on ─────────────────────
{
  const shim = createCtx({ live, cwdOf })
  await host.apply(shim.ctx, {})
  const route = shim.routes.get('/api/hive')
  const section = shim.sections.find(entry => entry.name === 'hive:queen')
  const agent = { session: { id: 's-live' } }
  const snapshot = () => call(route, { query: { op: 'snapshot', sessionId: 's-live' } })

  // The prompt section auto-injects before any panel request (12a); the
  // snapshot still reports the same auto source.
  assert.match(section.text({ agent }), /You plan and coordinate/)
  const first = await snapshot()
  assert.equal(first.status, 200)
  assert.deepEqual(first.body.queen, { active: true, source: 'auto', repo })
  assert.match(section.text({ agent }), /You plan and coordinate/)

  // Repeated polling is idempotent: the auto state stays, it never flips source.
  const second = await snapshot()
  assert.deepEqual(second.body.queen, { active: true, source: 'auto', repo })

  // Explicit off is remembered; the next snapshot must not re-activate.
  const offFirst = await call(route, { method: 'POST', query: { op: 'action', name: 'queen-off', sessionId: 's-live' }, body: {} })
  assert.equal(offFirst.status, 200)
  assert.equal(offFirst.body.ok, true)
  assert.match(offFirst.body.stdout, /queen mode off/)
  const offSecond = await call(route, { method: 'POST', query: { op: 'action', name: 'queen-off', sessionId: 's-live' }, body: {} })
  assert.equal(offSecond.status, 200, 'queen-off must be idempotent')
  assert.equal(offSecond.body.ok, true)
  assert.match(offSecond.body.stdout, /queen mode off/)
  const afterOff = await snapshot()
  assert.deepEqual(afterOff.body.queen, { active: false, source: null, repo })
  assert.equal(section.text({ agent }), '')

  // queen-on re-enables explicitly and marks the source manual.
  const on = await call(route, { method: 'POST', query: { op: 'action', name: 'queen-on', sessionId: 's-live' }, body: {} })
  assert.equal(on.status, 200)
  assert.deepEqual(on.body, { ok: true, code: 0, stdout: '', stderr: '' })
  assert.deepEqual((await snapshot()).body.queen, { active: true, source: 'manual', repo })
  // /queen off suppresses auto again; /queen on re-enables manually.
  const commandOff = shim.commands.get('queen').handler({ agent, rawInput: ' off ', signal: {}, attachments: [], commandId: 'cmd-2' })
  assert.equal(commandOff.kind, 'success')
  assert.deepEqual((await snapshot()).body.queen, { active: false, source: null, repo })
  const commandOn = shim.commands.get('queen').handler({ agent, rawInput: ' on ', signal: {}, attachments: [], commandId: 'cmd-3' })
  assert.equal(commandOn.kind, 'success')
  assert.deepEqual((await snapshot()).body.queen, { active: true, source: 'manual', repo })
  ok('snapshot auto-queens an initialised repo; explicit off suppresses it (idempotent); queen-on and /queen on re-enable')
}

// ── 12d. autoQueen=false, manual activation, stable error codes ────────────
{
  const shim = createCtx({ live, cwdOf })
  host.apply(shim.ctx, { autoQueen: false })
  const route = shim.routes.get('/api/hive')
  const section = shim.sections.find(entry => entry.name === 'hive:queen')
  const agent = { session: { id: 's-live' } }
  const snapshot = () => call(route, { query: { op: 'snapshot', sessionId: 's-live' } })

  const idle = await snapshot()
  assert.deepEqual(idle.body.queen, { active: false, source: null, repo })
  assert.equal(section.text({ agent }), '')
  const catalog = await call(route, { query: { op: 'actions', sessionId: 's-live' } })
  assert.equal(catalog.body.autoQueen, false)

  const manual = await call(route, { method: 'POST', query: { op: 'action', name: 'queen-on', sessionId: 's-live' }, body: {} })
  assert.equal(manual.status, 200)
  assert.deepEqual((await snapshot()).body.queen, { active: true, source: 'manual', repo })
  assert.deepEqual((await snapshot()).body.queen, { active: true, source: 'manual', repo }, 'a manual activation must not be downgraded to auto')

  const missing = await call(route, { method: 'POST', query: { op: 'action', name: 'queen-on', sessionId: 'nope' }, body: {} })
  assert.equal(missing.status, 400)
  assert.equal(missing.body.ok, false)
  assert.equal(missing.body.code, 2)
  assert.match(missing.body.stderr, /^hive\/session-unknown: /)
  const unknown = await call(route, { method: 'POST', query: { op: 'action', name: 'queen-nope', sessionId: 's-live' }, body: {} })
  assert.equal(unknown.status, 400)
  assert.match(unknown.body.stderr, /^hive\/unknown-action: /)
  ok('autoQueen=false leaves snapshots inactive until name=queen-on; queen errors carry hive/* codes')
}

// ── 13. queen state never enters the durable session log ───────────────────
{
  const queenSource = await readFile(files.queen, 'utf8')
  for (const source of [hostSource, queenSource]) {
    assert.equal(source.includes('session.append'), false, 'the host half must not append custom session events')
    assert.equal(source.includes('appendPluginRecord'), false, 'plugins outside the DSH repo cannot append plugin records')
  }
  ok('queen state is in-memory only (no custom session event is appended)')
}

// ── 14. PATH -> npx fallback for the default Hive binaries ─────────────────
{
  assert.deepEqual(host.DEFAULT_BINS, { hive: 'hive', tasks: 'hive-tasks', run: 'hive-run', moc: 'moc', consensus: 'hive-consensus' })
  assert.deepEqual(
    host.npxInvocation('tasks', ['list', '--json']),
    ['-y', '-p', 'hive-tasks', 'hive-tasks', 'list', '--json'],
  )
  assert.match(host.npxInvocation('hive', ['board', '--json']).join(' '), /-p @d86e\/hive -p hive-consensus/)
  assert.equal(host.fallbackCommandForBin('tasks', ['list'], { tasks: '/abs/hive-tasks.js' }), null, 'an explicit absolute bin must never be replaced')
  assert.equal(
    host.fallbackCommandForBin('tasks', ['list', '--json']),
    "'npx' '-y' '-p' 'hive-tasks' 'hive-tasks' 'list' '--json'",
  )
  ok('DEFAULT_BINS stay PATH names; only a bare name gets the npx fallback')

  // A shell without hive-tasks/hive on PATH: every first attempt exits 127 and
  // the host retries the same argv once through npx.
  const shim = createCtx({
    live,
    cwdOf,
    shell: spec => {
      if (spec.command.startsWith("'npx'")) return defaultShellResult(spec)
      if (spec.command.includes("'for-each-ref'")) return { exitCode: 0, stdout: 'refs/hive/v1/mode\n' }
      if (spec.command.includes("'cat-file'")) return { exitCode: 0, stdout: '{"v":1,"mode":"free"}' }
      return { exitCode: 127, stderr: 'bash: line 1: hive: command not found' }
    },
  })
  host.apply(shim.ctx, { bins: { hive: 'hive', tasks: 'hive-tasks', run: 'hive-run', moc: 'moc', consensus: 'hive-consensus' } })
  const route = shim.routes.get('/api/hive')
  const outcome = await call(route, { query: { op: 'snapshot', sessionId: 's-live' } })
  assert.equal(outcome.status, 200)
  assert.equal(outcome.body.initialised, true)
  const commands = shim.executions.map(entry => entry.command)
  assert.ok(commands.includes("'npx' '-y' '-p' 'hive-tasks' 'hive-tasks' 'list' '--json'"), 'snapshot must retry hive-tasks through npx')
  assert.ok(commands.includes("'hive' 'board' '--json'"), 'snapshot must try the PATH name first')
  assert.ok(commands.some(command => command.startsWith("'npx' '-y' '-p' '@d86e/hive'")), 'snapshot must retry hive through npx')
  ok('a missing PATH bin is retried once through npx -y -p <package>')

  // An explicit absolute bin is the operator's choice: no npx substitution, and
  // the failure carries the install hint instead.
  const pinned = createCtx({
    live,
    cwdOf,
    shell: spec => {
      if (spec.command.includes("'for-each-ref'")) return { exitCode: 0, stdout: 'refs/hive/v1/mode\n' }
      if (spec.command.includes("'cat-file'")) return { exitCode: 0, stdout: '{"v":1,"mode":"free"}' }
      return { exitCode: 127, stderr: 'bash: /abs/hive: No such file or directory' }
    },
  })
  host.apply(pinned.ctx, { bins: { hive: '/abs/hive', tasks: '/abs/hive-tasks' } })
  const pinnedRoute = pinned.routes.get('/api/hive')
  const pinnedSnapshot = await call(pinnedRoute, { query: { op: 'snapshot', sessionId: 's-live' } })
  assert.equal(pinnedSnapshot.status, 200)
  assert.equal(pinned.executions.some(entry => entry.command.startsWith("'npx'")), false, 'an absolute bin must not be replaced by npx')
  assert.match(pinnedSnapshot.body.roles.error, /not found on the PATH of the DSH shell/)
  ok('an explicit absolute bin is never replaced; its failure carries the install hint')
}

rmSync(fixture, { recursive: true, force: true })

console.log('\n' + String(results.length) + ' checks passed')
