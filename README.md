<div align="center">

# dsh-hive-panel

**English** · [简体中文](README.zh-CN.md)

**A Hive board and a queen inside DSH Web.** One conversation view that reads the Hive
state of the Session's repository, initialises it, and turns a goal into tasks.

[![CI](https://img.shields.io/github/actions/workflow/status/d86e/dsh-hive-panel/ci.yml?style=for-the-badge&logo=github)](https://github.com/d86e/dsh-hive-panel/actions)
[![npm](https://img.shields.io/npm/v/dsh-hive-panel?style=for-the-badge&logo=npm&color=cb3837)](https://www.npmjs.com/package/dsh-hive-panel)
[![dsh-plugin](https://img.shields.io/badge/dsh--plugin-4D6BFE?style=for-the-badge)](https://github.com/topics/dsh-plugin)
[![License](https://img.shields.io/badge/license-MIT-yellow?style=for-the-badge)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D22.19-brightgreen?style=for-the-badge&logo=node.js)](https://nodejs.org)

</div>

---

[Hive](https://github.com/d86e/hive) coordinates a swarm of coding agents inside git: tasks,
path announcements, a presence board and a commit-time merge, all as refs and files in the
repository itself. **dsh-hive-panel** brings that state into DSH Web as one conversation
view, so you can watch the board, plan with a queen and act on tasks without leaving the
Session.

Two halves install together:

- a **host half** inside the DSH process, which resolves the current Session's repository,
  reads Hive state and runs a fixed catalog of Hive commands through DSH's own shell seam;
- a **browser half** that adds the Hive (蜂群) view to the conversation.

The repository is always the Session's working directory: the browser never sends a path
and nothing is configured per project. There is no extra port, no sidecar dashboard and no
second source of truth — every task, claim and event stays in git and `.hive/`, exactly as
the Hive CLI writes them.

## At a glance

![Hive panel preview](docs/hive-panel.svg)

*The Hive tab inside a DSH conversation — board lanes, queen chat and the prompt (layout preview).*

| | |
| --- | --- |
| **Install** | `dsh plugin --profile desktop add 'dsh-hive-panel@^2.1.4'` — the resident supervisor is included; there is no second package and no profile file to edit |
| **Supported profiles** | `desktop` (DSH Desktop) and CLI profiles such as `web`; host half and renderer ship together |
| **License** | MIT |
| **Permissions** | runs a fixed catalog of Hive commands through DSH's shell seam, scoped to the Session repository (git refs, `.hive/`); no extra port, no sidecar, the browser sends no path; card actions and settings are opt-in via `writable` |
| **Compatibility** | DSH 0.2.2-rc.5; Node ≥ 22.19; a newer renderer degrades gracefully on an older host |

## What you get

| Capability | What it means |
| --- | --- |
| **A Hive tab in the conversation** | The board lanes (pending, claimed, done, failed), the header agents count, the event drawer and task details, scoped to the Session's repository |
| **Initialise from the tab** | Run `hive init` on an uninitialised repository and start using it immediately |
| **Queen mode** | An initialised repository makes the current Session the queen automatically on its first message — no need to open the panel, and it survives a DSH restart: it plans and coordinates, splits goals into fine-grained tasks that each carry an acceptance command, then orders, supervises, reviews and reports — it never writes code. The injected contract also forbids implementing the work (no `subagent`/`subagent_fork`/`subagent_claude_code` or direct execution tools): a goal becomes Hive tasks and the supervisor dispatches them. A header badge shows whether the Queen is active. `/queen off` exits; `/queen on` or the **Let the Queen take over** button re-enters |
| **Task actions** | Claim, complete, fail, retry and delete a task from its details; create tasks, ask the Queen for a task plan and pause or resume claiming from the toolbar |
| **Task details** | ID, role, state and file scope, plus the last run: output, the **Also writing** overlap announcements and the lessons read. **Open agent chat** jumps to that worker's conversation when DSH can navigate to it |
| **Settings** | The toolbar gear opens per-role concurrency limits (0–999, 0 pauses the role) and role management (add a role with adapter, model and responsibilities; delete a role) |
| **Archive action** | Settings → Other archives settled tasks through `hive gc --archive --before <ISO> --keep-events-mb 4` (default 90 days, 1–3650) and reports the archived task count and archived event bytes; claimed tasks are untouched |
| **Supervisor status** | The bundled supervisor shows the current repository's supervisor state (idle, running, backoff, paused) with the running agent count and one **Pause/Resume** toggle (the host emits no button definitions). A repository that becomes the queen is added to the supervisor automatically, so it starts dispatching even when it is not listed in the runner's `repos` config |
| **Distributed node view** | When the supervisor reports peer nodes (hub-and-spoke mode), the supervisor strip shows one dot per node — green online, grey offline — with an "N nodes" label; its tooltip lists each node's name, online state and task count |
| **One-click stealth mode** | The Settings dialog's Other section can enable stealth for the current repository: it runs `hive init --stealth`, then reports the excluded and skipped paths. Requires `writable` |
| **Read-only by default** | Watching the board is safe out of the box; mutations (including settings writes) are opt-in |

## Compatibility

The panel renderer and the host plugin ship together. Features added after a host
release degrade gracefully but need the matching host:

| Feature | Minimum host |
| --- | --- |
| Batch actions (`POST /api/action`) | the release that first ships `/api/action` (1.0.32+) |
| Split light routes (`/api/status`, `/api/tasks`, `/api/events`) | the release that first ships them (1.0.32+) |

A renderer talking to an older host receives DSH's plain-text `404 Not Found`; the
panel detects a non-JSON 404/405 and shows a readable "upgrade the host" error instead
of crashing, and never sends batch requests to a host that did not advertise the
route. Keep `dsh-hive-panel` renderer and host on the same version.

## Requirements

- DSH Web with the `desktop` (or `web`) profile, version 0.2.2-rc.5 — the version the
  plugin declares compatibility with.
- Node 22.19 or newer (the DSH runtime).
- **No global install required.** The package declares `@d86e/hive`, `hive-tasks`,
  `hive-runner`, `hive-consensus` and `merge-on-commit` as dependencies, so a clean
  profile runs the bundled copies. If the CLIs are on PATH (installed or updated
  globally) those win; if neither exists the host retries through `npx`
  (see [Configuration](#configuration)).
- The supervisor ships with this package; it adds the
  resident supervisor, the supervisor indicator and the per-role concurrency settings.

## Install

The `desktop` profile belongs to the DSH Desktop application. With the app quit, use the
`dsh` command installed by DSH Desktop: that carrier may manage the reserved `desktop`
profile, while a separately installed npm `dsh` refuses it. The plugin declares
compatibility with DSH 0.2.2-rc.5.

1. **Quit DSH Desktop completely.** The profile cannot be modified while the app runs.
   If the Desktop app has never been opened, start it once so it creates
   `~/.dsh/profiles/desktop/package.json`, then quit it.

2. **Install the plugin into the profile.** `dsh` must be on your PATH; the Desktop
   carrier ships the package manager it runs. The command updates both
   `dependencies` and `dsh.profile.bundles` for you:

   ```bash
   dsh plugin --profile desktop add 'dsh-hive-panel@^2.1.4'
   ```

   For a CLI-managed profile use the same command with that profile name, for example
   `dsh plugin --profile web add 'dsh-hive-panel@^2.1.4'`; restart with `dsh web` instead of
   the Desktop app.

   The `desktop` profile is reserved for the Electron app: an npm-installed `dsh` refuses it
   with `profile "desktop" is managed exclusively by the Electron application`. Use the CLI
   shipped inside DSH Desktop instead (macOS):

   ```bash
   "/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh" \
     plugin --profile desktop add 'dsh-hive-panel@^2.1.4'
   ```

3. **Start DSH Desktop again.** Refreshing the page is not enough: host plugins and
   browser bundles are loaded at startup.

The explicit `@^2.1.2` range matters: pnpm holds back versions published in the last 24
hours (`minimumReleaseAge`), so a bare package name can resolve to an older build right
after a release. Pinning the current range makes the install deterministic and still lets
`dsh plugin update dsh-hive-panel` move within 2.x later.

### Upgrading from 2.0.x

A profile installed before 2.1.0 has no bundled supervisor: its settings report that the
supervisor cannot be read and the role list is empty. While DSH Desktop is quit:

1. Run `dsh plugin --profile desktop add 'dsh-hive-panel@^2.1.4'` (bump the range if a
   newer version is out).
2. In `~/.dsh/profiles/desktop/cordis.patch.yml` delete the old standalone `hive-runner`
   plugin entry if present — the panel mounts the supervisor itself now, and a second copy
   would be loaded twice.
3. Start DSH Desktop and open the repository (initialise it if the panel asks).

The DSH plugin manager's Update action follows the same pnpm release-age rule and may say
"already up to date" during the first day after a release; the explicit add above is the
reliable path, and `dsh plugin update dsh-hive-panel` keeps it current afterwards.

<details>
<summary>Manual profile edit (same result, only needed when the CLI is unavailable)</summary>

Edit `~/.dsh/profiles/desktop/package.json` while DSH Desktop is not running: add the
published package to `dependencies`, add the package name to `dsh.profile.bundles`,
then run `pnpm install` in the profile directory. Keep the JSON valid: leave the
trailing comma only when another entry follows.

```diff
  "dependencies": {
+    "dsh-hive-panel": "^1.0.0",
  },
  "dsh": {
    "profile": {
      "bundles": [
+       "dsh-hive-panel"
      ]
    }
  }
```

```bash
cd ~/.dsh/profiles/desktop && pnpm install
```

</details>

After the restart the conversation view has an extra **Hive** entry (labelled 蜂群 in a
Chinese UI).

For a CLI-managed profile such as `web`, the same two edits work; the profile just
restarts with `dsh web` instead of the desktop app.

## Five-minute quickstart

1. **Install** the plugin as above and restart DSH.
2. **Open a Session** in a git repository you want the swarm to work on. The Session's cwd
   is the repository; the panel never asks for a path.
3. **Open the Hive view.** On a repository that is not initialised yet, click
   **Initialise Hive**. This writes the role files, hooks and coordination refs — and
   needs writes enabled (see [Configuration](#configuration)).
4. **Become the queen.** A successful initialisation — or opening the view on a
   repository that is already initialised — marks the current Session as the queen: it
   plans and coordinates, splits work into fine-grained tasks that each carry an acceptance
   command, and orders, supervises, reviews and reports; it never edits code or commits.
   If the notice is inactive (after `/queen off`, or with `autoQueen: false`), click
   **Let the Queen take over**. Tell it a goal in the conversation, or click
   **Set the Queen a goal**, preview the plan and write the tasks. The goal dialog's
   **Max tasks** field defaults to 50; `0` means no limit.
5. **Work the board.** Tasks appear in their lanes; open one to see its details, its last
   run and the actions available for its state. The gear opens **Settings**: per-role
   concurrency limits and adding or deleting roles.
   The toolbar also shows this repository's supervisor
   state and a single **Pause/Resume** toggle.
6. `/queen off` returns the Session to normal coding; the Hive view keeps working.

## Configuration

The plugin ships defaults (read-only). Override them in your profile's
`cordis.patch.yml` by plugin id; every key is optional and the defaults work on a
clean machine:

```yaml
- id: hive-panel
  name: dsh-hive-panel
  config:
    writable: true
    # Optional: pin an executable (PATH name or absolute path). Normally leave this
    # out: the host uses PATH first, then the CLI copies bundled with this package,
    # then npx. Absolute paths here break when a checkout moves.
    # bins:
    #   hive: /opt/hive/bin/hive.js
```

Restart DSH after changing the config.

| Key | Default | Meaning |
| --- | --- | --- |
| `autoQueen` | `true` | Make the current Session the queen automatically when its cwd has `.hive/roles/queen.md` (first prompt assembly) or when a snapshot sees an initialised repository. Set to `false` to enter queen mode only with `init`, `/queen on` or the **Let the Queen take over** button |
| `writable` | `false` | Allow mutating actions (init, add, plan, claim, done, fail, retry, remove, mode, roles-add, roles-remove, ...). When false the board is still readable and mutations are hidden or rejected |
| `bins.hive` | `hive` from PATH | `hive` executable: PATH name or absolute path. When missing, retried through `npx -y -p @d86e/hive -p hive-consensus -p hive-tasks -p hive-runner -p merge-on-commit hive` |
| `bins.tasks` | `hive-tasks` from PATH | `hive-tasks` executable; npx fallback `-p hive-tasks` |
| `bins.run` | `hive-run` from PATH | `hive-run` executable: the goal planner (`hive-run plan`) and the `run` action; npx fallback `-p hive-runner` |
| `bins.moc` | `moc` from PATH | `moc` executable (merge-on-commit hooks); npx fallback `-p merge-on-commit` |

Two optional bounds are accepted as well: `timeoutMs` for one snapshot read (default
30000) and `actionTimeoutMs` for one action (default 1800000).

**PATH first, `npx` second.** The defaults are the PATH names above, so a machine with
`npm i -g` installs works without any config. DSH's host process often does not inherit
your shell PATH; in that case the host retries the same command once through `npx -y -p
<package> ...` and only then reports the failure. First use needs network access so npx
can populate its cache; for an offline machine, install the CLIs globally or set the
`bins` entries to absolute paths. A configured absolute path is used as-is and is never
replaced by npx. When the PATH lookup and the npx fallback both fail, the response
carries an actionable hint (`npm i -g <packages>` plus the `bins.<key>` to set).

## Architecture

```
DSH Web (browser)
  conversation view
   └── Hive / 蜂群 tab ──── board · agents · task details · events · settings
             │
             │ same-origin request, authenticated by the DSH Session
             ▼
DSH host process
  dsh-hive-panel (host half)
   ├── Session -> working directory       (the browser never sends a path)
   ├── fixed action catalog + validation  (no shell interpolation)
   └── DSH shell seam ── sandbox · credential scrubbing · timeout · output cap · cancel
             │
             ▼
  hive · hive-tasks · hive-run · moc
             │
             ▼
  git: refs/hive/v1/**  +  .hive/        (the only state)
```

Batch writes are one host route: `POST /api/action` accepts `{ op, ids }` for `tasks-rm`
and `events-delete`, or `{ op: 'events-prune', before }`. Each id is executed separately and
reported as `{ id, ok, error? }`; partial failures never stop the rest, and every batch
appends a `panel_batch` audit event. `events-delete` rewrites events.jsonl atomically with a
`.bak` backup; `events-prune` calls `hive-consensus events prune`. `tasks-move` is not
implemented; read-only mounts reject batches.

The renderer uses `/api/hive?op=...` for every read and write by default (GET
snapshot/status/tasks/task/events/actions, POST action/batch); the op handlers reuse
the split handlers, so paging and batch results are identical. Direct split routes
are an optional embedder optimisation and their failure silently falls back to the
legacy op without a degraded badge.

Executables are probed once at mount and cached: local `config.bins` / Hive env overrides,
then this package's own dependency bins (`node_modules/.bin`; the plugin declares
`@d86e/hive`, `hive-tasks`, `hive-runner`, `hive-consensus`, `merge-on-commit`, so npm
install ships the CLIs), then the user PATH, and finally `npx`. No absolute path is a
product default. If the probe found nothing, spawns skip the failing PATH attempt and go
straight to npx; `/api/status` reports the source (`binSource: config|path|npx`).
`hive-consensus` is a first-class bin for `events-prune`.

An explicit queen exit is persisted in the repository as `.hive/queen-off`
(`{ at, reason }`). After a restart the host checks it during startup and every
auto-activation: no injection, no supervisor queen registration and no anomaly or
checkpoint delivery. Only an explicit `/queen on` or the panel enable action clears it.

`/queen off` is a full exit, not just prompt suppression: the host asks the supervisor to
clear that repository's queen registration (stopping checkpoint/anomaly delivery),
interrupts the current turn through the live Agent when the host supports it (otherwise it
says so explicitly), and delivers the user-role stop message 「女王已退出，停止当前工作」 to
the Session. The action output and the snapshot `queen.exit` report each step.

Queen prompts are token-governed: the full role is injected once, later assemblies
use a bounded ≤8192-char summary (with the trusted invariants); `/queen on` re-arms
the full injection.

Reads are split and cheap: `/api/status` paints the top bar (counts + supervisor summary,
no lane rows) in well under 200ms, while `/api/tasks` and `/api/events` page independently.
Identical parameters hit a 2-second host-memory cache, `/api/status` and `/api/tasks` share
one `hive-tasks list --json` read, and events are read as an incremental byte tail instead
of parsing the whole JSONL on every poll. List payloads omit `lastRun`; the drawer fetches
it from the id-only task detail.

The host half stores nothing. Queen mode is an in-memory switch in the host process, so a
restart ends it (fail-safe) and no Session log is ever modified. Saving role limits in
Settings posts to `dsh-hive-runner`, which writes `.hive/limits.json` in the repository;
the browser half only keeps the dismissed queen notice flag in `localStorage`.

## Relationship to the other Hive projects

| Project | What it does | How this panel relates |
| --- | --- | --- |
| [hive](https://github.com/d86e/hive) | One CLI entry point: init, roles, tasks, run, board, commit, doctor | The panel runs `hive init`, the board-read commands and the role commands through it |
| [hive-tasks](https://github.com/d86e/hive-tasks) | Tasks with dependencies, priority and acceptance | The board displays these tasks and the actions mutate them |
| [hive-consensus](https://github.com/d86e/hive-consensus) | Path announcements (concurrent writers), presence board, freeze mode, shared lessons | The presence board and the **Also writing** overlap announcements shown in the tab come from it |
| [hive-runner](https://github.com/d86e/hive-runner) | One execution round per invocation (`hive-run --once`) and the goal planner (`hive-run plan`) | The goal planner and the `run` action use `hive-run` when it is configured |
| [merge-on-commit](https://github.com/d86e/merge-on-commit) | Three-way merge at commit time | Optional `moc` binary for the `commit` action; not required for the board |
| [hive-panel](https://github.com/d86e/hive-panel) | Standalone read-only board outside DSH | Not needed. This plugin is the DSH-native surface; the standalone board can still be used separately |
| Resident supervisor (bundled) | Subagent workers, supervisor indicator, resume and per-role concurrency | Shipped inside \`dsh-hive-panel\`; nothing to install separately |

## FAQ

**The Hive view does not appear.** The client bundle is loaded at startup. Check that both
`dependencies` and `dsh.profile.bundles` contain `dsh-hive-panel`, that
`pnpm install` succeeded in the profile, and that DSH was fully restarted. The DSH log
lines prefixed with `[hive-panel]` say whether the host half mounted.

**The board is empty.** Check `initialised` in the view. A repository that is not under
git, or has not been initialised, shows an initialise button. If the repository is
initialised but empty, the Hive binaries are probably not reachable from the host process:
the panel already retries each one through `npx`. Follow the install hint in the error
(or run `hive-tasks list --json` in a terminal and pin `bins` to that executable).

**The board looks empty and the header agents count is disabled.** The `hive board` read
did not run successfully; the count keeps the diagnostic in its tooltip. A common cause is
a `bins.hive` absolute path to the umbrella `hive` router on a source checkout without
`node_modules`: the router then cannot resolve `hive-consensus` and exits 127 with empty
output. Either run `npm install` in that checkout or point `bins.hive` at
`hive-consensus/bin/hive.js` (the router is still needed for `hive roles`).

**Every button is disabled or the view says read-only.** `writable` is still `false`.
Set it to `true` in the profile config and restart DSH. Read-only mode also disables the
initialise button and every settings write (role add/remove).

**"Connection lost" or no snapshot.** The panel resolves the repository from the Session.
Keep a live Session open, or reopen the cold Session so its recorded working directory can
be read. If it still fails, check the DSH log and that the plugin version matches the
installed DSH (0.2.2-rc.5).

**Do I need the standalone `hive-panel`?** No. That project is a separate board served
outside DSH. This plugin reads the same refs and files and adds the actions DSH allows.

**Does it write anything into my repository?** Only the actions you trigger — for example
initialisation writes the Hive role files, hooks and refs, exactly as the Hive CLI does,
and saving role limits in Settings is written by `dsh-hive-runner` to
`.hive/limits.json`. Queen mode stores nothing.

**Can several Sessions use it at once?** Yes. Each Session is scoped to its own working
directory. Queen mode is per Session: any Session whose cwd has
`.hive/roles/queen.md` enters it on the first prompt assembly, and any Session that
snapshots an initialised repository enters it automatically — unless that Session ran
`/queen off` or `autoQueen` is `false`. Opening the panel is not required, and the
supervisor registration happens on the same first assembly.

## Security

- The browser can only pick an action name and validated argument values. The host builds
  a fixed command for each action; arguments are validated per field and quoted as single
  tokens, never interpolated as shell syntax.
- Commands execute through DSH's shell seam, so the Session's sandbox policy, credential
  scrubbing, timeout, output cap and cancellation all apply. The plugin never spawns a
  process itself.
- Panel-triggered actions do not go through DSH approval and are not written to the
  Session audit log. The security boundary is the Session sandbox plus the host-side
  action allowlist; `writable: true` hands the panel repo-scoped command ability. Keep it
  `false` when you only need to watch.
- Every snapshot/action is bound to the Session's own repository: `repo`/`repoPath`/`cwd`
  parameters may only echo that root, and a cross-repository value is rejected with
  `hive/foreign-repo` before any command runs (the panel toast shows the reason). The queen's
  injected contract names its absolute repository root and only that repository; when the
  supervisor blocks a queen `hive_*` call for another repository, the panel surfaces that
  rejection (tool, requested repo, allowed cwd) as a toast and in the supervisor tooltip.
- The queen role text comes from `<repo>/.hive/roles/queen.md` and is treated as
  low-trust input: it is labelled as untrusted, has a built-in coordinator fallback and is
  capped at 32768 characters. A plugin-owned **trusted invariants** block is always injected
  above it (never call `subagent`/`subagent_fork`/`subagent_claude_code` or execution tools to
  implement; never call `write`/`edit`/`apply_patch`/`bash`/`cua` or any file-mutating or
  command-executing tool; tasks and state use only `hive_*` tools; `claim`/`done`/`fail` are
  worker actions the queen must not call; implementation is delegated to the supervisor). It
  also scopes the queen to its own repository (other repositories' digests/tasks are ignored)
  and explains that under the PTC preset the Hive tools are reached inside `run_code` with
  `await tools.hive_*`, not by assuming the tools are missing. It also defines the task-title
  rule: result only, at most 40 characters, no repository/stage prefix or numbering (the id
  carries the number; `ai/A5：…` is the rejected example). The
  Task-worker Sessions are never injected or registered as the queen (the supervisor's
  `isWorkerSession(sessionId)`, or the parent/queen and subagent header markers), so they keep
  their normal write/edit/bash tools. The tool-boundary sentence is injected in English and
  Chinese, so an older `hive init` role file
  gets it without re-running init. Goals become Hive tasks; discussion creates tasks only when
  asked to execute, so a stale or custom workspace role file cannot remove the boundary.
- Contract refresh is per repository and on use: when a Session becomes queen, the plugin
  compares that repo's `<repo>/.hive/contract.json` with its built-in `CONTRACT_VERSION`.
  Only for an already-initialised repo whose marker is missing/older, it runs `hive init
  --force` once (through `ctx.shell`, configured `bins.hive`) and writes `{ version,
  updatedAt }`. The same version never runs again; a failed refresh is logged and only
  surfaces as snapshot `contract.status`/`error` — it never blocks the queen and adds no UI.
- If you expose DSH Web beyond your machine, add authentication or a reverse proxy at the
  DSH layer first.

## Development

```bash
npm run check      # node --check on the entry points + the offline verification shim
npm test           # alias for npm run check
npm pack --dry-run # inspect the published contents
```

`scripts/verify.mjs` runs 34 checks against a Cordis-shaped shim: route registration,
Session cwd resolution, sandbox policy, the action allowlist and quoting, the snapshot
`lastRun`/`roles` contracts, read-only semantics, response contracts, cold Sessions, the
queen lifecycle and the PATH → npx fallback. It never starts or restarts a DSH process.

The browser bundle `lib/client.js` is generated: after editing `src/`, run
`node scripts/build-client.mjs`. The wire protocol is specified in [SPEC.md](SPEC.md);
implementation notes and DSH evidence are in [docs/DESIGN.md](docs/DESIGN.md).

## License

MIT © Tommy. See [LICENSE](LICENSE).
