import { Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { useStore } from "../state/store";
import { ipc } from "../api/ipc";
import { IconButton, RowMenu, Busy, Confirm, ItemList, ItemRow, PageHead, TextInput } from "../components/ui";
import { SignedIn, SteamLoad } from "../components/SignIn";
import { useLoad } from "../hooks/useLoad";
import { useSelection } from "../hooks/useSelection";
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
  const [ask, setAsk] = useState<WishItem[] | null>(null);
  const busy = snapshot!.job !== null;

  const all = wishlist.data ?? [];
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return all.filter((w) => !q || w.name.toLowerCase().includes(q) || String(w.appid) === q);
  }, [all, search]);
  const selection = useSelection(visible.map((w) => String(w.appid)));
  const picked = visible.filter((w) => selection.has(String(w.appid)));

  const remove = (list: WishItem[]) => act(async () => {
    const n = await ipc.removeWishlist(list.map((w) => w.appid));
    selection.clear();
    await wishlist.reload();
    return n;
  }).then((n) => n !== null && notify(t("wishlist.removed", { n }), "ok"));

  if (!wishlist.data) return <SteamLoad of={wishlist} />;

  return (
    <>
      <SteamLoad of={wishlist} />
      <div className="card">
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
                  onSelectAll={selection.toggleAll}>
          {visible.map((w) => (
            <ItemRow key={w.appid} checked={selection.has(String(w.appid))} onCheck={() => selection.toggle(String(w.appid))} disabled={busy}
                     image={w.image} wide name={w.name} sub={w.added ? t("wishlist.added", { date: day(w.added * 1000, t.lang) }) : ""}
                     action={
                       <RowMenu label={t("list.actions")} items={[{ key: "remove", label: t("common.delete"), icon: Trash2, disabled: busy, danger: true }]}
                                onPick={() => setAsk([w])} />
                     } />
          ))}
        </ItemList>
      </div>

      {ask && (
        <Confirm title={t("wishlist.remove_title")} text={t("wishlist.remove_confirm", { n: ask.length })}
                 danger
                 onCancel={() => setAsk(null)} onConfirm={() => { const list = ask; setAsk(null); void remove(list); }} />
      )}
    </>
  );
}
