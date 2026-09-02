import React from "react";
import ReactDOM from "react-dom/client";
import { RendererErrorBoundary } from "./components/app/RendererErrorBoundary";
import { ToastProvider } from "./components/ui/Toast";
import "./styles/globals.css";
import { i18nReady } from "./i18n";

// Start the app chunk immediately so its download/parse overlaps the locale
// bundles instead of waiting for i18n to settle first.
const appModulePromise = import("./App");
const App = React.lazy(() => appModulePromise);
const root = ReactDOM.createRoot(document.getElementById("root")!);

const e2eBackupReady = window.electron?.e2e
  ? import("./services/database-backup").then(
      ({ exportDatabase, restoreFromBackup }) => {
        window.__PROMPTHUB_E2E_BACKUP__ = {
          exportDatabase,
          restoreFromBackup,
        };
      },
    )
  : Promise.resolve();

function StartupPlaceholder() {
  return <div className="h-screen bg-background" aria-busy="true" />;
}

function renderRenderer(children: React.ReactNode) {
  root.render(
    <React.StrictMode>
      <RendererErrorBoundary>{children}</RendererErrorBoundary>
    </React.StrictMode>,
  );
}

function RendererBootstrapFailure({ error }: { error: unknown }): never {
  throw error instanceof Error ? error : new Error(String(error));
}

// Paint the themed placeholder before translations resolve; the i18n-free
// subtree keeps providers that call useTranslation out of the first frame.
root.render(
  <React.StrictMode>
    <StartupPlaceholder />
  </React.StrictMode>,
);

void Promise.all([i18nReady, e2eBackupReady, appModulePromise])
  .then(() => {
    renderRenderer(
      <ToastProvider>
        <React.Suspense fallback={<StartupPlaceholder />}>
          <App />
        </React.Suspense>
      </ToastProvider>,
    );
  })
  .catch((error: unknown) => {
    renderRenderer(<RendererBootstrapFailure error={error} />);
  });
