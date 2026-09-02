# Spec Delta — Renderer loop hardening and sync storm reduction

## ADDED Requirements

### Requirement: Modal init effects are content-guarded

Component-local initialization effects that seed state from props MUST NOT
re-run their setters when the inputs' content is unchanged, even if prop
identity changed, and MUST re-arm when the component's open flag turns off
so the next open re-applies.

#### Scenario: Parent re-render with equal content

- **WHEN** `PluginAgentTargetPicker` is open, the user changes the
  selection, and the parent re-renders with equal `initialTargetIds` /
  `targetMatrix` content but new identities
- **THEN** the user's selection is preserved

#### Scenario: Import modal survives App re-renders

- **WHEN** `EditPromptModal` is open with import `initialData`, the user
  edits a field, and the parent re-renders with equal `initialData` content
- **THEN** the user's edit is preserved

#### Scenario: Reopen reapplies

- **WHEN** the modal/picker closes and reopens with the same content
- **THEN** initialization is applied again

### Requirement: Missing-detail prefetch is deduplicated per mount

Prompt list views that prefetch prompt details MUST issue at most one
`getPromptDetail` request per prompt id per mounted view, including when
the detail never populates the cache.

#### Scenario: Uncacheable detail id

- **WHEN** a visible prompt id never resolves into the detail cache and the
  parent re-renders with rebuilt list identities
- **THEN** no additional `getPromptDetail` requests are issued

### Requirement: Settings persistence ignores volatile bookkeeping in diffs

The canonical settings persistence subscription MUST treat a change to
`settingsUpdatedAt` alone as a no-op and MUST NOT send `replaceSettings`
for it. Real field changes MUST persist the full settings payload.

#### Scenario: Timestamp-only change

- **WHEN** only `settingsUpdatedAt` changes
- **THEN** `replaceSettings` is not called

#### Scenario: Real field change

- **WHEN** a settings field such as `language` changes
- **THEN** `replaceSettings` is called with the full state payload
