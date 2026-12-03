/**
 * Inline the shared board renderer into the browser bundle.
 *
 * hive-panel/public/panel.js is the one renderer: the standalone page mounts it
 * directly, and this bundle mounts the same file inside the right-Sidebar tab.
 * The copies in src/ are refreshed by scripts/sync-renderer.mjs so the build is
 * reproducible without reaching outside the package.
 */
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const template = read("src/client.template.js");
const renderer = read("src/panel.js").replace(/^export /gm, "");
const css = read("src/panel.css") + "\n" + read("src/theme.css");

const moduleCode = [
  "    /* ---- inlined from hive-panel/public/panel.js ---- */",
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
  "      var ref = React.useRef(null)",
  "      React.useEffect(function () {",
  "        ensureHivePanelCss()",
  "        var instance = HIVE_PANEL.mount(ref.current, {",
  "          snapshotUrl: HIVE_API_PREFIX + '/snapshot',",
  "          actionsUrl: HIVE_API_PREFIX + '/actions',",
  "          onError: function (error) { console.warn('[hive-panel]', error) },",
  "          t: params.hiveTranslate,",
  "          subscribeLocale: params.hiveLocaleSubscribe,",
  "        })",
  "        return function () { instance.destroy() }",
  "      }, [])",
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
