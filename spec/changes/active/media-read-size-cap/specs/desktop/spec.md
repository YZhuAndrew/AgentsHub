# Spec Delta — Desktop (media IPC)

## ADDED Requirements

### FR-MEDIA-001: Bounded base64 media reads

**Requirement:** `image:readBase64` and `video:readBase64` must check the
file size before reading and reject files larger than
`MEDIA_SAVE_MAX_BYTES` (20 MB), returning `null` and logging the file name
and size, consistent with the handlers' existing error contract.

**Scenario: within-cap read**

- **WHEN** a media file at or below 20 MB is read
- **THEN** the handler returns the full base64 payload unchanged

**Scenario: over-cap read**

- **WHEN** a media file above 20 MB is read
- **THEN** the handler logs a specific error (file name + size) and
  returns `null` without allocating the buffer

**Scenario: missing file**

- **WHEN** the file does not exist
- **THEN** the handler returns `null` as before (cap check does not change
  the not-found contract)
