# Contributing

Thanks for taking the time to contribute.

## Ground rules

- No runtime dependencies. Node built-ins and the DSH host APIs only.
- Never spawn a process directly. All Hive commands go through DSH's shell seam
  (`ctx.shell`) so the Session sandbox policy applies.
- User documentation (README.md, README.zh-CN.md) is for users: no transport
  route, op name or request/response shape. Protocol lives in [SPEC.md](SPEC.md);
  implementation notes live in [docs/DESIGN.md](docs/DESIGN.md).
- Every behavior change needs a check in `scripts/verify.mjs`; `npm run check`
  must stay green.
- Keep the two READMEs in sync: a user-facing change lands in both languages.

## Setup

```bash
git clone https://github.com/d86e/dsh-hive-panel
cd dsh-hive-panel
npm run check
```

Node 22.19 or newer. There is nothing to install: the package has no dependencies.

The browser bundle `lib/client.js` is generated from `src/`. After changing
`src/panel.js`, `src/client.template.js` or the styles, rebuild it:

```bash
node scripts/build-client.mjs
npm run check
```

## Trying it inside DSH

1. Link the checkout into a DSH profile and restart DSH (see the install section
   of [README.md](README.md)).
2. Open a Session in a git repository and use the Hive view.
3. Keep `~/.dsh` changes out of commits. Tests and checks must not start or
   restart a DSH process.

## Protocol changes

The browser/host contract is specified in [SPEC.md](SPEC.md). A change to the
route, request or response shape, action catalog, read-only semantics or queen
lifecycle is a protocol change: update SPEC.md in the same pull request and
mention the DSH version it was verified against. Implementation details and the
evidence trail belong in `docs/DESIGN.md`.

## Releasing

Publishing is manual because npm needs a human login; CI only runs tests.

1. Bump `version` in `package.json` and move the CHANGELOG entries under the new
   version with the release date.
2. Run the release checks:

   ```bash
   npm run check
   npm pack --dry-run
   ```

   Confirm the packed list contains `cordis.patch.yml`, `lib/`, `src/`,
   `scripts/`, `docs/`, `SPEC.md`, both READMEs, CHANGELOG and LICENSE, and no
   `.github`, test or editor files.
3. Commit (`chore: release 0.1.0`), tag it and push:

   ```bash
   git tag -a v0.1.0 -m v0.1.0
   git push origin main v0.1.0
   ```

4. Log in to npm **as `d86e`** (`npm login`; 2FA prompt) and publish:

   ```bash
   npm publish --access public
   ```

   The package is unscoped, so `--access public` only matters if a private
   account setting would otherwise block it; `publishConfig.access` is already
   set to `public`. Never publish from a machine where the npm login is not the
   intended account, and never run `npm publish` from CI without a token or
   trusted publishing configured.
5. Verify `npm view dsh-hive-panel version` and the GitHub release page.

## Reporting bugs

Include: DSH version, Node version, which profile was used, the exact steps, the
DSH log lines prefixed with `[hive-panel]`, and whether `writable` was on.
