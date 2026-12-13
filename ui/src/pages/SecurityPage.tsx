import { useStore } from "../state/store";
import { ipc } from "../api/ipc";
import { ActionButton, Busy, DataTable, PageHead, SectionHead, Status } from "../components/ui";
import { LoadError, SignedIn } from "../components/SignIn";
import { steamKey, useLoad } from "../hooks/useLoad";
import type { Seen } from "../api/types";

/** Steam's own page for signing devices out: revoking needs a signature only Steam can make. */
const DEVICES_PAGE = "https://store.steampowered.com/account/authorizeddevices";

export function SecurityPage() {
  const { t } = useStore();
  return (
    <>
      <PageHead title={t("security.title")} actions={
        <ActionButton className="wide" onClick={() => void ipc.openUrl(DEVICES_PAGE)}>{t("security.manage")}</ActionButton>
      } />
      <SignedIn><Sessions /></SignedIn>
    </>
  );
}

function Sessions() {
  const { snapshot, t } = useStore();
  const sessions = useLoad(ipc.sessions, `sessions/${steamKey(snapshot!)}`);

  if (sessions.error && !sessions.data) return <LoadError error={sessions.error} code={sessions.errorCode} onRetry={() => void sessions.reload()} />;
  if (!sessions.data) return <Busy label={t("common.loading")} />;

  /** When, where from (place, IP). */
  const where = (s: Seen | null) => s
    ? [s.time ? t.time(s.time) : "", s.place, s.ip].filter(Boolean).join(" · ")
    : "-";

  return (
    <>
      <SectionHead title={t("security.sessions", { n: sessions.data.length })} action={sessions.loading && <Busy quiet label={t("common.loading")} />} />
      <DataTable name="sessions" rows={sessions.data} rowKey={(s) => String(s.id)} tall empty={t("security.none")} columns={[
        { key: "device", label: t("security.col_device"), render: (s) => (
          <div className="cell-main">
            <span className="cell-title" title={s.description}>
              {t.dyn(`security.platform.${s.platform}`)}{s.description && ` · ${s.description}`}
            </span>
            {/* Steam doesn't always say: then nothing, not a dash. */}
            {s.first_seen && <span className="cell-sub" title={where(s.first_seen)}>{t("security.first_seen", { when: where(s.first_seen) })}</span>}
          </div>
        ) },
        { key: "last", label: t("security.last_seen"), width: 280, priority: 1,
          render: (s) => (s.last_seen ? <span title={where(s.last_seen)}>{where(s.last_seen)}</span> : null) },
        { key: "state", label: t("security.col_state"), width: 216, render: (s) => (s.current
          ? <Status state="connected" label={t("security.current")} />
          : <Status state={s.logged_in ? "connected" : "idle"} label={t(s.logged_in ? "security.logged_in" : "security.remembered")} />) },
      ]} />
    </>
  );
}
