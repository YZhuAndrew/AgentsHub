# Proposal — Media base64 read size cap

## Phase And Status

- Phase: implement
- Status: in progress
- Primary requirement: `FR-MEDIA-001` (see `specs/desktop/spec.md`)

## Why

`image:readBase64` and `video:readBase64` read the whole file into a
Buffer and convert it to a ~1.33× base64 string with no size limit. The
save/download paths are already capped (`MEDIA_SAVE_MAX_BYTES` = 20 MB,
`IMAGE_DOWNLOAD_MAX_BYTES` = 10 MB), so a file above the save cap can only
appear via external placement — but one oversized file turns a backup run
or an AI attachment into a multi-hundred-MB main-process allocation plus
IPC clone, with no error surface (the handlers swallow failures into
`null`).

Legitimate consumers (AI test attachments, generation reverse prompts,
database backup packaging, sync backup) all need byte access and already
tolerate the save caps; the display paths use the streaming
`local-image://` / `local-video://` protocols and are unaffected.

## Scope

- In scope: both read handlers reject files larger than
  `MEDIA_SAVE_MAX_BYTES` (20 MB) with a specific error before reading;
  the failure is logged and returned as `null` consistent with the
  handlers' existing error contract.
- Out of scope: switching consumers to streaming (they need bytes, not a
  URL); changing save caps.

## Risks

- A genuinely oversized externally-placed media file becomes
  un-exportable via backup instead of freezing the app on read; the error
  log names the file and size so the user can remove or shrink it.

## Rollback Thinking

Remove the stat-size guard; behavior returns to unbounded reads.
