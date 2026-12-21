import { useStore } from "../state/store";
import { ActionButton, SettingRow, SwitchRow } from "./ui";

/** The card "Updates" of every app's Settings. The button shares its three states (check, checking, updating to X)
 *  with the check at startup (`useUpdate` in the store). */
export function UpdateRows({ auto, onAuto }: { auto: boolean; onAuto: (on: boolean) => void }) {
  const { snapshot, t, update, checkUpdate } = useStore();
  return (
    <>
      <SwitchRow label={t("settings.auto_update")} checked={auto} onChange={onAuto} />
      <SettingRow label={t("settings.version")} hint={snapshot?.version}>
        <ActionButton className="wide" disabled={update !== null} onClick={() => void checkUpdate()}>
          {update === null ? t("settings.check_update")
            : update === "" ? t("settings.checking")
            : t("settings.updating", { version: update })}
        </ActionButton>
      </SettingRow>
    </>
  );
}
