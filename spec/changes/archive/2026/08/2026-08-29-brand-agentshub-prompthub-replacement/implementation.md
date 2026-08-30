# Implementation

## Phase And Status

- Phase: converge
- Status: wave 1 done (2026-08); wave 2 done (2026-08-29); converged to `spec/knowledge/reference/brand-identity-contract.md` and archived

## What Shipped

Two waves: (1) the user-visible brand swap from "PromptHub" to "AgentsHub" across the desktop app, CLI help text, and shared package constants; (2) the private npm scope rename `@prompthub/*` → `@agentshub/*` (except `@prompthub/cli`) plus a repo-wide capital-prose sweep across docs, website, spec, CI, and package metadata. No storage layout, persisted identifier, schema, or on-disk path was modified.

## Wave 1 — Replaced (user-visible text only)

- **i18n locale values** — all 7 locale files (`en`, `zh`, `zh-TW`, `ja`, `fr`, `de`, `es`) plus `agent-definitions.ts`: replaced capital `PromptHub` → `AgentsHub` in ~1057 values (toasts, descriptions, hints, error copy, sync/conflict labels, AI system-prompt text).
- **Renderer hardcoded strings** (~90 occurrences across ~76 files): `t()` fallbacks, toast/notification prefixes (`Toast.tsx` now `AgentsHub - <title>`), window title bar (`TitleBar.tsx`), settings modal heading (`SettingsModal.tsx`), renderer crash UI (`RendererErrorBoundary.tsx`), rules conflict UI (`RulesManager.tsx`), skill/agent/mcp/plugin panel copy, prototype mock data, AI system-prompt text in `ai-content-workflows.ts` / `quick-add-utils.ts` / `image-prompt-reverse-utils.ts`.
- **Main process user-visible messages**: `updater.ts` ("This AgentsHub build appears to be installed via Homebrew..."), `legacy-cli-invocation.ts` ("AgentsHub Desktop was not started" / "standalone AgentsHub CLI"), `index.ts` ("Target directory already contains AgentsHub data"), `cloud-api.ts` ("Unable to reach AgentsHub Cloud"), `agent-conversation-service.ts` ("# AgentsHub conversation handoff" clipboard/LLM header), `skill-installer-discovery.ts` (`platformName: "AgentsHub"`), internal comments in `crud-handlers.ts` / `agent-usage-service.ts` / `skill-installer-platform.ts`.
- **packages/shared**: `constants/mcp-market.ts` — MCP official store `description` ("AgentsHub-maintained MCP catalog..."); its `url` was set to `github.com/legeling/AgentsHub` during Wave 1, which Wave 2 corrected to `github.com/YZhuAndrew/AgentsHub` (the `legeling/AgentsHub` repo does not exist).
- **packages/core**: `cli/help.ts`, `cli/doctor-command.ts`, `cli/plugin-command.ts`, `cli/run.ts`, `cli/skill/service.ts` — CLI help/status text (capital PromptHub → AgentsHub; lowercase `prompthub` command token preserved everywhere). `mcp-target-sync-policy.ts` — MCP target sync status reason strings.
- **`apps/desktop/package.json`** `description` field.

## Wave 1 — Deliberately kept as internal / persistence / external contracts

These remain "PromptHub"/"prompthub" by design. Renaming any of them would orphan existing user data, break server/update contracts, or invalidate published-artifact instructions. The authoritative keep-list now lives in `spec/knowledge/reference/brand-identity-contract.md`.

- **On-disk directory** `%APPDATA%/PromptHub` / `~/Library/Application Support/PromptHub`: `data-path.ts` `CONFIG_DIR_NAME` / `LEGACY_PRODUCT_NAME`, `runtime-paths.ts` `DEFAULT_PRODUCT_NAME`, `index.ts` `productName: "PromptHub"` passed to runtime-path resolvers. `app.setName("AgentsHub")` provides the display name while userData stays pinned to the legacy directory for existing users.
- **Database filename** `prompthub.db` (20+ sites) and its backup-detection regex.
- **npm scope** `@prompthub/*` — Wave 1 kept it; Wave 2 renamed the private scopes (see below) while keeping `@prompthub/cli`.
- **localStorage keys** `prompthub-settings`, `prompthub-web-device-id`; persisted source IDs `prompthub-official`, `prompthub-cloud`, `MCP_OFFICIAL_MARKET_SOURCE_ID`.
- **HTTP `User-Agent` headers**: `PromptHub-Updater`, `PromptHub/1.0`, `PromptHub/image-download`, `PromptHub/<provider>-connectivity`, `PromptHub/remote-skill-fetch`, and the web route response header `X-PromptHub-Request-Id` (server contracts; Wave 2 reverted a sweep rename of this header).
- **External URL** `https://api.prompthub.cloud` (live DNS).
- **Backup-format contract**: `.phub.gz`/`.phub` extensions, ZIP entry `import-with-prompthub.json`, default backup filename prefix `prompthub-backup-`, `LEGACY_UPGRADE_BACKUP_ROOT_NAME = "PromptHub-upgrade-backups"`.
- **MCP managed-block markers** `# >>> PromptHub MCP managed block >>>` / `<<< PromptHub MCP managed block <<<` in `packages/shared/utils/mcp-config.ts` — written into users' MCP config files; renaming would orphan existing managed blocks.
- **Published-artifact instruction text**: `brew upgrade --cask prompthub`, the `prompthub` CLI command, `prompthub-cli-*.tgz` tarball name — these match the actually published Homebrew cask (`Casks/prompthub.rb`) and CLI binary. Changing them would give users invalid commands.
- **Disk-mark / app-variant detection**: `recovery-paths.ts` `APP_NAME_VARIANTS = ["PromptHub", "prompthub"]`, `cli-installer.ts` legacy-wrapper detection regex matching `PromptHub.app` content (reverted in Wave 2 after a sweep rename; must keep matching wrappers written by old installs), `testing/e2e.ts` `app.setName("PromptHub E2E")`.
- **Internal identifiers**: `__PROMPTHUB_*` window globals, `isPromptHubManagedLink` serialized skill field, type names (`PromptHubWebContext`, `PromptHubRuntimeCapabilities`, `PromptHubFile`), function names (`parsePromptHubBackupFile*`, `normalizePromptHubWebBaseUrl`, `isPromptHub*`, `solvePromptHubCaptcha*`), `PROMPTHUB_CLOUD_STORE_ID`/`PROMPTHUB_CLOUD_STORE_URL`, `promptHubCloud` capability flag, `SECRET_PLACEHOLDER_PREFIX`, `PROMPTHUB_E2E`/`PROMPTHUB_*` tooling env vars, drag-drop MIME types `application/x-prompthub-*`.
- **Attribution / fork notice** (intentional upstream reference): `AboutSettings.tsx` "Fork of PromptHub, maintained by YZhuAndrew" and "AGPL-3.0 License © 2026 AgentsHub (fork of PromptHub)"; `App.tsx` comment "upstream PromptHub v0.5.2 regression"; upstream `legeling/PromptHub` issue/PR links everywhere (213+ occurrences, incl. `spec/issues/*` snapshots, proposal issue refs, contributing links); `packages/db/LICENSE` copyright; `ghcr.io/legeling/prompthub-web` image names.
- **Built-in skill registry** `packages/shared/constants/skill-registry.ts`: the "PromptHub CLI Operator" skill identity (`slug`, frontmatter `name`, tags, description) is coupled to the `prompthub` CLI binary and is a persisted identity; left intact to avoid orphaning installed skill records.
- **Electron updater publish feed** `electron-builder.config.cjs` `publish: { owner: "legeling", repo: "PromptHub" }` — kept unchanged in Wave 2: switching the update feed is release-infrastructure behavior, not branding. Known symptom: `updater-real-scenario` fails on `latest.yml` 404. Follow-up decision needed: point the feed at `YZhuAndrew/AgentsHub` when its releases go live, coordinated with the release flow.

## Wave 2 — What Shipped (2026-08-29)

- **npm scope rename**: `@prompthub/{desktop,web,web-cloudflare,mobile,core,db,shared}` → `@agentshub/*`. Updated 7 package manifests, all source/test imports, root `package.json` `--filter` scripts, CI workflows (`.github/workflows/*`, setup action), vite/vitest/tsconfig references, and regenerated `pnpm-lock.yaml` (now contains zero `@prompthub/` private-scope references). `@prompthub/cli` intentionally unchanged.
- **Repo-wide capital-prose sweep** via `outputs/rebrand-sweep.py` (protect-token mask → scoped replacements → unmask): 1863 files updated. Coverage: docs/, website/ (incl. footer issue links review), spec/ active+archive change records, AGENTS.md, README translations, CONTRIBUTING, `.github/` templates and workflows, package descriptions, mobile display name (`AgentsHub Mobile`; slug/scheme untouched), `apps/web` page title, i18n leftovers, desktop/web/cli source comments and log prose.
- **Upstream URL policy**: `legeling/PromptHub` references preserved globally (upstream issue tracking is factual); self-describing `repository`/`homepage` fields in `apps/*` and `packages/*` manifests updated to `YZhuAndrew/AgentsHub`; `github.com/legeling/AgentsHub` (Wave 1 slip, nonexistent repo) fixed to `YZhuAndrew/AgentsHub` in `mcp-market.ts`.
- **Skip-list (files excluded from the sweep entirely)**: storage-contract sources `data-path.ts`, `recovery-paths.ts`, both `runtime-paths.ts`, `index.ts`, `runtime-storage-context.ts`, `skill-registry.ts`, cask tooling `update-homebrew-cask.sh`, `smoke-windows-packaged-startup.mts`, `electron-builder.config.cjs`, and the contract-asserting tests `data-path.test.ts`, `recovery-paths.test.ts`, `runtime-paths.test.ts`, `upgrade-backup.test.ts`, `upgrade-backup-startup.test.ts` (assertions partially re-synced instead, see regressions), `cli-installer.test.ts`, `mcp-library-import-health.test.ts`. Historical records excluded: `CHANGELOG.md`, `spec/issues/*/github-*.md`, `replacement-baseline.json`.

## Wave 2 — Sweep regressions found and fixed

- `packages/core/tests/runtime-storage-context.test.ts`: assertions expected "AgentsHub storage layout..." while the (skipped) source still raises "PromptHub storage layout..." — restored the test file (7 failures → green).
- `apps/web/src/routes/ai.ts`: sweep renamed the `X-PromptHub-Request-Id` response header; reverted to keep the HTTP header contract aligned with its test and any external readers.
- `apps/desktop/src/main/services/cli-installer.ts`: sweep renamed the legacy-wrapper detection regex to match `AgentsHub.app`; reverted — the regex must keep recognizing wrappers written by old PromptHub-era installs (2 test failures → green).
- `apps/desktop/tests/unit/main/upgrade-backup-startup.test.ts`: downgrade-error prose is user-visible, so the source rename to "newer AgentsHub version" was kept and the 3 test assertions were updated to match.
- `AGENTS.md` repo-tree diagram root name `PromptHub/` → `AgentsHub/` (caught by the UA-token protection `PromptHub/`; fixed manually).
- Skipped files still needed the scope rename for compilation (`runtime-paths.ts`, `index.ts`, their tests, `mcp-library-import-health.test.ts`); applied the scope-only substitution to them separately.

## Wave 2 — Verification

- `pnpm install`: lockfile regenerated; `pnpm-lock.yaml` has 0 `prompthub` matches (scopes fully migrated).
- typecheck: `@agentshub/shared`, `@agentshub/db`, `@agentshub/core`, `@agentshub/desktop`, `@agentshub/web`, `@prompthub/cli` — all pass.
- tests: `@agentshub/core` 593/593; `@agentshub/shared` pass; `@prompthub/cli` 123/123; `@agentshub/desktop` 5740/5740 in the final full run; `@agentshub/web` 420/420 with `JWT_SECRET` set (6 suites fail without a ≥32-char secret — environmental, pre-existing).
- `pnpm lint` (root file-size + desktop eslint `--max-warnings 0`): pass.
- Grep audit: remaining capital `PromptHub` occurrences are exclusively keep-list items (identifiers, UA tokens, upstream links, fork notices, storage-domain prose in skipped files, this change record, `CHANGELOG.md`, issue snapshots); remaining lowercase `prompthub` tokens are all persisted/contract identifiers per the keep-list.

## What Changed During Execution (Wave 1, historical)

- The initial mechanical `\bPromptHub\b` → `AgentsHub` pass on tests over-replaced assertions that validate the **kept** contracts. Reverted those test files/lines so they continue to assert the persisted contract values:
  - `mcp-config.test.ts` / `mcp-library-import-health.test.ts` — MCP managed-block marker fixtures reverted to `PromptHub MCP managed block`.
  - `recovery-paths.test.ts`, `data-path.test.ts`, `upgrade-backup.test.ts` — fully reverted (they assert `%APPDATA%/PromptHub`, `APP_NAME_VARIANTS`, `LEGACY_UPGRADE_BACKUP_ROOT_NAME`).
  - `about-settings.test.ts` — footer assertion corrected to `"AgentsHub (fork of PromptHub)"` to match the intentional attribution.
- `cli-installer.test.ts` was excluded from the test replacement pass because it fixtures the installed `PromptHub.app` CLI wrapper (disk contract).
- Discovered and fixed two missed `packages/shared`/`packages/core` user-visible strings not covered by the first renderer/main pass: `mcp-market.ts` store description + stale repo URL, and `packages/core/src/cli/*` + `mcp-target-sync-policy.ts`.

## Verification (Wave 1, historical)

- `pnpm --filter @agentshub/desktop test -- --run`: 4733 passed, 22 failed at the time — all pre-existing and unrelated (skill-ui null-state wiring bug then in progress, `updater-real-scenario` network 404, `agent-workspace-tabs` tab-availability logic). Brand-focused sweep: 22 test files / 243 tests passed.
- `pnpm --filter @agentshub/core test -- --run`: 113/113. `pnpm --filter @prompthub/cli test -- --run`: 122/122. `pnpm lint`: passed.

## Stable Docs To Sync

- Converged: `spec/knowledge/reference/brand-identity-contract.md` now codifies the display-name vs. persisted-identity split and the authoritative keep-list. Any future change that renames a kept item must add a migration (dual-read for keys, dual-name awareness for paths/files/headers, server-side allowlisting, coordinated release-artifact renames) rather than a blind rename.

## Follow-ups

- Electron updater feed: `electron-builder.config.cjs` still points at `legeling/PromptHub`; decide and coordinate the switch to `YZhuAndrew/AgentsHub` with the release flow (explains the known `latest.yml` 404).
- Visual assets (app icon, website logo/favicon, promo images in `assets/`/`website/public`) may still carry PromptHub-era artwork; a separate design change should refresh them.
- The built-in "PromptHub CLI Operator" skill and its `source_url` (`legeling/PromptHub`) could be rebranded once the CLI binary/cask are themselves renamed; today they intentionally stay coupled to the published `prompthub` artifact.
