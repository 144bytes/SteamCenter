import type { ReactNode } from "react";
import { useStore } from "../state/store";
import { ActionButton, Notice } from "./ui";
import type { Loaded } from "../hooks/useLoad";

/** Why a page's data (`useLoad`) could not be read, with "Try again"; nothing while all is well. A warning over the
 *  data read before, an error when there is none. `children` - another way out (a sign-in), after the button. */
export function LoadError({ of, children }: { of: Pick<Loaded<unknown>, "data" | "loading" | "error" | "reload">; children?: ReactNode }) {
  const { t } = useStore();
  if (!of.error) return null;
  return (
    <Notice tone={of.data === null ? "err" : "warn"} actions={<>
      <ActionButton disabled={of.loading} onClick={() => void of.reload()}>{t("common.retry")}</ActionButton>
      {children}
    </>}>{of.error}</Notice>
  );
}
