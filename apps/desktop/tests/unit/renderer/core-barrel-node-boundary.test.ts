import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * The @agentshub/core barrel re-exports the main-process database layer
 * (node-sqlite3-wasm), whose adapter module calls `require("node:path")` /
 * `require("node:crypto")` at the top level. A single value import from the
 * barrel anywhere under the renderer or preload pulls that module into the
 * browser bundle, and the packaged app dies at boot with
 * "ReferenceError: require is not defined" (Vitest never sees this because
 * tests run in Node where `require` exists).
 *
 * Value imports must go through node-free subpath exports (for example
 * `@agentshub/core/portable-logical-snapshot` or
 * `@agentshub/core/skills/skill-frontmatter`); `import type` from the barrel
 * stays allowed because types are erased at build time.
 */

function collectSourceFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = path.join(dir, entry);
      if (statSync(full).isDirectory()) {
        walk(full);
      } else if (/\.(ts|tsx)$/.test(entry)) {
        out.push(full);
      }
    }
  };
  walk(root);
  return out;
}

function valueImportsOfCoreBarrel(source: string): boolean {
  // Erase full `import type ... from "@agentshub/core"` statements (types are
  // erased at build time and bundle nothing). Inline `{ type X, value }`
  // specifiers still emit a value import and must not be erased.
  const withoutTypeImports = source.replace(
    /import\s+type[^;'"]*?from\s+"@agentshub\/core"\s*;/g,
    "",
  );
  return withoutTypeImports.includes('from "@agentshub/core"');
}

describe("renderer/preload node boundary for the @agentshub/core barrel", () => {
  it("keeps value imports of the core barrel out of renderer and preload sources", () => {
    const offenders: string[] = [];
    for (const relativeRoot of ["src/renderer", "src/preload"]) {
      const root = path.join(process.cwd(), relativeRoot);
      for (const file of collectSourceFiles(root)) {
        if (valueImportsOfCoreBarrel(readFileSync(file, "utf8"))) {
          offenders.push(path.relative(process.cwd(), file));
        }
      }
    }

    expect(offenders).toEqual([]);
  });
});
