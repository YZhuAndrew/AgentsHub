# Tasks — skills.sh store source quality

## T1 Detail description fallback (FR-SSH-002)

- [x] Tests first: meta fallback precedence in
      `skills-sh-store.test.ts`.
- [x] `parseSkillsShDetail` meta-description extraction.

## T2 Filter label i18n (FR-SSH-001)

- [x] `SKILLS_SH_FILTERS` → `labelKey`; remove plain labels.
- [x] `SkillStoreFilterBar` renders `t(labelKey)`.
- [x] 13 keys × 7 locales.

## T3 Verification

- [x] Targeted suites green; lint clean.
- [x] Locale completeness check passes.

## T4 Converge (FR-SSH-003)

- [x] `implementation.md` with live-verification evidence.
- [x] `spec/knowledge/behavior/skills.md` transport sentence.
