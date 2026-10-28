import { useTranslation } from "react-i18next";
import { usePromptStore } from "../../stores/prompt.store";
import { PromptDetailMetadata } from "../prompt/PromptDetailMetadata";
import { usePromptWorkspaceDetailContext } from "./PromptWorkspaceDetailContext";

type SelectedPrompt = NonNullable<
  ReturnType<typeof usePromptWorkspaceDetailContext>["selectedPrompt"]
>;

function PromptDetailMetadataSummary({
  prompt,
  selectPrompt,
}: {
  prompt: SelectedPrompt;
  selectPrompt: ReturnType<typeof usePromptStore.getState>["selectPrompt"];
}) {
  const { t } = useTranslation();
  const detail = usePromptWorkspaceDetailContext();
  return (
    <PromptDetailMetadata
      prompt={prompt}
      parentPrompt={detail.parentPrompt}
      childPrompts={detail.childPrompts}
      folderOptions={detail.folderOptions}
      t={t}
      onMoveToFolder={(item, folderId) => {
        void detail.handleMovePrompt(item, folderId);
      }}
      onSelectPrompt={selectPrompt}
    />
  );
}

export function PromptDetailMetadataPanels() {
  const selectPrompt = usePromptStore((state) => state.selectPrompt);
  const prompt = usePromptWorkspaceDetailContext().selectedPrompt!;
  return (
    <PromptDetailMetadataSummary prompt={prompt} selectPrompt={selectPrompt} />
  );
}
