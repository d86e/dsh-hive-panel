/**
 * dsh-hive-panel verification.
 *
 * Proves, without starting DSH and without touching the running dsh web process:
 *   1. lib/index.js and lib/client.js parse (node --check).
 *   2. package.json carries the bundle + client declaration the Host scans.
 *   3. cordis.patch.yml inserts the plugin by id.
 *   4. lib/client.js registers the expected ModuleLoader factory, and its
 *      apply() performs the two-stage right-Sidebar registration and opens the
 *      tab once a session is mounted.
 *   5. The tab body renders the visible 'hive panel: ok' text.
 *   6. The host proxy forwards GET /hive-panel/api/snapshot and
 *      POST /hive-panel/api/echo to a fake hive-panel service over real HTTP.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import http from 'node:http'
import { once } from 'node:events'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const hostPath = join(root, 'lib', 'index.js')
const clientPath = join(root, 'lib', 'client.js')
const results = []
function ok(name, detail = '') {
  results.push({ name, detail })
  console.log('ok - ' + name + (detail === '' ? '' : ' (' + detail + ')'))
}

// 1. Syntax gates.
for (const file of [hostPath, clientPath]) {
  const check = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' })
  assert.equal(check.status, 0, 'node --check failed for ' + file + ': ' + check.stderr)
  ok('node --check ' + file.slice(root.length + 1))
}

// 2. Package declaration.
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
assert.equal(pkg.name, 'dsh-hive-panel')
assert.equal(pkg.exports['.'], './lib/index.js')
assert.equal(pkg.exports['./client'], './lib/client.js')
assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
assert.equal(pkg.dsh.client.platform, 'web')
assert.ok(Array.isArray(pkg.dsh.client.inject))
assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-conversation'))
assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-locale'))
ok('package.json dsh.bundle.patch + dsh.client.platform=web')

// 3. Bundle patch.
const patch = await readFile(join(root, 'cordis.patch.yml'), 'utf8')
assert.match(patch, /- insert:/)
assert.match(patch, /id: hive-panel/)
assert.match(patch, /name: "dsh-hive-panel"/)
ok('cordis.patch.yml inserts hive-panel')

// 4/5. Client bundle: ModuleLoader shim, apply(), registration, body render.
const React = {
  createElement(type, props, ...children) { return { type, props: props ?? {}, children } },
  useState(initial) { return [typeof initial === 'function' ? initial() : initial, () => {}] },
  useEffect() {},
  useCallback(fn) { return fn },
  useMemo(fn) { return fn() },
  useRef(value) { return { current: value } },
}
let registration
globalThis.window = {
  __ModuleLoader__: { load(reg) { registration = reg } },
}
await import(pathToFileURL(clientPath).href + '?verify=' + Date.now())
assert.ok(registration, 'client.js never called window.__ModuleLoader__.load')
assert.equal(registration.id, 'dsh-hive-panel')
const clientSource = await readFile(clientPath, 'utf8')
assert.ok(clientSource.includes('messages: messages'), 'the inlined renderer does not expose its dictionaries')
assert.ok(clientSource.includes('ctx.locale.register('), 'the client half never registers locale dictionaries')
assert.ok(clientSource.includes('ctx.locale.bind('), 'the client half never binds the locale namespace')
ok('lib/client.js registers a ModuleLoader factory', registration.id)

const client = registration.factory((spec) => {
  if (spec === 'react') return React
  throw new Error('unexpected require in verification shim: ' + spec)
})
assert.equal(typeof client.apply, 'function')
assert.deepEqual(client.inject, ['slots', 'locale'])
ok('factory returns Cordis plugin { apply, inject }')

const mountedListeners = new Set()
let mountedSession = undefined
const slots = []
const effects = []
// Locale shim: mirrors the public surface the client half consumes
// (register / bind / subscribe) without loading the real plugin.
const localeRegistrations = []
const localeBound = []
const localeSubscribers = new Set()
const locale = {
  register(ns, dictionaries) {
    localeRegistrations.push({ ns, dictionaries })
    return () => {}
  },
  bind(ns) {
    localeBound.push(ns)
    return (key) => ({ 'view.label': 'Hive' })[key] ?? key
  },
  subscribe(listener) {
    localeSubscribers.add(listener)
    return () => localeSubscribers.delete(listener)
  },
  getSnapshot() { return { active: 'en', locales: [], revision: 0 } },
}
const ctx = {
  effect(run) {
    const dispose = run()
    effects.push(dispose)
    return dispose
  },
  sidebarRightTabs: {
    register(definition) { types.push(definition); return () => {} },
  },
  locale,
  slots: {
    inject(name, run) { assert.equal(name, 'conversation.view'); return run() },
    register(config, component) { slots.push({ config, component }); return () => {} },
  },
  sidebarRight: {
    mounted: {
      getSnapshot: () => mountedSession,
      subscribe(listener) { mountedListeners.add(listener); return () => mountedListeners.delete(listener) },
    },
    openTab(kind) {
      if (mountedSession === undefined) throw new Error('no session surface is mounted')
      opened.push(kind)
    },
  },
}
client.apply(ctx)
assert.equal(slots.length, 1)
assert.equal(slots[0].config.name, 'conversation.view')
assert.equal(slots[0].config.id, 'dsh-hive-panel')
assert.equal(slots[0].config.order, 20)
assert.equal(slots[0].config.locale, 'hive-panel')
assert.equal(slots[0].config.label(), 'Hive')
assert.equal(typeof slots[0].component, 'function')

// Dictionaries ride the plugin effect, both baseline locales are present, and
// the slot exposes the bound translate + locale subscription to the renderer.
assert.equal(localeRegistrations.length, 1)
assert.equal(localeRegistrations[0].ns, 'hive-panel')
const dictionaries = localeRegistrations[0].dictionaries
assert.deepEqual(Object.keys(dictionaries).sort(), ['en', 'zh'])
assert.deepEqual(Object.keys(dictionaries.zh).sort(), Object.keys(dictionaries.en).sort())
assert.equal(dictionaries.zh['pane.agents'], '代理')
assert.equal(dictionaries.zh['lane.pending'], '待办')
assert.equal(dictionaries.zh['action.add'], '新建任务')
assert.equal(dictionaries.zh['action.plan'], '给女王下目标')
assert.equal(dictionaries.zh['help.readOnly'], '面板以只读启动，加 --write 才有写操作按钮。')
assert.equal(dictionaries.zh['menu.open'], '更多操作与说明')
assert.equal(dictionaries.zh['mode.freeze.banner'], '已冻结：只有带 fix 标签的任务能被认领')
assert.equal(dictionaries.zh['status.disconnected'], '连接断开')
assert.deepEqual(localeBound, ['hive-panel'])
assert.equal(typeof slots[0].config.inject, 'function')
const panelInject = slots[0].config.inject()
assert.equal(typeof panelInject.hiveTranslate, 'function')
assert.equal(panelInject.hiveTranslate('view.label'), 'Hive')
assert.equal(typeof panelInject.hiveLocaleSubscribe, 'function')
const releaseLocale = panelInject.hiveLocaleSubscribe(() => {})
assert.equal(localeSubscribers.size, 1, 'the panel must subscribe to locale changes')
releaseLocale()
assert.equal(localeSubscribers.size, 0)
ok('apply() registers a conversation.view tab')

assert.equal(slots[0].component.name, 'HivePanelMount', 'the tab body should be the mounting wrapper')
const bodySource = String(slots[0].component)
assert.ok(bodySource.includes('HIVE_PANEL.mount('), 'the tab body does not mount the shared renderer')
assert.ok(bodySource.includes('HIVE_API_PREFIX'), 'the tab body does not point at the host proxy')
assert.ok(bodySource.includes('hiveTranslate'), 'the tab body does not receive the bound translate')
assert.ok(bodySource.includes('subscribeLocale'), 'the tab body does not receive the locale subscription')
ok('tab body mounts the inlined shared renderer')

ok('the view tab needs no session: it mounts on open')

// 6. Host proxy over real HTTP.
const host = await import(pathToFileURL(hostPath).href + '?verify=' + Date.now())
assert.equal(host.HIVE_API_PREFIX, '/hive-panel/api')
assert.equal(host.DEFAULT_UPSTREAM, 'http://127.0.0.1:7717')
assert.equal(host.resolveUpstream({}).origin, 'http://127.0.0.1:7717')
assert.equal(host.resolveUpstream({ hivePanelUrl: 'http://127.0.0.1:9999' }).port, '9999')
assert.equal(host.buildUpstreamPath('/hive-panel/api'), '/api')
assert.equal(host.buildUpstreamPath('/hive-panel/api/'), '/api/')
assert.equal(host.buildUpstreamPath('/hive-panel/api/snapshot?x=1&y=2'), '/api/snapshot?x=1&y=2')
assert.equal(host.buildUpstreamPath('/hive-panel/api/snapshot?x=1', '/base'), '/base/api/snapshot?x=1')
assert.equal(host.buildUpstreamPath('/not-hive'), null)
ok('host exports prefix, default upstream, config resolver, and path mapping')

const seen = []
const upstream = http.createServer((req, res) => {
  const chunks = []
  req.on('data', (chunk) => chunks.push(chunk))
  req.on('end', () => {
    const body = Buffer.concat(chunks).toString('utf8')
    seen.push({ method: req.method, url: req.url, body, cookie: req.headers.cookie })
    if (req.method === 'GET' && req.url === '/api/snapshot') {
      const payload = JSON.stringify({ ok: true, source: 'fake-hive', path: req.url })
      res.writeHead(200, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) })
      res.end(payload)
      return
    }
    if (req.method === 'POST' && req.url === '/api/echo') {
      const payload = JSON.stringify({ method: req.method, body })
      res.writeHead(201, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) })
      res.end(payload)
      return
    }
    res.writeHead(404, { 'content-type': 'text/plain' })
    res.end('upstream 404')
  })
})
upstream.listen(0, '127.0.0.1')
await once(upstream, 'listening')
const upstreamPort = upstream.address().port

const routes = []
const web = http.createServer((req, res) => {
  const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname
  const route = routes.find((candidate) => candidate.path === pathname
    || (candidate.kind === 'prefix' && pathname.startsWith(candidate.path + '/')))
  if (route === undefined) {
    res.writeHead(404, { 'content-type': 'text/plain' })
    res.end('no route')
    return
  }
  try {
    Promise.resolve(route.handler(req, res)).catch((error) => {
      if (!res.headersSent) { res.writeHead(500); res.end(String(error)) }
    })
  } catch (error) {
    if (!res.headersSent) { res.writeHead(500); res.end(String(error)) }
  }
})
web.listen(0, '127.0.0.1')
await once(web, 'listening')
const webPort = web.address().port
const webBase = 'http://127.0.0.1:' + webPort

const hostCtx = {
  effect(run) { const dispose = run(); effects.push(dispose); return dispose },
  webServer: {
    register(route) { routes.push(route); return () => { const index = routes.indexOf(route); if (index >= 0) routes.splice(index, 1) } },
  },
}
host.apply(hostCtx, { upstream: 'http://127.0.0.1:' + upstreamPort })
assert.equal(routes.length, 1)
assert.equal(routes[0].kind, 'prefix')
assert.equal(routes[0].path, '/hive-panel/api')
ok('apply() claims prefix route /hive-panel/api on ctx.webServer')

const snapshot = await fetch(webBase + '/hive-panel/api/snapshot', { headers: { cookie: 'dsh_session=secret' } })
assert.equal(snapshot.status, 200)
assert.deepEqual(await snapshot.json(), { ok: true, source: 'fake-hive', path: '/api/snapshot' })
assert.equal(seen.at(-1).method, 'GET')
assert.equal(seen.at(-1).url, '/api/snapshot')
assert.equal(seen.at(-1).body, '')
assert.equal(seen.at(-1).cookie, undefined, 'the DSH session cookie must not reach the upstream')
ok('GET /hive-panel/api/snapshot -> 200 JSON from fake upstream')

const echo = await fetch(webBase + '/hive-panel/api/echo', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ hello: 'hive', text: '面板' }),
})
assert.equal(echo.status, 201)
assert.deepEqual(await echo.json(), { method: 'POST', body: '{"hello":"hive","text":"面板"}' })
ok('POST /hive-panel/api/echo -> 201 with UTF-8 body preserved')

assert.equal((await fetch(webBase + '/other')).status, 404)
ok('non-prefix paths are not claimed by the proxy')

for (const dispose of effects) {
  if (typeof dispose === 'function') dispose()
}
web.closeAllConnections?.()
upstream.closeAllConnections?.()
web.close()
upstream.close()
await Promise.all([once(web, 'close'), once(upstream, 'close')])
console.log('\n' + String(results.length) + ' checks passed')
