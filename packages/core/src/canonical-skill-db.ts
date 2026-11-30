import type {
  CreateSkillParams,
  Skill,
  SkillFileSnapshot,
  SkillVersion,
  UpdateSkillParams,
} from "@agentshub/shared/types";
import { SkillDB as BaseSkillDB, type DatabaseAdapter } from "@agentshub/db";

import {
  deleteCanonicalSkill,
  hydrateCanonicalSkillWorkspace,
  publishCanonicalSkill,
} from "./canonical-skill-library";
import { getRuntimeStorageContext } from "./runtime-paths";
import { isSkillLibraryActive } from "./skill-library/skill-library-root";
import { refreshSkillProjection } from "./skill-library/skill-library-projection";

const reconciledSkillDatabases = new WeakSet<DatabaseAdapter.Database>();

interface SkillSnapshot {
  skill: Skill | null;
  versions: SkillVersion[];
}

type FinalizeSkillPackageResult = NonNullable<
  ReturnType<BaseSkillDB["finalizePackageInstall"]>
>;

export class CanonicalSkillDB extends BaseSkillDB {
  private mutationDepth = 0;

  constructor(db: DatabaseAdapter.Database) {
    super(db);
  }

  private canonical(): boolean {
    // When the user-owned skill library is active it is the authority:
    // every canonical publication path must step aside and let the base
    // (SQLite-only) behavior run.
    // 用户技能库启用后即权威：所有 canonical 发布路径让位，仅写 SQLite。
    if (isSkillLibraryActive(this.db)) return false;
    return getRuntimeStorageContext().localAuthority === "canonical-files";
  }

  private libraryProjection<T>(id: string, mutation: () => T): T {
    const result = mutation();
    refreshSkillProjection(this.db, id);
    return result;
  }

  private snapshot(id: string): SkillSnapshot {
    return { skill: super.getById(id), versions: super.getVersions(id) };
  }

  private restore(id: string, snapshot: SkillSnapshot): void {
    this.db.transaction(() => {
      this.db.prepare("DELETE FROM skills WHERE id = ?").run(id);
      if (snapshot.skill) {
        super.insertSkillDirect(snapshot.skill);
        for (const version of snapshot.versions)
          super.insertVersionDirect(version);
      }
    })();
    hydrateCanonicalSkillWorkspace(id);
  }

  private publish(id: string, packageSourcePath?: string): void {
    const skill = super.getById(id);
    if (!skill) {
      deleteCanonicalSkill(id);
      return;
    }
    publishCanonicalSkill({
      skill,
      versions: super.getVersions(id),
      packageSourcePath,
    });
    const workspacePath = hydrateCanonicalSkillWorkspace(id);
    if (workspacePath) {
      this.db
        .prepare("UPDATE skills SET local_repo_path = ? WHERE id = ?")
        .run(workspacePath, id);
    }
  }

  private mutate<T>(id: string, mutation: () => T): T {
    if (isSkillLibraryActive(this.db)) {
      return this.libraryProjection(id, mutation);
    }
    if (!this.canonical() || this.mutationDepth > 0) return mutation();
    const before = this.snapshot(id);
    this.mutationDepth += 1;
    try {
      const result = mutation();
      const sourcePath = super.getById(id)?.local_repo_path;
      this.publish(id, sourcePath);
      return result;
    } catch (error) {
      this.restore(id, before);
      throw error;
    } finally {
      this.mutationDepth -= 1;
    }
  }

  override create(
    data: CreateSkillParams,
    options?: { skipInitialVersion?: boolean; overwriteExisting?: boolean },
  ): Skill {
    if (isSkillLibraryActive(this.db)) {
      const created = super.create(data, options);
      refreshSkillProjection(this.db, created.id);
      return super.getById(created.id) ?? created;
    }
    if (!this.canonical() || this.mutationDepth > 0)
      return super.create(data, options);
    const existing = data.source_id
      ? super.getBySourceId(data.source_id)
      : super.getByName(data.name);
    if (existing)
      return this.mutate(existing.id, () => super.create(data, options));
    const created = super.create(data, options);
    try {
      this.publish(created.id, created.local_repo_path);
      return super.getById(created.id)!;
    } catch (error) {
      this.restore(created.id, { skill: null, versions: [] });
      throw error;
    }
  }

  override update(id: string, data: UpdateSkillParams): Skill | null {
    const updated = this.mutate(id, () => super.update(id, data));
    return updated ? super.getById(id) : null;
  }

  override createVersion(
    skillId: string,
    note?: string,
    filesSnapshot?: SkillFileSnapshot[],
    existingSkill?: Skill,
  ): SkillVersion | null {
    // Library mode: history is git's job — version snapshots retire.
    // 库模式：历史交给 git——版本快照退役。
    if (isSkillLibraryActive(this.db)) return null;
    return this.mutate(skillId, () =>
      super.createVersion(skillId, note, filesSnapshot, existingSkill),
    );
  }

  override finalizePackageInstall(
    skillId: string,
    data: UpdateSkillParams,
    note: string,
    filesSnapshot: SkillFileSnapshot[],
  ): FinalizeSkillPackageResult | null {
    const result = this.mutate(skillId, () =>
      super.finalizePackageInstall(skillId, data, note, filesSnapshot),
    );
    return result
      ? { ...result, skill: super.getById(skillId) ?? result.skill }
      : null;
  }

  override finalizePackageUpdate(
    skillId: string,
    data: UpdateSkillParams,
    note: string,
    filesSnapshot: SkillFileSnapshot[] | undefined,
    expectedSkill?: Skill,
  ): FinalizeSkillPackageResult | null {
    const result = this.mutate(skillId, () =>
      super.finalizePackageUpdate(
        skillId,
        data,
        note,
        filesSnapshot,
        expectedSkill,
      ),
    );
    return result
      ? { ...result, skill: super.getById(skillId) ?? result.skill }
      : null;
  }

  override deleteVersion(skillId: string, versionId: string): boolean {
    return this.mutate(skillId, () => super.deleteVersion(skillId, versionId));
  }

  override discardVersionAndRestoreCounter(
    skillId: string,
    versionId: string,
    previousCurrentVersion: number,
  ): boolean {
    return this.mutate(skillId, () =>
      super.discardVersionAndRestoreCounter(
        skillId,
        versionId,
        previousCurrentVersion,
      ),
    );
  }

  override rollbackVersion(skillId: string, version: number): Skill | null {
    // Library mode: no snapshot chain to roll back; return current state.
    // 库模式：没有可回滚的快照链；返回当前状态。
    if (isSkillLibraryActive(this.db)) return super.getById(skillId);
    const restored = this.mutate(skillId, () =>
      super.rollbackVersion(skillId, version),
    );
    return restored ? super.getById(skillId) : null;
  }

  override delete(id: string): boolean {
    return this.mutate(id, () => super.delete(id));
  }

  override deleteAll(): void {
    // Library mode: wipe index rows only; skill directories are user assets
    // and must never be removed by a bulk delete.
    // 库模式：只清索引行；技能目录是用户资产，批量删除绝不动目录。
    if (isSkillLibraryActive(this.db)) return super.deleteAll();
    if (!this.canonical() || this.mutationDepth > 0) return super.deleteAll();
    const snapshots = super.getAll().map((skill) => this.snapshot(skill.id));
    try {
      super.deleteAll();
      for (const snapshot of snapshots)
        if (snapshot.skill) deleteCanonicalSkill(snapshot.skill.id);
    } catch (error) {
      for (const snapshot of snapshots)
        if (snapshot.skill) this.restore(snapshot.skill.id, snapshot);
      throw error;
    }
  }

  reconcileCanonicalWorkspaces(): void {
    if (isSkillLibraryActive(this.db)) return;
    if (!this.canonical() || reconciledSkillDatabases.has(this.db)) return;
    try {
      for (const skill of super.getAll()) {
        const workspacePath = hydrateCanonicalSkillWorkspace(skill.id);
        if (workspacePath && skill.local_repo_path !== workspacePath) {
          this.db
            .prepare("UPDATE skills SET local_repo_path = ? WHERE id = ?")
            .run(workspacePath, skill.id);
        }
      }
      reconciledSkillDatabases.add(this.db);
    } catch (error) {
      reconciledSkillDatabases.delete(this.db);
      throw error;
    }
  }
}
