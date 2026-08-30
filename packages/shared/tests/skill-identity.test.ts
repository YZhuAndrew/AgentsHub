import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";

import {
  computeDirectoryFingerprint,
  shouldIgnoreSkillDirectoryEntry,
} from "@agentshub/shared/utils/skill-identity";

test("ignores the canonical workspace bundle-hash marker", () => {
  assert.equal(shouldIgnoreSkillDirectoryEntry(".canonical-bundle-hash"), true);
  assert.equal(
    shouldIgnoreSkillDirectoryEntry("nested/.canonical-bundle-hash"),
    true,
  );
});

test("does not ignore regular package content", () => {
  assert.equal(shouldIgnoreSkillDirectoryEntry("SKILL.md"), false);
  assert.equal(shouldIgnoreSkillDirectoryEntry("scripts/run.sh"), false);
});

test("hashes binary entries constructed in other realms", () => {
  // vm 里的 Uint8Array 构造器属于另一个 realm，instanceof 在宿主 realm 恒为
  // false；指纹必须仍按二进制内容哈希，而不是静默降级为空串哈希。
  const foreign = vm.runInNewContext(
    "new Uint8Array([104, 105])",
  ) as unknown as Uint8Array;
  assert.equal(foreign instanceof Uint8Array, false);

  const host = new Uint8Array([104, 105]);
  const withForeign = computeDirectoryFingerprint([
    { path: "assets/blob.bin", data: foreign },
  ]);
  const withHost = computeDirectoryFingerprint([
    { path: "assets/blob.bin", data: host },
  ]);
  assert.equal(withForeign, withHost);
  assert.notEqual(
    withForeign,
    computeDirectoryFingerprint([
      { path: "assets/blob.bin", data: new Uint8Array(0) },
    ]),
  );
});
