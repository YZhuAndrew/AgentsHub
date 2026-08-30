# Implementation

## Status

Implemented.

## Changes

- Added client-side validation for the persisted browser device id before sending `/api/devices/heartbeat`.
- Invalid local ids are replaced with a generated id that satisfies the server boundary.
- Browser heartbeat requests now use `fetchWithAuthRetry` instead of raw `fetch`.
- Heartbeat non-OK responses now throw into the existing warning path.

## Verification

- `pnpm --filter @agentshub/web test -- --run src/client/pages/DesktopWorkspace.test.tsx`
- `pnpm --filter @agentshub/web typecheck`
- `pnpm --filter @agentshub/web lint`
- `git diff --check -- apps/web/src/client/pages/DesktopWorkspace.tsx apps/web/src/client/pages/DesktopWorkspace.test.tsx spec/changes/archive/2026/07/2026-07-06-web-device-heartbeat-resilience spec/issues/active/quality.md`
