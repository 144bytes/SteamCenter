import { ChevronRight } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useStore } from "../state/store";
import { ipc } from "../api/ipc";
import { ActionButton, Busy, Confirm, DataTable, ICON, ItemIdentity, ItemList, ItemRow, Meta, MetaRow, NoValue, Notice, PageHead, SectionHead, Select, Status, TextInput } from "../components/ui";
import { SignedIn, SteamLoad } from "../components/SignIn";
import { useLoad } from "../hooks/useLoad";
import { useSelection } from "../hooks/useSelection";
import { useSubmit } from "../hooks/useSubmit";
import { dateTime } from "../i18n/format";
import { steamKey } from "../state/steamKey";
import type { Achievement, Game } from "../api/types";

const FILTERS = ["all", "locked", "unlocked"] as const;
type Filter = (typeof FILTERS)[number];

export function AchievementsPage() {
  const { t } = useStore();
  return (
    <>
      <PageHead title={t("ach.title")} />
      <SignedIn><Picker /></SignedIn>
    </>
  );
}

/** The game open now: its AppID is in the address (#/achievements/440), so Back, the mouse's back button and the
 *  menu item all lead back to the list. */
function useOpenGame(): [number | null, (appid: number | null) => void] {
  const parse = () => Number(window.location.hash.replace(/^#\/?/, "").split("/")[1]) || null;
  const [appid, setAppid] = useState(parse);
  useEffect(() => {
    const onHash = () => setAppid(parse());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const open = (id: number | null) => { window.location.hash = id ? `#/achievements/${id}` : "#/achievements"; };
  return [appid, open];
}

/** First the game, then its achievements. */
function Picker() {
  const { snapshot, t } = useStore();
  const games = useLoad(`achievement-games/${steamKey(snapshot!)}`, ipc.achievementGames);
  const [appid, open] = useOpenGame();
  const [search, setSearch] = useState("");

  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (games.data ?? [])
      .filter((g) => !q || String(g.appid) === q || g.name.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [games.data, search]);

  if (appid) {
    const game = games.data?.find((g) => g.appid === appid) ?? { appid, name: `App ${appid}` };
    // A game of its own each time: the ticks and the search of one game don't carry over to the next.
    return <GameAchievements key={appid} game={game} onBack={() => open(null)} />;
  }
  if (!games.data) return <SteamLoad of={games} />;

  return (
    <>
      <SteamLoad of={games} />
      <div className="card">
        <SectionHead title={t("ach.games")} action={games.loading && <Busy quiet label={t("common.loading")} />} />
        <div className="filters">
          <TextInput className="search" value={search} onChange={setSearch} placeholder={t("library.search")}
                     aria-label={t("library.search")} spellCheck={false} />
        </div>
        <DataTable name="ach.games" shows={search} tall rows={list} rowKey={(g) => String(g.appid)} empty={t("list.empty")}
                   onRowClick={(g) => open(g.appid)} columns={[
          { key: "game", label: t("list.games", { n: list.length }), render: (g) => (
            <ItemIdentity image={g.icon} name={g.name} />
          ) },
          { key: "count", label: t("ach.col_count"), align: "right", width: 128, render: (g) => g.achievements || <NoValue /> },
          { key: "time", label: t("ach.col_time"), align: "right", width: 136, priority: 1,
            render: (g) => (g.playtime ? t.hours(g.playtime) : <span className="muted">{t("library.never_played")}</span>) },
        ]} />
      </div>
    </>
  );
}

/** The question before a change, and the change itself on its confirmation. */
interface Ask { title: string; text: string; action: string; danger?: boolean; unlock: string[]; lock: string[] }

function GameAchievements({ game, onBack }: { game: Pick<Game, "appid" | "name">; onBack: () => void }) {
  const { snapshot, t, act, notify } = useStore();
  // Read when the game is opened, not by itself: each read is a "game" started for Steam.
  const loaded = useLoad(`achievements/${steamKey(snapshot!)}/${game.appid}`, () => ipc.achievements(game.appid), { onFocus: false });
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [ask, setAsk] = useState<Ask | null>(null);
  const { busy, run: submit } = useSubmit();

  const data = loaded.data;
  const items = data?.achievements ?? [];
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((a) => (filter === "all" || (filter === "unlocked") === a.achieved)
      && (!q || a.name.toLowerCase().includes(q) || a.description.toLowerCase().includes(q) || a.id.toLowerCase() === q));
  }, [items, filter, search]);
  const changeable = (a: Achievement) => !a.protected && !!data?.schema;
  const selection = useSelection(visible.filter(changeable).map((a) => a.id));
  const picked = visible.filter((a) => selection.has(a.id) && changeable(a));

  const run = (unlock: string[], lock: string[]) => {
    void submit(async () => {
      const v = await act(() => ipc.setAchievements(game.appid, unlock, lock));
      if (!v) return;
      // A change answers with the achievements as Steam now has them: shown without asking Steam again.
      loaded.set(v);
      selection.clear();
      const opened = unlock.filter((id) => v.achievements.some((a) => a.id === id && a.achieved)).length;
      const closed = lock.filter((id) => v.achievements.some((a) => a.id === id && !a.achieved)).length;
      notify(t("ach.changed", { opened, closed }), "ok");
    });
  };

  /** Ask first: what changes, in which game; only real changes are sent. */
  const askChange = (list: Achievement[], unlock: boolean) => {
    const ids = list.filter((a) => changeable(a) && a.achieved !== unlock).map((a) => a.id);
    if (!ids.length) {
      notify(t("ach.nothing"), "ok");
      return;
    }
    setAsk({
      title: t(unlock ? "ach.unlock_title" : "ach.lock_title"),
      text: t(unlock ? "ach.unlock_confirm" : "ach.lock_confirm", { n: ids.length, game: game.name }),
      action: t(unlock ? "ach.unlock" : "ach.lock"),
      danger: !unlock,
      unlock: unlock ? ids : [],
      lock: unlock ? [] : ids,
    });
  };

  const head = (
    <div className="section-head crumbs">
      <button type="button" className="crumb" disabled={busy} onClick={onBack}>{t("ach.games")}</button>
      <ChevronRight {...ICON} className="i crumb-sep" />
      <p className="section-title" data-tip={game.name}>{game.name}</p>
      {loaded.loading && loaded.data && <Busy quiet label={t("common.loading")} />}
    </div>
  );

  if (!data) return <div className="card">{head}<SteamLoad of={loaded} label={t("ach.reading")} /></div>;

  const unlocked = items.filter((a) => a.achieved).length;
  return (
    <>
      <div className="card">
        {head}
        <SteamLoad of={loaded} />
        <MetaRow big>
          <Meta label={t("ach.total")} value={String(items.length)} />
          <Meta label={t("ach.unlocked")} value={String(unlocked)} />
          <Meta label={t("ach.protected")} value={String(items.filter((a) => a.protected).length)} />
        </MetaRow>
      </div>
      {!data.schema && items.length > 0 && <Notice tone="warn">{t("ach.no_schema")}</Notice>}

      <div className="card">
        <div className="filters">
          <TextInput className="search" value={search} onChange={setSearch} placeholder={t("ach.search")}
                     aria-label={t("ach.search")} spellCheck={false} />
          <Select value={filter} onChange={setFilter} title={t("library.filter")}
                  options={FILTERS.map((f) => ({ value: f, label: t.dyn(`ach.filter.${f}`) }))} />
        </div>
        <ItemList name={`ach.${game.appid}`} shows={[filter, search]} count={visible.length} countText={t("ach.count", { n: visible.length })} selected={picked.length} disabled={busy}
                  action={<div className="inline-actions">
                    <ActionButton disabled={busy || !picked.length} onClick={() => askChange(picked, true)}>
                      {t("ach.unlock_selected")}
                    </ActionButton>
                    <ActionButton disabled={busy || !picked.length} onClick={() => askChange(picked, false)}>
                      {t("ach.lock_selected")}
                    </ActionButton>
                  </div>}
                  onSelectAll={selection.toggleAll}>
          {visible.map((a) => (
            <ItemRow key={a.id} checked={selection.has(a.id) && changeable(a)} onCheck={() => selection.toggle(a.id)}
                     disabled={busy || !changeable(a)} image={a.icon} name={a.name}
                     sub={[
                       a.description,
                       a.hidden ? t("ach.hidden") : "",
                       a.achieved && a.unlock_time ? t("ach.unlocked_at", { date: dateTime(a.unlock_time * 1000, t.lang) }) : "",
                     ].filter(Boolean).join(" · ") || a.id}
                     status={a.protected
                       ? <Status tone="warn" label={t("ach.protected_one")} />
                       : a.achieved ? <Status state="connected" label={t("ach.unlocked_one")} />
                       : <Status state="idle" label={t("ach.locked_one")} />}
                     action={
                       <ActionButton variant="ghost" disabled={busy || !changeable(a)} onClick={() => askChange([a], !a.achieved)}>
                         {a.achieved ? t("ach.lock") : t("ach.unlock")}
                       </ActionButton>
                     } />
          ))}
        </ItemList>
      </div>

      {ask && (
        <Confirm title={ask.title} text={ask.text} action={ask.action} danger={ask.danger}
                 onCancel={() => setAsk(null)} onConfirm={() => { const a = ask; setAsk(null); run(a.unlock, a.lock); }} />
      )}
    </>
  );
}
