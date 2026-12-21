import { Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { useStore } from "../state/store";
import { ipc } from "../api/ipc";
import { IconButton, RowMenu, Busy, Confirm, ItemList, ItemRow, PageHead, TextInput } from "../components/ui";
import { SignedIn, SteamLoad } from "../components/SignIn";
import { useLoad } from "../hooks/useLoad";
import { day } from "../i18n/format";
import { steamKey } from "../state/steamKey";
import type { WishItem } from "../api/types";

export function WishlistPage() {
  const { t } = useStore();
  return (
    <>
      <PageHead title={t("wishlist.title")} />
      <SignedIn><Wishlist /></SignedIn>
    </>
  );
}

function Wishlist() {
  const { snapshot, t, act, notify, progress } = useStore();
  const wishlist = useLoad(`wishlist/${steamKey(snapshot!)}`, ipc.wishlist);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [ask, setAsk] = useState<WishItem[] | null>(null);
  const busy = snapshot!.job !== null;

  const all = wishlist.data ?? [];
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return all.filter((w) => !q || w.name.toLowerCase().includes(q) || String(w.appid) === q);
  }, [all, search]);
  const picked = visible.filter((w) => selected.has(w.appid));

  const remove = (list: WishItem[]) => act(async () => {
    const n = await ipc.removeWishlist(list.map((w) => w.appid));
    setSelected(new Set());
    await wishlist.reload();
    return n;
  }).then((n) => n !== null && notify(t("wishlist.removed", { n }), "ok"));

  const toggle = (appid: number, on: boolean) => setSelected((s) => {
    const next = new Set(s);
    if (on) next.add(appid); else next.delete(appid);
    return next;
  });

  if (!wishlist.data) return <SteamLoad of={wishlist} />;

  return (
    <>
      <SteamLoad of={wishlist} />
      <div className="filters">
        <TextInput className="search" value={search} onChange={setSearch} placeholder={t("library.search")}
                   aria-label={t("library.search")} spellCheck={false} />
        {wishlist.loading && <Busy quiet label={t("common.loading")} />}
      </div>
      <ItemList name="wishlist" shows={search} count={visible.length} countText={t("list.games", { n: visible.length })} selected={picked.length} disabled={busy}
                action={<div className="inline-actions">
                  {progress && snapshot!.job === "wishlist" && <Busy label={t("common.progress", { ...progress })} />}
                  <IconButton destructive icon={Trash2} label={t("wishlist.remove_selected")} disabled={busy || !picked.length}
                              onClick={() => setAsk(picked)} />
                </div>}
                onSelectAll={(on) => setSelected(on ? new Set(visible.map((w) => w.appid)) : new Set())}>
        {visible.map((w) => (
          <ItemRow key={w.appid} checked={selected.has(w.appid)} onCheck={(on) => toggle(w.appid, on)} disabled={busy}
                   image={w.image} wide name={w.name} sub={w.added ? t("wishlist.added", { date: day(w.added * 1000, t.lang) }) : ""}
                   action={
                     <RowMenu label={t("list.actions")} items={[{ key: "remove", label: t("common.delete"), icon: Trash2, disabled: busy, danger: true }]}
                              onPick={() => setAsk([w])} />
                   } />
        ))}
      </ItemList>

      {ask && (
        <Confirm title={t("wishlist.remove_title")} text={t("wishlist.remove_confirm", { n: ask.length })}
                 danger
                 onCancel={() => setAsk(null)} onConfirm={() => { const list = ask; setAsk(null); void remove(list); }} />
      )}
    </>
  );
}
