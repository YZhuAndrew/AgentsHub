import { lazy, Suspense } from "react";
import { useUIStore } from "../../stores/ui.store";
import { Spinner } from "../ui/Spinner";
import { PromptWorkspace } from "./PromptWorkspace";

const RulesManager = lazy(() =>
  import("../rules/RulesManager").then((module) => ({
    default: module.RulesManager,
  })),
);
const McpManager = lazy(() =>
  import("../mcp/McpManager").then((module) => ({
    default: module.McpManager,
  })),
);
const AgentsWorkspace = lazy(() =>
  import("../agent/AgentsWorkspace").then((module) => ({
    default: module.AgentsWorkspace,
  })),
);

const loadingFallback = (
  <div className="flex flex-1 items-center justify-center">
    <Spinner />
  </div>
);

export { PromptCard } from "./PromptVirtualizedList";

export function MainContent() {
  const appModule = useUIStore((state) => state.appModule);

  if (appModule === "agents") {
    return (
      <Suspense fallback={loadingFallback}>
        <AgentsWorkspace />
      </Suspense>
    );
  }

  if (appModule === "rules") {
    return (
      <Suspense fallback={loadingFallback}>
        <RulesManager />
      </Suspense>
    );
  }

  if (appModule === "mcp") {
    return (
      <Suspense fallback={loadingFallback}>
        <McpManager />
      </Suspense>
    );
  }

  return <PromptWorkspace />;
}
