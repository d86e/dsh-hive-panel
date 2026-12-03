# Changelog

All notable changes to this project are documented in this file. The format is
based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
