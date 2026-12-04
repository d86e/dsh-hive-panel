# Security policy

## Supported versions

Only the latest release receives fixes. The plugin is developed against DSH
0.2.2-rc.5; a DSH upgrade can change the host APIs it relies on, so re-run
`npm run check` after upgrading.

## Reporting a vulnerability

Open a private security advisory on GitHub (Security -> Advisories -> Report a
vulnerability) or email thf85@qq.com. Please do not open a public issue for a
vulnerability.

## Threat model

The plugin runs inside the DSH host process with the privileges of the user who
started DSH, and it is reached from the DSH Web page:

- the browser can only choose an allowlisted action name and validated arguments;
  every executable command is a fixed template built on the host;
- commands run through DSH's shell seam, so the Session's sandbox policy,
  credential scrubbing, timeout, output cap and cancellation apply;
- the plugin never spawns a process directly and does not open a port;
- panel-triggered actions do not go through DSH approval and are not written to the
  Session audit log; the security boundary is the Session sandbox plus the host-side
  action allowlist;
- `writable: false` is the default, so a repository cannot be mutated from the panel
  unless the operator turns writes on;
- the queen prompt section reads `<repo>/.hive/roles/queen.md` from the workspace:
  treat repository content as low-trust input. It is labelled as untrusted, falls back
  to a built-in coordinator role when missing, and is capped at 16384 characters;
- if you expose DSH Web to an untrusted network, add authentication or a reverse
  proxy at the DSH layer. That is outside this plugin.
