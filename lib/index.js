/**
 * dsh-hive-panel — host half.
 *
 * Registers one same-origin prefix route on the DSH Web HTTP server:
 *
 *   browser  <method> /hive-panel/api/<rest>?<query>
 *   upstream same method <upstream>/api/<rest>?<query>
 *
 * The upstream defaults to http://127.0.0.1:7717 and is configurable through
 * the Cordis entry config as `upstream` (also accepted: `hivePanelUrl`,
 * `baseUrl`, `url`, or a bare string).
 *
 * Route API (the point of this package): dsh-host-webserver exposes the
 * `webServer` Cordis service; `ctx.webServer.register({ kind, path, handler })`
 * installs a named route and returns its disposer. The shipped Web composition
 * registers this service through the `@deepseek-ai/dsh-host-webserver` row.
 * `kind: 'prefix'` matches the path itself and any path below it. A handler
 * owns the raw node:http request/response, so POST bodies and arbitrary status
 * codes pass through. (The `resource` alternative is Fetch Request/Response
 * and only answers GET/HEAD, so it cannot carry the POST proxy.)
 *
 * @module dsh-hive-panel
 */
import http from 'node:http'
import https from 'node:https'

/** Cordis plugin name used in logs and fiber diagnostics. */
export const name = 'hive-panel'

/** The route table is composed from this host service. */
export const inject = ['webServer']

/** Public, same-origin path claimed by this plugin. */
export const HIVE_API_PREFIX = '/hive-panel/api'

/** Default Hive service address. */
export const DEFAULT_UPSTREAM = 'http://127.0.0.1:7717'

/** Default upstream request deadline. */
export const DEFAULT_TIMEOUT_MS = 30_000

const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
])

/** Remove headers that belong to one HTTP hop, plus any named by Connection. */
function hopByHopHeaders(headers) {
  const drop = new Set(HOP_BY_HOP)
  const connection = headers.connection
  if (typeof connection === 'string') {
    for (const token of connection.split(',')) {
      const name = token.trim().toLowerCase()
      if (name !== '') drop.add(name)
    }
  }
  return drop
}

/** Copy a header bag without hop-by-hop members and with a forced Host. */
function requestHeaders(headers, upstream) {
  const drop = hopByHopHeaders(headers)
  const out = {}
  for (const [key, value] of Object.entries(headers)) {
    const lower = key.toLowerCase()
    // Never leak the DSH browser session cookie to the upstream service.
    if (drop.has(lower) || lower === 'host' || lower === 'cookie') continue
    if (value !== undefined) out[key] = value
  }
  out.host = upstream.host
  return out
}

/** Copy a response header bag without hop-by-hop members. */
function responseHeaders(headers) {
  const drop = hopByHopHeaders(headers)
  const out = {}
  for (const [key, value] of Object.entries(headers)) {
    if (drop.has(key.toLowerCase())) continue
    if (value !== undefined) out[key] = value
  }
  return out
}

/** Send one small JSON body with no caching. */
function writeJson(res, status, value) {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  })
  res.end(body)
}

/**
 * Normalize the plugin config into an absolute http(s) upstream URL.
 * @param {unknown} config - Cordis entry config.
 * @returns {URL} the upstream root.
 */
export function resolveUpstream(config) {
  const raw = typeof config === 'string'
    ? config
    : config?.upstream ?? config?.hivePanelUrl ?? config?.baseUrl ?? config?.url
  if (raw === undefined || raw === null || raw === '') return new URL(DEFAULT_UPSTREAM)
  let url
  try {
    url = new URL(String(raw))
  } catch {
    throw new TypeError(`hive-panel: invalid upstream URL ${JSON.stringify(String(raw))}`)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new TypeError(`hive-panel: upstream must be http(s), got ${url.protocol}`)
  }
  return url
}

/**
 * Map one incoming DSH Web request path onto the upstream /api path.
 * @param {string | undefined} requestUrl - raw req.url (path plus query).
 * @param {string} basePath - upstream pathname without a trailing slash.
 * @returns {string | null} upstream path with query, or null when the path is outside the route.
 */
export function buildUpstreamPath(requestUrl, basePath = '') {
  const parsed = new URL(requestUrl ?? '/', 'http://hive-panel.local')
  const pathname = parsed.pathname
  if (pathname !== HIVE_API_PREFIX && !pathname.startsWith(`${HIVE_API_PREFIX}/`)) return null
  const suffix = pathname.slice(HIVE_API_PREFIX.length)
  return `${basePath}/api${suffix}${parsed.search}`
}

/**
 * Build the raw node:http handler registered under the prefix route.
 * @param {URL} upstream - absolute upstream root.
 * @param {{ timeoutMs?: number, log?: (message: string, error?: unknown) => void }} options - deadline and diagnostics.
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => void}
 */
export function createProxyHandler(upstream, options = {}) {
  const timeoutMs = Number.isSafeInteger(options.timeoutMs) && options.timeoutMs > 0
    ? options.timeoutMs
    : DEFAULT_TIMEOUT_MS
  const log = options.log ?? (() => {})
  const basePath = upstream.pathname.replace(/\/+$/, '')
  const transport = upstream.protocol === 'https:' ? https : http
  return function hivePanelProxy(req, res) {
    const targetPath = buildUpstreamPath(req.url, basePath)
    if (targetPath === null) {
      writeJson(res, 404, { error: 'not-found', path: req.url })
      return
    }
    let upstreamReq
    try {
      upstreamReq = transport.request({
        protocol: upstream.protocol,
        hostname: upstream.hostname,
        port: upstream.port || undefined,
        method: req.method,
        path: targetPath,
        headers: requestHeaders(req.headers, upstream),
        timeout: timeoutMs,
      }, (upstreamRes) => {
        const headers = responseHeaders(upstreamRes.headers)
        const status = upstreamRes.statusCode ?? 502
        if (typeof upstreamRes.statusMessage === 'string' && upstreamRes.statusMessage !== '') {
          res.writeHead(status, upstreamRes.statusMessage, headers)
        } else {
          res.writeHead(status, headers)
        }
        upstreamRes.pipe(res)
        upstreamRes.on('error', (error) => {
          log('upstream response error', error)
          res.destroy(error)
        })
      })
    } catch (error) {
      log('cannot create upstream request', error)
      writeJson(res, 502, {
        error: 'hive-panel-upstream-unavailable',
        upstream: upstream.origin,
        message: error instanceof Error ? error.message : String(error),
      })
      return
    }
    upstreamReq.on('timeout', () => {
      upstreamReq.destroy(new Error(`hive-panel upstream timed out after ${timeoutMs} ms`))
    })
    upstreamReq.on('error', (error) => {
      log('upstream request failed', error)
      if (res.headersSent) {
        res.destroy(error)
        return
      }
      writeJson(res, 502, {
        error: 'hive-panel-upstream-unavailable',
        upstream: upstream.origin,
        method: req.method,
        path: targetPath,
        message: error instanceof Error ? error.message : String(error),
      })
    })
    req.on('aborted', () => { upstreamReq.destroy() })
    res.on('close', () => {
      if (!res.writableEnded) upstreamReq.destroy()
    })
    req.pipe(upstreamReq)
  }
}

/**
 * Host plugin body: claim the prefix route for this fiber's lifetime.
 * @param {import('@deepseek-ai/cordis').Context} ctx - host context carrying webServer.
 * @param {unknown} config - optional entry config; see resolveUpstream.
 */
export function apply(ctx, config = {}) {
  const upstream = resolveUpstream(config)
  const timeoutMs = config?.timeoutMs
  const log = (message, error) => {
    try {
      if (typeof ctx?.logger?.warn === 'function') ctx.logger.warn(`[hive-panel] ${message}`, error)
      else if (error !== undefined) console.warn(`[hive-panel] ${message}`, error)
    } catch {
      // Diagnostics must never take the proxy down.
    }
  }
  const handler = createProxyHandler(upstream, { timeoutMs, log })
  ctx.effect(
    () => ctx.webServer.register({ kind: 'prefix', path: HIVE_API_PREFIX, handler }),
    'hive-panel: same-origin proxy route',
  )
}
