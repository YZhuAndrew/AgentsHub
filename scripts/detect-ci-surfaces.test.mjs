import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { detectCiSurfaces } from "./detect-ci-surfaces.mjs";

const rootDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

test("maps direct app changes to their owning surface", () => {
  assert.deepEqual(detectCiSurfaces(["apps/cli/src/run.ts"]), {
    shared: false,
    desktop: false,
    cli: true,
  });
});

test("fans shared and core changes out to their consumers", () => {
  assert.deepEqual(detectCiSurfaces(["packages/shared/types/agent.ts"]), {
    shared: true,
    desktop: true,
    cli: true,
  });
  assert.deepEqual(detectCiSurfaces(["packages/core/src/database.ts"]), {
    shared: true,
    desktop: true,
    cli: true,
  });
});

test("fans root build changes out but leaves documentation to governance", () => {
  assert.deepEqual(detectCiSurfaces(["pnpm-lock.yaml"]), {
    shared: true,
    desktop: true,
    cli: true,
  });
  assert.deepEqual(detectCiSurfaces(["docs/README.md"]), {
    shared: false,
    desktop: false,
    cli: false,
  });
});

test("fails safe for unknown paths", () => {
  assert.deepEqual(detectCiSurfaces(["future/product/file.ts"]), {
    shared: true,
    desktop: true,
    cli: true,
  });
});

test("quality workflow preserves unconditional governance and surface gates", () => {
  const workflow = fs.readFileSync(
    path.join(rootDir, ".github/workflows/quality.yml"),
    "utf8",
  );

  assert.match(workflow, /scripts\/detect-ci-surfaces\.mjs/);
  assert.match(workflow, /governance:/);
  assert.match(workflow, /--profile quick --surface governance/);
  assert.match(workflow, /shared-verify:/);
  assert.match(workflow, /--surface shared --surface database --surface core/);
  assert.match(workflow, /cli-verify:/);
  assert.match(workflow, /--profile release --surface cli/);
  assert.match(workflow, /desktop-verify:/);
  assert.match(workflow, /--profile release --surface desktop/);
});

