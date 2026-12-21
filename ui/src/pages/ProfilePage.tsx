import { useStore } from "../state/store";
import { ipc } from "../api/ipc";
import { ActionButton, Busy, DataTable, ItemIdentity, Meta, MetaRow, PageHead, SectionHead, Select, SettingRow, SettingsGroup } from "../components/ui";
import { SignedIn, SteamLoad } from "../components/SignIn";
import { useLoad } from "../hooks/useLoad";
import { day } from "../i18n/format";
import { steamKey } from "../state/steamKey";
import type { Appearance, ItemKind } from "../api/types";

export function ProfilePage() {
  const { t } = useStore();
  return (
    <>
      <PageHead title={t("profile.title")} />
      <SignedIn><Profile /></SignedIn>
    </>
  );
}

function Profile() {
  const { snapshot, t } = useStore();
  const key = steamKey(snapshot!);
  const profile = useLoad(`profile/${key}`, ipc.profile);

  if (!profile.data) return <SteamLoad of={profile} />;
  const { summary: s, level, recent } = profile.data;

  return (
    <>
      <SteamLoad of={profile} />
      <div className="card profile-card">
        {s.avatar && <img className="avatar" src={s.avatar} alt="" />}
        <div className="profile-id">
          <div className="section-head">
            <p className="section-title" data-tip={s.name}>{s.name}</p>
            <ActionButton onClick={() => void ipc.openUrl(s.profile_url)}>{t("profile.open")}</ActionButton>
          </div>
          <MetaRow>
            <Meta label={t("profile.level")} value={String(level)} />
            <Meta label={t("profile.visibility")} value={t.dyn(`profile.visibility.${s.visibility}`)} />
            <Meta label={t("profile.created")} value={day(s.created * 1000, t.lang)} />
            <Meta num label="SteamID" value={s.steamid} />
          </MetaRow>
        </div>
      </div>

      <div className="card">
        <SectionHead title={t("profile.recent")} />
        <DataTable name="profile.recent" tall rows={recent} rowKey={(g) => String(g.appid)} empty={t("profile.no_recent")} columns={[
          { key: "game", label: t("list.games", { n: recent.length }), render: (g) => (
            <ItemIdentity image={g.icon} name={g.name} />
          ) },
          { key: "recent", label: t("profile.col_2weeks"), align: "right", width: 136, render: (g) => t.hours(g.playtime_2weeks) },
          { key: "total", label: t("profile.col_total"), align: "right", width: 136, render: (g) => t.hours(g.playtime) },
        ]} />
      </div>

      <Look account={key} />
    </>
  );
}

/** The profile's look: one picker per kind of item, and the theme. */
function Look({ account }: { account: string }) {
  const { t, act } = useStore();
  const look = useLoad(`appearance/${account}`, ipc.appearance);
  const apply = (fn: () => Promise<void>) => act(fn, t("profile.applied")).then(() => look.reload());

  return (
    <div className="card">
      <SectionHead title={t("profile.look")} action={look.loading && look.data && <Busy quiet label={t("common.loading")} />} />
      <SteamLoad of={look} />
      {look.data && <LookRows look={look.data} disabled={look.loading}
                              onItem={(kind, id) => void apply(() => ipc.setItem(kind, id))}
                              onTheme={(id) => void apply(() => ipc.setTheme(id))} />}
    </div>
  );
}

function LookRows({ look, disabled, onItem, onTheme }: {
  look: Appearance;
  disabled: boolean;
  onItem: (kind: ItemKind, id: string) => void;
  onTheme: (id: string) => void;
}) {
  const { t } = useStore();
  return (
    <SettingsGroup>
      {look.slots.map((slot) => {
        const worn = slot.items.find((i) => i.id === slot.equipped);
        return (
          <SettingRow key={slot.kind} label={t.dyn(`profile.kind.${slot.kind}`)}>
            <span className="thumb">{worn?.image && <img src={worn.image} alt="" />}</span>
            <Select value={slot.equipped} title={t.dyn(`profile.kind.${slot.kind}`)} disabled={disabled || !slot.items.length}
                    onChange={(id) => onItem(slot.kind, id)}
                    options={[{ value: "", label: t("profile.none") },
                      ...slot.items.map((i) => ({ value: i.id, label: i.name || i.id }))]} />
          </SettingRow>
        );
      })}
      <SettingRow label={t("profile.theme")}>
        <Select value={look.theme} title={t("profile.theme")} disabled={disabled} onChange={onTheme}
                options={[{ value: "", label: t("profile.theme_default") },
                  ...look.themes.filter((th) => th.id).map((th) => ({ value: th.id, label: th.title }))]} />
      </SettingRow>
    </SettingsGroup>
  );
}
