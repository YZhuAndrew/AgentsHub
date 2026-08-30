# Proposal

## Phase And Status

- Phase: implement
- Status: in-progress
- Primary requirement: `FR-BRAND-001`
- Exit condition: All user-visible English/localized prose that still reads "PromptHub" in the desktop app is replaced with "AgentsHub", the hardcode-regression and i18n parity tests pass, and internal persistence / disk-path / external-contract identifiers that carry "PromptHub" remain intentionally unchanged and are recorded in `implementation.md`.

## Why

The product has been rebranded to AgentsHub (`app.setName("AgentsHub")`, `productName: "AgentsHub"`, tray labels, `app.name`, About heading, and repo URLs are already converted). However a large volume of user-facing copy — i18n values across 7 locales, hardcoded `t()` fallbacks, toast/notification prefixes, error messages, updater/installer messages, and prototype mock text — still reads "PromptHub". Users therefore see inconsistent branding in toasts, dialogs, the settings shell, skill/agent/MCP panels, update hints, and crash UI. This change finishes the user-visible brand swap.

## Scope

- In scope (user-visible text only):
  - `apps/desktop/src/renderer/i18n/locales/{en,zh,zh-TW,ja,fr,de,es}.json` values.
  - Hardcoded string literals in `apps/desktop/src/renderer/**` and `apps/desktop/src/main/**` shown to users: `t()` fallbacks, toasts, notifications, dialog/error text, console logs shown in dev, AI system-prompt text, prototype mock copy.
  - `apps/desktop/package.json` `description`.
- Out of scope (kept as internal/persistence/external contracts — see `implementation.md`):
  - On-disk directory `%APPDATA%/PromptHub` / `~/Library/Application Support/PromptHub`, `CONFIG_DIR_NAME` / `LEGACY_PRODUCT_NAME`, `index.ts` `productName: "PromptHub"` driving userData resolution.
  - Database filename `prompthub.db`.
  - npm scope `@prompthub/*` (Wave 1 kept it; see the Wave 2 amendment below).
  - localStorage keys (`prompthub-settings`, `prompthub-web-device-id`), persisted source IDs (`prompthub-official`, `prompthub-cloud`).
  - HTTP `User-Agent: PromptHub-Updater` and related request headers (server contract).
  - External URL `api.prompthub.cloud`.
  - Backup-format contract: `.phub.gz`/`.phub` extensions, ZIP entry `import-with-prompthub.json`, default backup filename prefix `prompthub-backup-`.
  - Published-artifact instruction text: `brew upgrade --cask prompthub`, the `prompthub` CLI command, `prompthub-cli-*.tgz` tarball name — these match the actually published Homebrew cask (`Casks/prompthub.rb`) and CLI binary.
  - Internal identifiers: `__PROMPTHUB_*` window globals, `isPromptHubManagedLink` serialized field, type names (`PromptHubWebContext`, `PromptHubRuntimeCapabilities`), function names (`parsePromptHubBackupFile*`), `SECRET_PLACEHOLDER_PREFIX`.

## Wave 2 Amendment (2026-08-29)

A second wave extends this change per the maintainer's request to sweep remaining "PromptHub" naming across the repository:

- In scope (Wave 2):
  - Rename the private npm scopes `@prompthub/{desktop,web,web-cloudflare,mobile,core,db,shared}` → `@agentshub/*` (the follow-up explicitly deferred by Wave 1). `@prompthub/cli` stays: `pnpm pack` derives the published tarball name `prompthub-cli-*.tgz` from it, and `.github/workflows/release.yml` plus the published Homebrew artifacts reference that name.
  - Repo-wide capital-prose sweep `PromptHub` → `AgentsHub` across docs/, website/, spec/ (including archived change records), AGENTS.md, README translations, CONTRIBUTING, `.github/`, package descriptions, and the mobile display name.
  - Fix brand URL regressions from Wave 1: `github.com/legeling/AgentsHub` (nonexistent repo) → `github.com/YZhuAndrew/AgentsHub`, and self-describing package.json `repository` fields → `YZhuAndrew/AgentsHub`.
- Still out of scope (Wave 2 reconfirms the Wave 1 keep-list):
  - All lowercase `prompthub` persisted identifiers: storage layout (`prompthub.db`, userData dir pin `productName: "PromptHub"`, layout markers), localStorage keys, persisted source IDs, `prompthubignore`, `prompthub.mdc`, backup/export file names, drag-drop MIME types, `api.prompthub.cloud`, GHCR image `prompthub-web`, the `prompthub://` deep-link scheme, the `prompthub` CLI command and cask, `com.prompthub.app` bundle id, `PROMPTHUB_*` tooling env vars, upstream `legeling/PromptHub` issue references, and the built-in "PromptHub CLI Operator" skill identity.
  - Electron updater publish feed (`owner: legeling / repo: PromptHub` in `electron-builder.config.cjs`): changing the update feed is release-infrastructure behavior, not branding. Flagged as a follow-up decision; the current feed explains the known `latest.yml` 404 in updater tests.
  - `CHANGELOG.md` and `spec/issues/` snapshots: historical/factual records of upstream issues and shipped releases; renaming them would falsify history.

## Risks

- Low risk: this change only edits user-visible string literals; no data migration or contract change. Wave 2 additionally renames private package scopes (internal-only, no published npm packages among the renamed set) and is verified by full typecheck + test suites.
- Decision risk: keeping `brew upgrade --cask prompthub` / `prompthub` CLI instruction text means users still see the lowercase token in update and CLI messages. This is intentional because it matches the published artifacts; changing it would give users invalid commands. Recorded here so it is not mistaken for an oversight.
- Mechanical risk: in service files (`database-backup*.ts`, `self-hosted-sync.ts`) function names contain "PromptHub" but must be preserved — those files are edited per-occurrence, not by bulk replace.
- Wave 2 mechanical risk: the sweep protects contract tokens by masking; residual risk is covered by full-suite test runs and a post-sweep grep audit bounded to the keep-list.

## Rollback Thinking

- All edits are additive/reversible string substitutions in source and locale files; `git revert` fully reverses the change.
- No persistence, IPC contract, schema, or disk layout change is involved, so there is no data rollback path to design. The Wave 2 scope rename is also revertible by renaming the scopes back and regenerating the lockfile.

## Related Records

- Follows the partial rebrand already present in `apps/desktop/src/main/index.ts` (`app.setName("AgentsHub")`), `apps/desktop/package.json` (`productName: "AgentsHub"`), tray menu, and locale `app.name`.
- Stable brand-identity contract converged to `spec/knowledge/reference/brand-identity-contract.md` at Wave 2 convergence.
