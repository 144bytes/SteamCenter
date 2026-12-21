import { useEffect, useMemo, useRef, useState } from "react";
import { Play, Square } from "lucide-react";
import { useStore } from "../state/store";
import { ipc } from "../api/ipc";
import { ActionButton, Busy, Confirm, DataTable, ICON, ItemList, ItemRow, Meta, MetaRow, Modal, PageHead, SectionHead, Select, Status, TextInput, Tooltip } from "../components/ui";
import { SignedIn, SteamLoad } from "../components/SignIn";
import { useLoad } from "../hooks/useLoad";
import { useSelection } from "../hooks/useSelection";
import { dateTime, day } from "../i18n/format";
import { steamKey } from "../state/steamKey";
import type { Game } from "../api/types";

const FILTERS = ["games", "all", "private", "public", "unplayed", "free", "running"] as const;
type Filter = (typeof FILTERS)[number];

/** The question before a change, and the change itself on its confirmation. */
interface Ask { title: string; text: string; action: string; run: () => Promise<unknown> }

export function LibraryPage() {
  const { t } = useStore();
  return (
    <>
      <PageHead title={t("library.title")} />
      <SignedIn><Library /></SignedIn>
    </>
  );
}

function Library() {
  const { snapshot, t, act, notify, progress } = useStore();
  const key = steamKey(snapshot!);
  const games = useLoad(`library/${key}`, ipc.library);
  const backups = useLoad(`backups/${key}`, ipc.backups);
  const [filter, setFilter] = useState<Filter>("games");
  const [search, setSearch] = useState("");
  const [ask, setAsk] = useState<Ask | null>(null);
  const [bulk, setBulk] = useState(false);
  // The free games: asked from the store once, when that filter is first chosen.
  const [free, setFree] = useState<Set<number> | null>(null);
  const [freeLoading, setFreeLoading] = useState(false);
  const freeAsked = useRef(false);
  const busy = snapshot!.job !== null;
  // Games run by hand: when each started; the games being started now (Steam takes a few seconds).
  const running = useMemo(() => new Map(snapshot!.playing.map((p) => [p.appid, p.since])), [snapshot]);
  const [starting, setStarting] = useState<Set<number>>(new Set());
  const now = useNow(running.size > 0);

  const all = games.data ?? [];
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const shown = (g: Game) => filter === "all" || (filter === "games" ? g.game : filter === "private" ? g.private : filter === "public" ? !g.private
      : filter === "running" ? running.has(g.appid) : filter === "free" ? !!free?.has(g.appid) : g.playtime === 0);
    return all.filter((g) => shown(g) && (!q || g.name.toLowerCase().includes(q) || String(g.appid) === q));
  }, [all, filter, search, running, free]);

  useEffect(() => {
    // A failed ask is asked again when the filter is chosen again.
    if (filter !== "free") { freeAsked.current = !!free; return; }
    if (free || freeAsked.current || freeLoading || !games.data) return;
    freeAsked.current = true;
    setFreeLoading(true);
    void act(() => ipc.freeGames(games.data!.map((g) => g.appid)))
      .then((ids) => { if (ids) setFree(new Set(ids)); })
      .finally(() => setFreeLoading(false));
  }, [filter, free, freeLoading, games.data, act]);
  const selection = useSelection(visible.map((g) => String(g.appid)));
  const picked = visible.filter((g) => selection.has(String(g.appid)));

  /** Change the mark of `list`, then show the library as Steam now has it. */
  const change = (list: Game[], makePrivate: boolean) => act(async () => {
    const n = await ipc.setPrivate(list.map((g) => g.appid), makePrivate);
    selection.clear();
    await Promise.all([games.reload(), backups.reload()]);
    return n;
  }).then((n) => n !== null && notifyChanged(n));
  const notifyChanged = (n: number) => notify(n ? t("library.changed", { n }) : t("library.nothing_changed"), "ok");

  const restore = (name: string, created: number) => setAsk({
    title: t("library.restore_title"),
    text: t("library.restore_confirm", { date: dateTime(created * 1000, t.lang) }),
    action: t("library.restore"),
    run: () => act(async () => {
      const n = await ipc.restoreBackup(name);
      await Promise.all([games.reload(), backups.reload()]);
      return n;
    }).then((n) => n !== null && notifyChanged(n)),
  });

  /** Run the game for Steam, or stop it: nothing else happens with it. */
  const play = async (g: Game) => {
    if (running.has(g.appid)) {
      await act(() => ipc.playStop(g.appid));
      return;
    }
    setStarting((s) => new Set(s).add(g.appid));
    await act(() => ipc.playStart(g.appid), t("library.started", { name: g.name }));
    setStarting((s) => { const next = new Set(s); next.delete(g.appid); return next; });
  };

  const playLabel = (g: Game) => t(starting.has(g.appid) ? "common.loading" : running.has(g.appid) ? "library.stop" : "library.play");
  const progressText = progress && snapshot!.job === "library" ? t("common.progress", { ...progress }) : null;
  const privateCount = all.filter((g) => g.private).length;

  if (!games.data) return <SteamLoad of={games} />;

  return (
    <>
      <SteamLoad of={games} />
      <div className="card">
        <MetaRow big>
          <Meta label={t("library.games")} value={String(all.length)} />
          <Meta label={t("library.private")} value={String(privateCount)} />
          <Meta label={t("library.playtime")} value={t.hours(all.reduce((sum, g) => sum + g.playtime, 0))} />
        </MetaRow>
      </div>

      <div className="card">
        <SectionHead title={t("library.games")} action={(games.loading || freeLoading) && <Busy quiet label={t("common.loading")} />} />
        <div className="filters">
          <TextInput className="search" value={search} onChange={setSearch} placeholder={t("library.search")}
                     aria-label={t("library.search")} spellCheck={false} />
          <Select value={filter} onChange={setFilter} title={t("library.filter")}
                  options={FILTERS.map((f) => ({ value: f, label: t.dyn(`library.filter.${f}`) }))} />
          <span className="spacer" />
          <ActionButton disabled={!running.size} onClick={() => void act(() => ipc.playStopAll())}>{t("library.stop_all")}</ActionButton>
        </div>
        <ItemList name="library" shows={[filter, search]} count={visible.length} countText={t("list.games", { n: visible.length })} selected={picked.length} disabled={busy}
                  action={<div className="inline-actions">
                    {progressText && <Busy label={progressText} />}
                    <ActionButton disabled={busy || !picked.length} onClick={() => setBulk(true)}>{t("library.change")}</ActionButton>
                  </div>}
                  onSelectAll={selection.toggleAll}>
          {visible.map((g) => (
            <ItemRow key={g.appid} checked={selection.has(String(g.appid))} onCheck={() => selection.toggle(String(g.appid))} disabled={busy}
                     image={g.icon} name={g.name}
                     sub={running.has(g.appid)
                       ? t("library.running", { time: t.duration(now - running.get(g.appid)!) })
                       : g.playtime && g.last_played
                       ? t("library.played", { hours: t.hours(g.playtime), date: day(g.last_played * 1000, t.lang) })
                       : g.playtime
                       ? t.hours(g.playtime)
                       : t("library.never_played")}
                     status={g.private
                       ? <Status state="idle" label={t("library.private_one")} />
                       : <Status state="idle" label={t("library.public_one")} />}
                     action={<>
                       <Tooltip interactive content={playLabel(g)}>
                         <ActionButton variant="icon" quiet className={running.has(g.appid) ? "on" : undefined}
                                       disabled={starting.has(g.appid)} onClick={() => void play(g)} aria-label={playLabel(g)}>
                           {starting.has(g.appid) ? <span className="spinner" /> : running.has(g.appid) ? <Square {...ICON} /> : <Play {...ICON} />}
                         </ActionButton>
                       </Tooltip>
                       <ActionButton variant="ghost" disabled={busy} onClick={() => void change([g], !g.private)}>
                         {g.private ? t("library.show") : t("library.hide")}
                       </ActionButton>
                     </>} />
          ))}
        </ItemList>
      </div>

      <div className="card">
        <SectionHead title={t("library.backups")} />
        {/* One and the same refusal is said once, at the top. */}
        {(!backups.data || !games.error) && <SteamLoad of={backups} />}
        {backups.data && <DataTable name="backups" rows={backups.data} rowKey={(b) => b.name}
                   empty={t("library.no_backups")} columns={[
          { key: "created", label: t("library.col_created"), render: (b) => dateTime(b.created * 1000, t.lang) },
          { key: "count", label: t("library.col_private"), align: "right", width: 160, render: (b) => b.count },
        ]} actions={(b) => ({ main: { label: t("library.restore"), disabled: busy, onClick: () => restore(b.name, b.created) } })} />}
      </div>

      {bulk && (
        <Modal title={t(t.one(picked.length) ? "library.change_title_one" : "library.change_title", { n: picked.length })} onClose={() => setBulk(false)} footer={<>
          <ActionButton variant="outline" onClick={() => setBulk(false)}>{t("common.cancel")}</ActionButton>
          <ActionButton onClick={() => { setBulk(false); void change(picked, false); }}>{t("library.show")}</ActionButton>
          <ActionButton variant="primary" onClick={() => { setBulk(false); void change(picked, true); }}>
            {t("library.hide")}
          </ActionButton>
        </>}>
          <p className="field">{t("library.change_confirm")}</p>
        </Modal>
      )}

      {ask && (
        <Confirm title={ask.title} text={ask.text} action={ask.action}
                 onCancel={() => setAsk(null)} onConfirm={() => { setAsk(null); void ask.run(); }} />
      )}
    </>
  );
}

/** The time now (unix seconds), ticking every 30 seconds while `on`: running times count up. */
function useNow(on: boolean): number {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    setNow(Date.now() / 1000);
    if (!on) return;
    const id = setInterval(() => setNow(Date.now() / 1000), 30_000);
    return () => clearInterval(id);
  }, [on]);
  return now;
}
