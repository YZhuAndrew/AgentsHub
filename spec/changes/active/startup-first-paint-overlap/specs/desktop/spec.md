# Spec Delta — Desktop (startup first paint)

## ADDED Requirements

### FR-BOOT-002: Parallel renderer bootstrap

**Requirement:** The renderer must load the English locale bundle and the
saved locale concurrently, start fetching the application chunk at module
evaluation (not gated on locale readiness), and paint a themed placeholder
immediately while these load. The application tree mounts only after the
locale bundles, the app chunk, and (in e2e mode) the backup shim resolve.

**Scenario: non-English user cold start**

- **WHEN** the saved language is not English
- **THEN** the English and target locale chunks load concurrently, and the
  first frame (placeholder) paints without waiting for either to finish

**Scenario: target locale fails to load**

- **WHEN** the saved locale chunk rejects
- **THEN** initialization falls back to English, logs the failure, and the
  application still mounts

### FR-BOOT-003: Window creation before deferred startup hygiene

**Requirement:** The main process must register every renderer-facing IPC
group (including database-bound handlers) before creating the main window,
and must defer managed skill symlink reconciliation and stored network
proxy application until after the window has been created, so renderer
bootstrap overlaps the remaining startup tail.

**Scenario: boot ordering**

- **WHEN** the app starts with an existing database
- **THEN** `registerDatabaseBoundIpc` runs before the window is created,
  and `reconcileManagedSkillSymlinksOnStartup` /
  `applyStoredNetworkProxySettings` run after `startup:window_ready`

**Scenario: early renderer IPC**

- **WHEN** the renderer invokes a database-bound channel while deferred
  hygiene is still running
- **THEN** the handler is registered and answers; no "no handler
  registered" errors occur
