/**
 * Inline the shared board renderer into the browser bundle.
 *
 * src/panel.js is the one renderer: the standalone hive-panel page mounts it
 * directly, and this bundle mounts the same file inside the DSH Conversation
 * view slot. The build injects the same-origin transport URLs:
 *
 *   snapshotUrl: /api/hive?op=snapshot&sessionId=<id>
 *   actionsUrl:  /api/hive?op=action&name={name}&sessionId=<id>
 *
 * The renderer substitutes {name} with the validated action name, so no shell
 * or URL string is ever composed by the browser.
 */
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const template = read("src/client.template.js");
const renderer = read("src/panel.js").replace(/^export /gm, "");
const css = read("src/panel.css") + "\n" + read("src/theme.css");

const moduleCode = [
  "    /* ---- inlined from src/panel.js ---- */",
  "    var HIVE_PANEL = (function () {",
  renderer,
  "      return { mount: mount, renderModel: renderModel, messages: messages }",
  "    })()",
  "    var HIVE_PANEL_CSS = " + JSON.stringify(css),
  "    function ensureHivePanelCss() {",
  "      if (typeof document === 'undefined') return",
  "      if (document.querySelector('style[data-hive-panel-css]') !== null) return",
  "      var tag = document.createElement('style')",
  "      tag.setAttribute('data-hive-panel-css', '')",
  "      tag.textContent = HIVE_PANEL_CSS",
  "      document.head.appendChild(tag)",
  "    }",
  "    function HivePanelMount(props) {",
  "      var params = props || {}",
  "      // The conversation.view slot inject() hands us the Session id; the",
  "      // standard session prop is a fallback so a slot change cannot lose it.",
  "      var sessionId = typeof params.hiveSessionId === 'string' && params.hiveSessionId !== ''",
  "        ? params.hiveSessionId",
  "        : (typeof params.sessionId === 'string' ? params.sessionId : '')",
  "      // Query-less routes need '?'; /api/hive already has one. The old '&' suffix",
  "      // made /api/status into /api/status&sessionId=... (plain 404).",
  "      var sessionQuery = sessionId === '' ? '' : 'sessionId=' + encodeURIComponent(sessionId)",
  "      var queryPrefix = sessionQuery === '' ? '' : '?' + sessionQuery",
  "      var suffix = sessionQuery === '' ? '' : '&' + sessionQuery",
  "      var ref = React.useRef(null)",
  "      React.useEffect(function () {",
  "        ensureHivePanelCss()",
  "        var instance = HIVE_PANEL.mount(ref.current, {",
  "          snapshotUrl: HIVE_API_PREFIX + '?op=snapshot' + suffix,",
  "          // All reads use the legacy /api/hive?op=... transport by default.",
  "          statusUrl: HIVE_API_PREFIX + '?op=status' + suffix,",
  "          legacyBatchUrl: HIVE_API_PREFIX + '?op=batch' + suffix,",
  "          batchUrl: HIVE_API_PREFIX + '?op=batch' + suffix,",
  "          actionsUrl: HIVE_API_PREFIX + '?op=action&name={name}' + suffix,",
  "          tasksUrl: HIVE_API_PREFIX + '?op=tasks' + suffix,",
  "          taskUrl: HIVE_API_PREFIX + '?op=task&id={id}' + suffix,",
  "          legacyEventsUrl: HIVE_API_PREFIX + '?op=events' + suffix,",
  "          eventsUrl: HIVE_API_PREFIX + '?op=events' + suffix,",
  "          onError: function (error) { console.warn('[hive-panel]', error) },",
  "          t: params.hiveTranslate,",
  "          subscribeLocale: params.hiveLocaleSubscribe,",
  "          // Optional: the client half only supplies this when the host",
  "          // exposes workspace navigation (ctx.uiWorkspace.openSession).",
  "          openSession: typeof params.hiveOpenSession === 'function' ? params.hiveOpenSession : undefined,",
  "        })",
  "        return function () { instance.destroy() }",
  "      }, [sessionId])",
  "      return React.createElement('div', { ref: ref, style: { height: '100%', minHeight: '240px', overflow: 'auto' } })",
  "    }",
  "    /* ---- end of inlined renderer ---- */",
].join("\n");

if (!template.includes("/* __HIVE_PANEL_MODULE__ */")) {
  console.error("client.template.js is missing the __HIVE_PANEL_MODULE__ marker");
  process.exit(1);
}

const out = template.replace("/* __HIVE_PANEL_MODULE__ */", moduleCode);
fs.writeFileSync(path.join(root, "lib/client.js"), out);
console.log("built lib/client.js (" + out.split("\n").length + " lines)");
