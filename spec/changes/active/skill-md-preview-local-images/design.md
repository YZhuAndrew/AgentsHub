# Design: skill-md-preview-local-images

## Approach

Renderer-only data-URL inlining. The markdown component override replaces a
relative `src` with a data URL fetched through the existing
`skill:readLocalFile` / `skill:readLocalFileByPath` IPC, which already
returns `data:<mime>;base64,...` for image extensions
(`includePreviewData`, 5 MB cap in `readFileContent`).

Rejected alternative: a new `skill-file://`-style privileged protocol bound
to a repo root registry. It would touch main-process protocol registration,
sanitize schema whitelisting, and shared contracts, and introduce a new
attack surface, for the sole benefit of streaming images above 5 MB.

Key structural fact: `rehype-sanitize` runs before react-markdown applies
component overrides, and relative paths (no scheme) pass sanitize unchanged.
Swapping `src` to a data URL inside the `img` override therefore needs no
sanitize-schema change. Plain `data:` URIs written directly in markdown
remain stripped by sanitize (pre-existing behavior, out of scope).

## Modules

- `apps/desktop/src/renderer/components/skill/detail-utils.ts`
  - Add pure helper `resolveSkillRelativeImagePath(mdDir, imageSrc)`:
    reject anchors/scheme URLs, percent-decode (with raw fallback), strip
    query/hash, POSIX-normalize `mdDir + src` (`.`, `..`, `//`), return
    `null` when the result escapes the repo root.
- New `apps/desktop/src/renderer/components/skill/SkillMarkdownLocalImage.tsx`
  - `LocalMarkdownImage` component: async fetch via injected resolver with a
    cancelled flag; three visual states (loading placeholder, failed fallback
    with alt text, rendered `<img loading="lazy">`). Styling follows
    `ui/LocalImage.tsx` fallback tokens (`bg-muted/30`,
    `text-muted-foreground/30`).
- `apps/desktop/src/renderer/components/skill/SkillMarkdown.tsx`
  - New optional prop `resolveLocalImage?: (src: string) => Promise<string | null>`.
    The `img` override renders `LocalMarkdownImage` when the sanitized src is
    still a relative path and a resolver was provided. Without the prop,
    behavior is byte-for-byte unchanged.
- `apps/desktop/src/renderer/components/skill/SkillFileEditor.tsx`
  - Build a memoized resolver around the existing three-way `readFile`
    (fileSource / localPath / skillId) with a per-editor cache Map; base
    directory is the POSIX dirname of the selected file. Only the markdown
    preview branch passes it.
- `apps/desktop/src/renderer/components/skill/SkillDetailView.tsx`
  - Preview tab (instructions) passes a skillId-mode resolver with the repo
    root as base; GitHub-backed skills are unaffected because their relative
    paths are already rewritten to https URLs before the override sees them.

## Data & contracts

- No schema, IPC, preload, or shared-type changes. The consumed contract is
  the existing `SkillLocalFileEntry` (`encoding: "data-url" | "placeholder"`).
- Security boundary stays in the main process
  (`resolveRepoTargetPath` + symlink rejection + `isPathWithin`); the
  renderer normalization is a UX-layer first gate only. Data URLs live in
  memory only and are never persisted.

## Verification

- Unit: helper boundary matrix; `SkillMarkdown` resolver behavior (success,
  failure, no-resolver regression, https/GitBase untouched);
  `SkillFileEditor` integration (nested-dir image via mocked IPC, oversized
  placeholder, localPath mode).
- Full desktop unit suite + lint; no release-harness impact (no packaging,
  protocol, or contract changes).
