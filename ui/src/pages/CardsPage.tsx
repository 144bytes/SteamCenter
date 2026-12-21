import { useEffect, useRef, useState } from "react";
import { useStore } from "../state/store";
import { ipc } from "../api/ipc";
import { ActionButton, Busy, DataTable, ItemIdentity, Meta, MetaRow, PageHead, SectionHead, Status, Switch } from "../components/ui";
import { LoadError } from "../components/LoadError";
import { SignedIn } from "../components/SignIn";
import { useSaveSettings } from "../hooks/useSaveSettings";
import { useSubmit } from "../hooks/useSubmit";
import { expire } from "../hooks/useLoad";
import type { CardGame, Idle } from "../api/types";

const STALE_SECS = 10 * 60;

export function CardsPage() {
  const { t } = useStore();
  return (
    <>
      <PageHead title={t("cards.title")} />
      <SignedIn><Cards /></SignedIn>
    </>
  );
}

/** The idling's phase with the seconds left of it: it ticks alone, the list under it stays put. */
function PhaseStatus({ idle }: { idle: Idle }) {
  const { t } = useStore();
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    if (!idle.running) return;
    setNow(Date.now() / 1000);
    const id = setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => clearInterval(id);
  }, [idle.running]);
  if (!idle.running) return <Status state="idle" label={t("cards.stopped")} />;
  const left = idle.phase_ends ? Math.max(0, Math.round(idle.phase_ends - now)) : 0;
  const time = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  const solo = idle.phase === "solo" ? idle.games.find((g) => g.appid === idle.active[0])?.name ?? "" : "";
  return <Status state={["together", "solo"].includes(idle.phase) ? "connected" : "connecting"}
                 label={t.dyn(`cards.phase.${idle.phase}`, { time, name: solo, n: idle.active.length })} />;
}

function Cards() {
  const { snapshot, t, act } = useStore();
  const save = useSaveSettings();
  const idle = snapshot!.idle;
  const skipVac = snapshot!.settings.skip_vac;
  const { busy: loading, error, run, refuse } = useSubmit();
  const reload = async () => { await run(() => ipc.loadCards()); };
  // The idling or a Community sign-in read the list since: the failure is over.
  useEffect(() => refuse(""), [idle.loaded_at, refuse]);
  // Read when the page opens and the list is older than 10 minutes (or not read yet); the idling reads it again
  // by itself each cycle, a Community sign-in too - so there is no "Refresh" button.
  const asked = useRef(false);
  useEffect(() => {
    const stale = !idle.loaded || Date.now() / 1000 - idle.loaded_at > STALE_SECS;
    if (stale && !idle.running && !asked.current) {
      asked.current = true;
      void reload();
    }
  });

  const skipped = (g: CardGame) => g.private || (skipVac && g.vac);
  const busy = snapshot!.job !== null;
  // The library and its backups changed: read anew when shown.
  const makePublic = (g: CardGame) => act(async () => {
    await ipc.setPrivate([g.appid], false);
    expire("library/");
    expire("backups/");
  });
  const playable = idle.games.filter((g) => !skipped(g));

  return (
    <>
      <LoadError of={{ data: idle.loaded ? idle.games : null, loading, error, reload }} />
      <div className="card">
        <MetaRow big>
          <Meta label={t("cards.games")} value={String(playable.length)} />
          <Meta label={t("cards.left")} value={String(playable.reduce((n, g) => n + g.cards, 0))} />
          <Meta label={t("cards.cycle")} value={idle.cycle ? String(idle.cycle) : null} />
        </MetaRow>
      </div>

      <div className="card idle-bar">
        <span className="idle-state"><PhaseStatus idle={idle} /></span>
        <Switch checked={skipVac} label={t("cards.skip_vac")} onChange={(v) => save((s) => { s.skip_vac = v; })} />
        {idle.running
          ? <ActionButton disabled={idle.phase === "stopping"} onClick={() => void act(() => ipc.idleStop())}>{t("cards.stop")}</ActionButton>
          : <ActionButton variant="primary" disabled={loading || !playable.length}
                          onClick={() => void act(() => ipc.idleStart(), t("cards.started"))}>
              {t("cards.start")}
            </ActionButton>}
      </div>

      <div className="card">
        <SectionHead title={t("cards.list")} action={
          idle.community_needed
            ? <ActionButton variant="ghost" disabled={idle.running}
                            onClick={() => void act(() => ipc.signInCommunity())}>
                {t("cards.community")}
              </ActionButton>
            : (loading || idle.phase === "loading") && <Busy quiet label={t("cards.reading")} />
        } />
        <DataTable name="cards" rows={idle.games} rowKey={(g) => String(g.appid)} tall loading={loading && !idle.loaded}
                   empty={idle.loaded ? t("cards.none") : t("cards.not_read")} columns={[
          { key: "game", label: t("list.games", { n: idle.games.length }), render: (g) => (
            <ItemIdentity wide image={g.image} name={g.name} sub={t("cards.game_line", { n: g.cards, hours: t.hours(g.hours * 60) })} />
          ) },
          { key: "state", label: t("common.status"), width: 192, render: (g) => (
            g.private ? <Status tone="warn" label={t("cards.private")} notes={[{ level: "warning", text: t("cards.private_hint") }]} />
              : skipped(g) ? <Status state="idle" label={t("cards.skipped")} notes={[{ level: "warning", text: t("cards.vac") }]} />
              : idle.phase === "solo" && idle.active.includes(g.appid) ? <Status state="connected" label={t("cards.running")} />
              : <Status state="idle" label={t("cards.queued")} />
          ) },
        ]} actions={(g) => (g.private
          ? { main: { label: t("library.show"), title: t("cards.private_hint"), disabled: busy, onClick: () => void makePublic(g) } }
          : null)} />
      </div>
    </>
  );
}
