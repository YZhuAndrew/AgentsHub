import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import Database from "../../../src/main/database/sqlite";

import {
  createUpgradeDataSnapshot,
  deleteUpgradeBackup,
  getLegacyUpgradeBackupRoot,
  getUpgradeBackup,
  getUpgradeBackupRoot,
  listUpgradeBackups,
  MAX_UPGRADE_BACKUP_SNAPSHOTS,
  migrateLegacyUpgradeBackups,
} from "../../../src/main/services/upgrade-backup";

function makeTmpDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function seedUserData(userDataPath: string): void {
  fs.mkdirSync(userDataPath, { recursive: true });
  const database = new Database(path.join(userDataPath, "prompthub.db"));
  database.exec("CREATE TABLE snapshot_marker (value TEXT NOT NULL)");
  database.exec("INSERT INTO snapshot_marker (value) VALUES ('db-bytes')");
  database.close();
  fs.writeFileSync(
    path.join(userDataPath, "prompthub.db.backup-2026-05-27T02-46-52-983Z"),
    "db-backup",
  );
  fs.mkdirSync(path.join(userDataPath, "skills", "demo-skill"), {
    recursive: true,
  });
  fs.writeFileSync(
    path.join(userDataPath, "skills", "demo-skill", "SKILL.md"),
    "# skill",
  );
  fs.mkdirSync(path.join(userDataPath, "workspace"), { recursive: true });
  fs.writeFileSync(
    path.join(userDataPath, "workspace", "prompt-1.md"),
    "prompt body",
  );
  fs.writeFileSync(
    path.join(userDataPath, "shortcut-mode.json"),
    '{"showApp":"global"}',
  );
  fs.mkdirSync(path.join(userDataPath, "DawnGraphiteCache"), { recursive: true });
  fs.writeFileSync(
    path.join(userDataPath, "DawnGraphiteCache", "data_0"),
    "runtime-cache",
  );
}

function enforceWindowsFsyncWriteAccess(): void {
  const descriptorFlags = new Map<number, string | number>();
  const openSync = fs.openSync.bind(fs);
  const closeSync = fs.closeSync.bind(fs);
  const fsyncSync = fs.fsyncSync.bind(fs);

  vi.spyOn(fs, "openSync").mockImplementation((filePath, flags, mode) => {
    const descriptor = openSync(filePath, flags, mode);
    descriptorFlags.set(descriptor, flags);
    return descriptor;
  });
  vi.spyOn(fs, "closeSync").mockImplementation((descriptor) => {
    descriptorFlags.delete(descriptor);
    closeSync(descriptor);
  });
  vi.spyOn(fs, "fsyncSync").mockImplementation((descriptor) => {
    if (descriptorFlags.get(descriptor) === "r") {
      const error = new Error(
        "EPERM: operation not permitted, fsync",
      ) as NodeJS.ErrnoException;
      error.code = "EPERM";
      throw error;
    }
    fsyncSync(descriptor);
  });
}

describe("upgrade-backup", () => {
  let tmpBase: string;

  beforeEach(() => {
    tmpBase = makeTmpDir("upgrade-backup-test-");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(tmpBase, { recursive: true, force: true });
  });

  describe("getUpgradeBackupRoot", () => {
    it("resolves to the managed upgrade safety-point directory", () => {
      const userDataPath = path.join(tmpBase, "PromptHub");
      fs.mkdirSync(userDataPath, { recursive: true });

      expect(getUpgradeBackupRoot(userDataPath)).toBe(
        path.join(
          path.resolve(userDataPath),
          "backups",
          "safety-points",
          "upgrades",
        ),
      );
    });

    it("differs from the legacy sibling location", () => {
      const userDataPath = path.join(tmpBase, "PromptHub");
      fs.mkdirSync(userDataPath, { recursive: true });

      expect(getUpgradeBackupRoot(userDataPath)).not.toBe(
        getLegacyUpgradeBackupRoot(userDataPath),
      );
      expect(getLegacyUpgradeBackupRoot(userDataPath)).toBe(
        path.join(path.dirname(path.resolve(userDataPath)), "PromptHub-upgrade-backups"),
      );
    });
  });

  describe("createUpgradeDataSnapshot", () => {
    it("copies the durable user data allowlist into a managed v3 snapshot", async () => {
      const userDataPath = path.join(tmpBase, "PromptHub");
      seedUserData(userDataPath);

      const snapshot = await createUpgradeDataSnapshot(userDataPath, {
        fromVersion: "0.5.1",
        toVersion: "0.5.4",
      });

      expect(snapshot.manifest.fromVersion).toBe("0.5.1");
      expect(snapshot.manifest.toVersion).toBe("0.5.4");
      expect(snapshot.manifest.schemaVersion).toBe(3);
      expect(snapshot.manifest.kind).toBe("prompthub-upgrade-backup");
      expect(snapshot.manifest.databaseCaptureMode).toBe("consistent-image");
      expect(snapshot.manifest.databaseImageSha256).toMatch(/^[a-f0-9]{64}$/);
      expect(
        snapshot.backupPath.startsWith(getUpgradeBackupRoot(userDataPath)),
      ).toBe(true);
      expect(snapshot.backupId).toMatch(/^v0\.5\.1-/);

      expect(snapshot.manifest.copiedItems).toEqual(
        expect.arrayContaining([
          "prompthub.db",
          "skills",
          "workspace",
          "shortcut-mode.json",
        ]),
      );
      expect(snapshot.manifest.copiedItems).not.toContain("DawnGraphiteCache");
      expect(snapshot.manifest.copiedItems).not.toContain(
        "prompthub.db.backup-2026-05-27T02-46-52-983Z",
      );
      expect(snapshot.manifest.copiedItems).not.toContain("prompthub.db.lock");
      expect(snapshot.manifest.copiedItems).not.toContain("SingletonLock");
      expect(fs.existsSync(path.join(snapshot.backupPath, "DawnGraphiteCache"))).toBe(false);
      expect(
        fs.existsSync(
          path.join(
            snapshot.backupPath,
            "prompthub.db.backup-2026-05-27T02-46-52-983Z",
          ),
        ),
      ).toBe(false);
      expect(fs.existsSync(path.join(snapshot.backupPath, "prompthub.db.lock"))).toBe(
        false,
      );
      expect(fs.existsSync(path.join(snapshot.backupPath, "SingletonLock"))).toBe(false);
      const snapshotDatabase = new Database(
        path.join(snapshot.backupPath, "prompthub.db"),
        { readOnly: true },
      );
      expect(snapshotDatabase.get("SELECT value FROM snapshot_marker")).toEqual({
        value: "db-bytes",
      });
      snapshotDatabase.close();
      expect(
        fs.readFileSync(
          path.join(snapshot.backupPath, "skills", "demo-skill", "SKILL.md"),
          "utf8",
        ),
      ).toBe("# skill");

      const manifestOnDisk = JSON.parse(
        fs.readFileSync(
          path.join(snapshot.backupPath, "backup-manifest.json"),
          "utf8",
        ),
      );
      expect(manifestOnDisk.fromVersion).toBe("0.5.1");
      expect(manifestOnDisk.toVersion).toBe("0.5.4");
      expect(manifestOnDisk.sourcePath).toBe(path.resolve(userDataPath));
    });

    it("accepts snapshots without toVersion (install-time trigger)", async () => {
      const userDataPath = path.join(tmpBase, "PromptHub");
      seedUserData(userDataPath);

      const snapshot = await createUpgradeDataSnapshot(userDataPath, {
        fromVersion: "0.5.1",
      });

      expect(snapshot.manifest.fromVersion).toBe("0.5.1");
      expect(snapshot.manifest.toVersion).toBeUndefined();
    });

    it("skips Electron singleton symlinks created in the user data root", async () => {
      const userDataPath = path.join(tmpBase, "PromptHub");
      seedUserData(userDataPath);
      fs.symlinkSync("host-123", path.join(userDataPath, "SingletonLock"));
      fs.symlinkSync(
        path.join(os.tmpdir(), "prompthub-singleton.sock"),
        path.join(userDataPath, "SingletonSocket"),
      );

      const snapshot = await createUpgradeDataSnapshot(userDataPath, {
        fromVersion: "0.5.1",
      });

      expect(snapshot.manifest.copiedItems).not.toContain("SingletonLock");
      expect(snapshot.manifest.copiedItems).not.toContain("SingletonSocket");
      expect(fs.existsSync(path.join(snapshot.backupPath, "SingletonLock"))).toBe(
        false,
      );
      expect(fs.existsSync(path.join(snapshot.backupPath, "SingletonSocket"))).toBe(
        false,
      );
      expect(
        fs.readFileSync(
          path.join(snapshot.backupPath, "workspace", "prompt-1.md"),
          "utf8",
        ),
      ).toBe("prompt body");
    });

    it("preserves internal symlinks (e.g. symlink-installed skill files) and does not block the snapshot", async () => {
      const userDataPath = path.join(tmpBase, "PromptHub");
      seedUserData(userDataPath);
      // An internal symlink pointing within userData, like a symlink-mode skill.
      fs.symlinkSync(
        path.join(userDataPath, "skills", "demo-skill", "SKILL.md"),
        path.join(userDataPath, "skills", "demo-skill", "CLAUDE.md"),
        "file",
      );

      const snapshot = await createUpgradeDataSnapshot(userDataPath, {
        fromVersion: "0.7.0",
      });

      const backedLink = path.join(
        snapshot.backupPath,
        "skills",
        "demo-skill",
        "CLAUDE.md",
      );
      expect(fs.lstatSync(backedLink).isSymbolicLink()).toBe(true);
      // Absolute internal targets are rewritten relative so the backup stays
      // restorable on any machine.
      const backedTarget = fs.readlinkSync(backedLink);
      expect(path.isAbsolute(backedTarget)).toBe(false);
      expect(backedTarget).toBe("SKILL.md");
      expect(
        fs.readFileSync(
          path.join(snapshot.backupPath, "skills", "demo-skill", "SKILL.md"),
          "utf8",
        ),
      ).toBe("# skill");
    });

    it("skips symlinks escaping userData so the snapshot stays restorable", async () => {
      const userDataPath = path.join(tmpBase, "PromptHub");
      const externalPath = path.join(tmpBase, "outside-secret.txt");
      seedUserData(userDataPath);
      fs.writeFileSync(externalPath, "external secret");
      fs.symlinkSync(
        externalPath,
        path.join(userDataPath, "workspace", "linked-secret.md"),
        "file",
      );

      const snapshot = await createUpgradeDataSnapshot(userDataPath, {
        fromVersion: "0.7.0",
      });

      // The escaping symlink is skipped, but the snapshot still succeeds and
      // captures the regular files.
      expect(
        fs.existsSync(
          path.join(snapshot.backupPath, "workspace", "linked-secret.md"),
        ),
      ).toBe(false);
      expect(
        fs.readFileSync(
          path.join(snapshot.backupPath, "workspace", "prompt-1.md"),
          "utf8",
        ),
      ).toBe("prompt body");
      expect(fs.readFileSync(externalPath, "utf8")).toBe("external secret");
    });

    it("does not recurse into the backup root when snapshotting", async () => {
      const userDataPath = path.join(tmpBase, "PromptHub");
      seedUserData(userDataPath);

      // First snapshot lives under the managed safety-point root. A second must
      // not copy it into itself or we'd explode in size over time.
      const first = await createUpgradeDataSnapshot(userDataPath, {
        fromVersion: "0.5.1",
      });
      expect(fs.existsSync(first.backupPath)).toBe(true);

      const second = await createUpgradeDataSnapshot(userDataPath, {
        fromVersion: "0.5.2",
      });
      expect(second.manifest.copiedItems).not.toContain("backups");
      expect(fs.existsSync(path.join(second.backupPath, "backups"))).toBe(false);
    });

    it("skips escaping symlinks (directory) and still creates the snapshot", async () => {
      const userDataPath = path.join(tmpBase, "PromptHub");
      const externalPath = path.join(tmpBase, "outside-user-data");
      seedUserData(userDataPath);
      fs.mkdirSync(externalPath, { recursive: true });
      fs.writeFileSync(path.join(externalPath, "external.md"), "external prompt");
      fs.symlinkSync(externalPath, path.join(userDataPath, "workspace", "linked"), "dir");

      const snapshot = await createUpgradeDataSnapshot(userDataPath, {
        fromVersion: "0.5.1",
      });

      // The escaping directory symlink is skipped; the snapshot still succeeds
      // and captures the regular files. The external target is untouched.
      expect(
        fs.existsSync(path.join(snapshot.backupPath, "workspace", "linked")),
      ).toBe(false);
      expect(
        fs.readFileSync(
          path.join(snapshot.backupPath, "workspace", "prompt-1.md"),
          "utf8",
        ),
      ).toBe("prompt body");
      expect(
        fs.readFileSync(path.join(externalPath, "external.md"), "utf8"),
      ).toBe("external prompt");
    });

    it("fails capacity preflight before creating a database image or stage", async () => {
      const userDataPath = path.join(tmpBase, "PromptHub");
      seedUserData(userDataPath);

      await expect(
        createUpgradeDataSnapshot(userDataPath, {
          fromVersion: "0.5.1",
          getAvailableBytes: () => 0,
        }),
      ).rejects.toThrow(/Insufficient space/);

      const backupRoot = getUpgradeBackupRoot(userDataPath);
      expect(fs.existsSync(backupRoot) ? fs.readdirSync(backupRoot) : []).toEqual(
        [],
      );
    });

    it("preserves a non-SQLite legacy database as explicit recovery evidence", async () => {
      const userDataPath = path.join(tmpBase, "PromptHub-invalid-legacy-db");
      fs.mkdirSync(userDataPath, { recursive: true });
      fs.writeFileSync(path.join(userDataPath, "prompthub.db"), "legacy-bytes");

      const snapshot = await createUpgradeDataSnapshot(userDataPath, {
        fromVersion: "0.4.7-pre-layout-migration",
      });

      expect(snapshot.manifest.databaseCaptureMode).toBe(
        "raw-recovery-evidence",
      );
      expect(snapshot.manifest.databaseImageSha256).toBeUndefined();
      expect(snapshot.manifest.databaseRawEvidenceSha256).toMatch(
        /^[a-f0-9]{64}$/,
      );
      expect(
        fs.readFileSync(path.join(snapshot.backupPath, "prompthub.db"), "utf8"),
      ).toBe("legacy-bytes");

      const listed = await getUpgradeBackup(userDataPath, snapshot.backupId);
      expect(listed?.manifest.databaseCaptureMode).toBe(
        "raw-recovery-evidence",
      );
    });

    it("flushes raw recovery evidence through a Windows write-capable handle", async () => {
      const userDataPath = path.join(tmpBase, "PromptHub-invalid-legacy-db");
      fs.mkdirSync(userDataPath, { recursive: true });
      fs.writeFileSync(path.join(userDataPath, "prompthub.db"), "legacy-bytes");
      enforceWindowsFsyncWriteAccess();

      await expect(
        createUpgradeDataSnapshot(userDataPath, {
          fromVersion: "0.4.7-pre-layout-migration",
        }),
      ).resolves.toMatchObject({
        manifest: { databaseCaptureMode: "raw-recovery-evidence" },
      });
    });

    it("keeps only the latest five upgrade snapshots", async () => {
      const userDataPath = path.join(tmpBase, "PromptHub");
      seedUserData(userDataPath);

      const createdIds: string[] = [];
      for (let index = 0; index < MAX_UPGRADE_BACKUP_SNAPSHOTS + 2; index += 1) {
        const snapshot = await createUpgradeDataSnapshot(userDataPath, {
          fromVersion: `0.5.${index}`,
        });
        createdIds.push(snapshot.backupId);
        await new Promise((resolve) => setTimeout(resolve, 5));
      }

      const entries = await listUpgradeBackups(userDataPath);
      expect(entries).toHaveLength(MAX_UPGRADE_BACKUP_SNAPSHOTS);
      expect(entries.map((entry) => entry.backupId)).toEqual(
        createdIds.slice(-MAX_UPGRADE_BACKUP_SNAPSHOTS).reverse(),
      );
      expect(
        fs.existsSync(path.join(getUpgradeBackupRoot(userDataPath), createdIds[0])),
      ).toBe(false);
      expect(
        fs.existsSync(path.join(getUpgradeBackupRoot(userDataPath), createdIds[1])),
      ).toBe(false);
    });

    it("rejects an empty user data path", async () => {
      const userDataPath = path.join(tmpBase, "PromptHub-empty");
      fs.mkdirSync(userDataPath, { recursive: true });

      await expect(
        createUpgradeDataSnapshot(userDataPath, { fromVersion: "0.5.1" }),
      ).rejects.toThrow(/user data path is empty/i);
    });

    it("creates an explicit empty baseline snapshot for destructive restore guards", async () => {
      const userDataPath = path.join(tmpBase, "PromptHub-empty-baseline");
      fs.mkdirSync(userDataPath, { recursive: true });

      const snapshot = await createUpgradeDataSnapshot(userDataPath, {
        fromVersion: "restore-safety-baseline",
        allowEmpty: true,
      });

      expect(snapshot.manifest.copiedItems).toEqual([]);
      expect(
        fs.existsSync(path.join(snapshot.backupPath, "backup-manifest.json")),
      ).toBe(true);
    });

    it("rejects a missing fromVersion", async () => {
      const userDataPath = path.join(tmpBase, "PromptHub");
      seedUserData(userDataPath);

      await expect(
        createUpgradeDataSnapshot(userDataPath, { fromVersion: "" }),
      ).rejects.toThrow(/fromVersion/);
    });
  });

  describe("listUpgradeBackups", () => {
    it("returns backups newest-first with size and manifest", async () => {
      const userDataPath = path.join(tmpBase, "PromptHub");
      seedUserData(userDataPath);

      const older = await createUpgradeDataSnapshot(userDataPath, {
        fromVersion: "0.5.0",
      });
      // Force the second snapshot to have a strictly later createdAt by
      // waiting past millisecond boundary; avoid mocking Date for simplicity.
      await new Promise((resolve) => setTimeout(resolve, 5));
      const newer = await createUpgradeDataSnapshot(userDataPath, {
        fromVersion: "0.5.1",
      });

      const entries = await listUpgradeBackups(userDataPath);
      expect(entries).toHaveLength(2);
      expect(entries[0].backupId).toBe(newer.backupId);
      expect(entries[1].backupId).toBe(older.backupId);
      expect(entries[0].sizeBytes).toBeGreaterThan(0);
      expect(entries[0].manifest.fromVersion).toBe("0.5.1");
    });

    it("returns [] when the root does not exist", async () => {
      const userDataPath = path.join(tmpBase, "PromptHub");
      fs.mkdirSync(userDataPath, { recursive: true });
      expect(await listUpgradeBackups(userDataPath)).toEqual([]);
    });

    it("silently ignores directories without a valid manifest", async () => {
      const userDataPath = path.join(tmpBase, "PromptHub");
      seedUserData(userDataPath);
      await createUpgradeDataSnapshot(userDataPath, { fromVersion: "0.5.1" });

      // Drop a garbage dir into the backup root.
      const root = getUpgradeBackupRoot(userDataPath);
      fs.mkdirSync(path.join(root, "not-a-backup"));
      fs.writeFileSync(path.join(root, "not-a-backup", "random.txt"), "hi");

      const entries = await listUpgradeBackups(userDataPath);
      expect(entries).toHaveLength(1);
      expect(entries[0].backupId).not.toBe("not-a-backup");
    });
  });

  describe("getUpgradeBackup", () => {
    it("returns a single backup by id", async () => {
      const userDataPath = path.join(tmpBase, "PromptHub");
      seedUserData(userDataPath);
      const snapshot = await createUpgradeDataSnapshot(userDataPath, {
        fromVersion: "0.5.1",
      });

      const entry = await getUpgradeBackup(userDataPath, snapshot.backupId);
      expect(entry).not.toBeNull();
      expect(entry!.backupPath).toBe(snapshot.backupPath);
      expect(entry!.manifest.fromVersion).toBe("0.5.1");
    });

    it("returns null for unknown / malformed ids", async () => {
      const userDataPath = path.join(tmpBase, "PromptHub");
      fs.mkdirSync(userDataPath, { recursive: true });

      expect(await getUpgradeBackup(userDataPath, "nope")).toBeNull();
      expect(await getUpgradeBackup(userDataPath, "..")).toBeNull();
      expect(await getUpgradeBackup(userDataPath, "a/b")).toBeNull();
      expect(await getUpgradeBackup(userDataPath, "")).toBeNull();
    });
  });

  describe("deleteUpgradeBackup", () => {
    it("removes a single backup directory", async () => {
      const userDataPath = path.join(tmpBase, "PromptHub");
      seedUserData(userDataPath);
      const snapshot = await createUpgradeDataSnapshot(userDataPath, {
        fromVersion: "0.5.1",
      });

      await deleteUpgradeBackup(userDataPath, snapshot.backupId);
      expect(fs.existsSync(snapshot.backupPath)).toBe(false);
      expect(await listUpgradeBackups(userDataPath)).toEqual([]);
    });

    it("rejects path-traversal ids without touching the filesystem", async () => {
      const userDataPath = path.join(tmpBase, "PromptHub");
      seedUserData(userDataPath);
      const snapshot = await createUpgradeDataSnapshot(userDataPath, {
        fromVersion: "0.5.1",
      });

      await expect(
        deleteUpgradeBackup(userDataPath, "../../"),
      ).rejects.toThrow(/invalid upgrade backup id/i);
      await expect(
        deleteUpgradeBackup(userDataPath, "/etc/passwd"),
      ).rejects.toThrow(/invalid upgrade backup id/i);
      await expect(deleteUpgradeBackup(userDataPath, "")).rejects.toThrow(
        /invalid upgrade backup id/i,
      );

      // Original backup still intact.
      expect(fs.existsSync(snapshot.backupPath)).toBe(true);
    });

    it("refuses to delete a directory without a valid manifest", async () => {
      const userDataPath = path.join(tmpBase, "PromptHub");
      fs.mkdirSync(userDataPath, { recursive: true });
      const root = getUpgradeBackupRoot(userDataPath);
      fs.mkdirSync(path.join(root, "imposter"), { recursive: true });
      fs.writeFileSync(path.join(root, "imposter", "hello.txt"), "hi");

      await expect(
        deleteUpgradeBackup(userDataPath, "imposter"),
      ).rejects.toThrow(/missing manifest|not a valid upgrade backup/i);
      expect(fs.existsSync(path.join(root, "imposter"))).toBe(true);
    });

    it("is a no-op for non-existent ids that pass validation", async () => {
      const userDataPath = path.join(tmpBase, "PromptHub");
      fs.mkdirSync(userDataPath, { recursive: true });
      await expect(
        deleteUpgradeBackup(userDataPath, "v0.5.1-2025-01-01T00-00-00-000Z"),
      ).resolves.toBeUndefined();
    });
  });

  describe("migrateLegacyUpgradeBackups", () => {
    it("moves legacy snapshots into the managed safety-point root", async () => {
      const userDataPath = path.join(tmpBase, "PromptHub");
      seedUserData(userDataPath);

      // Seed a legacy snapshot at the sibling location.
      const legacyRoot = getLegacyUpgradeBackupRoot(userDataPath);
      const legacyBackup = path.join(legacyRoot, "v0.5.1-2025-01-01T00-00-00-000Z");
      fs.mkdirSync(legacyBackup, { recursive: true });
      fs.writeFileSync(path.join(legacyBackup, "prompthub.db"), "legacy-bytes");
      fs.writeFileSync(
        path.join(legacyBackup, "backup-manifest.json"),
        JSON.stringify({
          kind: "prompthub-upgrade-backup",
          createdAt: "2025-01-01T00:00:00.000Z",
          version: "0.5.1", // legacy field name
          sourcePath: userDataPath,
          copiedItems: ["prompthub.db"],
          platform: "linux",
        }),
      );

      const result = await migrateLegacyUpgradeBackups(userDataPath);
      expect(result.migrated).toBe(1);
      expect(result.skipped).toBe(0);
      expect(result.alreadyDone).toBe(false);

      // Legacy copy is gone and the root was cleaned up.
      expect(fs.existsSync(legacyBackup)).toBe(false);
      expect(fs.existsSync(legacyRoot)).toBe(false);

      // New copy exists with upgraded manifest.
      const migratedPath = path.join(
        getUpgradeBackupRoot(userDataPath),
        "v0.5.1-2025-01-01T00-00-00-000Z",
      );
      expect(
        fs.readFileSync(path.join(migratedPath, "prompthub.db"), "utf8"),
      ).toBe("legacy-bytes");
      const migratedManifest = JSON.parse(
        fs.readFileSync(path.join(migratedPath, "backup-manifest.json"), "utf8"),
      );
      expect(migratedManifest.schemaVersion).toBe(3);
      expect(migratedManifest.fromVersion).toBe("0.5.1");
      expect(migratedManifest.legacyMigratedFrom).toBe(legacyBackup);

      // Marker was written.
      const markerPath = path.join(
        getUpgradeBackupRoot(userDataPath),
        ".legacy-migrated",
      );
      expect(fs.existsSync(markerPath)).toBe(true);
    });

    it("migrates snapshots from the previous in-root backup location", async () => {
      const userDataPath = path.join(tmpBase, "PromptHub");
      fs.mkdirSync(userDataPath, { recursive: true });
      const id = "v0.5.9-2026-08-11T00-00-00-000Z";
      const previousPath = path.join(userDataPath, "backups", id);
      fs.mkdirSync(previousPath, { recursive: true });
      fs.writeFileSync(path.join(previousPath, "prompthub.db"), "old-layout");
      fs.writeFileSync(
        path.join(previousPath, "backup-manifest.json"),
        JSON.stringify({
          kind: "prompthub-upgrade-backup",
          schemaVersion: 3,
          createdAt: "2026-08-11T00:00:00.000Z",
          fromVersion: "0.5.9",
          sourcePath: userDataPath,
          copiedItems: ["prompthub.db"],
          platform: "darwin",
        }),
      );

      const result = await migrateLegacyUpgradeBackups(userDataPath);

      expect(result.migrated).toBe(1);
      expect(fs.existsSync(previousPath)).toBe(false);
      const migratedPath = path.join(getUpgradeBackupRoot(userDataPath), id);
      expect(fs.readFileSync(path.join(migratedPath, "prompthub.db"), "utf8")).toBe(
        "old-layout",
      );
      expect(
        JSON.parse(
          fs.readFileSync(
            path.join(migratedPath, "backup-manifest.json"),
            "utf8",
          ),
        ).legacyMigratedFrom,
      ).toBe(previousPath);
    });

    it("is idempotent once the marker is present", async () => {
      const userDataPath = path.join(tmpBase, "PromptHub");
      fs.mkdirSync(userDataPath, { recursive: true });

      const first = await migrateLegacyUpgradeBackups(userDataPath);
      expect(first.alreadyDone).toBe(false);

      // Drop a new legacy backup after the first run — it must NOT be pulled in.
      const legacyRoot = getLegacyUpgradeBackupRoot(userDataPath);
      const legacyBackup = path.join(legacyRoot, "v0.5.1-2025-02-02T00-00-00-000Z");
      fs.mkdirSync(legacyBackup, { recursive: true });
      fs.writeFileSync(
        path.join(legacyBackup, "backup-manifest.json"),
        JSON.stringify({
          kind: "prompthub-upgrade-backup",
          createdAt: "2025-02-02T00:00:00.000Z",
          fromVersion: "0.5.1",
          sourcePath: userDataPath,
          copiedItems: [],
          platform: "linux",
        }),
      );

      const second = await migrateLegacyUpgradeBackups(userDataPath);
      expect(second.alreadyDone).toBe(true);
      expect(second.migrated).toBe(0);
      // Legacy item is intentionally left behind because we already ran once.
      expect(fs.existsSync(legacyBackup)).toBe(true);
    });

    it("skips items that already exist in the new root and keeps their legacy copy", async () => {
      const userDataPath = path.join(tmpBase, "PromptHub");
      fs.mkdirSync(userDataPath, { recursive: true });

      const newRoot = getUpgradeBackupRoot(userDataPath);
      const id = "v0.5.1-2025-03-03T00-00-00-000Z";
      // Pre-existing new backup.
      const existingPath = path.join(newRoot, id);
      fs.mkdirSync(existingPath, { recursive: true });
      fs.writeFileSync(path.join(existingPath, "marker"), "new");
      fs.writeFileSync(
        path.join(existingPath, "backup-manifest.json"),
        JSON.stringify({
          kind: "prompthub-upgrade-backup",
          schemaVersion: 2,
          createdAt: "2025-03-03T00:00:00.000Z",
          fromVersion: "0.5.1",
          sourcePath: userDataPath,
          copiedItems: ["marker"],
          platform: "linux",
        }),
      );

      // Legacy copy with same id.
      const legacyRoot = getLegacyUpgradeBackupRoot(userDataPath);
      const legacyBackup = path.join(legacyRoot, id);
      fs.mkdirSync(legacyBackup, { recursive: true });
      fs.writeFileSync(path.join(legacyBackup, "marker"), "legacy");
      fs.writeFileSync(
        path.join(legacyBackup, "backup-manifest.json"),
        JSON.stringify({
          kind: "prompthub-upgrade-backup",
          createdAt: "2025-03-03T00:00:00.000Z",
          version: "0.5.1",
          sourcePath: userDataPath,
          copiedItems: ["marker"],
          platform: "linux",
        }),
      );

      const result = await migrateLegacyUpgradeBackups(userDataPath);
      expect(result.migrated).toBe(0);
      expect(result.skipped).toBe(1);

      // New copy is untouched.
      expect(fs.readFileSync(path.join(existingPath, "marker"), "utf8")).toBe(
        "new",
      );
      // Legacy copy is preserved because we didn't overwrite.
      expect(fs.existsSync(legacyBackup)).toBe(true);
    });

    it("migrates a legacy snapshot containing an escaping symlink, skipping only the link", async () => {
      const userDataPath = path.join(tmpBase, "PromptHub");
      const externalPath = path.join(tmpBase, "outside-legacy-backup");
      fs.mkdirSync(userDataPath, { recursive: true });
      fs.mkdirSync(externalPath, { recursive: true });
      fs.writeFileSync(path.join(externalPath, "external.md"), "external prompt");

      const legacyRoot = getLegacyUpgradeBackupRoot(userDataPath);
      const id = "v0.5.1-2025-04-04T00-00-00-000Z";
      const legacyBackup = path.join(legacyRoot, id);
      fs.mkdirSync(path.join(legacyBackup, "workspace"), { recursive: true });
      fs.writeFileSync(path.join(legacyBackup, "workspace", "safe.md"), "safe prompt");
      fs.symlinkSync(
        externalPath,
        path.join(legacyBackup, "workspace", "linked"),
        "dir",
      );
      fs.writeFileSync(
        path.join(legacyBackup, "backup-manifest.json"),
        JSON.stringify({
          kind: "prompthub-upgrade-backup",
          createdAt: "2025-04-04T00:00:00.000Z",
          version: "0.5.1",
          sourcePath: userDataPath,
          copiedItems: ["workspace"],
          platform: "linux",
        }),
      );

      const result = await migrateLegacyUpgradeBackups(userDataPath);

      const migratedBackup = path.join(getUpgradeBackupRoot(userDataPath), id);
      // The snapshot migrates (the escaping symlink is skipped, the rest copies),
      // and the legacy copy is removed once the new copy is in place.
      expect(result.migrated).toBe(1);
      expect(result.skipped).toBe(0);
      expect(fs.existsSync(legacyBackup)).toBe(false);
      expect(fs.existsSync(migratedBackup)).toBe(true);
      expect(
        fs.readFileSync(path.join(migratedBackup, "workspace", "safe.md"), "utf8"),
      ).toBe("safe prompt");
      // The escaping symlink itself is NOT carried into the migrated snapshot.
      expect(
        fs.existsSync(path.join(migratedBackup, "workspace", "linked")),
      ).toBe(false);
      expect(
        fs.readFileSync(path.join(externalPath, "external.md"), "utf8"),
      ).toBe("external prompt");
      // The migration completed without failures, so the marker is written.
      expect(
        fs.existsSync(path.join(getUpgradeBackupRoot(userDataPath), ".legacy-migrated")),
      ).toBe(true);
    });
  });
});
