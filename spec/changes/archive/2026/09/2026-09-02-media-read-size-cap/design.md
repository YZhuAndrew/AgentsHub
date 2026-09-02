# Design — Media base64 read size cap

Both handlers (`IPC_CHANNELS.IMAGE_READ_BASE64`,
`IPC_CHANNELS.VIDEO_READ_BASE64`) gain a size guard between the
path-exists check and the read:

```ts
const stats = await fs.stat(mediaPath);
if (stats.size > MEDIA_SAVE_MAX_BYTES) {
  throw new Error(
    `Media file exceeds the ${MEDIA_SAVE_MAX_BYTES} byte read cap: ${fileName} (${stats.size} bytes)`,
  );
}
```

The thrown error is caught by the handler's existing catch, which logs and
returns `null` — the same contract every failure path in these handlers
already uses (missing file, invalid name, IO error). `MEDIA_SAVE_MAX_BYTES`
(20 MB) is reused deliberately: the save path enforces the same cap, so
any file the app itself wrote is always readable, and only externally
placed oversize files get rejected.

## Test plan

`apps/desktop/tests/unit/main/media-read-size-cap.test.ts` — register the
image/video handlers against a temp media dir and assert:

- a small file round-trips to base64;
- an over-cap stub file returns `null` (with an error log naming the file)
  without the read being attempted (spy on `fs.readFile` fails the test if
  called for the oversized file);
- a missing file still returns `null`.
