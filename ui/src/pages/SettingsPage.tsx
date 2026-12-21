import { useState } from "react";
import { useStore } from "../state/store";
import { ipc } from "../api/ipc";
import { ActionButton, Confirm, PageHead, Select, SettingRow, SettingsGroup, SettingsLayout, Status, SwitchRow } from "../components/ui";
import { SignInButtons } from "../components/SignIn";
import { UpdateRows } from "../components/UpdateRows";
import { useSaveSettings } from "../hooks/useSaveSettings";
import { LANGS } from "../i18n";

const SECTIONS = ["general", "account"] as const;
type Section = (typeof SECTIONS)[number];

export function SettingsPage() {
  const { snapshot, t } = useStore();
  const [section, setSection] = useState<Section>("general");
  if (!snapshot) return null;

  return (
    <>
      <PageHead title={t("settings.title")} />
      <SettingsLayout<Section> value={section} onChange={setSection}
                                items={SECTIONS.map((key) => ({ key, label: t(`settings.${key}`) }))}>
        {section === "general" && <General />}
        {section === "account" && <AccountSettings />}
      </SettingsLayout>
    </>
  );
}

function AccountSettings() {
  const { snapshot, t, act } = useStore();
  const [askOut, setAskOut] = useState(false);
  const a = snapshot!.account;
  if (!a) {
    return (
      <div className="card">
        <SettingsGroup>
          <SettingRow label={t("account.sign_in_title")} hint={t("account.sign_in_text")}>
            <span className="setting-buttons"><SignInButtons /></span>
          </SettingRow>
        </SettingsGroup>
      </div>
    );
  }
  return (
    <div className="card">
      <SettingsGroup>
        <SettingRow label={a.name} hint={`SteamID ${a.steamid}`}>
          <ActionButton variant="danger" disabled={snapshot!.job !== null} onClick={() => setAskOut(true)}>
            {t("account.sign_out")}
          </ActionButton>
        </SettingRow>
        <SettingRow label={t("account.session")}
                    hint={a.expires ? t("account.session_until", { date: t.time(a.expires) }) : t("account.expired")}>
          {/* Signing in again is offered only when it is needed. */}
          {a.expires
            ? <Status state="connected" label={t("account.signed_in_short")} />
            : <span className="setting-buttons"><SignInButtons /></span>}
        </SettingRow>
      </SettingsGroup>
      {askOut && (
        <Confirm title={t("account.sign_out_title")} text={t("account.sign_out_confirm")} action={t("account.sign_out")} danger
                 onCancel={() => setAskOut(false)}
                 onConfirm={() => { setAskOut(false); void act(() => ipc.signOut(), t("account.signed_out_ok")); }} />
      )}
    </div>
  );
}

function General() {
  const { snapshot, t } = useStore();
  const save = useSaveSettings();
  return (
    <>
      <div className="card">
        <SettingsGroup title={t("settings.interface")}>
          <SettingRow label={t("settings.language")}>
            <Select title={t("settings.language")} value={snapshot!.settings.language}
                    onChange={(v) => save((s) => { s.language = v; })}
                    options={LANGS.map((value) => ({ value, label: t.dyn(`lang.${value}`) }))} />
          </SettingRow>
        </SettingsGroup>
      </div>
      <div className="card">
        <SettingsGroup title={t("settings.window")}>
          <SwitchRow label={t("settings.close_to_tray")} hint={t("settings.close_to_tray_hint")}
                     checked={snapshot!.settings.close_to_tray} onChange={(v) => save((s) => { s.close_to_tray = v; })} />
        </SettingsGroup>
      </div>
      <div className="card">
        <SettingsGroup title={t("settings.updates")}>
          <UpdateRows auto={snapshot!.settings.auto_update} onAuto={(v) => save((s) => { s.auto_update = v; })} />
        </SettingsGroup>
      </div>
    </>
  );
}
