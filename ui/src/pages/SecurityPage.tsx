import { useStore } from "../state/store";
import { ipc } from "../api/ipc";
import { ActionButton, Busy, DataTable, NoValue, PageHead, SectionHead, Status } from "../components/ui";
import { SignedIn, SteamLoad } from "../components/SignIn";
import { useLoad } from "../hooks/useLoad";
import { dateTime } from "../i18n/format";
import { steamKey } from "../state/steamKey";
import type { Seen, Session } from "../api/types";

/** Steam's own page for signing devices out: revoking needs a signature only Steam can make. */
const DEVICES_PAGE = "https://store.steampowered.com/account/authorizeddevices";

export function SecurityPage() {
  const { t } = useStore();
  return (
    <>
      <PageHead title={t("security.title")} actions={
        <ActionButton onClick={() => void ipc.openUrl(DEVICES_PAGE)}>{t("security.manage")}</ActionButton>
      } />
      <SignedIn><Sessions /></SignedIn>
    </>
  );
}

function Sessions() {
  const { snapshot, t } = useStore();
  const sessions = useLoad(`sessions/${steamKey(snapshot!)}`, ipc.sessions);

  if (!sessions.data) return <SteamLoad of={sessions} />;

  /** When, where from (place, IP). */
  const where = (s: Seen) => [dateTime(s.time * 1000, t.lang), s.place, s.ip].filter(Boolean).join(" · ");
  /** The same line on screen: the address in mono. */
  const shown = (s: Seen) => {
    const words = where({ ...s, ip: "" });
    return <>{words}{words && s.ip && " · "}{s.ip && <span className="mono">{s.ip}</span>}</>;
  };

  /** The device's line: its kind and the name it gave. */
  const device = (s: Session) => `${t.dyn(`security.platform.${s.platform}`)}${s.description && ` · ${s.description}`}`;

  return (
    <>
      <SteamLoad of={sessions} />
      <div className="card">
        <SectionHead title={t("security.sessions", { n: sessions.data.length })} action={sessions.loading && <Busy quiet label={t("common.loading")} />} />
        <DataTable name="sessions" rows={sessions.data} rowKey={(s) => String(s.id)} tall empty={t("security.none")} columns={[
          { key: "device", label: t("security.col_device"), render: (s) => (
            <div className="cell-main">
              <span className="cell-title" data-tip={device(s)}>{device(s)}</span>
              {/* Steam doesn't always say: then nothing, not a dash. */}
              {s.first_seen && <span className="cell-sub" data-tip={`${t("security.first_seen")} ${where(s.first_seen)}`}>{t("security.first_seen")} {shown(s.first_seen)}</span>}
            </div>
          ) },
          { key: "last", label: t("security.last_seen"), width: 344, priority: 1,
            render: (s) => {
              const last = s.last_seen && where(s.last_seen);
              return last ? <span data-tip={last}>{shown(s.last_seen!)}</span> : <NoValue />;
            } },
          { key: "state", label: t("common.status"), width: 184, render: (s) => (s.current
            ? <Status state="connected" label={t("security.current")} />
            : <Status state={s.logged_in ? "connected" : "idle"} label={t(s.logged_in ? "security.logged_in" : "security.remembered")} />) },
        ]} />
      </div>
    </>
  );
}
