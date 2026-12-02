import type {
  CreateSkillParams,
  Skill,
  SkillFileSnapshot,
  SkillVersion,
  UpdateSkillParams,
} from "@agentshub/shared/types";
import { SkillDB as BaseSkillDB, type DatabaseAdapter } from "@agentshub/db";

import { isSkillLibraryActive } from "./skill-library/skill-library-root";
import { refreshSkillProjection } from "./skill-library/skill-library-projection";

/**
 * Skill DB with library-mode projection (DES-SKL-005/017). The canonical
 * bundle publication machinery retired with the skill library: writes go to
 * SQLite and, when the user-owned library is active, the derived columns
 * refresh from the skill directory afterwards. Version snapshots retire in
 * library mode — history is git's job.
 * 库模式投影 Skill DB（DES-SKL-005/017）。canonical bundle 发布机器随技能
 * 库退役：写入只落 SQLite，库激活后派生列从技能目录刷新。库模式下版本
 * 快照退役——历史交给 git。
 */
export class CanonicalSkillDB extends BaseSkillDB {
  override create(
    data: CreateSkillParams,
    options?: { skipInitialVersion?: boolean; overwriteExisting?: boolean },
  ): Skill {
    const created = super.create(data, options);
    if (isSkillLibraryActive(this.db)) {
      refreshSkillProjection(this.db, created.id);
      return super.getById(created.id) ?? created;
    }
    return created;
  }

  override update(id: string, data: UpdateSkillParams): Skill | null {
    super.update(id, data);
    if (isSkillLibraryActive(this.db)) {
      refreshSkillProjection(this.db, id);
    }
    return super.getById(id);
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
    return super.createVersion(skillId, note, filesSnapshot, existingSkill);
  }

  override finalizePackageInstall(
    skillId: string,
    data: UpdateSkillParams,
    note: string,
    filesSnapshot: SkillFileSnapshot[],
  ): NonNullable<ReturnType<BaseSkillDB["finalizePackageInstall"]>> | null {
    const result = super.finalizePackageInstall(
      skillId,
      data,
      note,
      filesSnapshot,
    );
    if (isSkillLibraryActive(this.db)) {
      refreshSkillProjection(this.db, skillId);
    }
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
  ): NonNullable<ReturnType<BaseSkillDB["finalizePackageInstall"]>> | null {
    const result = super.finalizePackageUpdate(
      skillId,
      data,
      note,
      filesSnapshot,
      expectedSkill,
    );
    if (isSkillLibraryActive(this.db)) {
      refreshSkillProjection(this.db, skillId);
    }
    return result
      ? { ...result, skill: super.getById(skillId) ?? result.skill }
      : null;
  }

  override rollbackVersion(skillId: string, version: number): Skill | null {
    // Library mode: no snapshot chain to roll back; return current state.
    // 库模式：没有可回滚的快照链；返回当前状态。
    if (isSkillLibraryActive(this.db)) return super.getById(skillId);
    return super.rollbackVersion(skillId, version);
  }
}
