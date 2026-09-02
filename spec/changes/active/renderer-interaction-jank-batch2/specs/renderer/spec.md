# Spec Delta — Renderer (interaction smoothness)

## ADDED Requirements

### FR-SMOOTH-001: List-level install-status refresh contract

**Requirement:** Components that batch-load skill platform install status
must key their fetch on the set of visible skill ids plus an invalidation
version maintained by the skill store, not on the identity of the skills
array. The version must increment exactly when a platform install or
uninstall completes.

**Scenario: unrelated skill write**

- **WHEN** a favorite toggle, metadata edit, or analysis write replaces the
  skills array without changing skill membership
- **THEN** no `skill:getMdInstallStatusBatch` call is issued and previously
  cached statuses keep rendering

**Scenario: membership change**

- **WHEN** a skill is added, imported, or deleted
- **THEN** the batch fetch re-runs for the new membership

**Scenario: install/uninstall completion**

- **WHEN** a platform install or uninstall finishes (detail view batch
  install, single uninstall, or store-level platform action)
- **THEN** the invalidation version increments and list-level statuses
  refetch even though membership is unchanged

**Scenario: detail-view open**

- **WHEN** a skill detail view opens without any install mutation
- **THEN** the deployed-status refresh observes its TTL instead of forcing
  a full-library fetch

### FR-SMOOTH-002: MCP market search debouncing

**Requirement:** Remote MCP market source loading must not issue a fetch
per keystroke; loads trail a 300 ms idle window after the last search-query
change and pending loads cancel when the query or tab changes first.

**Scenario: typing a multi-character query**

- **WHEN** the user types successive characters into the market search
- **THEN** at most one `loadMarketSource` call fires, with the final query,
  after the idle window

**Scenario: switching tabs mid-debounce**

- **WHEN** the market tab is left before the idle window elapses
- **THEN** no fetch fires for the pending query

### FR-SMOOTH-003: Index grid render isolation

**Requirement:** The AI category index grid must memoize skill cards with
stable id-based callbacks, reuse a single date formatter instance, and
isolate analysis-progress subscriptions so progress ticks re-render only
the progress indicator.

### FR-SMOOTH-004: Stable prompt card handler references

**Requirement:** Prompt list cards must receive handler references that do
not change across unrelated parent renders; per-row binding of prompt and
event happens inside the memoized card, and the multi-selection action
must keep a stable identity while reading the live selection at call time.

**Scenario: selection change with 20 visible rows**

- **WHEN** the user selects a prompt in a visible list of ~20 rows
- **THEN** only rows whose visual state actually changed re-render

### FR-SMOOTH-005: Rules top-match selection keyed on identity

**Requirement:** The rules search must load a rule from the main process
only when the top search result's id changes; narrowing the query while
keeping the same top match must not issue additional selection IPC.

### FR-SMOOTH-006: Bounded highlight re-derivation

**Requirement:** Search highlight terms must trail the live query by a
200 ms debounce so the open detail markdown is not re-parsed per
keystroke; an emptied query clears highlights immediately.
