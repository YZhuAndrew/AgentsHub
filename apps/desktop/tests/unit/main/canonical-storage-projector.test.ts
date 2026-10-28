/**
 * @vitest-environment node
 */
import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  acquireStorageMaintenanceIntent,
  configureRuntimePaths,
  encodeCanonicalResourceDirectory,
  getImagesDir,
  readCanonicalStorageShadow,
  resetRuntimePaths,
  stageCanonicalStorageDatabase,
} from "@agentshub/core";
import {
  closeDatabase,
  FolderDB,
  initDatabase,
  PromptDB,
  RuleDB,
  SkillDB,
} from "@agentshub/db";

import { projectCanonicalStorageShadow } from "../../../src/main/services/canonical-storage-projector";

const PNG_BYTES = Buffer.from("89504e470d0a1a0a0a00000000", "hex");

describe("canonical storage production projector", () => {
  const roots: string[] = [];

  afterEach(() => {
    closeDatabase();
    resetRuntimePaths();
    for (const root of roots.splice(0)) {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("projects live SQLite and package files into a reloadable canonical shadow", async () => {
    const root = fs.mkdtempSync(
      path.join(os.tmpdir(), "prompthub-canonical-projector-"),
    );
    roots.push(root);
    configureRuntimePaths({ userDataPath: root });
    const database = initDatabase(path.join(root, "prompthub.db"));
    const folder = new FolderDB(database).create({ name: "Writing" });
    const prompt = new PromptDB(database).create({
      title: "Launch note",
      userPrompt: "Write {{topic}}",
      variables: [{ name: "topic", type: "text", required: true }],
      tags: ["release"],
      folderId: folder.id,
      images: ["launch.png"],
    });
    fs.mkdirSync(getImagesDir(), { recursive: true });
    fs.writeFileSync(path.join(getImagesDir(), "launch.png"), "image-bytes");
    const packagePath = path.join(root, "skill-package");
    fs.mkdirSync(path.join(packagePath, "references"), { recursive: true });
    fs.writeFileSync(path.join(packagePath, "SKILL.md"), "# Writer\n", "utf8");
    fs.writeFileSync(
      path.join(packagePath, "references", "style.md"),
      "Concise\n",
      "utf8",
    );
    const skill = new SkillDB(database).create({
      name: "Writer",
      description: "Writing helper",
      instructions: "Write clearly",
      protocol_type: "skill",
      local_repo_path: packagePath,
    });
    const targetPath = path.join(root, "canonical-shadow");

    const result = await projectCanonicalStorageShadow({
      database,
      targetPath,
      readRules: async () => [],
      mcpLibrary: {
        kind: "prompthub-mcp-library",
        version: 1,
        updatedAt: new Date().toISOString(),
        servers: [],
        bindings: [],
      },
      plugins: [],
      pluginVersions: new Map(),
      generations: [],
    });

    const shadow = readCanonicalStorageShadow(result.targetPath);
    expect(
      shadow.promptGraph.snapshot.prompts.map((entry) => entry.id),
    ).toEqual([prompt.id]);
    expect(shadow.skills.map((entry) => entry.skill.id)).toEqual([skill.id]);
    expect(shadow.skills[0].packageFiles.map((entry) => entry.path)).toEqual([
      "SKILL.md",
      "references/style.md",
    ]);
    expect(result.stagedDatabase.domainCounts.skills).toBe(1);
    expect(shadow.promptGraph.snapshot.prompts[0].images).toEqual([
      "launch.png",
    ]);
    expect(
      fs.readdirSync(path.join(targetPath, "assets", "objects", "sha256")),
    ).toHaveLength(1);
    expect(fs.existsSync(result.verificationDatabasePath)).toBe(true);

    const secondDatabasePath = path.join(root, "rebuilt.db");
    expect(
      stageCanonicalStorageDatabase(result.targetPath, secondDatabasePath)
        .promptGraphHash,
    ).toBe(result.stagedDatabase.promptGraphHash);
  });

  it("excludes the canonical workspace bundle-hash marker from package inventories", async () => {
    const root = fs.mkdtempSync(
      path.join(os.tmpdir(), "prompthub-canonical-projector-marker-"),
    );
    roots.push(root);
    configureRuntimePaths({ userDataPath: root });
    const database = initDatabase(path.join(root, "prompthub.db"));
    const packagePath = path.join(root, "skill-package");
    fs.mkdirSync(path.join(packagePath, "references"), { recursive: true });
    fs.writeFileSync(path.join(packagePath, "SKILL.md"), "# Writer\n", "utf8");
    fs.writeFileSync(
      path.join(packagePath, "references", "style.md"),
      "Concise\n",
      "utf8",
    );
    // 水合标记随每次 republish 变化，绝不能进入 canonical shadow 的包清单，
    // 否则同一 skill 每次 checkpoint 的字节都不同（与 c80cb620 修复的
    // 无限 republish 循环同源）。
    fs.writeFileSync(
      path.join(packagePath, ".canonical-bundle-hash"),
      "hash-that-changes-every-republish",
      "utf8",
    );
    fs.writeFileSync(
      path.join(packagePath, "references", ".canonical-bundle-hash"),
      "nested",
      "utf8",
    );
    new SkillDB(database).create({
      name: "Writer",
      description: "Writing helper",
      instructions: "Write clearly",
      protocol_type: "skill",
      local_repo_path: packagePath,
    });
    const targetPath = path.join(root, "canonical-shadow");

    const result = await projectCanonicalStorageShadow({
      database,
      targetPath,
      readRules: async () => [],
      mcpLibrary: {
        kind: "prompthub-mcp-library",
        version: 1,
        updatedAt: new Date().toISOString(),
        servers: [],
        bindings: [],
      },
      plugins: [],
      pluginVersions: new Map(),
      generations: [],
    });

    const shadow = readCanonicalStorageShadow(result.targetPath);
    expect(shadow.skills[0].packageFiles.map((entry) => entry.path)).toEqual([
      "SKILL.md",
      "references/style.md",
    ]);
  });

  it("uses a bounded sibling verification database for long target names", async () => {
    const root = fs.mkdtempSync(
      path.join(os.tmpdir(), "prompthub-canonical-projector-long-target-"),
    );
    roots.push(root);
    configureRuntimePaths({ userDataPath: root });
    const database = initDatabase(path.join(root, "prompthub.db"));
    const targetBasename = `canonical-${"a".repeat(96)}-123e4567-e89b-12d3-a456-426614174000`;
    const targetPath = path.join(root, targetBasename);

    const result = await projectCanonicalStorageShadow({
      database,
      targetPath,
      readRules: async () => [],
      mcpLibrary: {
        kind: "prompthub-mcp-library",
        version: 1,
        updatedAt: new Date().toISOString(),
        servers: [],
        bindings: [],
      },
      plugins: [],
      pluginVersions: new Map(),
      generations: [],
    });

    expect(path.dirname(result.verificationDatabasePath)).toBe(
      path.dirname(targetPath),
    );
    expect(
      path.basename(result.verificationDatabasePath).length,
    ).toBeLessThanOrEqual(64);
    expect(path.basename(result.verificationDatabasePath)).not.toContain(
      targetBasename,
    );
    expect(fs.existsSync(result.verificationDatabasePath)).toBe(true);
  });

  it.skipIf(process.platform === "win32")(
    "fails closed and removes the staged shadow when a managed package contains an escaping symlink",
    async () => {
      const root = fs.mkdtempSync(
        path.join(os.tmpdir(), "prompthub-canonical-projector-link-"),
      );
      roots.push(root);
      const database = initDatabase(path.join(root, "prompthub.db"));
      const packagePath = path.join(root, "skill-package");
      fs.mkdirSync(packagePath);
      fs.writeFileSync(
        path.join(packagePath, "SKILL.md"),
        "# Writer\n",
        "utf8",
      );
      fs.writeFileSync(path.join(root, "outside-secret.md"), "outside");
      fs.symlinkSync(
        path.join(root, "outside-secret.md"),
        path.join(packagePath, "linked.md"),
      );
      new SkillDB(database).create({
        name: "Writer",
        description: "Writing helper",
        instructions: "Write clearly",
        protocol_type: "skill",
        local_repo_path: packagePath,
      });
      const targetPath = path.join(root, "canonical-shadow");

      await expect(
        projectCanonicalStorageShadow({
          database,
          targetPath,
          readRules: async () => [],
          mcpLibrary: {
            kind: "prompthub-mcp-library",
            version: 1,
            updatedAt: new Date().toISOString(),
            servers: [],
            bindings: [],
          },
          plugins: [],
          pluginVersions: new Map(),
          generations: [],
        }),
      ).rejects.toThrow("contains a symbolic link");
      expect(fs.existsSync(targetPath)).toBe(false);
    },
  );

  it.skipIf(process.platform === "win32")(
    "materializes contained package symlinks as regular shadow files",
    async () => {
      const root = fs.mkdtempSync(
        path.join(os.tmpdir(), "prompthub-canonical-projector-alias-"),
      );
      roots.push(root);
      configureRuntimePaths({ userDataPath: root });
      const database = initDatabase(path.join(root, "prompthub.db"));
      const packagePath = path.join(root, "skill-package");
      fs.mkdirSync(path.join(packagePath, "references"), { recursive: true });
      fs.writeFileSync(path.join(packagePath, "SKILL.md"), "# Writer\n", "utf8");
      fs.writeFileSync(
        path.join(packagePath, "references", "style.md"),
        "Concise\n",
        "utf8",
      );
      fs.symlinkSync(
        "SKILL.md",
        path.join(packagePath, "AGENTS.md"),
        "file",
      );
      fs.symlinkSync(
        "references",
        path.join(packagePath, "docs"),
        "dir",
      );
      fs.mkdirSync(path.join(packagePath, ".git"));
      fs.writeFileSync(path.join(packagePath, ".git", "HEAD"), "ref");
      const skill = new SkillDB(database).create({
        name: "Writer",
        description: "Writing helper",
        instructions: "Write clearly",
        protocol_type: "skill",
        local_repo_path: packagePath,
      });
      const targetPath = path.join(root, "canonical-shadow");

      const result = await projectCanonicalStorageShadow({
        database,
        targetPath,
        readRules: async () => [],
        mcpLibrary: {
          kind: "prompthub-mcp-library",
          version: 1,
          updatedAt: new Date().toISOString(),
          servers: [],
          bindings: [],
        },
        plugins: [],
        pluginVersions: new Map(),
        generations: [],
      });

      const shadow = readCanonicalStorageShadow(result.targetPath);
      expect(shadow.skills[0].packageFiles.map((entry) => entry.path)).toEqual([
        "AGENTS.md",
        "SKILL.md",
        "docs/style.md",
        "references/style.md",
      ]);
      // Contained links materialize as regular bundle files carrying the
      // target content.
      const bundleFilesPath = path.join(
        result.targetPath,
        "skills",
        encodeCanonicalResourceDirectory(skill.id),
        "files",
      );
      expect(
        fs.readFileSync(path.join(bundleFilesPath, "AGENTS.md"), "utf8"),
      ).toBe("# Writer\n");
      expect(
        fs.readFileSync(path.join(bundleFilesPath, "docs", "style.md"), "utf8"),
      ).toBe("Concise\n");
      expect(
        fs
          .lstatSync(path.join(bundleFilesPath, "AGENTS.md"))
          .isSymbolicLink(),
      ).toBe(false);
    },
  );

  it.skipIf(process.platform === "win32")(
    "rejects a package whose files exceed the byte scan limit",
    async () => {
      const root = fs.mkdtempSync(
        path.join(os.tmpdir(), "prompthub-canonical-projector-bytes-"),
      );
      roots.push(root);
      const database = initDatabase(path.join(root, "prompthub.db"));
      const packagePath = path.join(root, "skill-package");
      fs.mkdirSync(packagePath);
      const largePath = path.join(packagePath, "SKILL.md");
      fs.writeFileSync(largePath, "# Writer\n");
      // Sparse file: stat reports an oversized file without consuming disk.
      fs.truncateSync(largePath, 11 * 1024 * 1024 * 1024);
      new SkillDB(database).create({
        name: "Writer",
        description: "Writing helper",
        instructions: "Write clearly",
        protocol_type: "skill",
        local_repo_path: packagePath,
      });

      await expect(
        projectCanonicalStorageShadow({
          database,
          targetPath: path.join(root, "canonical-shadow"),
          readRules: async () => [],
          mcpLibrary: {
            kind: "prompthub-mcp-library",
            version: 1,
            updatedAt: new Date().toISOString(),
            servers: [],
            bindings: [],
          },
          plugins: [],
          pluginVersions: new Map(),
          generations: [],
        }),
      ).rejects.toThrow("exceeds bounded scan limits");
    },
  );

  it.skipIf(process.platform === "win32")(
    "rejects a package whose link count exceeds the file scan limit",
    async () => {
      const root = fs.mkdtempSync(
        path.join(os.tmpdir(), "prompthub-canonical-projector-count-"),
      );
      roots.push(root);
      const database = initDatabase(path.join(root, "prompthub.db"));
      const packagePath = path.join(root, "skill-package");
      fs.mkdirSync(packagePath);
      fs.writeFileSync(path.join(packagePath, "SKILL.md"), "# Writer\n");
      for (let index = 0; index <= 20_000; index += 1) {
        fs.symlinkSync(
          "SKILL.md",
          path.join(packagePath, `alias-${index.toString().padStart(5, "0")}`),
          "file",
        );
      }
      new SkillDB(database).create({
        name: "Writer",
        description: "Writing helper",
        instructions: "Write clearly",
        protocol_type: "skill",
        local_repo_path: packagePath,
      });

      await expect(
        projectCanonicalStorageShadow({
          database,
          targetPath: path.join(root, "canonical-shadow"),
          readRules: async () => [],
          mcpLibrary: {
            kind: "prompthub-mcp-library",
            version: 1,
            updatedAt: new Date().toISOString(),
            servers: [],
            bindings: [],
          },
          plugins: [],
          pluginVersions: new Map(),
          generations: [],
        }),
      ).rejects.toThrow("exceeds bounded scan limits");
    },
  );

  it.skipIf(process.platform === "win32")(
    "fails closed when a managed package contains a cyclic directory symlink",
    async () => {
      const root = fs.mkdtempSync(
        path.join(os.tmpdir(), "prompthub-canonical-projector-cycle-"),
      );
      roots.push(root);
      const database = initDatabase(path.join(root, "prompthub.db"));
      const packagePath = path.join(root, "skill-package");
      fs.mkdirSync(packagePath);
      fs.writeFileSync(path.join(packagePath, "SKILL.md"), "# Writer\n");
      fs.symlinkSync(".", path.join(packagePath, "self"), "dir");
      new SkillDB(database).create({
        name: "Writer",
        description: "Writing helper",
        instructions: "Write clearly",
        protocol_type: "skill",
        local_repo_path: packagePath,
      });

      await expect(
        projectCanonicalStorageShadow({
          database,
          targetPath: path.join(root, "canonical-shadow"),
          readRules: async () => [],
          mcpLibrary: {
            kind: "prompthub-mcp-library",
            version: 1,
            updatedAt: new Date().toISOString(),
            servers: [],
            bindings: [],
          },
          plugins: [],
          pluginVersions: new Map(),
          generations: [],
        }),
      ).rejects.toThrow("cyclic symbolic link");
    },
  );

  it.skipIf(process.platform === "win32")(
    "fails closed when a package symlink resolves to a special file",
    async () => {
      const root = fs.mkdtempSync(
        path.join(os.tmpdir(), "prompthub-canonical-projector-special-"),
      );
      roots.push(root);
      const database = initDatabase(path.join(root, "prompthub.db"));
      const packagePath = path.join(root, "skill-package");
      fs.mkdirSync(packagePath);
      fs.writeFileSync(path.join(packagePath, "SKILL.md"), "# Writer\n");
      fs.symlinkSync("SKILL.md", path.join(packagePath, "alias.md"), "file");
      new SkillDB(database).create({
        name: "Writer",
        description: "Writing helper",
        instructions: "Write clearly",
        protocol_type: "skill",
        local_repo_path: packagePath,
      });
      const resolvedTarget = fs.realpathSync(
        path.join(packagePath, "SKILL.md"),
      );
      const originalStat = fs.statSync.bind(fs);
      vi.spyOn(fs, "statSync").mockImplementation((target, options) => {
        if (path.resolve(String(target)) === path.resolve(resolvedTarget)) {
          const real = originalStat(target, options as never);
          return Object.assign(Object.create(real), {
            isFile: () => false,
            isDirectory: () => false,
          });
        }
        return originalStat(target, options as never);
      });

      await expect(
        projectCanonicalStorageShadow({
          database,
          targetPath: path.join(root, "canonical-shadow"),
          readRules: async () => [],
          mcpLibrary: {
            kind: "prompthub-mcp-library",
            version: 1,
            updatedAt: new Date().toISOString(),
            servers: [],
            bindings: [],
          },
          plugins: [],
          pluginVersions: new Map(),
          generations: [],
        }),
      ).rejects.toThrow("special file");
    },
  );

  it.skipIf(process.platform === "win32")(
    "projects regular packages when the package root realpath fails",
    async () => {
      const root = fs.mkdtempSync(
        path.join(os.tmpdir(), "prompthub-canonical-projector-rootfail-"),
      );
      roots.push(root);
      configureRuntimePaths({ userDataPath: root });
      const database = initDatabase(path.join(root, "prompthub.db"));
      const packagePath = path.join(root, "skill-package");
      fs.mkdirSync(packagePath);
      fs.writeFileSync(path.join(packagePath, "SKILL.md"), "# Writer\n");
      new SkillDB(database).create({
        name: "Writer",
        description: "Writing helper",
        instructions: "Write clearly",
        protocol_type: "skill",
        local_repo_path: packagePath,
      });
      const originalRealpath = fs.realpathSync.bind(fs);
      vi.spyOn(fs, "realpathSync").mockImplementation((target, options) => {
        if (path.resolve(String(target)) === path.resolve(packagePath)) {
          throw new Error("realpath failed");
        }
        return originalRealpath(target, options as never);
      });

      const result = await projectCanonicalStorageShadow({
        database,
        targetPath: path.join(root, "canonical-shadow"),
        readRules: async () => [],
        mcpLibrary: {
          kind: "prompthub-mcp-library",
          version: 1,
          updatedAt: new Date().toISOString(),
          servers: [],
          bindings: [],
        },
        plugins: [],
        pluginVersions: new Map(),
        generations: [],
      });

      const shadow = readCanonicalStorageShadow(result.targetPath);
      expect(shadow.skills[0].packageFiles.map((entry) => entry.path)).toEqual([
        "SKILL.md",
      ]);
    },
  );

  it.skipIf(process.platform === "win32")(
    "fails closed when a managed package contains a dangling symlink",
    async () => {
      const root = fs.mkdtempSync(
        path.join(os.tmpdir(), "prompthub-canonical-projector-dangling-"),
      );
      roots.push(root);
      const database = initDatabase(path.join(root, "prompthub.db"));
      const packagePath = path.join(root, "skill-package");
      fs.mkdirSync(packagePath);
      fs.writeFileSync(path.join(packagePath, "SKILL.md"), "# Writer\n");
      fs.symlinkSync(
        "missing-target.md",
        path.join(packagePath, "broken.md"),
        "file",
      );
      new SkillDB(database).create({
        name: "Writer",
        description: "Writing helper",
        instructions: "Write clearly",
        protocol_type: "skill",
        local_repo_path: packagePath,
      });
      const targetPath = path.join(root, "canonical-shadow");

      await expect(
        projectCanonicalStorageShadow({
          database,
          targetPath,
          readRules: async () => [],
          mcpLibrary: {
            kind: "prompthub-mcp-library",
            version: 1,
            updatedAt: new Date().toISOString(),
            servers: [],
            bindings: [],
          },
          plugins: [],
          pluginVersions: new Map(),
          generations: [],
        }),
      ).rejects.toThrow("contains a symbolic link");
      expect(fs.existsSync(targetPath)).toBe(false);
    },
  );

  it("reads Rule records from the supplied snapshot database without reopening storage", async () => {
    const root = fs.mkdtempSync(
      path.join(os.tmpdir(), "prompthub-canonical-rule-"),
    );
    roots.push(root);
    configureRuntimePaths({ userDataPath: root });
    const database = initDatabase(path.join(root, "prompthub.db"));
    const managedPath = path.join(root, "rules", "CLAUDE.md");
    const targetRulePath = path.join(root, "target", "CLAUDE.md");
    const versionPath = path.join(root, "rules", "versions", "v1.md");
    const latestVersionPath = path.join(root, "rules", "versions", "v2.md");
    fs.mkdirSync(path.dirname(managedPath), { recursive: true });
    fs.mkdirSync(path.dirname(targetRulePath), { recursive: true });
    fs.mkdirSync(path.dirname(versionPath), { recursive: true });
    fs.writeFileSync(managedPath, "Managed rule\n", "utf8");
    fs.writeFileSync(targetRulePath, "Target rule\n", "utf8");
    fs.writeFileSync(versionPath, "Original rule\n", "utf8");
    fs.writeFileSync(latestVersionPath, "Managed rule\n", "utf8");
    const ruleDb = new RuleDB(database);
    ruleDb.upsert({
      id: "claude-global",
      scope: "global",
      platformId: "claude",
      platformName: "Claude Code",
      platformIcon: "claude",
      platformDescription: "Claude rules",
      canonicalFileName: "CLAUDE.md",
      description: "Global Claude rule",
      managedPath,
      targetPath: targetRulePath,
      projectRootPath: null,
      syncStatus: "out-of-sync",
      currentVersion: 2,
      contentHash: "snapshot-hash",
      createdAt: "2026-08-11T00:00:00.000Z",
      updatedAt: "2026-08-11T00:00:00.000Z",
    });
    ruleDb.replaceVersions("claude-global", [
      {
        id: "rule-version-1",
        ruleId: "claude-global",
        version: 1,
        filePath: versionPath,
        source: "create",
        createdAt: "2026-08-11T00:00:00.000Z",
      },
      {
        id: "rule-version-2",
        ruleId: "claude-global",
        version: 2,
        filePath: latestVersionPath,
        source: "manual-save",
        createdAt: "2026-08-11T00:01:00.000Z",
      },
    ]);
    const maintenance = acquireStorageMaintenanceIntent(root, {
      operationId: "canonical-rule-export",
      operationKind: "canonical-checkpoint",
    });

    try {
      const result = await projectCanonicalStorageShadow({
        database,
        targetPath: path.join(root, "canonical-shadow"),
      });
      const [rule] = readCanonicalStorageShadow(result.targetPath).rules;
      expect(rule.rule).toMatchObject({
        id: "claude-global",
        content: "Managed rule\n",
      });
      expect(rule.rule.versions).toEqual([
        expect.objectContaining({
          id: "rule-version-1",
          content: "Original rule\n",
        }),
        expect.objectContaining({
          id: "rule-version-2",
          content: "Managed rule\n",
        }),
      ]);
    } finally {
      maintenance.release();
    }
  });

  it("does not publish target-missing Rule placeholders with missing or empty files", async () => {
    const root = fs.mkdtempSync(
      path.join(os.tmpdir(), "prompthub-canonical-empty-rule-"),
    );
    roots.push(root);
    configureRuntimePaths({ userDataPath: root });
    const database = initDatabase(path.join(root, "prompthub.db"));
    const targetPath = path.join(root, "home", ".config", "amp", "AGENTS.md");
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, "");
    new RuleDB(database).upsert({
      id: "amp-global",
      scope: "global",
      platformId: "amp",
      platformName: "Amp",
      platformIcon: "Zap",
      platformDescription: "Amp rules",
      canonicalFileName: "AGENTS.md",
      description: "Global Amp rule",
      managedPath: path.join(root, "rules", "global", "amp", "AGENTS.md"),
      targetPath,
      projectRootPath: null,
      syncStatus: "target-missing",
      currentVersion: 0,
      contentHash: "",
      createdAt: "2026-08-12T00:00:00.000Z",
      updatedAt: "2026-08-12T00:00:00.000Z",
    });

    const result = await projectCanonicalStorageShadow({
      database,
      targetPath: path.join(root, "canonical-shadow"),
    });

    expect(readCanonicalStorageShadow(result.targetPath).rules).toEqual([]);
    expect(result.stagedDatabase.domainCounts.rules).toBe(0);
  });

  // 软链规则源是常见的 Agent 共用形态（一份 AGENTS.md 多端复用/云盘 vault），
  // 部署侧 writeFile 本就写穿软链，staging 回读不得拒绝。
  it("follows a symlinked rule target when staging rule content", async () => {
    const root = fs.mkdtempSync(
      path.join(os.tmpdir(), "prompthub-canonical-rule-link-"),
    );
    roots.push(root);
    configureRuntimePaths({ userDataPath: root });
    const database = initDatabase(path.join(root, "prompthub.db"));
    const sharedFile = path.join(root, "vault", "shared", "AGENTS.md");
    const targetRulePath = path.join(root, "target", "AGENTS.md");
    const managedPath = path.join(root, "rules", "AGENTS.md");
    fs.mkdirSync(path.dirname(sharedFile), { recursive: true });
    fs.mkdirSync(path.dirname(targetRulePath), { recursive: true });
    fs.mkdirSync(path.dirname(managedPath), { recursive: true });
    fs.writeFileSync(sharedFile, "Shared vault rule\n", "utf8");
    fs.symlinkSync(sharedFile, targetRulePath);
    fs.writeFileSync(managedPath, "Managed rule\n", "utf8");
    const versionPath = path.join(root, "rules", "versions", "v1.md");
    fs.mkdirSync(path.dirname(versionPath), { recursive: true });
    fs.writeFileSync(versionPath, "Managed rule\n", "utf8");
    new RuleDB(database).upsert({
      id: "project:obsidian-vault",
      scope: "project",
      platformId: "custom:obsidian-vault",
      platformName: "Obsidian",
      platformIcon: "notebook",
      platformDescription: "Vault rules",
      canonicalFileName: "AGENTS.md",
      description: "Shared vault rule",
      managedPath,
      targetPath: targetRulePath,
      projectRootPath: null,
      syncStatus: "out-of-sync",
      currentVersion: 1,
      contentHash: "snapshot-hash",
      createdAt: "2026-09-09T00:00:00.000Z",
      updatedAt: "2026-09-09T00:00:00.000Z",
    });
    new RuleDB(database).replaceVersions("project:obsidian-vault", [
      {
        id: "rule-version-1",
        ruleId: "project:obsidian-vault",
        version: 1,
        filePath: versionPath,
        source: "create",
        createdAt: "2026-09-09T00:00:00.000Z",
      },
    ]);
    const maintenance = acquireStorageMaintenanceIntent(root, {
      operationId: "rule-symlink-follow",
      operationKind: "canonical-checkpoint",
    });

    try {
      const result = await projectCanonicalStorageShadow({
        database,
        targetPath: path.join(root, "canonical-shadow"),
      });
      const [rule] = readCanonicalStorageShadow(result.targetPath).rules;
      expect(rule.rule).toMatchObject({
        id: "project:obsidian-vault",
        content: "Managed rule\n",
      });
      expect(fs.readlinkSync(targetRulePath)).toBe(sharedFile);
    } finally {
      maintenance.release();
    }
  });

  it("treats a dangling symlinked rule target as missing instead of failing", async () => {
    const root = fs.mkdtempSync(
      path.join(os.tmpdir(), "prompthub-canonical-rule-dangling-"),
    );
    roots.push(root);
    configureRuntimePaths({ userDataPath: root });
    const database = initDatabase(path.join(root, "prompthub.db"));
    const targetRulePath = path.join(root, "target", "AGENTS.md");
    fs.mkdirSync(path.dirname(targetRulePath), { recursive: true });
    fs.symlinkSync(path.join(root, "vault", "gone", "AGENTS.md"), targetRulePath);
    new RuleDB(database).upsert({
      id: "project:dangling-target",
      scope: "project",
      platformId: "custom:obsidian-vault",
      platformName: "Obsidian",
      platformIcon: "notebook",
      platformDescription: "Vault rules",
      canonicalFileName: "AGENTS.md",
      description: "Dangling vault rule",
      managedPath: path.join(root, "rules", "missing", "AGENTS.md"),
      targetPath: targetRulePath,
      projectRootPath: null,
      syncStatus: "target-missing",
      currentVersion: 0,
      contentHash: "",
      createdAt: "2026-09-09T00:00:00.000Z",
      updatedAt: "2026-09-09T00:00:00.000Z",
    });

    const result = await projectCanonicalStorageShadow({
      database,
      targetPath: path.join(root, "canonical-shadow"),
    });

    expect(readCanonicalStorageShadow(result.targetPath).rules).toEqual([]);
    expect(result.stagedDatabase.domainCounts.rules).toBe(0);
  });
});
