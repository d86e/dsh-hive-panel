/**
 * dsh-hive-panel - browser half.
 *
 * Loaded by dsh-client-modules as the package ./client bundle. The script only
 * registers a factory; the factory runs lazily and returns the Cordis plugin
 * object (apply, inject, name).
 *
 * Mount point: a right-Sidebar tab type, through the public two-stage path in
 * @deepseek-ai/dsh-client-ui-sidebar-right:
 *   1. ctx.sidebarRightTabs.register({ id, kind, title, guide })
 *   2. ctx.slots.inject('sidebar.right.pane.tab', () =>
 *        ctx.slots.register({ name: 'sidebar.right.pane.tab', key: id }, Body))
 * Then ctx.sidebarRight.openTab(kind) opens the page once a Session is mounted.
 */
window.__ModuleLoader__.load({
  id: 'dsh-hive-panel',
  factory: (require) => {
    const React = require('react')

    const HIVE_PANEL_ID = 'dsh-hive-panel'
    const HIVE_PANEL_KIND = 'hive-panel'
    const HIVE_API_PREFIX = '/hive-panel/api'
    const HIVE_NS = 'hive-panel'
    const TITLE = 'Hive'
    const h = React.createElement

    function describe(value) {
      if (value === undefined || value === null || value === '') return ''
      if (typeof value === 'string') return value
      try {
        return JSON.stringify(value)
      } catch {
        return String(value)
      }
    }

    /* __HIVE_PANEL_MODULE__ */

    function HivePanelBody() {
      const [probe, setProbe] = React.useState({
        phase: 'loading',
        detail: 'GET ' + HIVE_API_PREFIX + '/snapshot',
        status: null,
        payload: null,
      })
      const [attempt, setAttempt] = React.useState(0)

      React.useEffect(() => {
        const controller = new AbortController()
        let active = true
        setProbe((current) => ({
          ...current,
          phase: 'loading',
          detail: 'GET ' + HIVE_API_PREFIX + '/snapshot',
          status: null,
        }))
        fetch(HIVE_API_PREFIX + '/snapshot', {
          method: 'GET',
          headers: { accept: 'application/json' },
          signal: controller.signal,
        })
          .then(async (response) => {
            const text = await response.text()
            let payload = null
            try {
              payload = text === '' ? null : JSON.parse(text)
            } catch {
              payload = text.slice(0, 2000)
            }
            if (!active) return
            setProbe({
              phase: response.ok ? 'ok' : 'error',
              detail: response.ok
                ? 'same-origin proxy reachable'
                : 'upstream answered HTTP ' + String(response.status),
              status: response.status,
              payload,
            })
          })
          .catch((error) => {
            if (!active || (error && error.name === 'AbortError')) return
            setProbe({
              phase: 'error',
              detail: error instanceof Error ? error.message : String(error),
              status: null,
              payload: null,
            })
          })
        return () => {
          active = false
          controller.abort()
        }
      }, [attempt])

      const accent = probe.phase === 'ok'
        ? 'var(--dsw-alias-state-success-primary, #1a7f37)'
        : probe.phase === 'error'
          ? 'var(--dsw-alias-state-error-primary, #cf222e)'
          : 'var(--dsw-alias-label-tertiary, #8b949e)'
      const label = probe.phase === 'ok' ? 'CONNECTED' : probe.phase === 'error' ? 'OFFLINE' : 'CONNECTING'

      return h('div', {
        'data-hive-panel': '',
        style: {
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
          height: '100%',
          minHeight: 0,
          padding: '16px',
          overflow: 'auto',
          color: 'var(--dsw-alias-label-primary, #1f2328)',
          fontSize: '13px',
          lineHeight: '1.45',
        },
      }, [
        h('div', {
          key: 'head',
          style: { display: 'flex', alignItems: 'center', gap: '10px' },
        }, [
          h('span', {
            key: 'mark',
            'aria-hidden': 'true',
            style: {
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '26px',
              height: '26px',
              flex: 'none',
              borderRadius: '8px',
              background: 'linear-gradient(135deg, #f2b705, #d97706)',
              color: '#1f2328',
              fontWeight: '700',
              fontSize: '14px',
            },
          }, 'H'),
          h('div', { key: 'title', style: { display: 'flex', flexDirection: 'column', minWidth: 0 } }, [
            h('span', { key: 't', style: { fontWeight: '600', fontSize: '14px' } }, TITLE),
            h('span', {
              key: 's',
              style: { color: 'var(--dsw-alias-label-tertiary, #8b949e)', fontSize: '11px' },
            }, 'route /hive-panel/api'),
          ]),
          h('span', {
            key: 'badge',
            style: {
              marginLeft: 'auto',
              flex: 'none',
              padding: '2px 8px',
              borderRadius: '999px',
              border: '1px solid ' + accent,
              color: accent,
              fontSize: '10px',
              fontWeight: '700',
              letterSpacing: '0.04em',
            },
          }, label),
        ]),
        h('div', {
          key: 'ok',
          'data-hive-panel-ok': '',
          style: {
            padding: '12px',
            borderRadius: '10px',
            border: '1px solid var(--dsw-alias-border-l1, #d0d7de)',
            background: 'var(--dsw-alias-bg-l1, #f6f8fa)',
            fontWeight: '600',
            fontFamily: 'var(--dsh-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace)',
          },
        }, 'hive panel: ok'),
        h('div', {
          key: 'status',
          style: { display: 'flex', flexDirection: 'column', gap: '4px' },
        }, [
          h('div', { key: 'd', style: { color: 'var(--dsw-alias-label-secondary, #57606a)' } }, probe.detail),
          probe.status === null
            ? null
            : h('div', {
              key: 'code',
              style: { color: 'var(--dsw-alias-label-tertiary, #8b949e)', fontSize: '11px' },
            }, 'HTTP ' + String(probe.status)),
        ]),
        probe.payload === null
          ? null
          : h('pre', {
            key: 'payload',
            style: {
              margin: 0,
              padding: '10px',
              maxHeight: '260px',
              overflow: 'auto',
              borderRadius: '8px',
              border: '1px solid var(--dsw-alias-border-l1, #d0d7de)',
              background: 'var(--dsw-alias-bg-l2, #ffffff)',
              color: 'var(--dsw-alias-label-secondary, #57606a)',
              fontSize: '11px',
              lineHeight: '1.4',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
            },
          }, describe(probe.payload)),
        h('div', {
          key: 'actions',
          style: { display: 'flex', alignItems: 'center', gap: '8px', marginTop: 'auto' },
        }, [
          h('button', {
            key: 'retry',
            type: 'button',
            onClick: () => { setAttempt((value) => value + 1) },
            style: {
              appearance: 'none',
              border: '1px solid var(--dsw-alias-border-l1, #d0d7de)',
              borderRadius: '8px',
              background: 'var(--dsw-alias-bg-l1, #f6f8fa)',
              color: 'inherit',
              cursor: 'pointer',
              font: 'inherit',
              fontSize: '12px',
              padding: '5px 10px',
            },
          }, 'Reconnect'),
          h('span', {
            key: 'hint',
            style: { color: 'var(--dsw-alias-label-tertiary, #8b949e)', fontSize: '11px' },
          }, 'GET/POST ' + HIVE_API_PREFIX + '/* -> 127.0.0.1:7717/api/*'),
        ]),
      ])
    }

    // The slot config declares the dictionary namespace and passes the bound
    // translate plus the locale subscription down to the imperative renderer.
    // The renderer re-renders on every subscription call, so switching the
    // language in Settings updates the open tab without a remount or reload.
    function registerView(ctx, t) {
      return ctx.slots.inject('conversation.view', () => ctx.slots.register({
        name: 'conversation.view',
        id: HIVE_PANEL_ID,
        order: 20,
        locale: HIVE_NS,
        label: () => t('view.label'),
        inject: () => ({
          hiveTranslate: t,
          hiveLocaleSubscribe: (listener) => ctx.locale.subscribe(listener),
        }),
      }, HivePanelMount))
    }

    const name = 'hive-panel'
    const inject = ['slots', 'locale']

    function apply(ctx) {
      // Dictionaries ride the plugin effect so unload removes them. The tab
      // label and every panel string resolve through the bound translate,
      // which reads the active locale at call time.
      ctx.effect(() => ctx.locale.register(HIVE_NS, HIVE_PANEL.messages), 'hive-panel: dictionaries')
      const t = ctx.locale.bind(HIVE_NS)
      ctx.effect(() => registerView(ctx, t), 'hive-panel: conversation view tab')
    }

    return { name, apply, inject, HIVE_PANEL_ID, HIVE_PANEL_KIND }
  },
})