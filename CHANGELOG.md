# Changelog

All notable changes to this project are documented in this file. The format is
based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## Unreleased

## [2.2.13] - 2026-12-24

### Changed

- The events expand/collapse caret is larger (16px, 18px hit box, stronger color) and the
  toggle gets a hover background, so the control is visible and obviously clickable.

## [2.2.12] - 2026-12-24

### Fixed

- ensureHivePanelCss now replaces the text of an existing style[data-hive-panel-css]
  tag. A long-lived host page previously kept the old stylesheet after a panel update
  (old 45vh events-drawer height), so collapsed events still left a huge blank area
  even though the new CSS was in the bundle.

## [2.2.11] - 2026-12-24

### Fixed

- The events drawer CSS was only updated in the readable stylesheet block, while the injected
  HIVE_PANEL_CSS still carried the old 400px drawer height: collapsed state left a huge empty
  gap. The embedded stylesheet now hides the list when collapsed (auto height, header only)
  and expands as a 66% overlay.

## [2.2.10] - 2026-12-24

### Changed

- Bundled runner 2.4.10: heartbeat-warn and queen-boundary-violation no longer send digests.

## [2.2.9] - 2026-12-24

### Changed

- Bundled runner 2.4.9: DSH subagent entries show the task title instead of the task id.

## [2.2.8] - 2026-12-24

### Changed

- Event panel is collapsible: default collapsed to its header bar at the bottom, giving the
  lanes the full height. Expanding it opens a 66% overlay above the lanes; only the header
  stays visible when collapsed.

## [2.2.7] - 2026-12-24

### Changed

- Bundled runner 2.4.8: heartbeat-warn no longer wakes the queen with a digest.

## [2.2.6] - 2026-12-24

### Fixed

- Bundled runner 2.4.7: ready cache now invalidates when freeze mode or role caps change.

## [2.2.5] - 2026-12-24

### Changed

- Freeze is no longer a toolbar/help action. The freeze control lives at the bottom of
  Settings -> Other with an explanation; only while the repository is frozen does the
  highlighted banner show, carrying the Unfreeze button.

## [2.2.4] - 2026-12-24

### Fixed

- The freeze banner now actually carries an Unfreeze button (mode=free); before it rendered text only,
  so the only visible toggle was the confusing toolbar freeze action.

## [2.2.3] - 2026-12-24

### Fixed

- The mode toggle is labelled Freeze/Unfreeze (冻结/解冻) instead of Pause/Resume, so it is no
  longer confused with the supervisor pause/resume buttons. Freezing is a persistent hive mode
  ref (tasks mode) that skips all non-fix tasks; supervisor pause does not clear it.

## [2.2.2] - 2026-12-16

### Fixed

- Role limits no longer show a dash for roles without an explicit cap or while the supervisor
  is unavailable: the effective default (supervisor defaultRoleConcurrency, else 5) is shown
  as a number.

## [2.2.1] - 2026-12-16

### Fixed

- Contract refresh no longer requires the queen to be active: a repository with a persistent
  queen-off marker still upgrades its role contracts and (via hive init --force) receives the
  planner role. Previously /queen off froze a repo at its old contract forever.

## [2.2.0] - 2026-12-16

### Added

- Contract version 5: the queen replies to the human in one sentence then hands the goal to
  hive_plan; the 军师 (planner) subagent writes the task tree in the background and its summary
  returns as a message. Bundled runner 2.4.6 and hive 2.9.33 (planner role).

## [2.1.9] - 2026-12-16

### Changed

- Contract version 4: no blocking calls from the queen session (hive_run_round / hive_ops
  test-build actions); one-sentence, ideally one-word first reply; bundled hive 2.9.32.

## [2.1.8] - 2026-12-16

### Changed

- Contract version 3: refreshed queen contracts add the human-facing communication rules
  (answer first, plain language, no blocking on workers, private reasoning) and override
  Quiet Mode for the queen. Bundled hive 2.9.31.

## [2.1.7] - 2026-12-16

### Fixed

- Queen registration after a DSH restart/idle disposal: the registrar now passes the repository
  cwd to setQueenSession instead of relying on live-Session cwd inference (which throws "repo is
  required" when the agent is not loaded). The snapshot could show 女王已接管 while the supervisor
  had no queen (监视器未响应, nothing dispatched). Prompt assemblies also re-register the queen
  idempotently to self-heal.
- Install range bumped to ^2.1.7 (includes the earlier 2.1.6 contract v2 / task vocabulary).

## [2.1.6] - 2026-12-11

### Fixed

- Contract version 2: queen contracts are refreshed with the vocabulary hard rule (Chinese output
  says 任务, never 卡/卡片), and bundled hive 2.9.28 / runner 2.4.5 share the task-only wording in
  tool fields, tool results and supervision digests.

## [2.1.5] - 2026-12-11

### Fixed

- Bundled CLIs pick up the new-project fixes: hive 2.9.27 (init creates the empty baseline
  commit so workers have a HEAD without staging user files), merge-on-commit 2.2.1 (trailing
  whitespace is advisory, only leftover conflict markers block) and hive-consensus 1.7.2
  (generated lesson frontmatter has no trailing space). Install range bumped to ^2.1.5.

## [2.1.4] - 2026-12-10

### Fixed

- Bundled supervisor dsh-hive-runner 2.4.4: per-role settings list every built-in role (worker
  included) and discover roles declared in .hive/roles.yaml; legacy queue counters in
  .hive/limits.json are no longer shown as roles. Install range bumped to ^2.1.4.

## [2.1.3] - 2026-12-10

### Documentation

- Install and upgrade commands pin the current range (dsh-hive-panel@^2.1.3): pnpm's 24h
  release-age gate otherwise resolves an older build right after a release, which is how a
  one-click install ended up on 2.0.x without a supervisor.
- New "Upgrading from 2.0.x" section: re-add the pinned package, delete the old standalone
  hive-runner entry from the profile patch (the panel mounts the supervisor itself), restart.
  Notes that the DSH plugin manager Update action obeys the same age gate.

## [2.1.2] - 2026-12-10

### Fixed

- Hoisted profiles (nodeLinker: hoisted) now resolve the declared dependency bins before the shared
  node_modules/.bin links. Both @d86e/hive and hive-consensus publish a bin named "hive"; the shared
  link could point at the older consensus CLI (1.7.1), so one-click installs ran the wrong CLI.
  The panel now runs the @d86e/hive copy it declares (2.9.24) and falls back to PATH first.

## [2.1.1] - 2026-12-10

### Fixed

- One install now works without any profile paths: the panel resolves the Hive CLIs from PATH
  first, falls back to its bundled dependency binaries (updated to the current majors: hive
  2.9.24, hive-tasks 1.16, hive-runner 1.7, hive-consensus 1.7.1, merge-on-commit 2.2), then npx.
  No bins/absolute paths are needed, and the bundled supervisor is mounted with the resolved
  executables so it does not depend on a separate PATH lookup.

## [2.1.0] - 2026-12-09

### Added

- **One install.** \`dsh-hive-panel\` now depends on and mounts the resident supervisor itself
  (\`ctx.plugin(dsh-hive-runner)\`), so \`dsh plugin --profile desktop add dsh-hive-panel\` gives the
  full swarm: board, queen conversation, automatic dispatch and per-role limits. No second
  package, no \`cordis.patch.yml\` edit, no repository list to maintain.

## [2.0.11] - 2026-12-09

### Documentation

- README gains an "At a glance" block: install command, supported profiles, license, permissions
  and compatibility in one table, plus a panel layout preview image.

## [Unreleased]

### Documentation

- README (en + zh): the feature table now documents the Settings → Other **Archive** action (`hive gc --archive --before <ISO> --keep-events-mb 4`, default 90 days, archived task/event counts reported, claimed tasks untouched).

### Added

- Parsed read cache for `/api/status` and snapshot: the cache signature is the tasks
  ref SHA plus `.hive/events.jsonl` size/mtime, keyed by repository and readonly mode.
  An unchanged signature reuses parsed task/event/board/stats/roles data without a CLI
  read or JSON deserialization; a ref/events change invalidates immediately.

- New watch actions: `watch-add` (`{name, repo, ref, paths, createTasks}` →
  `hive watch add --name .. --repo .. --ref .. --paths a,b [--create-tasks]`),
  `watch-rm` (`{name}` → `hive watch rm --name ..`) and `watch-list`
  (`hive watch list --json`, parsed into `watches`). Invalid fields are rejected
  with `hive/invalid-argument`; CLI failures keep a readable message in `error`.

- New `gc` action: body `{ beforeDays }` (default 90, 1..3650) runs
  `hive gc --archive --before <now-beforeDays*86400s ISO> --keep-events-mb 4`.
  Successful envelopes surface `archivedTasks`, `archivedEventsBytes` and
  `keptTasks`; refusals such as claimed tasks keep the CLI's readable message.
  The retired `--before-days` flag is never sent.

## [2.0.10] - 2026-12-08

### Fixed

- Renderer re-synced from hive-panel 2.0.9: the events list reserves 56px at the
  bottom so the last row is fully visible, and loading more does not jump the scroll
  position. Browser bundle rebuilt.

### Tests

- All checks pass (70), including the bottom clearance and the no-jump load.
### Published

- npm: `dsh-hive-panel@2.0.10` on 2026-12-08.

## [2.0.9] - 2026-12-08

### Changed

- Renderer re-synced from hive-panel 2.0.8: the events list shows the task name only,
  marks unknown and archived tasks explicitly, and never exposes a raw task id.
  Browser bundle rebuilt.

### Tests

- All checks pass (70), including the title-only labels and the markers.
### Published

- npm: `dsh-hive-panel@2.0.9` on 2026-12-08.

## [2.0.8] - 2026-12-08

### Changed

- Host read paths cache parsed status/snapshot responses by the tasks ref SHA plus
  the events log stat, so repeated `/api/status` and `/api/snapshot` reads skip
  re-parsing until the board or events log changes.
- Cache entries are invalidated on every write action and on events-log growth.

### Tests

- 70 checks pass, including cache hit/invalidation for status and snapshot.
### Published

- npm: `dsh-hive-panel@2.0.8` on 2026-12-08.

## [2.0.7] - 2026-12-08

### Changed

- Cross-repo watch copy uses branch (not ref) and task wording, explains that
  `--create-tasks` only creates follow-up tasks locally, and keeps the watched
  repository read-only.
- Task terminology replaces card wording in docs and copy.

### Tests

- All checks pass (69), including the updated watch copy.
### Published

- npm: `dsh-hive-panel@2.0.7` on 2026-12-08.

## [2.0.6] - 2026-12-08

### Added

- Cross-repository subscriptions in the settings "Other" tab: list/add/remove the
  read-only repositories the board watches and show their last sync state.
- Host watch actions (`watch-add` / `watch-remove` / `watch-list`) back the UI;
  watched repositories stay read-only (no writes or claims).

### Tests

- All checks pass (69), including the watch actions and the subscription UI.
### Published

- npm: `dsh-hive-panel@2.0.6` on 2026-12-08.

## [2.0.5] - 2026-12-08

### Added

- Settings "Other" tab can archive completed tasks, and the host action gains
  `gc --archive / --before <ISO> / --keep-events-mb 4` for archival and event-log
  rotation.
- The board keeps the distributed node view, the stealth install copy (only
  `.git/info/exclude`, never `.gitignore`) and the legacy `/api/hive?op=...` transport
  as the default with optional split routes.

### Tests

- All checks pass, including the archive action, gc flags and the node view.
### Published

- npm: `dsh-hive-panel@2.0.5` on 2026-12-08.

## [2.0.4] - 2026-12-07

### Documentation

- Clarified the stealth copy: only `.git/info/exclude` is written and the upstream
  `.gitignore` is never modified; the node view and legacy transport are described as
  capabilities.
- Removed meta narration from the plugin docs; no code or behavior change in this
  release.
### Published

- npm: `dsh-hive-panel@2.0.4` on 2026-12-07.

## [2.0.3] - 2026-12-07

### Added

- **Distributed node view**: the board renders supervisor peers (name, role, online,
  current task, last activity, running count) and settings gains an "Other" tab with
  one-click stealth mode mapped to `hive init --stealth` (copy states that only
  `.git/info/exclude` is written and `.gitignore` is never touched).
- The plugin declares the Hive CLIs as dependencies (`@d86e/hive`, `hive-tasks`,
  `hive-runner`, `hive-consensus`, `merge-on-commit`), so a plain npm install ships
  them; bin resolution probes package bins, then PATH, then `npx`.

### Fixed

- The renderer uses `/api/hive?op=...` for every read/write by default; the split
  `/api/status|tasks|events|action` routes are optional embedder optimizations with a
  silent legacy retry and no degraded badge.
- `/queen off` persists in `.hive/queen-off`; startup and auto-activation skip
  injection/registration until an explicit `/queen on`.

### Tests

- All checks pass, including the node view, stealth copy, legacy-default transport and
  persisted queen-off.
### Published

- npm: `dsh-hive-panel@2.0.3` on 2026-12-07.

## [2.0.0] - 2026-12-07

### Added

- **Distributed node view.** The board renders the supervisor peers from the node
  sync (name, role, online, current task, last activity, running count), and the
  settings third tab "Other" offers one-click stealth mode mapped to
  `hive init --stealth`.
- The plugin declares the Hive CLIs as dependencies (`@d86e/hive`, `hive-tasks`,
  `hive-runner`, `hive-consensus`, `merge-on-commit`), so a plain npm install ships
  them; bin resolution probes the package bins, then PATH, then `npx`.

### Fixed

- The renderer uses `/api/hive?op=...` for every read and write by default, with the
  split `/api/status|tasks|events|action` routes as optional embedder optimisations; a
  failed direct call silently retries the legacy op without a degraded badge.
- Persistent `/queen off`: the exit writes `.hive/queen-off` and startup/auto-activation
  skip injection/registration until an explicit `/queen on`.

### Tests

- All checks pass, including the node view, stealth mapping, legacy-default transport and
  persisted queen-off.


### Added

- The plugin now declares the Hive CLIs as dependencies (`@d86e/hive`, `hive-tasks`,
  `hive-runner`, `hive-consensus`, `merge-on-commit`), so a plain npm install ships
  them. Bin resolution probes the package's own dependency bins first, then the user
  PATH, and only then falls back to `npx`; product defaults contain no absolute paths.

- Persistent `/queen off`: the exit writes `.hive/queen-off` (`{ at, reason }`); startup and
  auto-activation skip injection, supervisor registration and delivery until an explicit
  `/queen on` / panel enable clears it.

### Fixed

- The `init` action maps the panel body `mode:"stealth"` to `hive init --stealth`
  (option form); it never emits the invalid positional `hive init stealth`. Exact argv
  assertions cover invocation and the executed shell command.

- The DSH renderer now uses `/api/hive?op=...` for every read and write by default
  (GET snapshot/status/tasks/task/events/actions, POST action/batch). The op handlers
  reuse the split handlers, so paging/after/kind/limit and the batch body/results
  contract stay identical. Direct `/api/status`, `/api/tasks`, `/api/events` and
  `/api/action` are optional embedder optimisations; a failed direct call silently
  retries the legacy op and never shows a degraded badge. The previous mount built
  query-less routes with `&`, producing plain-404 paths such as
  `/api/status&sessionId=...`.
- Action/event failures are shown as short human messages, never raw JSON.
- Exact-route registration is guarded and logged once per process
  (`[hive-panel] route registration failed: {...}` and a final
  `[hive-panel v<version>] routes: [...]` line). A duplicate/rejected path no longer
  aborts the remaining routes, and the log names the path, methods, requestBody and
  register error for live diagnosis.

- Renderer re-synced from hive-panel 1.0.30 (final renderer 99e4560, plus 48a863b/ccc8fae) : incremental event polls
  use after-key de-duplication and reload on a dropped window, batch replies handle
  204/205 and empty bodies, role limits show their source, lane headers show
  loaded/total, missing dependencies render a placeholder, and the first frame keeps
  204/205 replies return an empty success result before anything is parsed.
  The prune preview now asks the host for the exact
  pre-instant count (`/api/events?before=<ISO>`), which the dsh host serves as
  `{ count, before, total }`.

- `/api/events?before=<ISO>` returns the server-side event count used by the
  prune preview (invalid instants are JSON 400, no page fields change).

- Malformed percent-encoding (or an invalid URL) on any host route returns a JSON
  `hive/invalid-request` 400 instead of escaping the fetch handler; action, batch and
  light-route exceptions are folded into JSON errors as well.

### Documentation

- README (en + zh): the feature table now documents the distributed node view (one dot per
  peer node with an "N nodes" label and a per-node tooltip) and the one-click stealth mode in
  the Settings dialog's Other section (`hive init --stealth`, then excluded/skipped paths;
  requires `writable`).

### Removed

- The token telemetry added in 1.0.36 (`queenInjection` / `promptCache` status
  fields) is removed. The real optimization stays: the queen role is injected in
  full once, later assemblies use the bounded ≤8K-character summary.

## [1.0.52] - 2026-12-07

### Added

- Renderer re-synced from hive-panel 1.0.40: a third "Other" settings tab with
  one-click stealth mode that maps to `init --stealth`. Browser bundle rebuilt.

### Tests

- 67 checks pass, including the Other tab and the stealth argv mapping.
### Published

- npm: `dsh-hive-panel@1.0.52` on 2026-12-07.

## [1.0.51] - 2026-12-06

### Fixed

- Renderer re-synced from hive-panel 1.0.39: the events strip no longer covers the
  lane board (vertical flex sections with a 12px bottom gap, verified at 1440x900).
  Browser bundle rebuilt.

### Tests

- All checks pass, including the 1440x900 layout check.
### Published

- npm: `dsh-hive-panel@1.0.51` on 2026-12-06.

## [1.0.50] - 2026-12-06

### Fixed

- Renderer re-synced from hive-panel 1.0.38: the fixed lane viewport no longer
  collapses to one row when its flex parent shrinks (board body 100% height, lane
  min-height 420px, virtual window floors at 8 rows). Browser bundle rebuilt.

### Tests

- All checks pass, including the collapsed-parent fallback and the 8-row floor.
### Published

- npm: `dsh-hive-panel@1.0.50` on 2026-12-06.

## [1.0.49] - 2026-12-06

### Changed

- Renderer re-synced from hive-panel 1.0.37: lanes page by 50 rows, "load more"
  appends exactly one page, the lane keeps a fixed viewport that scrolls inside, and
  the title has no "load more" control. Browser bundle rebuilt.

### Tests

- All checks pass, including the 50-row page and fixed lane viewport.
### Published

- npm: `dsh-hive-panel@1.0.49` on 2026-12-06.

## [1.0.48] - 2026-12-06

### Fixed

- Renderer re-synced from hive-panel 1.0.36: the lane title no longer carries a
  "load more" control; loading more and a paging failure sit at the bottom of the list
  with the retry next to the failed page.
- The default renderer source now uses the legacy `/api/hive?op=...` transport as its
  default, so a host without the split routes keeps paging and actions working.

### Tests

- 66 checks pass, including the bottom load/retry placement and the legacy-default
  transport.
### Published

- npm: `dsh-hive-panel@1.0.48` on 2026-12-06.

## [1.0.47] - 2026-12-06

### Fixed

- Root cause of the split-route misses: the derived direct URLs now join the Session id
  with `&` instead of a second `?`, so `/api/status`, `/api/tasks`, `/api/events` and
  `/api/action` actually hit.
- Legacy fallback for a host without the split routes: `/api/hive?op=events` and
  `/api/hive?op=batch` keep paging and batch actions working, and the degradation
  notice is written in plain user language instead of a raw 404 message.

### Tests

- 65 checks pass, including the corrected URL join and the legacy op fallback.
### Published

- npm: `dsh-hive-panel@1.0.47` on 2026-12-06.

## [1.0.46] - 2026-12-06

### Fixed

- Route registration is guarded: a failed registration no longer aborts the whole
  plugin apply, and the registered routes are logged once instead of on every request.
- A host without the split `/api/events` / `/api/action` routes (plain 404) degrades the
  renderer to the legacy `/api/hive` snapshot/action endpoints instead of breaking the
  board.

### Tests

- 64 checks pass, including the guarded registration and the 404 fallback path.
### Published

- npm: `dsh-hive-panel@1.0.46` on 2026-12-06.

## [1.0.45] - 2026-12-06

### Changed

- Renderer re-synced from hive-panel 1.0.35: the settings dialog edits only the
  persisted cap and shows the supervisor runtime next to it ("上限 N · 当前 M").
  Browser bundle rebuilt.

### Tests

- 63 checks pass, including the cap-only edit and cap/runtime display.
### Published

- npm: `dsh-hive-panel@1.0.45` on 2026-12-06.

## [1.0.44] - 2026-12-06

### Fixed

- Renderer re-synced from hive-panel 1.0.34: the retry-selected entry only appears in
  the failed lane and a mixed selection greys the action out. Browser bundle rebuilt.

### Tests

- 63 checks pass, including the failed-lane-only entry and mixed-selection guard.
### Published

- npm: `dsh-hive-panel@1.0.44` on 2026-12-06.

## [1.0.43] - 2026-12-06

### Changed

- Renderer re-synced from hive-panel 1.0.33: retry honours the selection (select-all
  retries every failed task, partial selection only those, empty selection disables the
  action, only failed tasks are retried). Browser bundle rebuilt.

### Tests

- 63 checks pass, including the synced retry selection.
### Published

- npm: `dsh-hive-panel@1.0.43` on 2026-12-06.

## [1.0.42] - 2026-12-06

### Added

- Renderer re-synced from hive-panel 1.0.32: retry every failed task from the
  failed-lane menu with a count confirmation, one-by-one retries and a partial-failure
  summary. Browser bundle rebuilt.

### Tests

- 63 checks pass, including the synced retry-all action.
### Published

- npm: `dsh-hive-panel@1.0.42` on 2026-12-06.

## [1.0.41] - 2026-12-06

### Fixed

- Renderer re-synced from hive-panel 1.0.31: an auto-paused supervisor (status
  `paused` with `pausedBy`) shows "Resume" and can be resumed from the toolbar
  toggle. Browser bundle rebuilt.

### Tests

- 63 checks pass, including the synced auto-pause resume toggle.
### Published

- npm: `dsh-hive-panel@1.0.41` on 2026-12-06.

## [1.0.40] - 2026-12-06

### Fixed

- Renderer re-synced from hive-panel 1.0.30: malformed batch responses and malformed
  URLs no longer crash the board, 204/205 batch reads are an empty success, event
  paging has a stable cursor and unique keys, a dropped response reloads, and the
  prune preview count is served by the host. Browser bundle rebuilt.

### Tests

- 63 checks pass, covering the crash paths and the server-side prune count.
### Published

- npm: `dsh-hive-panel@1.0.40` on 2026-12-06.

## [1.0.39] - 2026-12-06

### Added

- `/queen off` now persists as `.hive/queen-off`: after a host restart the panel
  neither re-activates nor registers the queen for that repository, and `/queen on`
  clears the marker and restores activation. This fixes the 1.0.38 red check (the
  persisted marker is now part of the verified behaviour).

### Tests

- 61 checks pass, including restart persistence of the queen-off marker and its
  clearing.
### Published

- npm: `dsh-hive-panel@1.0.39` on 2026-12-06.

## [1.0.38] - 2026-12-06

### Removed

- Renderer re-synced from hive-panel 1.0.29: the agent count chip and its dialog,
  their styles and tests are removed, together with the unused task search. Browser
  bundle rebuilt.

### Tests

- 60 checks pass after the removals.
### Published

- npm: `dsh-hive-panel@1.0.38` on 2026-12-06.

## [1.0.37] - 2026-12-06

### Removed

- Token telemetry fields (`promptCache` / `queenInjection`) and their panel
  subscriptions are gone. Queen injection keeps only the useful behaviour: the first
  turn injects the full contract and later turns inject a ≤8K-character summary.

### Tests

- 60 checks pass, including the first-full/later-summary injection without the
  removed telemetry fields.
### Published

- npm: `dsh-hive-panel@1.0.37` on 2026-12-06.

## [1.0.36] - 2026-12-06

### Added

- Queen prompt token governance: the first turn injects the full contract, later
  turns inject a ≤8K-character summary, and the host exposes `promptCache` /
  `queenInjection` on the snapshot so the panel shows what the queen actually received.

### Tests

- 60 checks pass, including the first-full/later-summary injection and the cache
  exposure.
### Published

- npm: `dsh-hive-panel@1.0.36` on 2026-12-06.

## [1.0.35] - 2026-12-06

### Fixed

- Renderer re-synced from hive-panel 1.0.27: the concurrency settings initialise from
  the limits the board reports, submit only changed rows and merge into the existing
  limits. Browser bundle rebuilt.

### Tests

- 59 checks pass, including the changed-row-only submit and merged save.
### Published

- npm: `dsh-hive-panel@1.0.35` on 2026-12-06.

## [1.0.34] - 2026-12-06

### Fixed

- Renderer re-synced from hive-panel 1.0.26: the bundle reports a queen exit so the
  panel announces queen mode off, and the duplicate supervisor pause action next to
  the status text is gone (single toggle only). This closes the red check/CI from
  1.0.33, which shipped a bundle without the `queen.exited` announcement.

### Tests

- 59 checks pass, including the queen-exit announcement and the single-toggle
  assertion.
### Published

- npm: `dsh-hive-panel@1.0.34` on 2026-12-06.

## [1.0.33] - 2026-12-06

### Changed

- Renderer re-synced from hive-panel 1.0.25: event paging keeps rows on failure with
  a bottom retry and a normalised cursor, batch delete skips claimed tasks, and the
  agent chip shows only the supervisor worker count. Browser bundle rebuilt.

### Tests

- 58 checks pass, including the synced paging retry and batch guard.
### Published

- npm: `dsh-hive-panel@1.0.33` on 2026-12-06.

## [1.0.32] - 2026-12-06

### Added

- Host: split light read routes (`/api/status`, `/api/tasks`, `/api/events`), 2s caches,
  byte-tail event paging with `nextCursor`/`hasMore`, and batch actions at
  `POST /api/action` (`tasks-rm`, `events-delete`, `events-prune`).
- Host: one-shot bin probe (`config.bins` → Hive env → PATH → linked profile package →
  npx) with `/api/status` `binSource`.

### Compatibility

- These host routes and batch actions are **not in 1.0.31**: a renderer from this
  Unreleased section requires a host from the same release (1.0.32+). Against an older
  host `/api/action` is a plain-text 404; the hardened renderer detects the non-JSON
  response and shows an upgrade message instead of crashing.

### Published

- npm: `dsh-hive-panel@1.0.32` on 2026-12-06.

## [1.0.31] - 2026-12-05

### Fixed

- Renderer re-synced from hive-panel 1.0.23: lane virtual windows are sized from the
  real viewport (56 rows scroll to the bottom, exact inner height, recompute on data
  change). Browser bundle rebuilt.

### Tests

- 51 checks pass, including the synced viewport-sized lane windows.
### Published

- npm: `dsh-hive-panel@1.0.31` on 2026-12-05.

## [1.0.30] - 2026-12-05

### Fixed

- **Terminology in the injected queen contract: "task", never "card".** The trusted
  invariants, the fallback role, the exit hint and the repository-scope line no longer say
  "fine-grained cards"/"card title"/"task, card, digest" (or 卡片/卡片标题): they say tasks/任务.
  This removes the last wording that made the queen reply "已建卡" even after the hive
  contract was renamed.

### Tests

- The exit-hint assertion and the fallback-role assertion expect the task wording; `npm run
  check` passes.

### Published

- npm: `dsh-hive-panel@1.0.30` on 2026-12-05.

## [1.0.29] - 2026-12-05

### Changed

- Renderer re-synced from hive-panel 1.0.22: the concurrency settings merge every
  task role into the role list and show each limit's source, and expanded event
  details are indented under their row. Browser bundle rebuilt.

### Tests

- 51 checks pass, including the synced role merge and source labels.
### Published

- npm: `dsh-hive-panel@1.0.29` on 2026-12-05.

## [1.0.28] - 2026-12-05

### Changed

- Renderer re-synced from hive-panel 1.0.21: event details render as human fields
  instead of a raw JSON block. Browser bundle rebuilt.

### Tests

- 51 checks pass, including the synced human event-detail fields.
### Published

- npm: `dsh-hive-panel@1.0.28` on 2026-12-05.

## [1.0.27] - 2026-12-05

### Fixed

- Renderer re-synced from hive-panel 1.0.20: an expanded event row stays in normal
  flow (the detail no longer disappears or overlaps the next row), rows have a
  variable height and the scroll position survives a refresh. Browser bundle rebuilt.

### Tests

- 51 checks pass, including the synced expanded-row flow and scroll anchor.
### Published

- npm: `dsh-hive-panel@1.0.27` on 2026-12-05.

## [1.0.26] - 2026-12-05

### Fixed

- Renderer re-synced from hive-panel 1.0.19: event role names are shown verbatim,
  with only the built-ins localised (queen -> 女王, supervisor -> 监督器). Browser
  bundle rebuilt.

### Tests

- 51 checks pass, including verbatim event roles and the built-in localisation.
### Published

- npm: `dsh-hive-panel@1.0.26` on 2026-12-05.

## [1.0.25] - 2026-12-05

### Changed

- Renderer and stylesheet re-synced from hive-panel 1.0.18: the events drawer is a
  taller fixed-height strip (400px / 45vh) and a refresh preserves the scroll anchor
  and expanded rows. Browser bundle rebuilt.

### Tests

- 51 checks pass, including the synced taller event strip and anchor preservation.
### Published

- npm: `dsh-hive-panel@1.0.25` on 2026-12-05.

## [1.0.24] - 2026-12-05

### Changed

- Renderer and stylesheet re-synced from hive-panel 1.0.17: event rows read as human
  sentences with localised actor roles, an unknown role collapses to a generic agent
  (智能体), event details are static, the event strip scrolls infinitely with wheel
  bubbling and lanes render on the first frame. Browser bundle rebuilt.

### Tests

- 51 checks pass, including the synced event humanising, localisation and fallback.
### Published

- npm: `dsh-hive-panel@1.0.24` on 2026-12-05.

## [1.0.22] - 2026-12-05

### Added

- Per-repository contract refresh: on a queen activation the plugin compares the
  checkout's .hive/contract.json with the built-in CONTRACT_VERSION and only when it is
  missing or older runs one hive init --force for that repository and writes the
  marker. A failure never blocks the activation; the outcome is exposed in the
  snapshot's contract status (no new UI).

### Reverted

- Removed the manual "reinitialise" entry from the board header (a repository is
  initialised once; the button only invited accidental re-runs).

### Tests

- 51 checks pass, including contract comparison/refresh paths and the reinitialise
  entry removal.
### Published

- npm: `dsh-hive-panel@1.0.22` on 2026-12-05.

## [1.0.21] - 2026-12-05

### Changed

- Renderer and stylesheet re-synced from hive-panel 1.0.15: lanes render on the real
  viewport, the events strip keeps no collapse (paged, infinite scroll, 5000-event cap,
  kind filter), wheel scrolling chains at lane edges and the task dialog is a single
  instance. Browser bundle rebuilt.
- The trusted `QUEEN_INVARIANTS` define the task-title rule: a title states the result in
  at most 40 characters, with no repository/stage/number prefix.

### Tests

- 49 checks pass, including the synced first-frame lanes/events paging and the title rule
  in the invariants.

### Published

- npm: `dsh-hive-panel@1.0.21` on 2026-12-05.

## [1.0.20] - 2026-12-05

### Changed

- Renderer and stylesheet re-synced from hive-panel 1.0.14: tasks are paged inside
  independently scrolling lanes, each lane caps at 5000 records with a 20-row virtual
  window and a recycle hint, appending never moves the lane scroll, and task search and
  task details are served by the backend. Browser bundle rebuilt.

### Tests

- 48 checks pass, including the synced bounded paged lanes and the rebuilt client.

### Published

- npm: `dsh-hive-panel@1.0.20` on 2026-12-05.

## [1.0.19] - 2026-12-05

### Changed

- Renderer and stylesheet re-synced from hive-panel 1.0.13: shared experience (lessons)
  has its own flattened section, the dependency section is named distinctly, execution
  cards are state-aware and the dialog scrolls without a nested scroll container. Browser
  bundle rebuilt.

### Tests

- 48 checks pass, including the synced sections and the state-aware execution view.

### Published

- npm: `dsh-hive-panel@1.0.19` on 2026-12-05.

## [1.0.18] - 2026-12-05

### Added

- The task dialog shows "Depends on" / "Blocks" blocks (task dependencies and
  dependents): each entry is clickable and jumps to that task, and a block is hidden when
  empty.

### Changed

- The dialog's three sections (result, run history, dependencies) share one `createSection`
  helper — 14px title, 12px grey description, one container, one spacing rhythm and one
  collapse behaviour — re-synced from hive-panel 1.0.12 with the browser bundle rebuilt.

### Tests

- 48 checks pass, including the synced dependency blocks and unified sections.

### Published

- npm: `dsh-hive-panel@1.0.18` on 2026-12-05.

## [1.0.16] - 2026-12-05

### Changed

- Renderer and stylesheet re-synced from hive-panel 1.0.10: the detail subtitle drops the
  repository path, the work-scope block reads "the directories/files this task changes"
  and is collapsible, the first paint shows a loading skeleton with disabled actions, and
  the last-run output renders as markdown. Browser bundle rebuilt.

### Tests

- 48 checks pass, including the synced skeleton, scope block and markdown last-run.

### Published

- npm: `dsh-hive-panel@1.0.16` on 2026-12-05.

## [1.0.15] - 2026-12-05

### Reverted

- Renderer re-synced from hive-panel 1.0.9: the 1.0.14 task-row prefix stripping is
  reverted, so task titles render exactly as stored again. Browser bundle rebuilt.

### Tests

- 48 checks pass.

### Published

- npm: `dsh-hive-panel@1.0.15` on 2026-12-05.

## [1.0.14] - 2026-12-05

### Fixed

- Renderer re-synced from hive-panel 1.0.8: task rows strip the workflow prefix and show
  only the task name, while the task details keep the full title. Browser bundle rebuilt.

### Tests

- 48 checks pass, including the synced prefix stripping and the full-title detail.

### Published

- npm: `dsh-hive-panel@1.0.14` on 2026-12-05.

## [1.0.13] - 2026-12-05

### Fixed

- Renderer re-synced from hive-panel 1.0.7: supervisor health prefers the top-level
  `lastTickAt`, so a long drain no longer reports the supervisor as unresponsive, and
  the repository scope meta is shown alongside. Browser bundle rebuilt.

### Tests

- 48 checks pass, including the synced top-tick health and the scope meta.

### Published

- npm: `dsh-hive-panel@1.0.13` on 2026-12-05.

## [1.0.12] - 2026-12-05

### Fixed

- **Repository isolation is enforced end to end.** The injected queen prompt gains a
  dynamic repository-scope line naming the Session's absolute root (two Sessions in
  different repositories receive different contracts), and every snapshot/action is
  bound to the session cwd: a repo/repoPath/cwd parameter is accepted only when it
  resolves to that same root, any other value (including a relative .. escape) is
  rejected before execution with `hive/foreign-repo`. The UI reads the supervisor's
  `crossRepoBlocked` / `lastCrossRepoBlocked` and shows a toast plus a tooltip line
  naming the blocked tool, the requested repository and the only allowed cwd.
- Two plugin-owned invariants are added: act only on summaries/tasks/anomalies/worker
  Sessions of your own repository, and call the Hive tools inside `run_code` as
  `await tools.hive_*` under the PTC preset. The role cap rises 24576 -> 32768 so the
  growing contract no longer truncates the workspace role file.

### Tests

- 48 checks cover the per-repository injection, foreign-repo query/body rejection with
  zero spawn, the panel-side rejection toast/tooltip (en + zh) and the 32768 role cap.

### Published

- npm: `dsh-hive-panel@1.0.12` on 2026-12-05.

## [1.0.11] - 2026-12-05

### Changed

- Renderer and stylesheet re-synced from hive-panel 1.0.6: the supervisor heartbeat now
  shows a semantic state — green normal, amber paused, grey unresponsive — with an
  explanatory tooltip and the last-seen time. Browser bundle rebuilt.

### Tests

- 43 checks pass, including the synced heartbeat states and the rebuilt client.

### Published

- npm: `dsh-hive-panel@1.0.11` on 2026-12-05.

## [1.0.10] - 2026-12-05

### Fixed

- The queen contract is never injected into worker Sessions: activation worker Sessions
  (subagent / delegation children) are skipped before the cwd-based queen detection, so
  a worker running inside an initialised repository is not treated as the queen and does
  not receive the queen invariants or the `/queen off` suppression. Complements
  dsh-hive-runner 1.0.11's worker exemption in the tool guard.

### Tests

- 43 checks pass, including the worker Session skip and the unchanged queen paths.

### Published

- npm: `dsh-hive-panel@1.0.10` on 2026-12-05.

## [1.0.9] - 2026-12-05

### Fixed

- Renderer re-synced from hive-panel 1.0.5: the top row drops the repeated task ids and
  hides the failed count when it is 0. Browser bundle rebuilt.

### Tests

- 41 checks pass, including the synced top row and the rebuilt client.

### Published

- npm: `dsh-hive-panel@1.0.9` on 2026-12-05.

## [1.0.8] - 2026-12-05

### Fixed

- Renderer re-synced from hive-panel 1.0.4: card actions are single-flight (buttons
  disabled while an action runs), a failure keeps the dialog open with the error, and
  "not failed" results map to readable copy. Browser bundle rebuilt.

### Tests

- 41 checks pass, including the synced single-flight card actions and the rebuilt client.

### Published

- npm: `dsh-hive-panel@1.0.8` on 2026-12-05.

## [1.0.7] - 2026-12-05

### Fixed

- Renderer re-synced from hive-panel 1.0.3: when no worker is live but claimed tasks
  remain, the header count shows "等待回收 N / waiting to reclaim N" with an explanatory
  tooltip instead of implying that nothing is happening. Browser bundle rebuilt.

### Tests

- 41 checks pass, including the synced waiting-reclaim chip and the rebuilt client.

### Published

- npm: `dsh-hive-panel@1.0.7` on 2026-12-05.

## [1.0.6] - 2026-12-05

### Changed

- The shared renderer and stylesheet are re-synced from hive-panel 1.0.2: agent details
  open in a centered dialog with a readable list, the header count prioritises live
  workers, and the technical detail block is collapsed. The browser bundle is rebuilt.

### Tests

- 41 checks pass, including the synced renderer and the rebuilt client bundle.

### Published

- npm: `dsh-hive-panel@1.0.6` on 2026-12-05.

## [1.0.5] - 2026-12-05

### Fixed

- **The queen repository is registered with the supervisor from the first prompt
  assembly.** When a Session's cwd is an initialised repository, the queen injection now
  also calls `hiveSupervisor.addRepo(cwd)` with the full path, so a repository outside
  the static `repos` config is supervised immediately instead of only after the panel is
  opened. Registration is idempotent; relative or uninitialised paths are ignored.
- **The injected queen invariants now cover mutation tools and claim.** The
  `QUEEN_INVARIANTS` block names the forbidden tools explicitly — `write`, `edit`,
  `bash`, `cua` … — and states that `claim` is a worker action; read-only and
  `hive_*` tools stay allowed. This sits above the untrusted workspace role file, so an
  older `hive init` contract cannot widen the queen's tool surface.

### Tests

- 41 checks cover the `addRepo` registration path, initialised-marker discovery, the
  widened invariants copy and the unchanged suppression rules.

### Published

- npm: `dsh-hive-panel@1.0.5` on 2026-12-05.

## [1.0.4] - 2026-12-05

### Fixed

- **Queen mode no longer depends on the panel being opened.** The `hive:queen`
  system-prompt section is rendered on the first prompt assembly for any Session whose
  working directory is an initialised Hive repository: it resolves the Session cwd,
  registers the queen Session id with the resident `dsh-hive-runner` supervisor and
  injects the trusted invariants + workspace role there. Subagent Sessions (workers) are
  excluded, an earlier `/queen off` keeps the Session suppressed, and the panel only
  mirrors the state instead of owning it.
- The injected text still reads `<cwd>/.hive/roles/queen.md` as untrusted workspace
  input below the plugin-owned invariants; the 24576-character role cap and the fallback
  role are unchanged.

### Tests

- 39 checks cover cwd-based auto-injection with the panel never opened, supervisor
  registration, subagent exclusion, `/queen off` suppression and the unchanged
  invariants / role cap paths.

### Published

- npm: `dsh-hive-panel@1.0.4` on 2026-12-05.

## [1.0.3] - 2026-12-05

### Fixed

- **The implementation ban is now plugin-owned, not workspace-owned.** Every rendered queen
  role starts with a trusted `QUEEN_INVARIANTS` block: never call
  `subagent`/`subagent_fork`/`subagent_claude_code` or execution tools to implement; a goal
  becomes Hive tasks and the supervisor dispatches them; discussion creates tasks only when
  the human asks to execute. It is injected above the (untrusted) workspace
  `.hive/roles/queen.md`, so repositories initialised with an older `hive init` — whose role
  file still says "you plan, and can use any tool" — get the fix without re-initialising.
- The budget calculation counts the invariants block; the role cap stays 24576 and the
  truncation marker still applies to the workspace body.

### Published

- npm: `dsh-hive-panel@1.0.3` on 2026-12-05.

## [1.0.2] - 2026-12-05

### Fixed

- **Queen mode can no longer be steered into implementing the work.** The built-in
  coordinator prompt (`QUEEN_FALLBACK_ROLE`) and the exit hint now state the
  production-critical hard boundary: the queen must never call
  `subagent`/`subagent_fork`/`subagent_claude_code` or any direct execution tool, and must
  not use shell/file tools to implement — a goal becomes Hive tasks and the supervisor
  dispatches them. The standard sequence (read board/tasks/lessons → create fine-grained
  tasks with acceptance → return the task list → stop) is part of the prompt.
- `QUEEN_MAX_CHARS` raised 16384 → **24576** so the grown coordinator contract (the
  goal-evolution/lifecycle and implementation-ban sections) is injected completely instead
  of being truncated; truncation tests now cover a 30k role file.
- The built-in fallback also tells the queen to classify each turn (chitchat / progress /
  goal change / discussion / question / execute) and to create tasks only for an explicit
  execution request.

### Documentation

- README/SPEC/DESIGN/QUEEN-ACTIVATION updated for the new cap and the anti-implementation
  boundary; the injected prompt still names the workspace role file as untrusted text.

## [1.0.1] - 2026-12-05

### Fixed

- `initialised` is now true when the repository has the markers `hive init` actually
  writes — `.hive/roles.yaml` or `.hive/config.json` — even before the first board /
  mode / task write creates a `refs/hive/v1` ref. The same predicate gates the
  post-init queen activation, so a freshly initialised repository becomes the queen
  immediately instead of on the first ref.
- A successful init now switches the open view to the board immediately (optimistic
  snapshot update) instead of staying on the init card until the next poll.

### Tests

- 37 checks now cover marker-only initialisation (roles.yaml and config.json), the
  neither-marker case, the immediate post-init transition and the client bundle's
  optimistic switch.

### Published

- npm: `dsh-hive-panel@1.0.1` on 2026-12-05.

## [1.0.0] - 2026-12-04

### Stable

- The plugin's public surface is frozen for the 1.x line: the conversation view and its
  snapshot shape (board, tasks, stats, events, runner status, `queen` state,
  `autoQueen`), the allowlisted host actions (init/add/plan/claim/done/fail/retry/renew/
  mode/learn/recall/verdict/run/commit/doctor/remove/roles-add/roles-remove/queen-on/
  queen-off), the config keys (`writable`, `autoQueen`, `bins`) and the
  `dsh.compatibility` declaration keep their names and semantics during 1.x; new fields
  and actions may be added, removals wait for a future major.
- The queen-session registration with `dsh-hive-runner` and the browser bundle contract
  (module id, `exports["./client"]`, injected slot) stay stable.

### Compatibility

- DSH 0.2.2-rc.5, Node >=22.19, profiles `desktop` and `web`. Upgrading from 0.3.x
  needs no profile change beyond the version; the same Hive refs are read and
  `dsh-hive-runner` 1.x is the optional supervisor.
- The standalone `@d86e/hive-panel` 1.x board can run side by side; both read the same
  refs and `.hive/` files.

### Published

- npm: `dsh-hive-panel@1.0.0` on 2026-12-04.

## [0.3.0] - 2026-12-04

### Changed

- Queen prompt refresh: the built-in fallback role and the exit hint now describe the
  coordinator contract — plan and coordinate, split work into fine-grained cards that
  each carry an acceptance command, then order, supervise, review and report; never
  write code, commit, or claim/finish cards; load the `hive-queen` skill. The injected
  role text cap rises from 4096 to 16384 characters (`QUEEN_MAX_CHARS`).
- The plan action's `--max-cards` defaults to 50 (was 8) and accepts 0, which means no
  limit and is forwarded to the CLI unchanged. The shared renderer is re-synced from
  hive-panel 0.5.0: the goal dialog's **Max tasks** field defaults to 50, allows 0 with
  the hint "0 = no limit" (「0 = 不限」), validates any whole number of 0 or more, and
  forwards 0 unchanged. `lib/client.js` is rebuilt.

### Tests

- `npm run check` passes (34 checks): new plan argv assertions (50 default, 0
  unchanged, negative/fractional rejected) and a missing-role-file fallback assertion
  for the coordinator contract; the truncation check now expects 16384 characters.

### Docs

- README, README.zh-CN, SPEC, SECURITY, docs/DESIGN.md and docs/QUEEN-ACTIVATION.md
  describe the new cap and the coordinator contract.
- README, README.zh-CN and SPEC are aligned with the 0.3.0 code: task/agent terminology,
  the task details (last run output, "Also writing" overlaps, lessons, Open agent chat),
  the per-role concurrency settings, the supervisor indicator, the current profile
  install example, and the snapshot/action/execution contract (mode object, lastRun,
  roles, npx fallback, timeouts, queen registration).

### Published

- npm: `dsh-hive-panel@0.3.0` on 2026-12-04.

## [0.2.3] - 2026-12-04

### Added

- Queen activation now registers the queen Session id with the resident
  `dsh-hive-runner` supervisor (`ctx.get('hiveSupervisor').setQueenSession()`).
  Every panel snapshot re-registers it, so after a plugin restart the next panel
  access restores the parent; the runner then dispatches card workers into the
  queen conversation instead of a hidden session or an arbitrary live agent.

### Published

- npm: `dsh-hive-panel@0.2.3` on 2026-12-04.

## [0.2.2] - 2026-12-04

### Added

- The card drawer's "Last run" block reports hive-consensus overlaps and the
  worker's memory recall, synced from hive-panel 0.4.2: one "Also writing"
  (同时写入) row lists the other agents that announced the same paths, and one
  line reads the lessons summary ("Read N lessons" / 读取了 N 条经验, or
  "No lessons to read" / 没有可读取的经验).
- `lib/index.js` forwards a run record's `overlaps` and `lessons` verbatim when
  present, so the inlined renderer can normalize them; a legacy record keeps its
  exact previous snapshot shape.

### Changed

- The shared renderer and stylesheet are re-synced from hive-panel 0.4.2 and
  `lib/client.js` is rebuilt.

### Tests

- `npm run check` passes (33 checks); the rebuilt client bundle carries both new
  labels and the recall copy.

## [0.2.1] - 2026-12-04

### Fixed

- A failed `hive board --json` read no longer becomes a silent empty board: the snapshot
  carries `boardError` with the exit status and CLI stderr (or a timeout/malformed-JSON
  diagnostic), and the agents strip shows that diagnostic instead of "No agents yet".
  This surfaced the live setup where an absolute `bins.hive` umbrella router could not
  resolve its `hive-consensus` core and exited 127 with empty output.
- An in-progress card's last-run record now exposes the worker Session as soon as the
  activation is accepted (paired with dsh-hive-runner 0.6.5), so the card drawer's
  "Open agent chat" button appears for running cards too.

## [0.2.0] - 2026-12-04

### Changed

- The Hive tab has four lanes (pending / claimed / done / failed), matching hive-tasks
  1.6.0. The blocked lane and its filter chip, copy and styles are gone; a failed card
  keeps the retry action.
- Wide boards lay the four lanes out from 820px of container width, each lane at least
  200px; narrower boards keep the state chips and the single card list. Lane cards keep
  12px horizontal padding, a 14px title and a 12px meta line.
- The shared renderer and stylesheet are re-synced from hive-panel 0.4.0 and the browser
  bundle is rebuilt.

### Removed

- The `block` action from the native allowlist. Record a failure with `fail` and requeue
  it with `retry`.

### Tests

- `npm run check` passes with the action catalog at 18 allowlisted actions.

### Published

- npm: `dsh-hive-panel@0.2.0` on 2026-12-04.

## [0.1.8] - 2026-12-04

### Fixed

- Settings no longer repeat the repository path line.
- The queen notice only documents `/queen off` as the exit; the "dismissing does not
  change state" clarification moved into the close button's title/aria-label.

### Published

- npm: `dsh-hive-panel@0.1.8` on 2026-12-04.

## [0.1.6] - 2026-12-04

### Changed

- Settings open as two independent tabs, "Concurrency" (并发上限) and "Add role"
  (新增角色), each with its own bottom-right actions; the forms stay right-aligned on
  narrow screens.
- Modal backdrops are transparent so the board stays visible behind card and task
  dialogs; browser bundle rebuilt.

### Published

- npm: `dsh-hive-panel@0.1.6` on 2026-12-04.

## [0.1.5] - 2026-12-04

### Added

- A roles snapshot view and the roles-add action (including an optional role description);
  card removal is now part of the allowlisted action catalog.
- Card details open in a centered modal, the new-task form keeps its values on validation
  errors, and the task cap is labelled "Max tasks".
- The panel mirrors the standalone board: inlined supervisor, settings gear in the toolbar,
  pause as a toolbar action, simplified menu and unified icons.
- `remove` panel action: deletes a task card through `hive tasks rm <id>` (the hive
  router forwards `tasks` to hive-tasks) with a strict lowercase card-id check
  (`^[a-z0-9][a-z0-9-]{1,63}$`) and no `--force`. The CLI stderr reaches the panel
  unchanged: a claimed card's refusal, and a second delete's "not found", both keep
  `ok:false, code:2` plus that stderr. The shared renderer's drawer exposes the action
  as a red button with a second confirmation. `lib/client.js` rebuilt.

### Fixed

- Settings action button alignment.
- 25 checks now cover the roles snapshot view, roles-add and the remove allowlist.

### Published

- npm: `dsh-hive-panel@0.1.5` on 2026-12-04.

## [0.1.4] - 2026-12-04

### Changed

- The queen notice can be dismissed permanently per repository (kept in the browser's
  localStorage); the notice no longer carries a `/queen off` button, and the exit
  instructions moved into the view's `...` menu. Browser bundle rebuilt.

### Published

- npm: `dsh-hive-panel@0.1.4` on 2026-12-04.

## [0.1.3] - 2026-12-04

### Fixed

- Chinese terminology synced with the final standalone-panel wording: agents are 智能体,
  workers are Agent in English; queen stays 女王. Browser bundle rebuilt.

### Published

- npm: `dsh-hive-panel@0.1.3` on 2026-12-04.

## [0.1.2] - 2026-12-04

### Fixed

- Chinese terminology: the queen is labelled 女王 again and worker labels stay 工蜂;
  the browser bundle was rebuilt so the tab matches the standalone panel wording.

### Published

- npm: `dsh-hive-panel@0.1.2` on 2026-12-04.

## [0.1.1] - 2026-12-04

### Added

- Queen mode auto-activation: a snapshot of an initialised repository marks the Session
  as the queen (config `autoQueen`, default true). Explicitly exiting with `/queen off`
  is remembered per Session, so later snapshots do not turn it back on; `/queen on`
  re-enters manually.
- `queen-on` / `queen-off` actions (read-only safe and idempotent) and a `queen` field in
  the snapshot: `{ active, source: 'auto'|'manual'|null, repo }`.
- Unknown action names are rejected before the read-only gate; host-side action failures
  carry a stable `hive/<code>:` stderr prefix.
- UI: the oldest pending task renders its elapsed time and task id; queen status takeover
  and terminology synced with the panel.

### Changed

- 22 checks now cover snapshot auto-activation, queen-off suppression and command symmetry.

### Published

- npm: `dsh-hive-panel@0.1.1` on 2026-12-04.

## [0.1.0] - 2026-12-04

First public snapshot.

### Added

- A Hive (蜂群) conversation view in DSH Web, scoped to the current Session: board
  lanes, card details, event tail, per-role supervisor strip and Hive initialisation.
- A host half that resolves the Session working directory and reads Hive state
  through DSH's shell seam; no separate port, proxy or dashboard service.
- An allowlisted action catalog (init, add, plan, claim, done, fail, retry, block,
  renew, mode, learn, recall, verdict, run, commit, doctor) with per-field argument
  validation and single-token quoting. Read-only by default (`writable: false`).
- Queen mode: a successful initialisation marks the calling Session as queen, injects
  `<repo>/.hive/roles/queen.md` as a system-prompt section for that Session only
  (capped at 4096 characters) and is exited with `/queen off`.
- Offline verification (`npm run check`) with a Cordis-shaped shim: route
  registration, Session cwd, sandbox policy, allowlist and quoting, read-only
  semantics, response contracts, cold Sessions and the queen lifecycle.

### Published

- npm: `dsh-hive-panel@0.1.0` on 2026-12-04.