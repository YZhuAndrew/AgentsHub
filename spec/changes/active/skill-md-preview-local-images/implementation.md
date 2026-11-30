# Implementation: skill-md-preview-local-images

## Shipped

Renderer-only data-URL inlining for relative images in local skill markdown
previews.

- `apps/desktop/src/renderer/components/skill/detail-utils.ts`
  - Added `isRelativeMarkdownImagePath` (scheme/anchor/absolute rejection)
    and `resolveSkillRelativeImagePath` (percent-decode with raw fallback,
    query/hash stripping, POSIX normalization with the markdown directory
    seeded into the segment stack, escape rejection).
- `apps/desktop/src/renderer/components/skill/SkillMarkdownLocalImage.tsx`
  (new)
  - `LocalMarkdownImage`: resolves a relative src through the injected
    resolver with a cancelled flag; renders a loading placeholder, an
    alt-text fallback (also used for oversized/missing images), or the final
    lazy `<img>` with the fetched data URL.
- `apps/desktop/src/renderer/components/skill/SkillMarkdown.tsx`
  - New optional `resolveLocalImage` prop; the `img` override routes bare
    relative paths to `LocalMarkdownImage`. GitHub-base resolution and
    no-resolver behavior are unchanged; sanitize untouched.
- `apps/desktop/src/renderer/components/skill/SkillFileEditor.tsx`
  - Cached resolver (`sourceKey::path` keys) built on the existing
    `readFile` three-way dispatch, so skillId, localPath, and injected
    fileSource modes all resolve images. Base directory is the selected
    markdown file's directory. Cache is cleared after any file save so
    updated images are re-fetched.
- `apps/desktop/src/renderer/components/skill/SkillDetailView.tsx`
  - Preview tab instructions render passes a skillId-mode resolver with the
    repo root as base for skills without a GitHub base.

## Deviations from design

None material. The `..` normalization initially treated a leading `..`
against an empty segment stack as an immediate rejection; tests caught it
and the markdown directory is now seeded into the segment stack before
collapsing.

## Verification

- Red-first: 10 new failing cases across `skill-detail-utils.test.ts`,
  `skill-markdown.test.tsx`, `skill-file-editor.test.tsx` before
  implementation.
- Targeted: the three files pass (66/66).
- Full desktop suite: 682 files / 6109 tests, 0 failures.
- `tsc --noEmit` clean; ESLint clean on all touched files.
- File-size gates: largest touched source file 1492 lines (< 2000).

## Known limitations / follow-ups

- Images above the main-process 5 MB preview cap render as the alt-text
  fallback (placeholder entries).
- `data:` URIs written directly in markdown remain stripped by sanitize
  (pre-existing).
- `SkillPreviewPane` (fullscreen detail route) renders translated and
  untranslated markdown without a resolver; fixing it requires threading
  `previewPaneProps` through `SkillFullDetailPage` → `SkillDetailContent` →
  `SkillPreviewPane`. Deferred; the Files tab and detail Preview tab are
  covered.
