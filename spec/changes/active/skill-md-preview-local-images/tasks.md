# Tasks: skill-md-preview-local-images

- [x] Tests: failing cases for `resolveSkillRelativeImagePath` (relative
      forms, encoding, query/hash, escape rejection, scheme/anchor rejection).
- [x] Tests: failing `SkillMarkdown` cases (resolver success → data-url img,
      resolver failure → alt fallback, no-resolver regression, https images
      skip resolver, GitHub base unaffected).
- [x] Tests: failing `SkillFileEditor` cases (nested markdown dir image via
      mocked IPC, oversized placeholder entry → fallback, localPath mode).
- [x] Core: implement `resolveSkillRelativeImagePath` in `detail-utils.ts`.
- [x] Core: implement `SkillMarkdownLocalImage.tsx` (async resolver hook,
      three visual states).
- [x] Core: extend `SkillMarkdown` with `resolveLocalImage` prop wired into
      the `img` override.
- [x] Desktop: pass a cached resolver from `SkillFileEditor` markdown preview
      (base = selected file's directory).
- [x] Desktop: pass a skillId-mode resolver from `SkillDetailView` preview tab
      (base = repo root, only for local skills).
- [x] Run targeted tests, full desktop unit suite, and lint with 0 failures.
- [x] Record shipped behavior in implementation.md and sync
      `spec/knowledge` if a stable behavior doc covers skill preview.
