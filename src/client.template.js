/**
 * dsh-hive-panel - browser half.
 *
 * Loaded by dsh-client-modules as the package ./client bundle. The script only
 * registers a factory; the factory runs lazily and returns the Cordis plugin
 * object (apply, inject, name).
 *
 * Mount point: one entry of the `conversation.view` list slot. The slot is
 * Session-scoped and its `inject(sessionId)` callback receives the Session the
 * tab renders for; the tab body forwards that id to the renderer so every
 * request carries the one Session whose cwd the host executes in.
 *
 * Transport: same-origin, cookie-authenticated Connection Fetch route
 * `/api/hive` (GET snapshot/actions, POST action). No separate service, no
 * proxy port, no client-side cwd.
 *
 * Opening a worker's chat is a client navigation, not an HTTP route: the mount
 * option `openSession(sessionId)` is implemented below with the same
 * `ctx.uiWorkspace.openSession()` call the header's subagent catalog makes. A
 * host without that service receives no callback, so the renderer renders no
 * "Open agent chat" button.
 */
window.__ModuleLoader__.load({
  id: 'dsh-hive-panel',
  factory: (require) => {
    const React = require('react')

    const HIVE_PANEL_ID = 'dsh-hive-panel'
    const HIVE_API_PREFIX = '/api/hive'
    const HIVE_NS = 'hive-panel'

    /**
     * Resolve one optional client service without hard-depending on it, so the
     * panel still loads in profiles that do not mount workspace navigation.
     */
    function clientService(ctx, name) {
      return typeof ctx.get === 'function' ? ctx.get(name) : undefined;
    }

    /** Whether this host exposes the Workspace navigation API. */
    function canOpenSession(ctx) {
      const navigation = clientService(ctx, 'uiWorkspace');
      return navigation !== undefined && typeof navigation.openSession === 'function';
    }

    /**
     * Open the Session a Hive worker ran in. This mirrors one click on a row of
     * the conversation header's subagent catalog: the client selection changes
     * through ctx.uiWorkspace.openSession(target); there is no /session/<id>
     * route to push. A SubagentAddress carries the breadcrumb facts when the
     * catalog or Session list already knows the child; a bare id is enough
     * otherwise because the client resolves it against the host Session list.
     */
    function openSession(ctx, sessionId) {
      if (typeof sessionId !== 'string' || sessionId === '') return;
      const navigation = clientService(ctx, 'uiWorkspace');
      if (navigation === undefined || typeof navigation.openSession !== 'function') {
        console.warn('[hive-panel] uiWorkspace.openSession is unavailable; cannot open the worker chat');
        return;
      }
      const sessions = clientService(ctx, 'sessions');
      const address = typeof sessions?.subagentAddress === 'function'
        ? sessions.subagentAddress(sessionId)
        : undefined;
      try {
        navigation.openSession(address === undefined ? sessionId : address);
      } catch (error) {
        console.warn('[hive-panel] opening the worker Session failed:', error);
      }
    }

    /* __HIVE_PANEL_MODULE__ */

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
        // Session-scoped slot: this callback receives the Session id, which is
        // handed to the tab body as an injected prop.
        inject: (sessionId) => ({
          hiveSessionId: typeof sessionId === 'string' ? sessionId : '',
          hiveTranslate: t,
          hiveLocaleSubscribe: (listener) => ctx.locale.subscribe(listener),
          // Only a host with client navigation receives the callback, so the
          // renderer renders no chat button anywhere else (no disabled stub).
          ...(canOpenSession(ctx)
            ? { hiveOpenSession: (childSessionId) => { openSession(ctx, childSessionId) } }
            : {}),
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

    return { name, apply, inject, HIVE_PANEL_ID, HIVE_API_PREFIX }
  },
})
