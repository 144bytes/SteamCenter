import type { ReactNode } from "react";
import { useStore } from "../state/store";
import { ActionButton, PageHead } from "../components/ui";
import { LogPanel } from "../components/LogPanel";
import { useSaveReport } from "../hooks/useSaveReport";

/** `children` - the app's own state (connections, problems), between the head and the log. */
export function DiagnosticsPage({ children, modules = false }: { children?: ReactNode; modules?: boolean }) {
  const { t } = useStore();
  const saveReport = useSaveReport();
  return (
    <>
      <PageHead title={t("diag.title")} actions={
        <ActionButton onClick={() => void saveReport()}>{t("diag.report")}</ActionButton>
      } />
      {children}
      <LogPanel modules={modules} />
    </>
  );
}
