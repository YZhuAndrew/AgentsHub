import type {
  SkillLibrarySlice,
  SkillStoreGet,
  SkillStoreSet,
} from "./skill-store-types";
import { createSkillLibraryActions } from "./skill-library-actions";

function createSkillLibraryState(): Pick<
  SkillLibrarySlice,
  | "skills"
  | "selectedSkillId"
  | "isLoading"
  | "error"
  | "viewMode"
  | "galleryColumns"
  | "searchQuery"
  | "filterType"
  | "filterTags"
  | "filterAuthor"
  | "filterSourceKey"
  | "deployedSkillNames"
  | "deployedPlatformsBySkillId"
  | "pendingPluginChildDeploySkillIds"
  | "skillPlatformStatusVersion"
> {
  return {
    skills: [],
    selectedSkillId: null,
    isLoading: false,
    error: null,
    viewMode: "list",
    galleryColumns: "auto",
    searchQuery: "",
    filterType: "all",
    filterTags: [],
    filterAuthor: null,
    filterSourceKey: "all",
    deployedSkillNames: new Set<string>(),
    deployedPlatformsBySkillId: {},
    pendingPluginChildDeploySkillIds: [],
    skillPlatformStatusVersion: 0,
  };
}

export function createSkillLibrarySlice(
  set: SkillStoreSet,
  get: SkillStoreGet,
): SkillLibrarySlice {
  return {
    ...createSkillLibraryState(),
    ...createSkillLibraryActions(set, get),
  };
}
