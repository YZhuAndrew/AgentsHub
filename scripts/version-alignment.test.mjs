import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const expectedVersion = "0.8.5";

function readJson(relativePath) {
  return JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, relativePath), "utf8"),
  );
}

test("keeps every shipped distribution on the release candidate version", () => {
  for (const relativePath of [
    "package.json",
    "apps/desktop/package.json",
    "apps/cli/package.json",
  ]) {
    assert.equal(readJson(relativePath).version, expectedVersion, relativePath);
  }
});

test("keeps the standalone CLI runtime version aligned", () => {
  const source = fs.readFileSync(
    path.join(repositoryRoot, "packages/core/src/cli/types.ts"),
    "utf8",
  );
  assert.match(
    source,
    new RegExp(
      `export const CLI_VERSION = ["']${expectedVersion.replaceAll(".", String.raw`\.`)}["']`,
    ),
  );
});
