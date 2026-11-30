import assert from "node:assert/strict";
import test from "node:test";

import {
  buildCategoryPath,
  matchesCategoryScope,
  splitCategoryPath,
} from "@agentshub/shared/utils/skill-category-path";

test("splitCategoryPath treats a flat label as major-only", () => {
  assert.deepEqual(splitCategoryPath("写作"), {
    major: "写作",
    minor: undefined,
  });
});

test("splitCategoryPath splits a two-level path", () => {
  assert.deepEqual(splitCategoryPath("写作/博客"), {
    major: "写作",
    minor: "博客",
  });
});

test("splitCategoryPath trims segments", () => {
  assert.deepEqual(splitCategoryPath(" 写作 / 博客 "), {
    major: "写作",
    minor: "博客",
  });
});

test("splitCategoryPath keeps only the first separator for legacy deeper paths", () => {
  assert.deepEqual(splitCategoryPath("a/b/c"), { major: "a", minor: "b/c" });
});

test("splitCategoryPath treats a trailing separator as flat", () => {
  assert.deepEqual(splitCategoryPath("写作/"), {
    major: "写作",
    minor: undefined,
  });
});

test("splitCategoryPath returns an empty major for empty input", () => {
  assert.deepEqual(splitCategoryPath(""), { major: "", minor: undefined });
  assert.deepEqual(splitCategoryPath("  "), { major: "", minor: undefined });
});

test("buildCategoryPath joins major and minor", () => {
  assert.equal(buildCategoryPath("写作", "博客"), "写作/博客");
});

test("buildCategoryPath returns the major alone when minor is blank", () => {
  assert.equal(buildCategoryPath("写作"), "写作");
  assert.equal(buildCategoryPath("写作", "  "), "写作");
});

test("matchesCategoryScope matches the exact path", () => {
  assert.equal(matchesCategoryScope(["写作/博客"], "写作/博客"), true);
  assert.equal(matchesCategoryScope(["写作"], "写作"), true);
});

test("matchesCategoryScope matches descendants of a major scope", () => {
  assert.equal(matchesCategoryScope(["写作/博客"], "写作"), true);
  assert.equal(matchesCategoryScope(["写作"], "写作"), true);
});

test("matchesCategoryScope does not match sibling or unrelated paths", () => {
  assert.equal(matchesCategoryScope(["写作/文档"], "写作/博客"), false);
  assert.equal(matchesCategoryScope(["代码开发"], "写作"), false);
  // Prefix must respect the separator: "写作x" is not under "写作".
  assert.equal(matchesCategoryScope(["写作x"], "写作"), false);
});

test("matchesCategoryScope returns false for missing categories", () => {
  assert.equal(matchesCategoryScope([], "写作"), false);
});
