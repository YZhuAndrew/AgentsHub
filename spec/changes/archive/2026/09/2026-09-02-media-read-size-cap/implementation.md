# Implementation — Media base64 read size cap

## Shipped

`apps/desktop/src/main/ipc/image.ipc.ts`: `image:readBase64` and
`video:readBase64` now `stat` the file after the existence check and throw
a specific error (file name + size) when it exceeds
`MEDIA_SAVE_MAX_BYTES` (20 MB); the existing catch logs and returns
`null`, matching every other failure path in these handlers. The 20 MB
cap reuses the save-path constant, so anything the app wrote is always
readable — only externally placed oversize files are rejected. Display
paths (streaming `local-image://` / `local-video://`) are unaffected, and
the byte-consuming consumers (AI attachments, backup packaging, sync)
operate within the same cap the save path already enforced.

## Verification

- `apps/desktop/tests/unit/main/image-ipc.test.ts` new describe
  "base64 read size cap" (red first — the over-cap case previously
  returned full base64):
  - small file round-trips to base64 (image + video handlers);
  - over-cap file returns `null` with an error log naming the file and
    without `fs.readFile` being attempted;
  - missing file still returns `null` before any stat.
- Desktop typecheck + eslint clean; prettier applied; full desktop suite
  result recorded in the session verification note.
