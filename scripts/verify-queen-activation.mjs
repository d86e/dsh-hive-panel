#!/usr/bin/env node
/**
 * scripts/verify-queen-activation.mjs — offline shim for docs/QUEEN-ACTIVATION.md.
 *
 * Verifies the documented API order/shape (Cordis service names, agent handle,
 * prompt section per-assembly rendering, /queen off, Connection Fetch endpoint)
 * with a minimal fake ctx. It starts no DSH process, opens no socket, and only
 * writes inside one mkdtemp fixture.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// ── minimal Cordis-shaped fakes ───────────────────────────────────────────────
function makeShell(state) {
  return {
    resolve(request) { return { ...request } },
    async execute(spec) {
      let exitCode = 0, stdout = '', stderr = ''
      if (spec.command === 'hive init') exitCode = state.initExit
      else if (spec.command.startsWith('git for-each-ref')) stdout = state.initialised ? 'refs/hive/v1/tasks\n' : ''
      else { exitCode = 1; stderr = 'unexpected command ' + spec.command }
      return { result: async () => ({ exitCode, stdout: { text: stdout }, stderr: { text: stderr } }) }
    },
  }
}

function makeCtx({ agents, cwdOf, shell }) {
  const sections = [], commands = new Map(), routes = new Map(), listeners = new Map()
  const systemPrompt = {
    section(entry) { sections.push(entry); return () => {} },
    textFor(agent) { return sections.map(s => s.text({ agent })).filter(Boolean).join('\n') },
  }
  const ctx = {
    systemPrompt, shell, agents,
    workingDirectory: { get: session => cwdOf(session) },
    sandboxPolicy: { resolve: () => ({ mode: 'workspace-write' }) },
    get(name) { return name === 'sandboxPolicy' ? this.sandboxPolicy : undefined },
    on(name, fn) { listeners.set(name, fn) },
    inject(services, cb) { if (services.includes('commands')) cb({ commands: { register: def => { commands.set(def.name, def); return () => {} } } }) },
    connection: { fetch: { register(route) { routes.set(route.path, route); return () => {} } } },
    commands, routes, listeners,
  }
  return ctx
}

// ── the documented reference implementation (mirrors QUEEN-ACTIVATION §1) ─────
const EXIT_HINT = '\n\n[hive] Queen mode: plan, split, order, supervise, review, report; never edit code or commit, never call subagent tools — create Hive tasks and let the supervisor dispatch. Fine-grained cards; every card needs an acceptance command. Load the hive-queen skill. Exit with /queen off.'

function createQueen(ctx) {
  const queen = new Map()
  const enter = async agent => {
    if (queen.has(agent.session.id)) return
    await ensureInitialised(ctx, agent)
    queen.set(agent.session.id, readRole(ctx.workingDirectory.get(agent.session)) + EXIT_HINT)
  }
  const exit = agent => queen.delete(agent.session.id)

  ctx.systemPrompt.section({
    name: 'hive:queen',
    order: 520,
    text: ({ agent }) => agent === undefined ? '' : (queen.get(agent.session.id) ?? ''),
  })
  ctx.on('agent/disposed', ({ agent }) => queen.delete(agent.session.id))
  ctx.inject(['commands'], c => c.commands.register({
    name: 'queen', description: '退出 Hive 女王模式', input: { hint: 'off' },
    handler: ({ agent, rawInput }) => rawInput.trim() === 'off'
      ? (exit(agent), { kind: 'success', text: '女王模式已关闭。' })
      : { kind: 'success', text: '当前已在女王模式；/queen off 退出。' },
  }))
  ctx.connection.fetch.register({
    path: '/api/hive-panel/queen', methods: ['POST'], requestBody: 'buffered',
    async fetch(request) {
      const { op, sessionId } = await request.json()
      const agent = ctx.agents.get(sessionId)
      if (agent === undefined) return Response.json({ ok: false, error: 'queen/session-not-live' }, { status: 409 })
      if (op === 'enter') { await enter(agent); return Response.json({ ok: true, active: true }) }
      if (op === 'exit') { exit(agent); return Response.json({ ok: true, active: false }) }
      return Response.json({ ok: true, active: queen.has(agent.session.id) })
    },
  })
  return { queen, enter, exit }
}

function readRole(cwd) {
  const file = path.join(cwd, '.hive/roles/queen.md')
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '# Queen\n\nYou plan and coordinate; you never write code.'
}

async function ensureInitialised(ctx, agent) {
  const cwd = ctx.workingDirectory.get(agent.session)
  const run = async command => (await ctx.shell.execute({ command, workdir: cwd, timeoutMs: 1 })).result()
  const init = await run('hive init')
  if (init.exitCode !== 0) throw new Error('hive init failed')
  const refs = await run('git for-each-ref --format=%(refname) refs/hive/v1')
  if (refs.exitCode !== 0 || refs.stdout.text.trim() === '') throw new Error('refs/hive/v1 missing')
}

// ── fixture + checks ─────────────────────────────────────────────────────────
const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'queen-activation-'))
fs.mkdirSync(path.join(repo, '.hive/roles'), { recursive: true })
fs.writeFileSync(path.join(repo, '.hive/roles/queen.md'), '# Queen\n\nYou plan and coordinate; you never write code. Split work into fine-grained cards.\n')
const shellState = { initialised: false, initExit: 0 }
const agents = new Map([['s1', { id: 's1', session: { id: 's1' } }], ['s2', { id: 's2', session: { id: 's2' } }]])
const ctx = makeCtx({ agents: { get: id => agents.get(id) }, cwdOf: () => repo, shell: makeShell(shellState) })
const queen = createQueen(ctx)
const textFor = id => ctx.systemPrompt.textFor(agents.get(id))

// ok 1 - empty before enter, and never leaks to another session
assert.equal(textFor('s1'), '')
assert.equal(textFor('s2'), '')
console.log('ok 1 - section renders nothing before enter and never leaks to another session')

// ok 2 - enter() verifies refs/hive/v1, then renders .hive/roles/queen.md next step
await assert.rejects(() => queen.enter(agents.get('s1')), /refs\/hive\/v1 missing/)
assert.equal(queen.queen.size, 0, 'failed verification must not activate')
shellState.initialised = true
await queen.enter(agents.get('s1'))
const text = textFor('s1')
assert.match(text, /You plan and coordinate/)
assert.ok(text.includes('Fine-grained cards; every card needs an acceptance command.'))
assert.ok(text.includes('/queen off'))
assert.equal(textFor('s2'), '')
console.log('ok 2 - enter() verifies refs/hive/v1 and renders .hive/roles/queen.md from the next assembly')

// ok 3 - /queen off and the exit endpoint both clear the section text
const off = ctx.commands.get('queen').handler({ agent: agents.get('s1'), rawInput: 'off' })
assert.equal(off.kind, 'success')
assert.equal(textFor('s1'), '')
await queen.enter(agents.get('s1'))
const route = ctx.routes.get('/api/hive-panel/queen')
await route.fetch(new Request('http://localhost/api/hive-panel/queen', { method: 'POST', body: JSON.stringify({ op: 'exit', sessionId: 's1' }) }))
assert.equal(textFor('s1'), '')
console.log('ok 3 - /queen off and {op:"exit"} both clear the section text')

// ok 4 - endpoint path/methods/body mode, rejects a non-live session
assert.ok(route.methods.includes('POST') && route.requestBody === 'buffered')
const missing = await route.fetch(new Request('http://localhost/api/hive-panel/queen', { method: 'POST', body: JSON.stringify({ op: 'enter', sessionId: 'missing' }) }))
assert.equal(missing.status, 409)
console.log('ok 4 - POST /api/hive-panel/queen exists and rejects a non-live session')

console.log('4 checks passed')
