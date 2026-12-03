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

        /* ---- inlined from hive-panel/public/panel.js ---- */
    var HIVE_PANEL = (function () {
// Hive panel — zero-dependency ESM renderer for hive-panel 0.3.2 snapshots.
// User-provided values are always written with textContent; no raw HTML is assigned.
//
// Visible copy is translated through the built-in \`messages\` dictionaries
// (en / zh) and, when a host provides one, a \`t(key)\` translate function.
// Hosts can hot-swap languages by calling \`subscribeLocale\` and re-rendering.

const LANE_ORDER = Object.freeze(["pending", "claimed", "done", "blocked", "failed"]);
const MAX_EVENTS = 80;
const DEFAULT_SNAPSHOT_URL = "/api/snapshot";
const DEFAULT_ACTIONS_URL = "/api/actions";
const DEFAULT_INTERVAL_MS = 3000;

const CARD_ACTIONS = Object.freeze({
  pending: Object.freeze(["claim"]),
  claimed: Object.freeze(["done", "fail"]),
  done: Object.freeze([]),
  blocked: Object.freeze(["retry"]),
  failed: Object.freeze(["retry"]),
});

const ACTION_META = Object.freeze({
  freeze: { labelKey: "action.freeze", helpKey: "help.action.freeze", paramsKey: "help.params.mode" },
  unfreeze: { labelKey: "action.unfreeze", helpKey: "help.action.unfreeze", paramsKey: "help.params.mode" },
  add: { labelKey: "action.add", helpKey: "help.action.add", paramsKey: "help.params.add" },
  plan: { labelKey: "action.plan", helpKey: "help.action.plan", paramsKey: "help.params.plan" },
  run: { labelKey: "action.run", helpKey: "help.action.run", paramsKey: "help.params.run" },
  learn: { labelKey: "action.learn", helpKey: "help.action.learn", paramsKey: "help.params.learn" },
  recall: { labelKey: "action.recall", helpKey: "help.action.recall", paramsKey: "help.params.recall" },
  commit: { labelKey: "action.commit", helpKey: "help.action.commit", paramsKey: "help.params.commit" },
  claim: { labelKey: "action.claim", helpKey: "help.action.claim", paramsKey: "help.params.claim" },
  done: { labelKey: "action.done", helpKey: "help.action.done", paramsKey: "help.params.done" },
  fail: { labelKey: "action.fail", helpKey: "help.action.fail", paramsKey: "help.params.fail" },
  retry: { labelKey: "action.retry", helpKey: "help.action.retry", paramsKey: "help.params.retry" },
});

const MIN_PLAN_CARDS = 1;

const PANEL_STYLES = `.hive { position: relative; }

.hive-action-group {
  display: flex;
  flex: 1 1 auto;
  flex-wrap: nowrap;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  min-width: 0;
  max-width: 100%;
  margin-left: auto;
}

.hive-actions {
  display: flex;
  flex: 0 1 auto;
  flex-wrap: nowrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
  max-width: 100%;
  margin-left: 0;
  overflow-x: auto;
  overflow-y: hidden;
  overscroll-behavior-x: contain;
  scrollbar-color: var(--hive-line, #232b38) transparent;
  scrollbar-width: thin;
}

.hive-actions > .hive-btn {
  flex: 0 0 auto;
  white-space: nowrap;
}

.hive-freeze-slot:empty { display: none; }

.hive-freeze-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  padding: 6px 12px;
  border-bottom: 1px solid color-mix(in srgb, var(--hive-warn) 45%, var(--hive-line, #232b38));
  background: color-mix(in srgb, var(--hive-warn) 10%, transparent);
  color: var(--hive-warn);
  font-size: 11px;
  line-height: 1.5;
}

.hive-freeze-text { flex: 1 1 160px; min-width: 0; }

.hive-freeze-banner .hive-btn {
  flex: 0 0 auto;
  padding: 3px 8px;
  border-color: color-mix(in srgb, var(--hive-warn) 45%, var(--hive-line, #232b38));
  background: color-mix(in srgb, var(--hive-warn) 12%, transparent);
  color: var(--hive-warn);
  font-size: 10.5px;
}

.hive-help-trigger {
  flex: 0 0 auto;
  min-width: 28px;
  padding-inline: 8px;
  font-weight: 700;
}

.hive-overlay { position: absolute; inset: 0; z-index: 2147483000; }
.hive-help-scrim { background: transparent; }
.hive-dialog-scrim {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px;
  background: rgb(0 0 0 / 45%);
}

.hive-help {
  position: absolute;
  z-index: 2147483001;
  top: 58px;
  right: 12px;
  width: min(360px, calc(100% - 24px));
  max-height: min(70vh, 560px);
  overflow: auto;
  padding: 12px;
  border: 1px solid var(--hive-line, #232b38);
  border-radius: 12px;
  background: color-mix(in srgb, var(--hive-bg, #0b0f17) 97%, var(--hive-fg, #e6edf3) 3%);
  color: var(--hive-fg, #e6edf3);
  box-shadow: 0 18px 48px rgb(0 0 0 / 38%);
  scrollbar-color: var(--hive-line, #232b38) transparent;
  scrollbar-width: thin;
  color-scheme: dark;
}

.hive-help-head, .hive-dialog-head, .hive-toast-head { display: flex; align-items: flex-start; gap: 8px; }
.hive-help-title, .hive-dialog-title { margin: 0; overflow-wrap: anywhere; font-size: 13px; font-weight: 650; line-height: 1.4; }
.hive-help-title { padding-top: 3px; }
.hive-help-head .hive-btn-ghost, .hive-dialog-head .hive-btn-ghost, .hive-toast-head .hive-btn-ghost { flex: 0 0 auto; margin-left: auto; }

.hive-help-section { margin-top: 12px; color: var(--hive-fg-faint); font-size: 9.5px; font-weight: 650; letter-spacing: 0.1em; text-transform: uppercase; }
.hive-help-action { padding: 7px 0; border-bottom: 1px solid color-mix(in srgb, var(--hive-line, #232b38) 70%, transparent); }
.hive-help-action:last-of-type { border-bottom: 0; }
.hive-help-name { color: var(--hive-fg, #e6edf3); font-size: 11.5px; font-weight: 600; }
.hive-help-desc { margin-top: 2px; color: var(--hive-fg-soft); font-size: 11px; line-height: 1.5; }
.hive-help-params { margin-top: 3px; overflow-wrap: anywhere; color: var(--hive-fg-faint); font-family: var(--hive-mono); font-size: 10px; line-height: 1.5; }
.hive-help-actionrow { margin-top: 7px; }
.hive-help-note {
  margin-top: 10px;
  padding: 7px 8px;
  border: 1px solid color-mix(in srgb, var(--hive-warn) 40%, transparent);
  border-radius: 6px;
  background: color-mix(in srgb, var(--hive-warn) 10%, transparent);
  color: var(--hive-warn);
  font-size: 11px;
  line-height: 1.5;
}
.hive-help-hint { margin-top: 10px; color: var(--hive-fg-faint); font-size: 10px; line-height: 1.5; }

.hive-dialog {
  display: flex;
  flex-direction: column;
  width: min(560px, 100%);
  max-height: 100%;
  overflow: hidden;
  border: 1px solid var(--hive-line, #232b38);
  border-radius: 12px;
  background: color-mix(in srgb, var(--hive-bg, #0b0f17) 97%, var(--hive-fg, #e6edf3) 3%);
  color: var(--hive-fg, #e6edf3);
  box-shadow: 0 24px 70px rgb(0 0 0 / 52%);
  color-scheme: dark;
}
.hive-dialog-head { flex: 0 0 auto; padding: 12px 14px; border-bottom: 1px solid var(--hive-line, #232b38); }
.hive-dialog-head-title { min-width: 0; }
.hive-dialog-eyebrow { margin-bottom: 2px; color: var(--hive-fg-faint); font-family: var(--hive-mono); font-size: 9.5px; letter-spacing: 0.06em; text-transform: uppercase; }
.hive-dialog-body { display: flex; flex: 1 1 auto; flex-direction: column; gap: 10px; min-height: 0; padding: 14px; overflow: auto; scrollbar-color: var(--hive-line, #232b38) transparent; scrollbar-width: thin; }
.hive-dialog-foot { display: flex; flex: 0 0 auto; flex-wrap: wrap; justify-content: flex-end; gap: 6px; padding: 10px 14px; border-top: 1px solid var(--hive-line, #232b38); }

.hive-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.hive-field-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-end; }
.hive-field-row .hive-field { flex: 1 1 220px; }
.hive-field-row .hive-field.is-narrow { flex: 0 0 110px; }
.hive-field-label { color: var(--hive-fg-soft); font-size: 10px; font-weight: 600; letter-spacing: 0.04em; }
.hive-field-hint { color: var(--hive-fg-faint); font-size: 10px; line-height: 1.4; }
.hive-input, .hive-textarea {
  width: 100%;
  padding: 6px 8px;
  border: 1px solid var(--hive-line, #232b38);
  border-radius: 7px;
  background: var(--hive-bg, #0b0f17);
  color: var(--hive-fg, #e6edf3);
  font: inherit;
  font-size: 12px;
  line-height: 1.45;
}
.hive-textarea { min-height: 76px; resize: vertical; }
.hive-input:focus-visible, .hive-textarea:focus-visible { outline: 2px solid var(--hive-accent, #58c4dc); outline-offset: 1px; }

.hive-plan-preview-head { display: flex; align-items: baseline; gap: 6px; color: var(--hive-fg-soft); font-size: 10px; font-weight: 650; letter-spacing: 0.08em; text-transform: uppercase; }
.hive-plan-count { color: var(--hive-fg-faint); font-family: var(--hive-mono); font-weight: 400; letter-spacing: 0; }
.hive-plan-list { display: flex; flex-direction: column; gap: 6px; }
.hive-plan-item { padding: 8px 9px; border: 1px solid var(--hive-line, #232b38); border-radius: 8px; background: var(--hive-surface); }
.hive-plan-item-title { overflow-wrap: anywhere; font-size: 12px; font-weight: 600; line-height: 1.35; }
.hive-plan-key { margin-left: 6px; color: var(--hive-fg-faint); font-family: var(--hive-mono); font-size: 9.5px; font-weight: 400; }
.hive-plan-meta { margin-top: 3px; overflow-wrap: anywhere; color: var(--hive-fg-soft); font-size: 10.5px; line-height: 1.5; }
.hive-plan-chips { display: flex; flex-wrap: wrap; gap: 3px; margin-top: 5px; }
.hive-plan-chip { max-width: 100%; overflow: hidden; padding: 1px 5px; border: 1px solid var(--hive-line, #232b38); border-radius: 4px; background: var(--hive-surface-strong); color: var(--hive-fg-soft); font-family: var(--hive-mono); font-size: 9.5px; text-overflow: ellipsis; white-space: nowrap; }
.hive-plan-empty, .hive-plan-hint { color: var(--hive-fg-faint); font-size: 10.5px; line-height: 1.5; }
.hive-plan-error { padding: 8px 9px; border-left: 2px solid var(--hive-danger); border-radius: 0 5px 5px 0; background: color-mix(in srgb, var(--hive-danger) 10%, transparent); color: color-mix(in srgb, var(--hive-danger) 82%, var(--hive-fg, #e6edf3)); font-family: var(--hive-mono); font-size: 10.5px; line-height: 1.5; overflow-wrap: anywhere; white-space: pre-wrap; }
.hive-plan-error:empty { display: none; }
.hive-plan-raw { max-height: 180px; margin: 0; padding: 8px; overflow: auto; border: 1px solid var(--hive-line, #232b38); border-radius: 6px; background: var(--hive-surface); color: var(--hive-fg-soft); font-family: var(--hive-mono); font-size: 10px; line-height: 1.5; white-space: pre-wrap; }

.hive-toast {
  position: absolute;
  z-index: 2147483002;
  right: 12px;
  bottom: 12px;
  width: min(380px, calc(100% - 24px));
  max-height: min(42vh, 340px);
  overflow: auto;
  padding: 9px 11px;
  border: 1px solid color-mix(in srgb, var(--hive-danger) 45%, var(--hive-line, #232b38));
  border-left: 3px solid var(--hive-danger);
  border-radius: 8px;
  background: color-mix(in srgb, var(--hive-bg, #0b0f17) 96%, var(--hive-fg, #e6edf3) 4%);
  color: var(--hive-fg, #e6edf3);
  box-shadow: 0 16px 40px rgb(0 0 0 / 38%);
  scrollbar-color: var(--hive-line, #232b38) transparent;
  scrollbar-width: thin;
  color-scheme: dark;
}
.hive-toast.is-success { border-color: color-mix(in srgb, var(--hive-ok) 45%, var(--hive-line, #232b38)); border-left-color: var(--hive-ok); }
.hive-toast-title { padding-top: 1px; font-size: 11.5px; font-weight: 650; }
.hive-toast-title.is-error { color: var(--hive-danger); }
.hive-toast-title.is-success { color: var(--hive-ok); }
.hive-toast-detail { margin-top: 3px; overflow-wrap: anywhere; color: var(--hive-fg-soft); font-family: var(--hive-mono); font-size: 10px; line-height: 1.5; white-space: pre-wrap; }

.hive-main {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.hive-board {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  container: hiveboard / inline-size;
}

.hive-stage {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.hive-agents-strip {
  display: flex;
  flex: 0 0 auto;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
  padding: 7px 12px;
  border-bottom: 1px solid var(--hive-line, #232b38);
  background: color-mix(in srgb, var(--hive-fg, #e6edf3) 1.5%, transparent);
}

.hive-strip-label {
  color: var(--hive-fg-soft);
  font-size: 9.5px;
  font-weight: 650;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

.hive-agents-strip .hive-count { margin-left: 0; }

.hive-agent-pills {
  display: flex;
  flex: 1 1 auto;
  flex-wrap: wrap;
  gap: 5px;
  min-width: 0;
}

.hive-agent-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  padding: 2px 8px;
  border: 1px solid var(--hive-line, #232b38);
  border-radius: 999px;
  background: var(--hive-surface);
  color: var(--hive-fg, #e6edf3);
  font: inherit;
  font-size: 10.5px;
  line-height: 1.6;
  cursor: pointer;
}

.hive-agent-pill:hover {
  border-color: color-mix(in srgb, var(--hive-accent, #58c4dc) 50%, var(--hive-line, #232b38));
  background: var(--hive-surface-hover);
}

.hive-agent-pill:focus-visible {
  outline: 2px solid var(--hive-accent, #58c4dc);
  outline-offset: 1px;
}

.hive-agent-pill-name {
  max-width: 150px;
  overflow: hidden;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hive-agent-pill .hive-dot {
  width: 6px;
  height: 6px;
}

.hive-agent-pill-task {
  max-width: 160px;
  overflow: hidden;
  color: var(--hive-fg-soft);
  font-family: var(--hive-mono);
  font-size: 9.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hive-agents-empty {
  color: var(--hive-fg-faint);
  font-size: 10.5px;
}

.hive-stage-chips {
  display: flex;
  flex: 0 0 auto;
  flex-wrap: wrap;
  gap: 5px;
  padding: 8px 10px 0;
}

.hive-stage-chip {
  appearance: none;
  padding: 2px 8px;
  border: 1px solid var(--hive-line, #232b38);
  border-radius: 999px;
  background: var(--hive-surface);
  color: var(--hive-fg-soft);
  font: inherit;
  font-size: 10.5px;
  line-height: 1.6;
  cursor: pointer;
  white-space: nowrap;
}

.hive-stage-chip:hover {
  border-color: color-mix(in srgb, var(--hive-accent, #58c4dc) 50%, var(--hive-line, #232b38));
}

.hive-stage-chip.is-active {
  border-color: color-mix(in srgb, var(--hive-accent, #58c4dc) 55%, transparent);
  background: var(--hive-accent-soft);
  color: var(--hive-accent, #58c4dc);
}

.hive-stage-chip:focus-visible {
  outline: 2px solid var(--hive-accent, #58c4dc);
  outline-offset: 1px;
}

.hive-lanes {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  min-height: 0;
  padding: 10px;
  overflow-x: hidden;
  overflow-y: auto;
}

.hive-lane {
  display: contents;
}

.hive-lane-head {
  display: none;
}

.hive-lane-cards {
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  gap: 7px;
  min-width: 0;
  min-height: 0;
  padding: 0;
  overflow: visible;
}

.hive-card {
  width: 100%;
  min-width: 0;
}

.hive-filter-empty {
  display: none;
  flex: 0 0 auto;
  padding: 16px 10px;
  color: var(--hive-fg-faint);
  font-size: 11px;
  text-align: center;
}

.hive-filter-empty.is-visible { display: block; }

.hive-events-drawer {
  flex: 0 0 auto;
  min-width: 0;
  border-top: 1px solid var(--hive-line, #232b38);
  background: color-mix(in srgb, var(--hive-fg, #e6edf3) 1.5%, transparent);
}

.hive-events-toggle {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  padding: 6px 12px;
  border: 0;
  background: transparent;
  color: var(--hive-fg-soft);
  font: inherit;
  font-size: 10px;
  font-weight: 650;
  letter-spacing: 0.12em;
  line-height: 1.6;
  text-align: left;
  text-transform: uppercase;
  cursor: pointer;
}

.hive-events-toggle:hover { background: var(--hive-surface); }

.hive-events-toggle:focus-visible {
  outline: 2px solid var(--hive-accent, #58c4dc);
  outline-offset: -2px;
}

.hive-events-title { min-width: 0; }

.hive-events-count {
  margin-left: auto;
  color: var(--hive-fg-faint);
  font-family: var(--hive-mono);
  font-size: 10px;
  font-weight: 400;
  letter-spacing: 0;
}

.hive-events-caret {
  color: var(--hive-fg-faint);
  font-size: 10px;
}

.hive-event-list {
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  gap: 4px;
  max-height: none;
  min-height: 0;
  padding: 0 10px 9px;
  overflow: visible;
}

.hive-events-drawer.is-open .hive-event-list {
  max-height: 38vh;
  overflow-x: hidden;
  overflow-y: auto;
}

.hive-events-drawer.is-open .hive-events-toggle {
  color: var(--hive-fg, #e6edf3);
}

@container hiveboard (max-width: 899px) {
  .hive-lane.is-empty,
  .hive-lane.is-filtered-out { display: none; }

  .hive-hint { display: none; }
}

@container hiveboard (min-width: 900px) {
  .hive-stage-chips { display: none; }
  .hive-filter-empty,
  .hive-filter-empty.is-visible { display: none; }
  .hive-lanes {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    align-items: stretch;
    gap: 9px;
    overflow: hidden;
  }
  .hive-lane {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }
  .hive-lane-head { display: flex; }
  .hive-lane-cards {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    gap: 7px;
    padding: 7px;
    overflow-x: hidden;
    overflow-y: auto;
  }
  .hive-hint { display: inline; }
}

@media (max-width: 520px) {
  .hive-dialog-scrim { padding: 8px; }
  .hive-dialog-foot { justify-content: stretch; }
  .hive-dialog-foot .hive-btn { flex: 1 1 auto; }
  .hive-help { right: 8px; width: calc(100% - 16px); max-height: 66vh; }
  .hive-toast { right: 8px; bottom: 8px; width: calc(100% - 16px); }
}`;

const LANE_LABEL_KEYS = Object.freeze({
  pending: "lane.pending",
  claimed: "lane.claimed",
  done: "lane.done",
  blocked: "lane.blocked",
  failed: "lane.failed",
});

/**
 * Built-in dictionaries. The panel defaults to English; hosts that own a
 * locale service should reuse these (or pass a \`t\` bound to their own copy).
 * Both dictionaries carry the same key set.
 */
const messages = Object.freeze({
  en: Object.freeze({
    "view.label": "Hive",
    "actions.aria": "board actions",
    "action.add": "New task",
    "action.claim": "claim",
    "action.commit": "commit",
    "action.done": "done",
    "action.fail": "fail",
    "action.freeze": "freeze",
    "action.learn": "learn",
    "action.modeTitle": "Toggle board mode",
    "action.recall": "recall",
    "action.retry": "retry",
    "action.run": "run round",
    "action.unfreeze": "unfreeze",
    "pane.agents": "agents",
    "pane.board": "board",
    "pane.events": "events",
    "board.hint": "5 lanes",
    "board.filtersAria": "Filter by state",
    "board.all": "all",
    "board.showAll": "Show all tasks",
    "board.filterChip": "Show {lane} tasks ({count})",
    "board.emptyFilter": "No tasks in this state.",
    "lane.pending": "pending",
    "lane.claimed": "claimed",
    "lane.done": "done",
    "lane.blocked": "blocked",
    "lane.failed": "failed",
    "mode.free": "free",
    "mode.freeze": "freeze",
    "mode.free.help": "Free: anyone can claim tasks.",
    "mode.freeze.help": "Freeze: only tasks tagged fix can be claimed; use this while the pipeline is red.",
    "mode.freeze.banner": "Frozen: only tasks tagged fix can be claimed.",
    "mode.title": "mode:",
    "stats.cards": "tasks",
    "stats.oldest": "oldest",
    "stats.byRoleTitle": "by role: ",
    "status.actionFailed": "action failed",
    "status.disconnected": "disconnected",
    "agents.empty": "No agents on the board.",
    "agents.openAria": "Open agent",
    "agent.idle": "idle",
    "agent.task": "task",
    "agent.unknown": "unknown",
    "agent.seen": "seen",
    "card.untitled": "(untitled)",
    "card.noId": "no id",
    "card.openAria": "Open task",
    "card.role": "role",
    "card.owner": "owner",
    "drawer.actionOutput": "action output",
    "drawer.close": "close",
    "drawer.closeAria": "Close details",
    "drawer.output": "output",
    "drawer.noOutput": "(no output)",
    "drawer.cardAria": "Task",
    "drawer.cardActions": "task actions",
    "drawer.noActions": "No actions for this state.",
    "drawer.readOnly": "Read-only: writable=false.",
    "drawer.rawJson": "raw json",
    "events.empty": "No events yet.",
    "events.showAll": "Show all events",
    "events.collapse": "Collapse events",
    "event.unknown": "event",
    "prompt.newTitle": "New task title",
    "prompt.role": "Role",
    "prompt.scope": "Scope (comma separated, optional)",
    "prompt.after": "After task ids (comma separated, optional)",
    "prompt.lessonScope": "Lesson scope",
    "prompt.lessonText": "Lesson text",
    "prompt.recallScope": "Recall scope",
    "prompt.commitMessage": "Commit message",
    "prompt.paths": "Paths (comma separated, optional)",
    "prompt.claimAgent": "Claim as agent",
    "prompt.commitSha": "Commit sha (optional)",
    "prompt.failReason": "Failure reason",
    "action.plan": "Give the Queen a goal",
    "help.open": "What these buttons do",
    "menu.open": "More actions and help",
    "help.title": "Button guide",
    "help.aria": "Action guide",
    "help.close": "close",
    "help.closeAria": "Close the button guide",
    "help.board": "board actions",
    "help.tasks": "task actions",
    "help.params": "Parameters: ",
    "help.readOnly": "The panel started read-only; add --write to show the write-action buttons.",
    "help.hint": "Open a task to see the actions for that task.",
    "help.action.freeze": "Freeze: nobody can claim new tasks except tasks tagged fix.",
    "help.action.unfreeze": "Unfreeze: agents can claim pending tasks again.",
    "help.action.add": "New task: create a pending task with a role and file scope.",
    "help.action.plan": "Give the Queen a goal: split a goal into tasks, preview the plan, then write it to the board.",
    "help.action.run": "Run a round: let hive-runner claim tasks in this repo until the concurrency limit or budget runs out.",
    "help.action.learn": "Learn: store a lesson for a scope so later agents can recall it.",
    "help.action.recall": "Recall: read the lessons stored for a scope.",
    "help.action.commit": "Commit: commit the selected paths with a message.",
    "help.action.claim": "Claim: lease a pending task for an agent.",
    "help.action.done": "Done: mark a claimed task complete, optionally with a commit sha.",
    "help.action.fail": "Fail: mark a claimed task failed and record the reason.",
    "help.action.retry": "Retry: put a failed or blocked task back in the queue.",
    "help.params.mode": "mode, reason",
    "help.params.add": "title, role, scope[], after[]",
    "help.params.plan": "goal, maxCards",
    "help.params.run": "concurrency = 3, timeout = 15m",
    "help.params.learn": "scope, text",
    "help.params.recall": "scope",
    "help.params.commit": "message, set[]",
    "help.params.claim": "id, agent",
    "help.params.done": "id, sha?",
    "help.params.fail": "id, reason",
    "help.params.retry": "id",
    "plan.dialogTitle": "Give the Queen a goal",
    "plan.dialogAria": "Plan tasks from a goal",
    "plan.goal": "Goal",
    "plan.goalHint": "Describe the outcome; the Queen will split it into tasks.",
    "plan.maxCards": "Max cards",
    "plan.maxCardsHint": "1+",
    "plan.preview": "Preview plan",
    "plan.previewAria": "Ask the Queen to draft a task plan without writing it",
    "plan.previewing": "Planning…",
    "plan.write": "Write tasks",
    "plan.writing": "Writing…",
    "plan.writeAria": "Create the previewed tasks on the board",
    "plan.cancel": "Cancel",
    "plan.cancelAria": "Close without writing tasks",
    "plan.close": "close",
    "plan.closeAria": "Close the goal dialog",
    "plan.previewTitle": "Task preview",
    "plan.empty": "Describe a goal, then preview the plan.",
    "plan.emptyResult": "The planner returned no tasks.",
    "plan.raw": "Raw output",
    "plan.role": "role",
    "plan.scope": "scope",
    "plan.deps": "deps",
    "plan.none": "—",
    "plan.goalRequired": "Enter a goal first.",
    "plan.maxInvalid": "Max cards must be a positive whole number.",
    "plan.previewFirst": "Preview the plan before writing tasks.",
    "plan.previewFailed": "Could not read the plan.",
    "plan.applyHint": "The preview is read-only; writing calls plan again with apply=true.",
    "plan.stale": "The goal or max cards changed; preview the plan again.",
    "plan.error": "Plan failed",
    "toast.dismiss": "Dismiss",
    "toast.planWritten": "Tasks written",
    "toast.runHint": "You can run a round now.",
  }),
  zh: Object.freeze({
    "view.label": "蜂群",
    "actions.aria": "看板操作",
    "action.add": "新建任务",
    "action.claim": "认领",
    "action.commit": "提交",
    "action.done": "完成",
    "action.fail": "标记失败",
    "action.freeze": "冻结",
    "action.learn": "记录经验",
    "action.modeTitle": "切换看板模式",
    "action.recall": "召回",
    "action.retry": "重试",
    "action.run": "跑一轮",
    "action.unfreeze": "解冻",
    "pane.agents": "代理",
    "pane.board": "任务",
    "pane.events": "事件",
    "board.hint": "5 条泳道",
    "board.filtersAria": "按状态筛选",
    "board.all": "全部",
    "board.showAll": "显示全部任务",
    "board.filterChip": "只看{lane}任务（{count}）",
    "board.emptyFilter": "该状态没有任务。",
    "lane.pending": "待办",
    "lane.claimed": "已认领",
    "lane.done": "已完成",
    "lane.blocked": "受阻",
    "lane.failed": "失败",
    "mode.free": "正常",
    "mode.freeze": "冻结",
    "mode.free.help": "正常：任何人都可以认领任务。",
    "mode.freeze.help": "冻结：只有带 fix 标签的任务能被认领；流水线红时使用。",
    "mode.freeze.banner": "已冻结：只有带 fix 标签的任务能被认领",
    "mode.title": "模式：",
    "stats.cards": "个任务",
    "stats.oldest": "最久待办",
    "stats.byRoleTitle": "按角色：",
    "status.actionFailed": "操作失败",
    "status.disconnected": "连接断开",
    "agents.empty": "看板上暂无代理。",
    "agents.openAria": "打开代理",
    "agent.idle": "空闲",
    "agent.task": "任务",
    "agent.unknown": "未知",
    "agent.seen": "上次活跃",
    "card.untitled": "（无标题）",
    "card.noId": "无 ID",
    "card.openAria": "打开任务",
    "card.role": "角色",
    "card.owner": "负责人",
    "drawer.actionOutput": "操作输出",
    "drawer.close": "关闭",
    "drawer.closeAria": "关闭详情",
    "drawer.output": "输出",
    "drawer.noOutput": "（无输出）",
    "drawer.cardAria": "任务",
    "drawer.cardActions": "任务操作",
    "drawer.noActions": "该状态没有可用操作。",
    "drawer.readOnly": "只读：writable=false。",
    "drawer.rawJson": "原始 JSON",
    "events.empty": "暂无事件。",
    "events.showAll": "展开全部事件",
    "events.collapse": "收起事件",
    "event.unknown": "事件",
    "prompt.newTitle": "新任务标题",
    "prompt.role": "角色",
    "prompt.scope": "范围（逗号分隔，可选）",
    "prompt.after": "排在哪些任务之后（任务 ID，逗号分隔，可选）",
    "prompt.lessonScope": "经验范围",
    "prompt.lessonText": "经验内容",
    "prompt.recallScope": "召回范围",
    "prompt.commitMessage": "提交信息",
    "prompt.paths": "路径（逗号分隔，可选）",
    "prompt.claimAgent": "以哪个代理认领",
    "prompt.commitSha": "提交 SHA（可选）",
    "prompt.failReason": "失败原因",
    "action.plan": "给女王下目标",
    "help.open": "这些按钮是做什么的",
    "menu.open": "更多操作与说明",
    "help.title": "按钮说明",
    "help.aria": "操作说明",
    "help.close": "关闭",
    "help.closeAria": "关闭按钮说明",
    "help.board": "看板操作",
    "help.tasks": "任务操作",
    "help.params": "参数：",
    "help.readOnly": "面板以只读启动，加 --write 才有写操作按钮。",
    "help.hint": "点开任务可查看该任务自己的操作。",
    "help.action.freeze": "冻结：除带 fix 标签的任务外，任何人都不再能认领新任务。",
    "help.action.unfreeze": "解冻：恢复认领，代理可以继续接取待办任务。",
    "help.action.add": "新建任务：添加一条带角色和文件范围的待办任务。",
    "help.action.plan": "给女王下目标：让蜂皇把目标拆成任务计划，预览后再写入看板。",
    "help.action.run": "跑一轮：让 hive-runner 在当前仓库接取任务并执行，直到并发上限或预算用尽。",
    "help.action.learn": "记录经验：把一条经验存到指定范围，供后续代理召回。",
    "help.action.recall": "召回：读取指定范围内已保存的经验。",
    "help.action.commit": "提交：按提交信息提交选中的路径。",
    "help.action.claim": "认领：以某个代理的名义短期租下这条待办任务。",
    "help.action.done": "完成：把已认领的任务标为完成，可选填写提交 SHA。",
    "help.action.fail": "标记失败：把已认领的任务标为失败，并写明原因。",
    "help.action.retry": "重试：把失败或受阻的任务放回队列。",
    "help.params.mode": "mode、reason",
    "help.params.add": "title、role、scope[]、after[]",
    "help.params.plan": "goal、maxCards",
    "help.params.run": "concurrency = 3、timeout = 15m",
    "help.params.learn": "scope、text",
    "help.params.recall": "scope",
    "help.params.commit": "message、set[]",
    "help.params.claim": "id、agent",
    "help.params.done": "id、sha?",
    "help.params.fail": "id、reason",
    "help.params.retry": "id",
    "plan.dialogTitle": "给女王下目标",
    "plan.dialogAria": "按目标规划任务",
    "plan.goal": "目标",
    "plan.goalHint": "描述想达成的结果，女王会把它拆成任务。",
    "plan.maxCards": "最大卡数",
    "plan.maxCardsHint": "至少 1",
    "plan.preview": "预览计划",
    "plan.previewAria": "让女王先给出任务计划，不写入看板",
    "plan.previewing": "规划中…",
    "plan.write": "写入任务",
    "plan.writing": "写入中…",
    "plan.writeAria": "把预览中的任务写入看板",
    "plan.cancel": "取消",
    "plan.cancelAria": "关闭对话框，不写入任务",
    "plan.close": "关闭",
    "plan.closeAria": "关闭目标对话框",
    "plan.previewTitle": "任务预览",
    "plan.empty": "先填写目标，再预览计划。",
    "plan.emptyResult": "规划器没有返回任务。",
    "plan.raw": "原始输出",
    "plan.role": "角色",
    "plan.scope": "范围",
    "plan.deps": "依赖",
    "plan.none": "—",
    "plan.goalRequired": "请先填写目标。",
    "plan.maxInvalid": "最大卡数必须是正整数。",
    "plan.previewFirst": "请先预览计划，再写入任务。",
    "plan.previewFailed": "无法解析计划。",
    "plan.applyHint": "预览不会写入；写入时会带 apply=true 再调用一次 plan。",
    "plan.stale": "目标或最大卡数已修改，请重新预览计划。",
    "plan.error": "计划失败",
    "toast.dismiss": "关闭",
    "toast.planWritten": "任务已写入",
    "toast.runHint": "现在可以跑一轮了。",
  }),
});

/** Alias kept for hosts that expect the plural name. */
const locales = messages;

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function asString(value) {
  if (value === null || value === undefined) return "";
  return typeof value === "string" ? value : String(value);
}

function asCount(value, fallback = 0) {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function normalizeScope(scope) {
  if (Array.isArray(scope)) {
    return scope
      .filter((item) => item !== null && item !== undefined && String(item).trim() !== "")
      .map((item) => String(item).trim());
  }
  if (typeof scope === "string") {
    return scope.split(",").map((item) => item.trim()).filter(Boolean);
  }
  return [];
}

function normalizeCard(task) {
  return {
    id: asString(task.id),
    title: asString(task.title),
    role: asString(task.role),
    owner: asString(task.owner),
    scope: normalizeScope(task.scope),
    reason: asString(task.reason),
  };
}

function eventTime(event) {
  const value = event ? event.ts : null;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const text = value.trim();
    if (!text) return 0;
    const parsed = Date.parse(text);
    if (Number.isFinite(parsed)) return parsed;
    const numeric = Number(text);
    if (Number.isFinite(numeric)) return numeric;
  }
  return 0;
}

function normalizeStats(stats, tasks) {
  const source = isRecord(stats) ? stats : {};

  let total = asCount(source.total, Number.NaN);
  if (!Number.isFinite(total)) total = tasks.length;

  let byState;
  if (isRecord(source.byState)) {
    byState = {};
    for (const [key, value] of Object.entries(source.byState)) {
      byState[key] = asCount(value, 0);
    }
  } else {
    byState = {};
    for (const state of LANE_ORDER) byState[state] = 0;
    for (const task of tasks) {
      const state = asString(task.state);
      if (!state) continue;
      byState[state] = (byState[state] || 0) + 1;
    }
  }

  let byRole;
  if (isRecord(source.byRole)) {
    byRole = {};
    for (const [key, value] of Object.entries(source.byRole)) {
      byRole[key] = asCount(value, 0);
    }
  } else {
    byRole = {};
    for (const task of tasks) {
      const role = asString(task.role);
      if (!role) continue;
      byRole[role] = (byRole[role] || 0) + 1;
    }
  }

  const oldestPending =
    source.oldestPending === undefined || source.oldestPending === null
      ? null
      : asString(source.oldestPending);

  return { total, byState, byRole, oldestPending };
}

function normalizeAgents(board) {
  const agents = [];
  for (const rawEntry of asArray(board)) {
    const entry = isRecord(rawEntry) && isRecord(rawEntry.value) ? rawEntry.value : rawEntry;
    if (!isRecord(entry)) continue;
    agents.push({
      agent: asString(entry.agent || entry.key || entry.name),
      state: asString(entry.state),
      task: asString(entry.task),
      files: asArray(entry.files).map((file) => asString(file)).filter(Boolean),
      updatedAt: asString(entry.updatedAt),
    });
  }
  return agents;
}

function normalizeEvents(events) {
  const decorated = [];
  const list = asArray(events);
  for (let index = 0; index < list.length; index += 1) {
    const event = list[index];
    if (!isRecord(event)) continue;
    decorated.push({ event, index, time: eventTime(event) });
  }
  decorated.sort((left, right) => right.time - left.time || left.index - right.index);
  return decorated.slice(0, MAX_EVENTS).map(({ event }) => ({
    ts: asString(event.ts),
    kind: asString(event.kind),
    task: asString(event.task),
    actor: asString(event.actor),
  }));
}

function actionsForState(state, writable) {
  if (!writable) return [];
  const names = CARD_ACTIONS[asString(state)] || [];
  return names.map((name) => ({ name, ...ACTION_META[name] }));
}

function modeAction(mode) {
  const nextMode = mode === "freeze" ? "free" : "freeze";
  const meta = mode === "freeze" ? ACTION_META.unfreeze : ACTION_META.freeze;
  return { name: "mode", ...meta, body: { mode: nextMode, reason: "panel" } };
}

function toolbarActions(writable) {
  if (!writable) return [];
  return [
    { name: "add", ...ACTION_META.add },
    { name: "plan", ...ACTION_META.plan },
    { name: "run", ...ACTION_META.run, body: { concurrency: 3, timeout: "15m" } },
    { name: "learn", ...ACTION_META.learn },
    { name: "recall", ...ACTION_META.recall },
    { name: "commit", ...ACTION_META.commit },
  ];
}

function helpGroups(mode) {
  return [
    { titleKey: "help.board", actions: [modeAction(mode), ...toolbarActions(true)] },
    {
      titleKey: "help.tasks",
      actions: ["claim", "done", "fail", "retry"].map((name) => ({ name, ...ACTION_META[name] })),
    },
  ];
}

/**
 * Build a plain, testable view model from a hive-panel snapshot.
 *
 * @param {object} snapshot
 * @returns {{
 *   at: string, repo: string, mode: string, writable: boolean,
 *   lanes: Record<string, Array<{id:string,title:string,role:string,owner:string,scope:string[],reason:string}>>,
 *   laneOrder: string[],
 *   stats: {total:number, byState:Record<string,number>, byRole:Record<string,number>, oldestPending:string|null},
 *   agents: Array<{agent:string,state:string,task:string,files:string[],updatedAt:string}>,
 *   events: Array<{ts:string,kind:string,task:string,actor:string}>,
 *   actions: Array<{name:string,labelKey:string,body?:object}>
 * }}
 */
function renderModel(snapshot) {
  const source = isRecord(snapshot) ? snapshot : {};
  const tasks = asArray(source.tasks).filter(isRecord);

  const lanes = {};
  for (const state of LANE_ORDER) lanes[state] = [];
  for (const task of tasks) {
    const state = asString(task.state);
    if (Object.prototype.hasOwnProperty.call(lanes, state)) {
      lanes[state].push(normalizeCard(task));
    }
  }

  const rawMode = source.mode;
  const mode =
    typeof rawMode === "string"
      ? rawMode
      : isRecord(rawMode) && typeof rawMode.mode === "string"
        ? rawMode.mode
        : "free";
  const writable = source.writable === true;

  return {
    at: asString(source.at),
    repo: asString(source.repo),
    mode,
    writable,
    lanes,
    laneOrder: [...LANE_ORDER],
    stats: normalizeStats(source.stats, tasks),
    agents: normalizeAgents(source.board),
    events: normalizeEvents(source.events),
    actions: toolbarActions(writable),
  };
}

function element(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function setAttr(node, name, value) {
  if (node && typeof node.setAttribute === "function") {
    node.setAttribute(name, value === null || value === undefined ? "" : String(value));
  }
}

function clearNode(node) {
  node.textContent = "";
}

function focusNode(node) {
  if (!node || typeof node.focus !== "function") return;
  try {
    node.focus();
  } catch {
    // Focus is a progressive enhancement; never break rendering over it.
  }
}

function setStyle(node, property, value) {
  if (!node || !node.style) return;
  node.style[property] = value;
}

/**
 * Inject the overlay styles once per document. They live in panel.js so the
 * standalone page and the DSH client bundle share one unchanged stylesheet.
 * @param {Document} doc
 */
function ensurePanelStyles(doc) {
  if (!doc || doc.__hivePanelOverlayStyles) return;
  if (typeof doc.querySelector === "function" && doc.querySelector("style[data-hive-panel-overlays]")) {
    doc.__hivePanelOverlayStyles = true;
    return;
  }
  const host = doc.head || doc.documentElement;
  if (!host || typeof host.appendChild !== "function") return;
  try {
    const style = doc.createElement("style");
    style.setAttribute("data-hive-panel-overlays", "");
    style.textContent = PANEL_STYLES;
    host.appendChild(style);
    doc.__hivePanelOverlayStyles = true;
  } catch {
    // Styling is optional; the panel still renders without it.
  }
}

function parseDate(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") {
    const fromNumber = new Date(value);
    return Number.isNaN(fromNumber.getTime()) ? null : fromNumber;
  }
  const text = String(value).trim();
  if (!text) return null;
  const numeric = Number(text);
  const date = new Date(/^\d+$/.test(text) ? numeric : text);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatTime(value) {
  const date = parseDate(value);
  if (!date) return asString(value);
  try {
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  } catch {
    return date.toISOString();
  }
}

function formatStamp(value) {
  const date = parseDate(value);
  if (!date) return asString(value);
  try {
    return date.toLocaleString([], {
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return date.toISOString();
  }
}

function safeClassToken(value) {
  const token = asString(value).toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  return token || "unknown";
}

function splitList(value) {
  return asString(value)
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function summarizeActionOutput(value, maxLength = 480) {
  const text = asString(value).replace(/\u001b\[[0-9;]*m/g, "").trim();
  if (!text) return "";
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter(Boolean);
  const joined = lines.slice(0, 4).join("\n");
  return joined.length > maxLength ? joined.slice(0, maxLength - 1) + "…" : joined;
}

function actionErrorDetail(error) {
  if (!error) return "";
  return summarizeActionOutput(error.stderr || error.stdout || error.message);
}

function planListFromJson(value) {
  if (Array.isArray(value)) return value;
  if (!isRecord(value)) return null;
  for (const key of ["plan", "cards", "tasks"]) {
    if (Array.isArray(value[key])) return value[key];
  }
  return null;
}

function parsePlanJson(text) {
  const raw = asString(text).trim();
  if (!raw) return null;
  const candidates = [raw];
  const firstArray = raw.indexOf("[");
  const lastArray = raw.lastIndexOf("]");
  if (firstArray >= 0 && lastArray > firstArray) candidates.push(raw.slice(firstArray, lastArray + 1));
  const firstObject = raw.indexOf("{");
  const lastObject = raw.lastIndexOf("}");
  if (firstObject >= 0 && lastObject > firstObject) candidates.push(raw.slice(firstObject, lastObject + 1));
  for (const candidate of candidates) {
    try {
      const list = planListFromJson(JSON.parse(candidate));
      if (list) return list;
    } catch {
      // Try the next candidate.
    }
  }
  return null;
}

function normalizePlanCards(value) {
  const cards = [];
  for (const entry of asArray(value)) {
    if (!isRecord(entry)) continue;
    const afterValue = entry.after !== undefined ? entry.after : entry.deps !== undefined ? entry.deps : entry.dependsOn;
    cards.push({
      key: asString(entry.key),
      title: asString(entry.title || entry.goal || entry.summary),
      role: asString(entry.role),
      scope: normalizeScope(entry.scope),
      after: normalizeScope(afterValue),
    });
  }
  return cards;
}

function parsePlanText(text) {
  const cards = [];
  for (const line of asString(text).split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || /^plan has\b/i.test(trimmed)) continue;
    const match = /^\s*(\S+)\s+(\S+)\s+(.+)$/.exec(line);
    if (!match) continue;
    cards.push({ key: match[1], title: match[3].trim(), role: match[2], scope: [], after: [] });
  }
  return cards;
}

function extractPlan(payload) {
  const stdout = asString(payload && payload.stdout)
    .replace(/\u001b\[[0-9;]*m/g, "")
    .trim();
  const direct = payload && (Array.isArray(payload) ? payload : payload.plan || payload.cards || payload.tasks);
  const jsonList = (Array.isArray(direct) ? direct : null) || parsePlanJson(stdout);
  if (jsonList) {
    return { cards: normalizePlanCards(jsonList), raw: stdout, structured: true };
  }
  // hive-run's dry run prints a short human summary followed by key/role/title
  // lines. Keep that fallback narrow so unrelated stdout is never mistaken for a plan.
  const textCards = /^\s*plan has\b/im.test(stdout) ? parsePlanText(stdout) : [];
  return { cards: textCards, raw: stdout, structured: false };
}

/**
 * Mount the panel into a host element.
 *
 * @param {HTMLElement} root
 * @param {{
 *   snapshotUrl?: string,
 *   actionsUrl?: string,
 *   intervalMs?: number,
 *   onError?: (error: Error) => void,
 *   fetch?: typeof fetch,
 *   t?: (key: string) => string,
 *   subscribeLocale?: (listener: () => void) => (() => void)
 * }} [options]
 * @returns {{
 *   setSnapshot: (snapshot: object) => object|null,
 *   destroy: () => void,
 *   refresh: () => Promise<void>,
 *   rerender: () => void
 * }}
 */
function mount(root, options = {}) {
  if (!root || typeof root.appendChild !== "function") {
    throw new TypeError("hive mount: root must be a DOM element");
  }
  const doc = root.ownerDocument || globalThis.document;
  if (!doc || typeof doc.createElement !== "function") {
    throw new TypeError("hive mount: no document available");
  }
  ensurePanelStyles(doc);

  const opts = isRecord(options) ? options : {};
  const view = doc.defaultView || globalThis;
  const snapshotUrl = asString(opts.snapshotUrl) || DEFAULT_SNAPSHOT_URL;
  const actionsUrl = (asString(opts.actionsUrl) || DEFAULT_ACTIONS_URL).replace(/\/+$/, "");

  const requestedInterval = Number(opts.intervalMs);
  const intervalMs =
    Number.isFinite(requestedInterval) && requestedInterval > 0
      ? Math.max(1, Math.floor(requestedInterval))
      : DEFAULT_INTERVAL_MS;

  const fetchImpl =
    typeof opts.fetch === "function"
      ? opts.fetch
      : typeof view.fetch === "function"
        ? view.fetch.bind(view)
        : typeof globalThis.fetch === "function"
          ? globalThis.fetch.bind(globalThis)
          : null;

  const promptImpl =
    typeof view.prompt === "function"
      ? view.prompt.bind(view)
      : typeof globalThis.prompt === "function"
        ? globalThis.prompt.bind(globalThis)
        : null;

  const schedule =
    typeof view.setInterval === "function" ? view.setInterval.bind(view) : globalThis.setInterval.bind(globalThis);
  const unschedule =
    typeof view.clearInterval === "function" ? view.clearInterval.bind(view) : globalThis.clearInterval.bind(globalThis);

  const translator = typeof opts.t === "function" ? opts.t : null;

  /**
   * Resolve one dictionary key. The host translator wins; English and the raw
   * key are the fallbacks so a broken or partial translator cannot blank the UI.
   * @param {string} key - dictionary key.
   * @returns {string}
   */
  function translate(key) {
    if (translator) {
      try {
        const value = translator(key);
        if (typeof value === "string" && value !== "") return value;
      } catch {
        // A throwing translator must not break polling or rendering.
      }
    }
    return Object.prototype.hasOwnProperty.call(messages.en, key) ? messages.en[key] : key;
  }

  /** @param {string} lane - raw lane id. @returns {string} */
  function laneLabel(lane) {
    return translate(LANE_LABEL_KEYS[lane] || lane);
  }

  let destroyed = false;
  let timer = null;
  let refreshPromise = null;
  let lastSnapshot = null;
  let lastModel = null;
  let drawerNode = null;
  let drawerState = null;
  let unsubscribeLocale = null;
  let statusKey = null;
  let statusKind = "info";
  let helpNode = null;
  let helpScrim = null;
  let helpOpen = false;
  let helpSignature = "";
  let planOverlay = null;
  let planDialogNode = null;
  let planState = null;
  let planTriggerButton = null;
  let planFocusables = [];
  let toastNode = null;
  let stageFilter = "all";
  let stageChipEntries = [];
  let eventsExpanded = false;

  // --- shell ---------------------------------------------------------------

  const frame = element(doc, "div", "hive");
  const bar = element(doc, "header", "hive-bar");

  const ident = element(doc, "div", "hive-ident");
  ident.appendChild(element(doc, "span", "hive-brand", "hive"));
  const repoNode = element(doc, "span", "hive-repo", "—");
  ident.appendChild(repoNode);
  bar.appendChild(ident);

  const timeNode = element(doc, "time", "hive-time", "");
  bar.appendChild(timeNode);

  const statsNode = element(doc, "div", "hive-stats");
  bar.appendChild(statsNode);

  const statusNode = element(doc, "span", "hive-status", "");
  bar.appendChild(statusNode);

  const actionGroup = element(doc, "div", "hive-action-group");
  const actionsNode = element(doc, "div", "hive-actions");
  actionGroup.appendChild(actionsNode);

  const helpButton = element(doc, "button", "hive-btn hive-help-trigger hive-menu-trigger", "⋯");
  setAttr(helpButton, "type", "button");
  setAttr(helpButton, "aria-haspopup", "dialog");
  setAttr(helpButton, "aria-expanded", "false");
  setAttr(helpButton, "title", translate("menu.open"));
  setAttr(helpButton, "aria-label", translate("menu.open"));
  helpButton.addEventListener("click", () => {
    toggleHelp();
  });
  actionGroup.appendChild(helpButton);
  bar.appendChild(actionGroup);

  const freezeSlot = element(doc, "div", "hive-freeze-slot");

  const main = element(doc, "main", "hive-main");

  // Agents strip.
  const agentsStrip = element(doc, "section", "hive-agents-strip");
  setAttr(agentsStrip, "aria-label", translate("pane.agents"));
  const agentsLabel = element(doc, "span", "hive-strip-label", "");
  agentsStrip.appendChild(agentsLabel);
  const agentsCount = element(doc, "span", "hive-count", "0");
  agentsStrip.appendChild(agentsCount);
  const agentPills = element(doc, "div", "hive-agent-pills");
  agentsStrip.appendChild(agentPills);

  // Board pane.
  const boardPane = element(doc, "section", "hive-pane hive-board");
  const boardHead = element(doc, "div", "hive-pane-head");
  const boardLabel = element(doc, "span", null, "");
  boardHead.appendChild(boardLabel);
  const boardHint = element(doc, "span", "hive-hint", "");
  boardHead.appendChild(boardHint);
  const boardCount = element(doc, "span", "hive-count", "0");
  boardHead.appendChild(boardCount);
  const stage = element(doc, "div", "hive-stage");
  const stageChips = element(doc, "div", "hive-stage-chips");
  setAttr(stageChips, "aria-label", translate("board.filtersAria"));
  const lanesNode = element(doc, "div", "hive-lanes");
  const filterEmpty = element(doc, "div", "hive-filter-empty", "");
  stage.appendChild(stageChips);
  stage.appendChild(filterEmpty);
  stage.appendChild(lanesNode);
  boardPane.appendChild(boardHead);
  boardPane.appendChild(stage);
  main.appendChild(boardPane);

  // Bottom events drawer.
  const eventsDrawer = element(doc, "section", "hive-events-drawer");
  const eventsToggle = element(doc, "button", "hive-events-toggle");
  setAttr(eventsToggle, "type", "button");
  setAttr(eventsToggle, "aria-expanded", "false");
  const eventsLabel = element(doc, "span", "hive-events-title", "");
  const eventsCount = element(doc, "span", "hive-events-count", "0");
  const eventsCaret = element(doc, "span", "hive-events-caret", "▸");
  setAttr(eventsCaret, "aria-hidden", "true");
  eventsToggle.appendChild(eventsLabel);
  eventsToggle.appendChild(eventsCount);
  eventsToggle.appendChild(eventsCaret);
  const eventsList = element(doc, "div", "hive-scroll hive-event-list");
  eventsDrawer.appendChild(eventsToggle);
  eventsDrawer.appendChild(eventsList);
  eventsToggle.addEventListener("click", () => {
    eventsExpanded = !eventsExpanded;
    if (lastModel) renderEvents(lastModel);
  });

  frame.appendChild(bar);
  frame.appendChild(freezeSlot);
  frame.appendChild(agentsStrip);
  frame.appendChild(main);
  frame.appendChild(eventsDrawer);

  root.textContent = "";
  root.appendChild(frame);

  // --- helpers -------------------------------------------------------------

  function reportError(error) {
    if (typeof opts.onError !== "function") return;
    try {
      opts.onError(error instanceof Error ? error : new Error(asString(error)));
    } catch {
      // A throwing error handler must not break polling.
    }
  }

  /**
   * Record one status line and resolve its copy through the active dictionary.
   * @param {string|null} key - dictionary key, or null to clear.
   * @param {string} [kind] - visual kind (info/error).
   */
  function setStatus(key, kind) {
    statusKey = key || null;
    statusKind = kind || "info";
    const text = statusKey ? translate(statusKey) : "";
    statusNode.textContent = text;
    statusNode.className = "hive-status" + (text ? " is-" + statusKind : "");
  }

  /** Re-resolve every piece of static shell copy (called on locale changes). */
  function applyChrome() {
    setAttr(actionsNode, "aria-label", translate("actions.aria"));
    setAttr(helpButton, "title", translate("menu.open"));
    setAttr(helpButton, "aria-label", translate("menu.open"));
    setAttr(agentsStrip, "aria-label", translate("pane.agents"));
    setAttr(stageChips, "aria-label", translate("board.filtersAria"));
    agentsLabel.textContent = translate("pane.agents");
    boardLabel.textContent = translate("pane.board");
    boardHint.textContent = translate("board.hint");
    eventsLabel.textContent = translate("pane.events");
    const eventsToggleLabel = eventsExpanded ? translate("events.collapse") : translate("events.showAll");
    setAttr(eventsToggle, "title", eventsToggleLabel);
    setAttr(eventsToggle, "aria-label", eventsToggleLabel);
    if (statusKey) statusNode.textContent = translate(statusKey);
  }

  function ask(message, initial) {
    if (!promptImpl) return null;
    const answer = promptImpl(message, initial === undefined ? "" : initial);
    return answer === null || answer === undefined ? null : String(answer);
  }

  function emptyState(text) {
    return element(doc, "div", "hive-empty", text);
  }

  function findRawTask(card) {
    const tasks = lastSnapshot && Array.isArray(lastSnapshot.tasks) ? lastSnapshot.tasks : [];
    for (const task of tasks) {
      if (isRecord(task) && asString(task.id) === card.id) return task;
    }
    return null;
  }

  function findRawAgent(agent) {
    const board = lastSnapshot && Array.isArray(lastSnapshot.board) ? lastSnapshot.board : [];
    for (const rawEntry of board) {
      const entry = isRecord(rawEntry) && isRecord(rawEntry.value) ? rawEntry.value : rawEntry;
      if (!isRecord(entry)) continue;
      if (asString(entry.agent || entry.key || entry.name) === agent.agent) return entry;
    }
    return null;
  }

  // --- help popover --------------------------------------------------------

  function helpSignatureOf(model) {
    if (!model) return "none";
    return (model.writable ? "write" : "read") + ":" + model.mode;
  }

  function onHelpKeydown(event) {
    if (event && (event.key === "Escape" || event.key === "Esc")) closeHelp();
  }

  function onHelpResize() {
    closeHelp(false);
  }

  function closeHelp(restoreFocus = true) {
    if (helpScrim && helpScrim.parentNode) helpScrim.parentNode.removeChild(helpScrim);
    if (helpNode && helpNode.parentNode) helpNode.parentNode.removeChild(helpNode);
    helpScrim = null;
    helpNode = null;
    helpOpen = false;
    helpSignature = "";
    setAttr(helpButton, "aria-expanded", "false");
    if (typeof doc.removeEventListener === "function") {
      doc.removeEventListener("keydown", onHelpKeydown);
    }
    if (typeof view.removeEventListener === "function") {
      view.removeEventListener("resize", onHelpResize);
    }
    if (restoreFocus && !destroyed) focusNode(helpButton);
  }

  function renderHelpContent(body, model) {
    if (!model || !model.writable) {
      body.appendChild(element(doc, "div", "hive-help-note", translate("help.readOnly")));
    }
    const groups = helpGroups(model ? model.mode : "free");
    for (const group of groups) {
      body.appendChild(element(doc, "div", "hive-help-section", translate(group.titleKey)));
      for (const action of group.actions) {
        const item = element(doc, "div", "hive-help-action");
        item.appendChild(element(doc, "div", "hive-help-name", translate(action.labelKey)));
        item.appendChild(element(doc, "div", "hive-help-desc", translate(action.helpKey)));
        const params = action.paramsKey ? translate(action.paramsKey) : "";
        if (params) {
          item.appendChild(element(doc, "div", "hive-help-params", translate("help.params") + params));
        }
        if (action.name === "mode" && model && model.writable) {
          const row = element(doc, "div", "hive-help-actionrow");
          const button = element(doc, "button", "hive-btn hive-help-mode-action", translate(action.labelKey));
          setAttr(button, "type", "button");
          setAttr(button, "title", translate(action.helpKey));
          setAttr(button, "aria-label", translate(action.helpKey));
          button.addEventListener("click", () => {
            closeHelp();
            void postAction("mode", action.body || { mode: "freeze", reason: "panel" });
          });
          row.appendChild(button);
          item.appendChild(row);
        }
        body.appendChild(item);
      }
    }
    body.appendChild(element(doc, "div", "hive-help-hint", translate("help.hint")));
  }

  function positionHelp(panel) {
    if (
      typeof frame.getBoundingClientRect !== "function" ||
      typeof helpButton.getBoundingClientRect !== "function"
    ) {
      return;
    }
    try {
      const frameRect = frame.getBoundingClientRect();
      const buttonRect = helpButton.getBoundingClientRect();
      const panelRect = panel.getBoundingClientRect();
      const top = Math.max(8, Math.round(buttonRect.bottom - frameRect.top + 6));
      const available = Math.max(160, Math.round(frameRect.width - 16));
      const width = Math.min(panelRect.width || 360, available);
      let left = Math.round(buttonRect.left - frameRect.left);
      left = Math.max(8, Math.min(left, Math.round(frameRect.width - width - 8)));
      setStyle(panel, "top", top + "px");
      setStyle(panel, "left", left + "px");
      setStyle(panel, "right", "auto");
      if (frameRect.height > 0) {
        setStyle(panel, "maxHeight", Math.max(160, Math.min(560, Math.round(frameRect.height - top - 12))) + "px");
      }
    } catch {
      // Keep the CSS fallback position.
    }
  }

  function openHelp() {
    if (destroyed || helpOpen) return;
    closePlanDialog(false);
    closeDrawer();

    const scrim = element(doc, "div", "hive-overlay hive-help-scrim");
    scrim.addEventListener("click", () => {
      closeHelp();
    });

    const panel = element(doc, "div", "hive-help hive-menu");
    setAttr(panel, "role", "dialog");
    setAttr(panel, "aria-modal", "false");
    setAttr(panel, "aria-label", translate("help.aria"));

    const head = element(doc, "div", "hive-help-head");
    head.appendChild(element(doc, "div", "hive-help-title", translate("help.title")));
    const closeButton = element(doc, "button", "hive-btn hive-btn-ghost", translate("help.close"));
    setAttr(closeButton, "type", "button");
    setAttr(closeButton, "title", translate("help.closeAria"));
    setAttr(closeButton, "aria-label", translate("help.closeAria"));
    closeButton.addEventListener("click", () => {
      closeHelp();
    });
    head.appendChild(closeButton);
    panel.appendChild(head);

    const body = element(doc, "div", "hive-help-body");
    renderHelpContent(body, lastModel);
    panel.appendChild(body);

    frame.appendChild(scrim);
    frame.appendChild(panel);
    helpScrim = scrim;
    helpNode = panel;
    helpOpen = true;
    helpSignature = helpSignatureOf(lastModel);
    setAttr(helpButton, "aria-expanded", "true");
    positionHelp(panel);
    if (typeof doc.addEventListener === "function") {
      doc.addEventListener("keydown", onHelpKeydown);
    }
    if (typeof view.addEventListener === "function") {
      view.addEventListener("resize", onHelpResize);
    }
    focusNode(closeButton);
  }

  function toggleHelp() {
    if (helpOpen) closeHelp();
    else openHelp();
  }

  // --- toast ---------------------------------------------------------------

  function closeToast() {
    if (toastNode && toastNode.parentNode) toastNode.parentNode.removeChild(toastNode);
    toastNode = null;
  }

  function showToast(kind, title, detail) {
    closeToast();
    const node = element(doc, "div", "hive-toast " + (kind === "success" ? "is-success" : "is-error"));
    setAttr(node, "role", "alert");
    setAttr(node, "aria-live", "assertive");

    const head = element(doc, "div", "hive-toast-head");
    head.appendChild(
      element(doc, "div", "hive-toast-title " + (kind === "success" ? "is-success" : "is-error"), title),
    );
    const closeButton = element(doc, "button", "hive-btn hive-btn-ghost", "×");
    setAttr(closeButton, "type", "button");
    setAttr(closeButton, "title", translate("toast.dismiss"));
    setAttr(closeButton, "aria-label", translate("toast.dismiss"));
    closeButton.addEventListener("click", closeToast);
    head.appendChild(closeButton);
    node.appendChild(head);

    if (detail) node.appendChild(element(doc, "div", "hive-toast-detail", detail));
    frame.appendChild(node);
    toastNode = node;
  }

  // --- plan dialog ---------------------------------------------------------

  function fieldValue(node) {
    if (!node) return "";
    return node.value === null || node.value === undefined ? "" : String(node.value);
  }

  function setPlanError(state, message) {
    if (!state) return;
    state.nodes.error.textContent = message || "";
  }

  function clearPlanError(state) {
    setPlanError(state, "");
  }

  function setButtonCopy(button, label, aria) {
    if (!button) return;
    button.textContent = label;
    setAttr(button, "title", aria || label);
    setAttr(button, "aria-label", aria || label);
  }

  function updatePlanApply(state) {
    if (!state) return;
    const disabled = state.busy || !state.previewed || state.cards.length === 0;
    state.nodes.apply.disabled = disabled;
    if (!state.busy) setButtonCopy(state.nodes.apply, translate("plan.write"), translate("plan.writeAria"));
  }

  function setPlanBusy(state, busy, mode) {
    if (!state) return;
    state.busy = busy;
    state.nodes.goal.disabled = busy;
    state.nodes.maxCards.disabled = busy;
    state.nodes.preview.disabled = busy;
    if (busy && mode === "preview") {
      setButtonCopy(state.nodes.preview, translate("plan.previewing"), translate("plan.previewing"));
      state.nodes.apply.disabled = true;
    } else {
      setButtonCopy(state.nodes.preview, translate("plan.preview"), translate("plan.previewAria"));
    }
    if (busy && mode === "apply") {
      setButtonCopy(state.nodes.apply, translate("plan.writing"), translate("plan.writing"));
    } else if (!busy) {
      setButtonCopy(state.nodes.apply, translate("plan.write"), translate("plan.writeAria"));
    }
    if (!busy) updatePlanApply(state);
  }

  function renderPlanPreview(state) {
    if (!state) return;
    clearNode(state.nodes.list);
    state.nodes.count.textContent = "";
    if (!state.previewed) {
      state.nodes.list.appendChild(element(doc, "div", "hive-plan-empty", translate("plan.empty")));
      return;
    }
    if (state.cards.length === 0) {
      state.nodes.list.appendChild(element(doc, "div", "hive-plan-empty", translate("plan.emptyResult")));
      return;
    }
    state.nodes.count.textContent = String(state.cards.length);
    for (const card of state.cards) {
      const item = element(doc, "div", "hive-plan-item");
      const titleRow = element(doc, "div", "hive-plan-item-title");
      titleRow.appendChild(element(doc, "span", null, card.title || translate("card.untitled")));
      if (card.key) titleRow.appendChild(element(doc, "span", "hive-plan-key", card.key));
      item.appendChild(titleRow);
      item.appendChild(
        element(doc, "div", "hive-plan-meta", translate("plan.role") + " " + (card.role || translate("plan.none"))),
      );
      item.appendChild(
        element(
          doc,
          "div",
          "hive-plan-meta",
          translate("plan.scope") +
            " " +
            (card.scope.length ? card.scope.join(", ") : translate("plan.none")),
        ),
      );
      item.appendChild(
        element(
          doc,
          "div",
          "hive-plan-meta",
          translate("plan.deps") + " " + (card.after.length ? card.after.join(", ") : translate("plan.none")),
        ),
      );
      state.nodes.list.appendChild(item);
    }
  }

  function onPlanKeydown(event) {
    if (!event) return;
    if (event.key === "Escape" || event.key === "Esc") {
      closePlanDialog();
      return;
    }
    if (event.key !== "Tab") return;
    const items = planFocusables.filter((node) => node && !node.disabled);
    if (items.length === 0) return;
    const active = doc.activeElement;
    let index = items.indexOf(active);
    if (index < 0) {
      if (typeof event.preventDefault === "function") event.preventDefault();
      focusNode(items[event.shiftKey ? items.length - 1 : 0]);
      return;
    }
    if (!event.shiftKey && index === items.length - 1) {
      if (typeof event.preventDefault === "function") event.preventDefault();
      focusNode(items[0]);
    } else if (event.shiftKey && index === 0) {
      if (typeof event.preventDefault === "function") event.preventDefault();
      focusNode(items[items.length - 1]);
    }
  }

  function closePlanDialog(restoreFocus = true) {
    if (planOverlay && planOverlay.parentNode) planOverlay.parentNode.removeChild(planOverlay);
    planOverlay = null;
    planDialogNode = null;
    planState = null;
    planFocusables = [];
    if (typeof doc.removeEventListener === "function") {
      doc.removeEventListener("keydown", onPlanKeydown);
    }
    if (restoreFocus && !destroyed) focusNode(planTriggerButton);
  }

  function openPlanDialog(trigger) {
    if (destroyed || !lastModel || !lastModel.writable) return;
    closeHelp(false);
    closeDrawer();
    planTriggerButton = trigger || planTriggerButton || null;

    const overlay = element(doc, "div", "hive-overlay hive-dialog-scrim");
    overlay.addEventListener("click", (event) => {
      if (!event || !event.target || event.target === overlay) closePlanDialog();
    });

    const dialog = element(doc, "div", "hive-dialog");
    setAttr(dialog, "role", "dialog");
    setAttr(dialog, "aria-modal", "true");
    setAttr(dialog, "aria-label", translate("plan.dialogAria"));

    const head = element(doc, "div", "hive-dialog-head");
    const titleBox = element(doc, "div", "hive-dialog-head-title");
    titleBox.appendChild(element(doc, "h2", "hive-dialog-title", translate("plan.dialogTitle")));
    head.appendChild(titleBox);

    const closeButton = element(doc, "button", "hive-btn hive-btn-ghost", translate("plan.close"));
    setAttr(closeButton, "type", "button");
    setAttr(closeButton, "title", translate("plan.closeAria"));
    setAttr(closeButton, "aria-label", translate("plan.closeAria"));
    closeButton.addEventListener("click", () => {
      closePlanDialog();
    });
    head.appendChild(closeButton);
    dialog.appendChild(head);

    const body = element(doc, "div", "hive-dialog-body");

    const goalField = element(doc, "label", "hive-field");
    goalField.appendChild(element(doc, "span", "hive-field-label", translate("plan.goal")));
    const goalInput = element(doc, "textarea", "hive-textarea");
    goalInput.value = "";
    setAttr(goalInput, "placeholder", translate("plan.goalHint"));
    setAttr(goalInput, "aria-label", translate("plan.goal"));
    goalField.appendChild(goalInput);
    goalField.appendChild(element(doc, "span", "hive-field-hint", translate("plan.goalHint")));
    body.appendChild(goalField);

    const row = element(doc, "div", "hive-field-row");
    const maxField = element(doc, "label", "hive-field is-narrow");
    maxField.appendChild(element(doc, "span", "hive-field-label", translate("plan.maxCards")));
    const maxInput = element(doc, "input", "hive-input");
    setAttr(maxInput, "type", "number");
    setAttr(maxInput, "min", String(MIN_PLAN_CARDS));
    setAttr(maxInput, "step", "1");
    setAttr(maxInput, "aria-label", translate("plan.maxCards"));
    maxInput.value = "8";
    maxField.appendChild(maxInput);
    maxField.appendChild(element(doc, "span", "hive-field-hint", translate("plan.maxCardsHint")));
    row.appendChild(maxField);

    const previewButton = element(doc, "button", "hive-btn", translate("plan.preview"));
    setAttr(previewButton, "type", "button");
    setButtonCopy(previewButton, translate("plan.preview"), translate("plan.previewAria"));
    previewButton.addEventListener("click", () => {
      void previewPlan();
    });
    row.appendChild(previewButton);
    body.appendChild(row);

    const previewHead = element(doc, "div", "hive-plan-preview-head");
    previewHead.appendChild(element(doc, "span", null, translate("plan.previewTitle")));
    const countNode = element(doc, "span", "hive-plan-count", "");
    previewHead.appendChild(countNode);
    body.appendChild(previewHead);

    const listNode = element(doc, "div", "hive-plan-list");
    listNode.appendChild(element(doc, "div", "hive-plan-empty", translate("plan.empty")));
    body.appendChild(listNode);
    const hint = element(doc, "div", "hive-plan-hint", translate("plan.applyHint"));
    body.appendChild(hint);

    const errorNode = element(doc, "div", "hive-plan-error", "");
    body.appendChild(errorNode);
    dialog.appendChild(body);

    const foot = element(doc, "div", "hive-dialog-foot");
    const cancelButton = element(doc, "button", "hive-btn hive-btn-ghost", translate("plan.cancel"));
    setAttr(cancelButton, "type", "button");
    setAttr(cancelButton, "title", translate("plan.cancelAria"));
    setAttr(cancelButton, "aria-label", translate("plan.cancelAria"));
    cancelButton.addEventListener("click", () => {
      closePlanDialog();
    });
    foot.appendChild(cancelButton);

    const applyButton = element(doc, "button", "hive-btn", translate("plan.write"));
    setAttr(applyButton, "type", "button");
    setButtonCopy(applyButton, translate("plan.write"), translate("plan.writeAria"));
    applyButton.disabled = true;
    applyButton.addEventListener("click", () => {
      void applyPlan();
    });
    foot.appendChild(applyButton);
    dialog.appendChild(foot);

    overlay.appendChild(dialog);
    frame.appendChild(overlay);
    planOverlay = overlay;
    planDialogNode = dialog;
    planFocusables = [closeButton, goalInput, maxInput, previewButton, cancelButton, applyButton];
    planState = {
      cards: [],
      previewed: false,
      goal: "",
      maxCards: 8,
      token: 0,
      busy: false,
      nodes: {
        goal: goalInput,
        maxCards: maxInput,
        preview: previewButton,
        apply: applyButton,
        error: errorNode,
        list: listNode,
        count: countNode,
      },
    };
    if (typeof doc.addEventListener === "function") {
      doc.addEventListener("keydown", onPlanKeydown);
    }
    focusNode(goalInput);
  }

  async function previewPlan() {
    const state = planState;
    if (!state || state.busy) return;
    const goal = fieldValue(state.nodes.goal).trim();
    const maxCards = Number(fieldValue(state.nodes.maxCards));
    if (!goal) {
      setPlanError(state, translate("plan.goalRequired"));
      focusNode(state.nodes.goal);
      return;
    }
    if (!Number.isInteger(maxCards) || maxCards < MIN_PLAN_CARDS) {
      setPlanError(state, translate("plan.maxInvalid"));
      focusNode(state.nodes.maxCards);
      return;
    }

    state.token += 1;
    const token = state.token;
    state.cards = [];
    state.previewed = false;
    state.goal = "";
    state.maxCards = 0;
    renderPlanPreview(state);
    clearPlanError(state);
    updatePlanApply(state);
    setPlanBusy(state, true, "preview");

    const result = await requestAction("plan", { goal, maxCards });
    if (destroyed || planState !== state || state.token !== token) return;
    setPlanBusy(state, false);
    if (!result.ok) {
      setPlanError(state, actionErrorDetail(result.error) || translate("plan.error"));
      reportError(result.error);
      return;
    }
    const plan = extractPlan(result.payload);
    state.cards = plan.cards;
    state.previewed = true;
    state.goal = goal;
    state.maxCards = maxCards;
    state.structured = plan.structured;
    renderPlanPreview(state);
    clearPlanError(state);
    updatePlanApply(state);
    if (plan.cards.length === 0 && !plan.structured && plan.raw) {
      setPlanError(state, translate("plan.previewFailed") + "\n" + summarizeActionOutput(plan.raw, 500));
    }
  }

  async function applyPlan() {
    const state = planState;
    if (!state || state.busy) return;
    const goal = fieldValue(state.nodes.goal).trim();
    const maxCards = Number(fieldValue(state.nodes.maxCards));
    if (!state.previewed || state.cards.length === 0) {
      setPlanError(state, translate("plan.previewFirst"));
      return;
    }
    if (!Number.isInteger(maxCards) || maxCards < MIN_PLAN_CARDS) {
      setPlanError(state, translate("plan.maxInvalid"));
      return;
    }
    if (goal !== state.goal || maxCards !== state.maxCards) {
      setPlanError(state, translate("plan.stale"));
      return;
    }

    state.token += 1;
    const token = state.token;
    clearPlanError(state);
    setPlanBusy(state, true, "apply");
    const result = await requestAction("plan", { goal, maxCards, apply: true });
    if (destroyed || planState !== state || state.token !== token) return;
    if (!result.ok) {
      setPlanBusy(state, false);
      setPlanError(state, actionErrorDetail(result.error) || translate("plan.error"));
      reportError(result.error);
      return;
    }
    closePlanDialog();
    if (!destroyed) await refresh();
    if (!destroyed) showToast("success", translate("toast.planWritten"), translate("toast.runHint"));
  }

  // --- drawer --------------------------------------------------------------

  function onDrawerKeydown(event) {
    if (event && (event.key === "Escape" || event.key === "Esc")) closeDrawer();
  }

  function closeDrawer() {
    if (drawerNode && drawerNode.parentNode) drawerNode.parentNode.removeChild(drawerNode);
    drawerNode = null;
    drawerState = null;
    if (typeof doc.removeEventListener === "function") {
      doc.removeEventListener("keydown", onDrawerKeydown);
    }
  }

  function mountDrawer(eyebrow, title, ariaLabel) {
    closeHelp(false);
    closePlanDialog(false);
    closeDrawer();

    const panel = element(doc, "aside", "hive-drawer");
    setAttr(panel, "role", "dialog");
    setAttr(panel, "aria-label", ariaLabel || title);

    const head = element(doc, "div", "hive-drawer-head");
    const titleBox = element(doc, "div", "hive-drawer-titlebox");
    titleBox.appendChild(element(doc, "div", "hive-drawer-eyebrow", eyebrow));
    titleBox.appendChild(element(doc, "h2", "hive-drawer-title", title));
    head.appendChild(titleBox);

    const closeButton = element(doc, "button", "hive-btn hive-btn-ghost", translate("drawer.close"));
    setAttr(closeButton, "type", "button");
    setAttr(closeButton, "title", translate("drawer.closeAria"));
    setAttr(closeButton, "aria-label", translate("drawer.closeAria"));
    closeButton.addEventListener("click", closeDrawer);
    head.appendChild(closeButton);
    panel.appendChild(head);

    const body = element(doc, "div", "hive-drawer-body");
    panel.appendChild(body);

    // Keep the drawer inside the themed frame so it inherits host variable overrides.
    frame.appendChild(panel);
    drawerNode = panel;
    if (typeof doc.addEventListener === "function") {
      doc.addEventListener("keydown", onDrawerKeydown);
    }
    return body;
  }

  function openResultDrawer(title, output) {
    const body = mountDrawer(
      translate("drawer.actionOutput"),
      title,
      translate("drawer.actionOutput") + ": " + title,
    );
    drawerState = { kind: "output", title, output };
    body.appendChild(element(doc, "div", "hive-section-label", translate("drawer.output")));
    body.appendChild(element(doc, "pre", "hive-json", output || translate("drawer.noOutput")));
  }

  function openAgentDrawer(agent) {
    const raw = findRawAgent(agent) || { ...agent };
    const title = agent.agent || translate("agent.unknown");
    const body = mountDrawer(
      agent.state || translate("agent.idle"),
      title,
      translate("agents.openAria") + " " + title,
    );
    drawerState = { kind: "agent", agent };
    body.appendChild(element(doc, "div", "hive-section-label", translate("drawer.rawJson")));
    body.appendChild(element(doc, "pre", "hive-json", JSON.stringify(raw, null, 2)));
  }

  function openDrawer(card, lane) {
    const raw = findRawTask(card) || { ...card, state: lane };
    const title = card.title || translate("card.untitled");
    const body = mountDrawer(
      laneLabel(lane) + " · " + (card.id || translate("card.noId")),
      title,
      translate("drawer.cardAria") + " " + (card.title || card.id || translate("card.untitled")),
    );
    drawerState = { kind: "card", card, lane };
    const actions = actionsForState(lane, lastModel ? lastModel.writable : false);

    if (actions.length > 0) {
      const actionRow = element(doc, "div", "hive-actions-row");
      setAttr(actionRow, "aria-label", translate("drawer.cardActions"));
      for (const action of actions) {
        const button = element(doc, "button", "hive-btn", translate(action.labelKey));
        setAttr(button, "type", "button");
        setAttr(button, "title", translate(action.helpKey));
        setAttr(button, "aria-label", translate(action.helpKey));
        button.addEventListener("click", () => {
          void runCardAction(action.name, card, lane);
        });
        actionRow.appendChild(button);
      }
      body.appendChild(actionRow);
    } else {
      const note = element(
        doc,
        "div",
        "hive-note",
        lastModel && lastModel.writable ? translate("drawer.noActions") : translate("drawer.readOnly"),
      );
      body.appendChild(note);
    }

    const label = element(doc, "div", "hive-section-label", translate("drawer.rawJson"));
    body.appendChild(label);
    const pre = element(doc, "pre", "hive-json", JSON.stringify(raw, null, 2));
    body.appendChild(pre);
  }

  // --- actions -------------------------------------------------------------

  function makeActionFailure(name, payload, status) {
    const stderr = asString(payload && payload.stderr).trim();
    const stdout = asString(payload && payload.stdout).trim();
    const detail = stderr || stdout;
    const error = new Error(
      "hive action " +
        name +
        " failed" +
        (status ? " (HTTP " + status + ")" : "") +
        (detail ? ": " + summarizeActionOutput(detail) : ""),
    );
    error.action = name;
    error.stderr = stderr;
    error.stdout = stdout;
    error.code = payload && payload.code;
    return error;
  }

  async function requestAction(name, body) {
    if (!fetchImpl) return { ok: false, error: new Error("hive: fetch is not available") };
    const url = actionsUrl + "/" + encodeURIComponent(name);
    let response;
    try {
      response = await fetchImpl(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body || {}),
      });
    } catch (error) {
      return { ok: false, error };
    }
    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    if (!response || response.ok === false) {
      return { ok: false, error: makeActionFailure(name, payload, response ? response.status : 0) };
    }
    if (payload && payload.ok === false) {
      return { ok: false, error: makeActionFailure(name, payload, response.status) };
    }
    return { ok: true, payload: payload && typeof payload === "object" ? payload : {} };
  }

  async function postAction(name, body) {
    if (destroyed) return false;
    const result = await requestAction(name, body);
    if (!result.ok) {
      if (!destroyed) {
        setStatus("status.actionFailed", "error");
        reportError(result.error);
        showToast("error", translate("status.actionFailed"), actionErrorDetail(result.error));
      }
      return false;
    }
    if (!destroyed) {
      closeToast();
      await refresh();
    }
    return result.payload;
  }

  async function runToolbarAction(action, triggerButton) {
    if (destroyed || !action) return;
    switch (action.name) {
      case "mode":
        await postAction("mode", action.body || { mode: "free", reason: "panel" });
        break;
      case "add": {
        const title = ask(translate("prompt.newTitle"), "");
        if (title === null || !title.trim()) return;
        const role = ask(translate("prompt.role"), "coder");
        if (role === null) return;
        const scope = ask(translate("prompt.scope"), "");
        if (scope === null) return;
        const after = ask(translate("prompt.after"), "");
        if (after === null) return;
        await postAction("add", {
          title: title.trim(),
          role: role.trim() || "coder",
          scope: splitList(scope),
          after: splitList(after),
        });
        break;
      }
      case "plan":
        openPlanDialog(triggerButton);
        break;
      case "run":
        await postAction("run", action.body || { concurrency: 3, timeout: "15m" });
        break;
      case "learn": {
        const scope = ask(translate("prompt.lessonScope"), "");
        if (scope === null || !scope.trim()) return;
        const text = ask(translate("prompt.lessonText"), "");
        if (text === null || !text.trim()) return;
        await postAction("learn", { scope: scope.trim(), text: text.trim() });
        break;
      }
      case "recall": {
        const scope = ask(translate("prompt.recallScope"), "");
        if (scope === null || !scope.trim()) return;
        const result = await postAction("recall", { scope: scope.trim() });
        if (!result || destroyed) return;
        const output = [result.stdout, result.stderr].filter(Boolean).join("\n");
        openResultDrawer(translate("action.recall") + " · " + scope.trim(), output);
        break;
      }
      case "commit": {
        const message = ask(translate("prompt.commitMessage"), "panel commit");
        if (message === null) return;
        const paths = ask(translate("prompt.paths"), "");
        if (paths === null) return;
        await postAction("commit", { message: message.trim() || "panel commit", set: splitList(paths) });
        break;
      }
      default:
        break;
    }
  }

  async function runCardAction(name, card, lane) {
    if (destroyed) return;
    let ok = false;
    switch (name) {
      case "claim": {
        const agent = ask(translate("prompt.claimAgent"), "panel");
        if (agent === null) return;
        ok = await postAction("claim", { id: card.id, agent: agent.trim() || "panel" });
        break;
      }
      case "done": {
        const sha = ask(translate("prompt.commitSha"), "");
        if (sha === null) return;
        const body = { id: card.id };
        if (sha.trim()) body.sha = sha.trim();
        ok = await postAction("done", body);
        break;
      }
      case "fail": {
        const reason = ask(translate("prompt.failReason"), "");
        if (reason === null || !reason.trim()) return;
        ok = await postAction("fail", { id: card.id, reason: reason.trim() });
        break;
      }
      case "retry":
        ok = await postAction("retry", { id: card.id });
        break;
      default:
        break;
    }
    if (ok && !destroyed) {
      closeDrawer();
      void refresh();
    }
  }

  // --- rendering -----------------------------------------------------------

  function renderStats(model) {
    clearNode(statsNode);
    const total = element(doc, "span", "hive-stat is-total");
    total.appendChild(element(doc, "strong", null, String(model.stats.total)));
    total.appendChild(element(doc, "span", "hive-stat-unit", " " + translate("stats.cards")));
    statsNode.appendChild(total);

    for (const state of LANE_ORDER) {
      const count = model.stats.byState[state];
      if (count === undefined || count === null) continue;
      const pill = element(doc, "span", "hive-stat", laneLabel(state) + " " + count);
      statsNode.appendChild(pill);
    }

    if (model.stats.oldestPending) {
      const oldest = element(
        doc,
        "span",
        "hive-stat is-warn",
        translate("stats.oldest") + " " + formatTime(model.stats.oldestPending),
      );
      setAttr(oldest, "title", model.stats.oldestPending);
      statsNode.appendChild(oldest);
    }

    const roleSummary = Object.keys(model.stats.byRole)
      .map((role) => role + " " + model.stats.byRole[role])
      .join(" · ");
    setAttr(statsNode, "title", roleSummary ? translate("stats.byRoleTitle") + roleSummary : "");
  }

  function renderFreezeBanner(model) {
    clearNode(freezeSlot);
    if (model.mode !== "freeze") return;
    const banner = element(doc, "div", "hive-freeze-banner");
    setAttr(banner, "role", "status");
    banner.appendChild(element(doc, "span", "hive-freeze-text", translate("mode.freeze.banner")));
    if (model.writable) {
      const button = element(doc, "button", "hive-btn", translate("action.unfreeze"));
      setAttr(button, "type", "button");
      setAttr(button, "title", translate("help.action.unfreeze"));
      setAttr(button, "aria-label", translate("help.action.unfreeze"));
      button.addEventListener("click", () => {
        void postAction("mode", { mode: "free", reason: "panel" });
      });
      banner.appendChild(button);
    }
    freezeSlot.appendChild(banner);
  }

  function renderActions(model) {
    clearNode(actionsNode);
    for (const action of model.actions) {
      const button = element(doc, "button", "hive-btn", translate(action.labelKey));
      setAttr(button, "type", "button");
      setAttr(button, "title", translate(action.helpKey));
      setAttr(button, "aria-label", translate(action.helpKey));
      button.addEventListener("click", () => {
        void runToolbarAction(action, button);
      });
      if (action.name === "plan" && planDialogNode) planTriggerButton = button;
      actionsNode.appendChild(button);
    }
  }

  function renderAgents(model) {
    clearNode(agentPills);
    agentsCount.textContent = String(model.agents.length);
    if (model.agents.length === 0) {
      agentPills.appendChild(element(doc, "span", "hive-agents-empty", translate("agents.empty")));
      return;
    }
    for (const agent of model.agents) {
      const name = agent.agent || translate("agent.unknown");
      const task = agent.task || translate("agent.idle");
      const pill = element(doc, "button", "hive-agent-pill");
      setAttr(pill, "type", "button");
      const label =
        translate("agents.openAria") +
        " " +
        name +
        " · " +
        (agent.state || translate("agent.idle")) +
        " · " +
        task;
      setAttr(pill, "title", label);
      setAttr(pill, "aria-label", label);

      pill.appendChild(element(doc, "span", "hive-agent-pill-name", name));
      const dot = element(doc, "span", "hive-dot is-" + safeClassToken(agent.state));
      setAttr(dot, "title", agent.state || translate("agent.idle"));
      pill.appendChild(dot);
      const taskNode = element(doc, "span", "hive-agent-pill-task", task);
      setAttr(taskNode, "title", task);
      pill.appendChild(taskNode);

      pill.addEventListener("click", () => {
        openAgentDrawer(agent);
      });
      agentPills.appendChild(pill);
    }
  }

  function renderCard(card, lane) {
    const node = element(doc, "article", "hive-card");
    setAttr(node, "tabindex", "0");
    setAttr(node, "role", "button");
    const openLabel = translate("card.openAria") + " " + (card.title || card.id || translate("card.untitled"));
    setAttr(node, "aria-label", openLabel);
    setAttr(node, "title", openLabel);

    node.appendChild(element(doc, "div", "hive-card-title", card.title || translate("card.untitled")));

    const meta = [];
    if (card.role) meta.push(translate("card.role") + " " + card.role);
    if (card.owner) meta.push(translate("card.owner") + " " + card.owner);
    if (meta.length) node.appendChild(element(doc, "div", "hive-card-meta", meta.join(" · ")));

    if (card.scope.length) {
      const scopes = element(doc, "div", "hive-scopes");
      for (const scope of card.scope) {
        const chip = element(doc, "span", "hive-scope", scope);
        setAttr(chip, "title", scope);
        scopes.appendChild(chip);
      }
      node.appendChild(scopes);
    }

    if (card.reason) {
      node.appendChild(element(doc, "div", "hive-reason", card.reason));
    }

    const foot = element(doc, "div", "hive-card-foot");
    foot.appendChild(element(doc, "span", "hive-card-id", card.id || translate("card.noId")));
    foot.appendChild(element(doc, "span", "hive-card-state", laneLabel(lane)));
    node.appendChild(foot);

    node.addEventListener("click", () => openDrawer(card, lane));
    node.addEventListener("keydown", (event) => {
      if (!event || (event.key !== "Enter" && event.key !== " ")) return;
      if (typeof event.preventDefault === "function") event.preventDefault();
      openDrawer(card, lane);
    });
    return node;
  }

  function renderStageChips(model) {
    clearNode(stageChips);
    setAttr(stageChips, "aria-label", translate("board.filtersAria"));
    stageChipEntries = [];
    const total = LANE_ORDER.reduce((sum, lane) => sum + (model.lanes[lane] || []).length, 0);
    const addChip = (filter, text, label) => {
      const chip = element(doc, "button", "hive-stage-chip" + (stageFilter === filter ? " is-active" : ""));
      setAttr(chip, "type", "button");
      setAttr(chip, "aria-pressed", stageFilter === filter ? "true" : "false");
      setAttr(chip, "title", label);
      setAttr(chip, "aria-label", label);
      chip.textContent = text;
      chip.addEventListener("click", () => {
        selectStageFilter(filter);
      });
      stageChips.appendChild(chip);
      stageChipEntries.push({ filter, chip });
    };
    addChip("all", translate("board.all") + " " + total, translate("board.showAll"));
    for (const lane of LANE_ORDER) {
      const count = (model.lanes[lane] || []).length;
      const label = laneLabel(lane);
      addChip(
        lane,
        label + " " + count,
        translate("board.filterChip").replace("{lane}", label).replace("{count}", String(count)),
      );
    }
  }

  function selectStageFilter(filter) {
    stageFilter = filter;
    for (const entry of stageChipEntries) {
      entry.chip.className = "hive-stage-chip" + (entry.filter === filter ? " is-active" : "");
      setAttr(entry.chip, "aria-pressed", entry.filter === filter ? "true" : "false");
    }
    if (lastModel) renderLanes(lastModel);
  }

  function renderLanes(model) {
    clearNode(lanesNode);
    boardCount.textContent = String(model.stats.total);
    for (const lane of LANE_ORDER) {
      const cards = model.lanes[lane] || [];
      const classes = ["hive-lane", "hive-lane-" + lane];
      if (cards.length === 0) classes.push("is-empty");
      if (stageFilter !== "all" && stageFilter !== lane) classes.push("is-filtered-out");
      const column = element(doc, "section", classes.join(" "));
      const head = element(doc, "div", "hive-lane-head");
      head.appendChild(element(doc, "span", "hive-lane-name", laneLabel(lane)));
      head.appendChild(element(doc, "span", "hive-count", String(cards.length)));
      column.appendChild(head);

      const list = element(doc, "div", "hive-lane-cards");
      if (cards.length === 0) {
        list.appendChild(emptyState("—"));
      } else {
        for (const card of cards) list.appendChild(renderCard(card, lane));
      }
      column.appendChild(list);
      lanesNode.appendChild(column);
    }

    const visible = stageFilter === "all" ? model.lanes : { [stageFilter]: model.lanes[stageFilter] || [] };
    const visibleCount = Object.values(visible).reduce((sum, cards) => sum + (cards || []).length, 0);
    if (visibleCount === 0) {
      filterEmpty.textContent = translate("board.emptyFilter");
      filterEmpty.className = "hive-filter-empty is-visible";
    } else {
      filterEmpty.textContent = "";
      filterEmpty.className = "hive-filter-empty";
    }
  }

  function renderEvents(model) {
    clearNode(eventsList);
    eventsLabel.textContent = translate("pane.events");
    eventsCount.textContent = String(model.events.length);
    eventsCaret.textContent = eventsExpanded ? "▾" : "▸";
    eventsDrawer.className = "hive-events-drawer" + (eventsExpanded ? " is-open" : "");
    setAttr(eventsToggle, "aria-expanded", eventsExpanded ? "true" : "false");
    const toggleLabel = eventsExpanded ? translate("events.collapse") : translate("events.showAll");
    setAttr(eventsToggle, "title", toggleLabel);
    setAttr(eventsToggle, "aria-label", toggleLabel);

    const events = eventsExpanded ? model.events : model.events.slice(0, 3);
    if (events.length === 0) {
      eventsList.appendChild(emptyState(translate("events.empty")));
      return;
    }
    for (const event of events) {
      const row = element(doc, "div", "hive-event");
      const time = element(doc, "time", "hive-event-time", formatTime(event.ts));
      setAttr(time, "datetime", event.ts);
      row.appendChild(time);
      row.appendChild(element(doc, "span", "hive-event-kind", event.kind || translate("event.unknown")));
      const detail = [];
      if (event.task) detail.push(event.task);
      if (event.actor) detail.push("@" + event.actor);
      row.appendChild(element(doc, "span", "hive-event-text", detail.join(" ") || "—"));
      eventsList.appendChild(row);
    }
  }

  function render(model) {
    repoNode.textContent = model.repo || "—";
    setAttr(repoNode, "title", model.repo);
    timeNode.textContent = model.at ? formatStamp(model.at) : "—";
    setAttr(timeNode, "datetime", model.at);

    renderStats(model);
    renderActions(model);
    renderFreezeBanner(model);
    renderAgents(model);
    renderStageChips(model);
    renderLanes(model);
    renderEvents(model);
  }

  // --- locale --------------------------------------------------------------

  /** Re-render the current snapshot (and any open drawer or help) in the active language. */
  function rerender() {
    if (destroyed) return;
    const helpWasOpen = helpOpen;
    if (helpWasOpen) closeHelp(false);
    if (planDialogNode) closePlanDialog(false);
    try {
      applyChrome();
      if (lastModel) render(lastModel);
    } catch (error) {
      reportError(error);
    }
    const state = drawerState;
    if (state) {
      closeDrawer();
      if (state.kind === "output") openResultDrawer(state.title, state.output);
      else if (state.kind === "agent") openAgentDrawer(state.agent);
      else openDrawer(state.card, state.lane);
    }
    if (helpWasOpen) openHelp();
  }

  // --- data flow -----------------------------------------------------------

  function setSnapshot(snapshot) {
    if (destroyed) return null;
    lastSnapshot = isRecord(snapshot) ? snapshot : {};
    const model = renderModel(lastSnapshot);
    lastModel = model;
    try {
      render(model);
      setStatus(null);
    } catch (error) {
      reportError(error);
    }
    if (planDialogNode && !model.writable) closePlanDialog(false);
    if (helpOpen && helpSignature !== helpSignatureOf(model)) {
      closeHelp(false);
      openHelp();
    }
    return model;
  }

  async function doRefresh() {
    if (!fetchImpl) {
      const missing = new Error("hive: fetch is not available");
      if (!destroyed) {
        setStatus("status.disconnected", "error");
        reportError(missing);
      }
      return;
    }
    try {
      const response = await fetchImpl(snapshotUrl, {
        cache: "no-store",
        headers: { accept: "application/json" },
      });
      if (!response || response.ok === false) {
        throw new Error("hive snapshot failed with status " + (response ? response.status : "none"));
      }
      const data = await response.json();
      if (!destroyed) setSnapshot(data);
    } catch (error) {
      if (!destroyed) {
        setStatus("status.disconnected", "error");
        reportError(error);
      }
    }
  }

  function refresh() {
    if (destroyed) return Promise.resolve();
    if (refreshPromise) return refreshPromise;
    refreshPromise = doRefresh().finally(() => {
      refreshPromise = null;
    });
    return refreshPromise;
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (unsubscribeLocale) {
      try {
        unsubscribeLocale();
      } catch {
        // Disposal must never throw.
      }
      unsubscribeLocale = null;
    }
    if (timer !== null) {
      unschedule(timer);
      timer = null;
    }
    closeHelp(false);
    closePlanDialog(false);
    closeToast();
    closeDrawer();
    if (frame.parentNode) frame.parentNode.removeChild(frame);
    lastSnapshot = null;
    lastModel = null;
  }

  applyChrome();

  if (typeof opts.subscribeLocale === "function") {
    try {
      const unsubscribe = opts.subscribeLocale(rerender);
      if (typeof unsubscribe === "function") unsubscribeLocale = unsubscribe;
    } catch (error) {
      reportError(error);
    }
  }

  timer = schedule(() => {
    void refresh();
  }, intervalMs);
  void refresh();

  return { setSnapshot, destroy, refresh, rerender };
}

      return { mount: mount, renderModel: renderModel, messages: messages }
    })()
    var HIVE_PANEL_CSS = "/*\n * hive-panel-ui\n * Dark-first, host-themed through four variables:\n *   --hive-bg, --hive-fg, --hive-line, --hive-accent\n * Defaults live on a zero-specificity :root rule and every rule keeps a fallback,\n * so a host can override the variables on :root, body, a wrapper, or .hive.\n */\n\n:where(:root) {\n  --hive-bg: #0b0f17;\n  --hive-fg: #e6edf3;\n  --hive-line: #232b38;\n  --hive-accent: #58c4dc;\n  --hive-ok: #7ee787;\n  --hive-warn: #f0b429;\n  --hive-danger: #ff7b72;\n  --hive-info: #79c0ff;\n}\n\n.hive,\n.hive *,\n.hive *::before,\n.hive *::after {\n  box-sizing: border-box;\n}\n\n.hive {\n  /* Derived helpers; the four required variables use inline fallbacks. */\n  --hive-fg-soft: color-mix(in srgb, var(--hive-fg, #e6edf3) 62%, transparent);\n  --hive-fg-faint: color-mix(in srgb, var(--hive-fg, #e6edf3) 40%, transparent);\n  --hive-surface: color-mix(in srgb, var(--hive-fg, #e6edf3) 4%, transparent);\n  --hive-surface-strong: color-mix(in srgb, var(--hive-fg, #e6edf3) 8%, transparent);\n  --hive-surface-hover: color-mix(in srgb, var(--hive-fg, #e6edf3) 11%, transparent);\n  --hive-accent-soft: color-mix(in srgb, var(--hive-accent, #58c4dc) 17%, transparent);\n  --hive-mono: ui-monospace, \"SFMono-Regular\", \"JetBrains Mono\", Menlo, Consolas, monospace;\n\n  display: flex;\n  flex-direction: column;\n  width: 100%;\n  height: 100%;\n  min-height: 480px;\n  overflow: hidden;\n  border: 1px solid var(--hive-line, #232b38);\n  border-radius: 12px;\n  background: var(--hive-bg, #0b0f17);\n  color: var(--hive-fg, #e6edf3);\n  font: 13px/1.45 ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, \"Segoe UI\", sans-serif;\n  color-scheme: dark;\n}\n\n.hive ::selection {\n  background: color-mix(in srgb, var(--hive-accent, #58c4dc) 35%, transparent);\n}\n\n/* ------------------------------------------------------------------ top bar */\n\n.hive-bar {\n  display: flex;\n  flex: 0 0 auto;\n  flex-wrap: wrap;\n  align-items: center;\n  gap: 8px 12px;\n  padding: 9px 14px;\n  border-bottom: 1px solid var(--hive-line, #232b38);\n  background: color-mix(in srgb, var(--hive-fg, #e6edf3) 2%, transparent);\n}\n\n.hive-ident {\n  display: flex;\n  align-items: baseline;\n  gap: 8px;\n  min-width: 0;\n}\n\n.hive-brand {\n  color: var(--hive-accent, #58c4dc);\n  font-size: 10px;\n  font-weight: 750;\n  letter-spacing: 0.18em;\n  text-transform: uppercase;\n}\n\n.hive-repo {\n  max-width: min(34vw, 360px);\n  overflow: hidden;\n  color: var(--hive-fg-soft);\n  font-family: var(--hive-mono);\n  font-size: 11.5px;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n.hive-time {\n  color: var(--hive-fg-soft);\n  font-family: var(--hive-mono);\n  font-size: 11px;\n  font-variant-numeric: tabular-nums;\n  white-space: nowrap;\n}\n\n.hive-badge {\n  padding: 2px 8px;\n  border: 1px solid var(--hive-line, #232b38);\n  border-radius: 999px;\n  font-size: 10px;\n  font-weight: 650;\n  letter-spacing: 0.09em;\n  line-height: 1.5;\n  text-transform: uppercase;\n  white-space: nowrap;\n}\n\n.hive-badge.is-free {\n  border-color: color-mix(in srgb, var(--hive-accent, #58c4dc) 45%, transparent);\n  background: var(--hive-accent-soft);\n  color: var(--hive-accent, #58c4dc);\n}\n\n.hive-badge.is-freeze {\n  border-color: color-mix(in srgb, var(--hive-warn) 45%, transparent);\n  background: color-mix(in srgb, var(--hive-warn) 14%, transparent);\n  color: var(--hive-warn);\n}\n\n.hive-badge.is-custom {\n  color: var(--hive-fg-soft);\n}\n\n.hive-stats {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  gap: 5px;\n  min-width: 0;\n}\n\n.hive-stat {\n  padding: 1px 7px;\n  border: 1px solid transparent;\n  border-radius: 6px;\n  background: var(--hive-surface);\n  color: var(--hive-fg-soft);\n  font-size: 10.5px;\n  font-variant-numeric: tabular-nums;\n  line-height: 1.7;\n  white-space: nowrap;\n}\n\n.hive-stat strong {\n  color: var(--hive-fg, #e6edf3);\n  font-weight: 650;\n}\n\n.hive-stat.is-total {\n  color: var(--hive-fg, #e6edf3);\n}\n\n.hive-stat.is-warn {\n  color: var(--hive-warn);\n  background: color-mix(in srgb, var(--hive-warn) 10%, transparent);\n}\n\n.hive-status {\n  color: var(--hive-danger);\n  font-size: 10px;\n  font-weight: 700;\n  letter-spacing: 0.09em;\n  text-transform: uppercase;\n  white-space: nowrap;\n}\n\n.hive-status:empty {\n  display: none;\n}\n\n.hive-status::before {\n  content: \"● \";\n  font-size: 9px;\n}\n\n.hive-status.is-error {\n  color: var(--hive-danger);\n}\n\n.hive-status.is-info {\n  color: var(--hive-info);\n}\n\n.hive-actions {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 6px;\n  margin-left: auto;\n}\n\n/* ------------------------------------------------------------------ buttons */\n\n.hive-btn {\n  appearance: none;\n  padding: 4px 10px;\n  border: 1px solid var(--hive-line, #232b38);\n  border-radius: 7px;\n  background: var(--hive-surface-strong);\n  color: var(--hive-fg, #e6edf3);\n  font: inherit;\n  font-size: 11.5px;\n  font-weight: 550;\n  line-height: 1.5;\n  cursor: pointer;\n  transition: border-color 120ms ease, background 120ms ease, color 120ms ease;\n}\n\n.hive-btn:hover {\n  border-color: color-mix(in srgb, var(--hive-accent, #58c4dc) 55%, var(--hive-line, #232b38));\n  background: var(--hive-accent-soft);\n}\n\n.hive-btn:active {\n  transform: translateY(1px);\n}\n\n.hive-btn:focus-visible {\n  outline: 2px solid var(--hive-accent, #58c4dc);\n  outline-offset: 1px;\n}\n\n.hive-btn-ghost {\n  padding: 3px 8px;\n  border-color: transparent;\n  background: transparent;\n  color: var(--hive-fg-soft);\n  font-size: 11px;\n}\n\n/* ------------------------------------------------------------------- layout */\n\n.hive-main {\n  display: grid;\n  flex: 1 1 auto;\n  grid-template-columns: minmax(185px, 230px) minmax(0, 1fr) minmax(215px, 300px);\n  min-height: 0;\n}\n\n.hive-pane {\n  display: flex;\n  flex-direction: column;\n  min-width: 0;\n  min-height: 0;\n}\n\n.hive-agents {\n  border-right: 1px solid var(--hive-line, #232b38);\n  background: color-mix(in srgb, var(--hive-fg, #e6edf3) 1.5%, transparent);\n}\n\n.hive-events {\n  border-left: 1px solid var(--hive-line, #232b38);\n  background: color-mix(in srgb, var(--hive-fg, #e6edf3) 1.5%, transparent);\n}\n\n.hive-pane-head {\n  display: flex;\n  flex: 0 0 auto;\n  align-items: center;\n  gap: 7px;\n  padding: 8px 12px;\n  border-bottom: 1px solid var(--hive-line, #232b38);\n  color: var(--hive-fg-soft);\n  font-size: 10px;\n  font-weight: 650;\n  letter-spacing: 0.12em;\n  text-transform: uppercase;\n}\n\n.hive-hint {\n  color: var(--hive-fg-faint);\n  font-size: 9.5px;\n  font-weight: 500;\n  letter-spacing: 0.04em;\n  text-transform: none;\n}\n\n.hive-count {\n  min-width: 18px;\n  margin-left: auto;\n  padding: 0 6px;\n  border-radius: 999px;\n  background: var(--hive-surface);\n  color: var(--hive-fg-soft);\n  font-family: var(--hive-mono);\n  font-size: 10px;\n  font-variant-numeric: tabular-nums;\n  line-height: 17px;\n  text-align: center;\n}\n\n.hive-scroll {\n  display: flex;\n  flex: 1 1 auto;\n  flex-direction: column;\n  gap: 7px;\n  min-height: 0;\n  padding: 10px;\n  overflow-x: hidden;\n  overflow-y: auto;\n  scrollbar-color: var(--hive-line, #232b38) transparent;\n  scrollbar-width: thin;\n}\n\n.hive-empty {\n  padding: 14px 10px;\n  color: var(--hive-fg-faint);\n  font-size: 11px;\n  text-align: center;\n}\n\n/* ------------------------------------------------------------------- agents */\n\n.hive-agent {\n  padding: 8px 10px;\n  border: 1px solid var(--hive-line, #232b38);\n  border-radius: 8px;\n  background: var(--hive-surface);\n}\n\n.hive-agent-head {\n  display: flex;\n  align-items: center;\n  gap: 7px;\n  font-weight: 600;\n}\n\n.hive-agent-name {\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n.hive-dot {\n  width: 7px;\n  height: 7px;\n  flex: 0 0 auto;\n  border-radius: 50%;\n  background: var(--hive-fg-faint);\n  box-shadow: 0 0 0 3px color-mix(in srgb, var(--hive-fg, #e6edf3) 5%, transparent);\n}\n\n.hive-dot.is-working {\n  background: var(--hive-accent, #58c4dc);\n  box-shadow: 0 0 0 3px var(--hive-accent-soft);\n}\n\n.hive-dot.is-idle {\n  background: var(--hive-fg-faint);\n}\n\n.hive-dot.is-blocked,\n.hive-dot.is-failed {\n  background: var(--hive-danger);\n}\n\n.hive-dot.is-done {\n  background: var(--hive-ok);\n}\n\n.hive-meta {\n  margin-top: 3px;\n  overflow: hidden;\n  color: var(--hive-fg-soft);\n  font-size: 10.5px;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n.hive-agent-files {\n  color: var(--hive-fg-faint);\n  font-family: var(--hive-mono);\n}\n\n/* -------------------------------------------------------------------- lanes */\n\n.hive-board {\n  background:\n    linear-gradient(180deg, color-mix(in srgb, var(--hive-accent, #58c4dc) 3%, transparent), transparent 160px);\n}\n\n.hive-lanes {\n  display: flex;\n  flex: 1 1 auto;\n  align-items: stretch;\n  gap: 9px;\n  min-height: 0;\n  padding: 10px;\n  overflow-x: auto;\n  overflow-y: hidden;\n  scrollbar-color: var(--hive-line, #232b38) transparent;\n  scrollbar-width: thin;\n}\n\n.hive-lane {\n  display: flex;\n  flex: 0 0 232px;\n  flex-direction: column;\n  min-height: 0;\n  overflow: hidden;\n  border: 1px solid var(--hive-line, #232b38);\n  border-radius: 10px;\n  background: color-mix(in srgb, var(--hive-fg, #e6edf3) 2%, transparent);\n}\n\n.hive-lane-head {\n  display: flex;\n  flex: 0 0 auto;\n  align-items: center;\n  gap: 7px;\n  padding: 8px 10px;\n  border-bottom: 1px solid var(--hive-line, #232b38);\n  color: var(--hive-fg-soft);\n  font-size: 10px;\n  font-weight: 700;\n  letter-spacing: 0.1em;\n  text-transform: uppercase;\n}\n\n.hive-lane-head::before {\n  width: 3px;\n  height: 10px;\n  border-radius: 2px;\n  background: var(--hive-fg-faint);\n  content: \"\";\n}\n\n.hive-lane-name {\n  color: var(--hive-fg, #e6edf3);\n}\n\n.hive-lane-pending .hive-lane-head::before {\n  background: var(--hive-accent, #58c4dc);\n}\n\n.hive-lane-claimed .hive-lane-head::before {\n  background: var(--hive-info);\n}\n\n.hive-lane-done .hive-lane-head::before {\n  background: var(--hive-ok);\n}\n\n.hive-lane-blocked .hive-lane-head::before {\n  background: var(--hive-warn);\n}\n\n.hive-lane-failed .hive-lane-head::before {\n  background: var(--hive-danger);\n}\n\n.hive-lane-cards {\n  display: flex;\n  flex: 1 1 auto;\n  flex-direction: column;\n  gap: 7px;\n  min-height: 0;\n  padding: 7px;\n  overflow-x: hidden;\n  overflow-y: auto;\n  scrollbar-color: var(--hive-line, #232b38) transparent;\n  scrollbar-width: thin;\n}\n\n.hive-card {\n  padding: 8px 9px;\n  border: 1px solid var(--hive-line, #232b38);\n  border-radius: 8px;\n  background: var(--hive-surface);\n  cursor: pointer;\n  transition: border-color 120ms ease, background 120ms ease;\n}\n\n.hive-card:hover {\n  border-color: color-mix(in srgb, var(--hive-accent, #58c4dc) 55%, var(--hive-line, #232b38));\n  background: var(--hive-surface-hover);\n}\n\n.hive-card:focus-visible {\n  outline: 2px solid var(--hive-accent, #58c4dc);\n  outline-offset: 1px;\n}\n\n.hive-card-title {\n  overflow-wrap: anywhere;\n  font-size: 12.5px;\n  font-weight: 600;\n  line-height: 1.35;\n}\n\n.hive-card-meta {\n  margin-top: 4px;\n  color: var(--hive-fg-soft);\n  font-size: 10.5px;\n}\n\n.hive-scopes {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 3px;\n  margin-top: 6px;\n}\n\n.hive-scope {\n  max-width: 100%;\n  overflow: hidden;\n  padding: 1px 5px;\n  border: 1px solid var(--hive-line, #232b38);\n  border-radius: 4px;\n  background: var(--hive-surface-strong);\n  color: var(--hive-fg-soft);\n  font-family: var(--hive-mono);\n  font-size: 9.5px;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n.hive-reason {\n  margin-top: 6px;\n  padding: 3px 6px;\n  overflow-wrap: anywhere;\n  border-left: 2px solid var(--hive-danger);\n  border-radius: 0 4px 4px 0;\n  background: color-mix(in srgb, var(--hive-danger) 10%, transparent);\n  color: color-mix(in srgb, var(--hive-danger) 82%, var(--hive-fg, #e6edf3));\n  font-size: 10.5px;\n}\n\n.hive-card-foot {\n  display: flex;\n  justify-content: space-between;\n  gap: 6px;\n  margin-top: 7px;\n  color: var(--hive-fg-faint);\n  font-family: var(--hive-mono);\n  font-size: 9.5px;\n}\n\n.hive-card-id,\n.hive-card-state {\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n.hive-card-state {\n  text-transform: uppercase;\n}\n\n/* ------------------------------------------------------------------- events */\n\n.hive-event {\n  display: grid;\n  grid-template-columns: auto minmax(0, 1fr);\n  gap: 2px 7px;\n  padding: 6px 7px;\n  border: 1px solid transparent;\n  border-radius: 6px;\n  background: var(--hive-surface);\n  font-size: 10.5px;\n}\n\n.hive-event-time {\n  color: var(--hive-fg-faint);\n  font-family: var(--hive-mono);\n  font-variant-numeric: tabular-nums;\n  white-space: nowrap;\n}\n\n.hive-event-kind {\n  justify-self: start;\n  overflow: hidden;\n  color: var(--hive-accent, #58c4dc);\n  font-weight: 600;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n.hive-event-text {\n  grid-column: 1 / -1;\n  overflow-wrap: anywhere;\n  color: var(--hive-fg-soft);\n  font-family: var(--hive-mono);\n  font-size: 10px;\n}\n\n/* ------------------------------------------------------------------- drawer */\n\n.hive-drawer {\n  position: fixed;\n  z-index: 2147483000;\n  top: 0;\n  right: 0;\n  bottom: 0;\n  display: flex;\n  flex-direction: column;\n  width: min(440px, 92vw);\n  border-left: 1px solid var(--hive-line, #232b38);\n  background: color-mix(in srgb, var(--hive-bg, #0b0f17) 97%, var(--hive-fg, #e6edf3) 3%);\n  color: var(--hive-fg, #e6edf3);\n  box-shadow: -24px 0 64px rgb(0 0 0 / 45%);\n  font: 13px/1.45 ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, \"Segoe UI\", sans-serif;\n  color-scheme: dark;\n  animation: hive-drawer-in 150ms ease-out;\n}\n\n.hive-drawer-head {\n  display: flex;\n  align-items: flex-start;\n  gap: 10px;\n  padding: 14px;\n  border-bottom: 1px solid var(--hive-line, #232b38);\n}\n\n.hive-drawer-titlebox {\n  min-width: 0;\n}\n\n.hive-drawer-eyebrow {\n  overflow: hidden;\n  color: var(--hive-fg-faint);\n  font-family: var(--hive-mono);\n  font-size: 9.5px;\n  letter-spacing: 0.05em;\n  text-overflow: ellipsis;\n  text-transform: uppercase;\n  white-space: nowrap;\n}\n\n.hive-drawer-title {\n  margin: 3px 0 0;\n  overflow-wrap: anywhere;\n  color: var(--hive-fg, #e6edf3);\n  font-size: 15px;\n  font-weight: 650;\n  line-height: 1.35;\n}\n\n.hive-drawer-head .hive-btn-ghost {\n  flex: 0 0 auto;\n  margin-left: auto;\n}\n\n.hive-drawer-body {\n  display: flex;\n  flex: 1 1 auto;\n  flex-direction: column;\n  gap: 10px;\n  min-height: 0;\n  padding: 14px;\n  overflow-y: auto;\n  scrollbar-color: var(--hive-line, #232b38) transparent;\n  scrollbar-width: thin;\n}\n\n.hive-actions-row {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 6px;\n}\n\n.hive-note {\n  color: var(--hive-fg-faint);\n  font-size: 11px;\n}\n\n.hive-section-label {\n  margin-top: 2px;\n  color: var(--hive-fg-faint);\n  font-size: 9.5px;\n  font-weight: 650;\n  letter-spacing: 0.1em;\n  text-transform: uppercase;\n}\n\n.hive-json {\n  max-height: 55vh;\n  margin: 0;\n  padding: 10px;\n  overflow: auto;\n  border: 1px solid var(--hive-line, #232b38);\n  border-radius: 8px;\n  background: color-mix(in srgb, var(--hive-fg, #e6edf3) 3%, transparent);\n  color: var(--hive-fg-soft);\n  font-family: var(--hive-mono);\n  font-size: 10.5px;\n  line-height: 1.55;\n  overflow-wrap: anywhere;\n  scrollbar-color: var(--hive-line, #232b38) transparent;\n  scrollbar-width: thin;\n  white-space: pre-wrap;\n}\n\n@keyframes hive-drawer-in {\n  from {\n    opacity: 0;\n    transform: translateX(18px);\n  }\n  to {\n    opacity: 1;\n    transform: translateX(0);\n  }\n}\n\n@media (prefers-reduced-motion: reduce) {\n  .hive-card,\n  .hive-btn {\n    transition: none;\n  }\n\n  .hive-drawer {\n    animation: none;\n  }\n}\n\n/* ------------------------------------------------------------------ compact */\n\n@media (max-width: 920px) {\n  .hive {\n    min-height: 100dvh;\n    height: 100dvh;\n    border-radius: 0;\n  }\n\n  .hive-main {\n    grid-template-columns: minmax(0, 1fr);\n    grid-template-rows: minmax(110px, 17vh) minmax(280px, 1fr) minmax(120px, 20vh);\n  }\n\n  .hive-agents {\n    border-right: 0;\n    border-bottom: 1px solid var(--hive-line, #232b38);\n  }\n\n  .hive-events {\n    border-top: 1px solid var(--hive-line, #232b38);\n    border-left: 0;\n  }\n\n  .hive-agent-list {\n    flex-direction: row;\n    overflow-x: auto;\n    overflow-y: hidden;\n  }\n\n  .hive-agent {\n    flex: 0 0 190px;\n  }\n\n  .hive-drawer {\n    width: 100vw;\n  }\n}\n\n/*\n * DSH theme bridge.\n *\n * The harness declares --dsw-alias-* on <body>, not on :root, so the mapping\n * must live on the panel element: a var() read at :root would find nothing and\n * keep the dark fallback forever. On a standalone page none of the tokens\n * exist and every line falls back to the panel's own palette.\n */\n.hive {\n  --hive-bg: var(--dsw-alias-bg-base, #0b0f17);\n  --hive-fg: var(--dsw-alias-label-primary, #e6edf3);\n  --hive-line: var(--dsw-alias-border-l1, #232b38);\n  --hive-accent: var(--dsw-alias-brand-primary, #58c4dc);\n  --hive-ok: var(--dsw-alias-state-success-primary, #7ee787);\n  --hive-warn: var(--dsw-alias-state-warning-primary, #f0b429);\n  --hive-danger: var(--dsw-alias-state-error-primary, #ff7b72);\n  --hive-info: var(--dsw-alias-brand-primary, #79c0ff);\n}\n"
    function ensureHivePanelCss() {
      if (typeof document === 'undefined') return
      if (document.querySelector('style[data-hive-panel-css]') !== null) return
      var tag = document.createElement('style')
      tag.setAttribute('data-hive-panel-css', '')
      tag.textContent = HIVE_PANEL_CSS
      document.head.appendChild(tag)
    }
    function HivePanelMount(props) {
      var params = props || {}
      var ref = React.useRef(null)
      React.useEffect(function () {
        ensureHivePanelCss()
        var instance = HIVE_PANEL.mount(ref.current, {
          snapshotUrl: HIVE_API_PREFIX + '/snapshot',
          actionsUrl: HIVE_API_PREFIX + '/actions',
          onError: function (error) { console.warn('[hive-panel]', error) },
          t: params.hiveTranslate,
          subscribeLocale: params.hiveLocaleSubscribe,
        })
        return function () { instance.destroy() }
      }, [])
      return React.createElement('div', { ref: ref, style: { height: '100%', minHeight: '240px', overflow: 'auto' } })
    }
    /* ---- end of inlined renderer ---- */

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