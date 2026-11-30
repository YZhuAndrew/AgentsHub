import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  normalizeSkillLibraryRoots,
} from "@agentshub/shared/utils/skill-library-roots";
import type { SkillLibraryRoot } from "../types/skill.js";

describe("normalizeSkillLibraryRoots", () => {
  it("returns an empty array for non-array input", () => {
    assert.deepEqual(normalizeSkillLibraryRoots(undefined), []);
    assert.deepEqual(normalizeSkillLibraryRoots(null), []);
    assert.deepEqual(normalizeSkillLibraryRoots("skills"), []);
    assert.deepEqual(normalizeSkillLibraryRoots({ id: "lib_1" }), []);
  });

  it("keeps valid roots and fills defaults", () => {
    const roots = normalizeSkillLibraryRoots([
      { id: "lib_1", path: "~/git-projects/skills", addedAt: "2026-11-30" },
    ]);
    assert.equal(roots.length, 1);
    const root: SkillLibraryRoot = roots[0]!;
    assert.equal(root.id, "lib_1");
    assert.equal(root.path, "~/git-projects/skills");
    assert.equal(root.addedAt, "2026-11-30");
    assert.equal(root.label, undefined);
  });

  it("drops entries without id or path and rejects non-string values", () => {
    assert.deepEqual(
      normalizeSkillLibraryRoots([
        { path: "~/skills" },
        { id: "lib_2" },
        { id: 12, path: "~/skills" },
        { id: "lib_3", path: 42 },
        null,
        "nope",
      ]),
      [],
    );
  });

  it("keeps the first entry on duplicate ids and preserves order", () => {
    const roots = normalizeSkillLibraryRoots([
      { id: "lib_a", path: "~/first", addedAt: "2026-01-01" },
      { id: "lib_b", path: "~/second", addedAt: "2026-01-02" },
      { id: "lib_a", path: "~/duplicate", addedAt: "2026-01-03" },
    ]);
    assert.deepEqual(
      roots.map((root) => root.path),
      ["~/first", "~/second"],
    );
  });
});
