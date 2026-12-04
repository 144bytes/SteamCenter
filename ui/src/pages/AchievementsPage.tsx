import { useEffect, useMemo, useState } from "react";
import { useStore } from "../state/store";
import { ipc } from "../api/ipc";
import {
  ActionButton, Confirm, ItemList, ItemRow, Meta, MetaRow, PageHead, SectionHead, Select, Status, TextInput,
} from "../components/ui";
import { LoadError, SignedIn } from "../components/SignIn";
import { steamKey, useLoad } from "../hooks/useLoad";
import type { Achievement, Game } from "../api/types";

const FILTERS = ["all", "locked", "unlocked"] as const;
type Filter = (typeof FILTERS)[number];

export function AchievementsPage() {
  const { t } = useStore();
  return (
    <>
      <PageHead title={t("ach.title")} sub={t("ach.sub")} />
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
  const games = useLoad(ipc.achievementGames, `achievement-games/${steamKey(snapshot!)}`);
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
  if (games.error && !games.data) return <LoadError error={games.error} code={games.errorCode} onRetry={() => void games.reload()} />;
  if (!games.data) return <div className="muted icon-line"><span className="spinner" />{t("common.loading")}</div>;

  return (
    <>
      <SectionHead title={t("ach.games")} action={games.loading && <span className="spinner" title={t("common.loading")} />} />
      <div className="filters">
        <TextInput className="search" value={search} onChange={setSearch} placeholder={t("library.search")} spellCheck={false} />
      </div>
      <div className="item-list">
        <div className="item-list-head pick-head"><span /><span className="muted">{t("list.games", { n: list.length })}</span></div>
        {list.length ? list.map((g) => (
          <div key={g.appid} className="pick-row" role="button" tabIndex={0} onClick={() => open(g.appid)}
               onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(g.appid); } }}>
            <span className="item-pic">{g.icon && <img src={g.icon} alt="" loading="lazy" />}</span>
            <div className="item-id">
              <div className="item-name" title={g.name}>{g.name}</div>
              <div className="item-sub">
                {[g.achievements ? t("ach.count", { n: g.achievements }) : "", g.playtime ? t.hours(g.playtime) : t("library.never_played")]
                  .filter(Boolean).join(" · ")}
              </div>
            </div>
          </div>
        )) : <div className="item-list-empty faint">{t("list.empty")}</div>}
      </div>
    </>
  );
}

/** The question before a change, and the change itself on its confirmation. */
interface Ask { title: string; text: string; action: string; danger?: boolean; unlock: string[]; lock: string[] }

function GameAchievements({ game, onBack }: { game: Pick<Game, "appid" | "name">; onBack: () => void }) {
  const { snapshot, t, act, notify } = useStore();
  // Read when the game is opened, not by itself: each read is a "game" started for Steam.
  const loaded = useLoad(() => ipc.achievements(game.appid), `achievements/${steamKey(snapshot!)}/${game.appid}`, { onFocus: false });
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [ask, setAsk] = useState<Ask | null>(null);
  const [busy, setBusy] = useState(false);

  const data = loaded.data;
  const items = data?.achievements ?? [];
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((a) => (filter === "all" || (filter === "unlocked") === a.achieved)
      && (!q || a.name.toLowerCase().includes(q) || a.description.toLowerCase().includes(q) || a.id.toLowerCase() === q));
  }, [items, filter, search]);
  const changeable = (a: Achievement) => !a.protected && !!data?.schema;
  const picked = visible.filter((a) => selected.has(a.id) && changeable(a));

  const run = (unlock: string[], lock: string[]) => {
    setBusy(true);
    void act(() => ipc.setAchievements(game.appid, unlock, lock)).then((v) => {
      setBusy(false);
      if (!v) return;
      // A change answers with the achievements as Steam now has them: shown without asking Steam again.
      loaded.set(v);
      setSelected(new Set());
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

  const toggle = (id: string, on: boolean) => setSelected((s) => {
    const next = new Set(s);
    if (on) next.add(id); else next.delete(id);
    return next;
  });
  const reload = () => { void loaded.reload(); };

  const head = (
    <div className="section-head crumbs">
      <button type="button" className="crumb" disabled={busy} onClick={onBack}>{t("ach.games")}</button>
      <span className="crumb-sep" aria-hidden>›</span>
      <p className="section-title" title={game.name}>{game.name}</p>
      {loaded.loading && loaded.data && <span className="spinner" title={t("common.loading")} />}
    </div>
  );

  if (loaded.error && !data) {
    return <>{head}<LoadError error={loaded.error} code={loaded.errorCode} onRetry={reload} /></>;
  }
  if (!data) return <>{head}<div className="muted icon-line"><span className="spinner" />{t("ach.reading")}</div></>;

  const unlocked = items.filter((a) => a.achieved).length;
  return (
    <>
      {head}
      <div className="card">
        <MetaRow>
          <Meta label={t("ach.total")} value={String(items.length)} />
          <Meta label={t("ach.unlocked")} value={String(unlocked)} />
          <Meta label={t("ach.protected")} value={String(items.filter((a) => a.protected).length)} />
        </MetaRow>
      </div>
      {!data.schema && items.length > 0 && <p className="faint">{t("ach.no_schema")}</p>}

      <div className="filters">
        <TextInput className="search" value={search} onChange={setSearch} placeholder={t("ach.search")} spellCheck={false} />
        <Select value={filter} onChange={setFilter} title={t("library.filter")}
                options={FILTERS.map((f) => ({ value: f, label: t.dyn(`ach.filter.${f}`) }))} />
        <span className="spacer" />
        <span className="filter-actions">
          <ActionButton variant="primary" disabled={busy || !picked.length} onClick={() => askChange(picked, true)}>
            {t("ach.unlock_selected")}
          </ActionButton>
          <ActionButton disabled={busy || !picked.length} onClick={() => askChange(picked, false)}>
            {t("ach.lock_selected")}
          </ActionButton>
        </span>
      </div>
      <ItemList count={visible.length} countText={t("ach.count", { n: visible.length })} selected={picked.length} disabled={busy}
                onSelectAll={(on) => setSelected(on ? new Set(visible.filter(changeable).map((a) => a.id)) : new Set())}>
        {visible.map((a) => (
          <ItemRow key={a.id} checked={selected.has(a.id) && changeable(a)} onCheck={(on) => toggle(a.id, on)}
                   disabled={busy || !changeable(a)} image={a.icon} name={a.name}
                   sub={[
                     a.description,
                     a.hidden ? t("ach.hidden") : "",
                     a.achieved && a.unlock_time ? t("ach.unlocked_at", { date: t.time(a.unlock_time) }) : "",
                   ].filter(Boolean).join(" · ") || a.id}
                   status={a.protected
                     ? <Status state="error" label={t("ach.protected_one")} />
                     : a.achieved ? <Status state="connected" label={t("ach.unlocked_one")} />
                     : <Status state="idle" label={t("ach.locked_one")} />}
                   action={
                     <ActionButton variant="ghost" disabled={busy || !changeable(a)} onClick={() => askChange([a], !a.achieved)}>
                       {a.achieved ? t("ach.lock") : t("ach.unlock")}
                     </ActionButton>
                   } />
        ))}
      </ItemList>

      {ask && (
        <Confirm title={ask.title} text={ask.text} action={ask.action} danger={ask.danger}
                 onCancel={() => setAsk(null)} onConfirm={() => { const a = ask; setAsk(null); run(a.unlock, a.lock); }} />
      )}
    </>
  );
}
