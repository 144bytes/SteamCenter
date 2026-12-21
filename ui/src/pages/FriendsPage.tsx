import { Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { useStore } from "../state/store";
import { ipc } from "../api/ipc";
import { IconButton, RowMenu, Busy, Confirm, ItemList, ItemRow, Meta, MetaRow, PageHead, Select, Status, TextInput } from "../components/ui";
import { SignedIn, SteamLoad } from "../components/SignIn";
import { useLoad } from "../hooks/useLoad";
import { steamKey } from "../state/steamKey";
import type { Person } from "../api/types";

/** "Offline longer than": days. */
const AWAY = ["all", "30", "90", "180", "365", "730"] as const;
type Away = (typeof AWAY)[number];
const DAY = 86400;

export function FriendsPage() {
  const { t } = useStore();
  return (
    <>
      <PageHead title={t("friends.title")} />
      <SignedIn><Friends /></SignedIn>
    </>
  );
}

function Friends() {
  const { snapshot, t, act, notify, progress } = useStore();
  const friends = useLoad(`friends/${steamKey(snapshot!)}`, ipc.friends);
  const [search, setSearch] = useState("");
  const [away, setAway] = useState<Away>("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [ask, setAsk] = useState<Person[] | null>(null);
  const busy = snapshot!.job !== null;
  // "Now" of this visit: the list doesn't reshuffle while it is being looked at.
  const [now] = useState(() => Date.now() / 1000);

  const all = friends.data ?? [];
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = all.filter((f) => (away === "all" || (!f.online && f.last_online > 0 && now - f.last_online > Number(away) * DAY))
      && (!q || f.name.toLowerCase().includes(q) || f.steamid === q));
    // Looking for the long gone: the longest away first.
    return away === "all" ? list : [...list].sort((a, b) => a.last_online - b.last_online);
  }, [all, away, search, now]);
  const picked = visible.filter((f) => selected.has(f.steamid));

  const remove = (list: Person[]) => act(async () => {
    const n = await ipc.removeFriends(list.map((f) => f.steamid));
    setSelected(new Set());
    await friends.reload();
    return n;
  }).then((n) => n !== null && notify(t("friends.removed", { n }), "ok"));

  const toggle = (id: string, on: boolean) => setSelected((s) => {
    const next = new Set(s);
    if (on) next.add(id); else next.delete(id);
    return next;
  });
  /** Days since last online, or why there is no number. */
  const seen = (f: Person) => f.online ? t("friends.online")
    // digits only: the status column of a narrow window has no room for a month's name
    : f.last_online ? t("friends.last_online", { date: new Date(f.last_online * 1000).toLocaleDateString(t.lang === "ru" ? "ru-RU" : "en-GB") })
    : t("friends.unknown");

  if (!friends.data) return <SteamLoad of={friends} />;

  const online = all.filter((f) => f.online).length;
  const longAway = all.filter((f) => !f.online && f.last_online > 0 && now - f.last_online > 365 * DAY).length;

  return (
    <>
      <SteamLoad of={friends} />
      <div className="card">
        <MetaRow big>
          <Meta label={t("friends.total")} value={String(all.length)} />
          <Meta label={t("friends.online_now")} value={String(online)} />
          <Meta label={t("friends.away_year")} value={String(longAway)} />
        </MetaRow>
      </div>

      <div className="filters">
        <TextInput className="search" value={search} onChange={setSearch} placeholder={t("friends.search")}
                   aria-label={t("friends.search")} spellCheck={false} />
        <Select value={away} onChange={setAway} title={t("friends.away")}
                options={AWAY.map((a) => ({ value: a, label: t.dyn(`friends.away.${a}`) }))} />
        {friends.loading && <Busy quiet label={t("common.loading")} />}
      </div>
      <ItemList name="friends" shows={[away, search]} count={visible.length} countText={t("friends.count", { n: visible.length })} selected={picked.length} disabled={busy}
                action={<div className="inline-actions">
                  {progress && snapshot!.job === "friends" && <Busy label={t("common.progress", { ...progress })} />}
                  <IconButton destructive icon={Trash2} label={t("friends.remove_selected")} disabled={busy || !picked.length}
                              onClick={() => setAsk(picked)} />
                </div>}
                onSelectAll={(on) => setSelected(on ? new Set(visible.map((f) => f.steamid)) : new Set())}>
        {visible.map((f) => (
          <ItemRow key={f.steamid} checked={selected.has(f.steamid)} onCheck={(on) => toggle(f.steamid, on)} disabled={busy}
                   image={f.avatar} name={f.name || f.steamid} sub={f.steamid}
                   status={<Status state={f.online ? "connected" : "idle"} label={seen(f)} />}
                   action={
                     <RowMenu label={t("list.actions")} items={[{ key: "remove", label: t("common.delete"), icon: Trash2, disabled: busy, danger: true }]}
                              onPick={() => setAsk([f])} />
                   } />
        ))}
      </ItemList>

      {ask && (
        <Confirm title={t("friends.remove_title")} danger
                 text={ask.length === 1 ? t("friends.remove_one", { name: ask[0].name || ask[0].steamid }) : t("friends.remove_confirm", { n: ask.length })}
                 onCancel={() => setAsk(null)} onConfirm={() => { const list = ask; setAsk(null); void remove(list); }} />
      )}
    </>
  );
}
