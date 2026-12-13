import { Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { useStore } from "../state/store";
import { ipc } from "../api/ipc";
import { IconButton, RowMenu, Busy, Confirm, ItemList, ItemRow, PageHead, SectionHead, TextInput } from "../components/ui";
import { LoadError, SignedIn } from "../components/SignIn";
import { steamKey, useLoad } from "../hooks/useLoad";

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
  const wishlist = useLoad(ipc.wishlist, `wishlist/${steamKey(snapshot!)}`);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [ask, setAsk] = useState<number[] | null>(null);
  const busy = snapshot!.job !== null;

  const all = wishlist.data ?? [];
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return all.filter((w) => !q || w.name.toLowerCase().includes(q) || String(w.appid) === q);
  }, [all, search]);
  const picked = visible.filter((w) => selected.has(w.appid)).map((w) => w.appid);

  const remove = (appids: number[]) => act(async () => {
    const n = await ipc.removeWishlist(appids);
    setSelected(new Set());
    await wishlist.reload();
    return n;
  }).then((n) => n !== null && notify(t("wishlist.removed", { n }), "ok"));

  const toggle = (appid: number, on: boolean) => setSelected((s) => {
    const next = new Set(s);
    if (on) next.add(appid); else next.delete(appid);
    return next;
  });

  if (wishlist.error && !wishlist.data) return <LoadError error={wishlist.error} code={wishlist.errorCode} onRetry={() => void wishlist.reload()} />;
  if (!wishlist.data) return <Busy label={t("common.loading")} />;

  return (
    <>
      <SectionHead title={t("library.games")} action={wishlist.loading && <Busy quiet label={t("common.loading")} />} />
      <div className="filters">
        <TextInput className="search" value={search} onChange={setSearch} placeholder={t("library.search")} spellCheck={false} />
      </div>
      <ItemList name="wishlist" shows={search} count={visible.length} countText={t("list.games", { n: visible.length })} selected={picked.length} disabled={busy}
                action={<div className="inline-actions">
                  {progress && snapshot!.job === "wishlist" && <span role="status">{t("common.progress", { ...progress })}</span>}
                  <IconButton destructive icon={Trash2} label={t("wishlist.remove_selected")} disabled={busy || !picked.length}
                              onClick={() => setAsk(picked)} />
                </div>}
                onSelectAll={(on) => setSelected(on ? new Set(visible.map((w) => w.appid)) : new Set())}>
        {visible.map((w) => (
          <ItemRow key={w.appid} checked={selected.has(w.appid)} onCheck={(on) => toggle(w.appid, on)} disabled={busy}
                   image={w.image} wide name={w.name} sub={t("wishlist.added", { date: t.date(w.added) })}
                   action={
                     <RowMenu label={t("list.actions")} items={[{ key: "remove", label: t("wishlist.remove"), icon: Trash2, disabled: busy, danger: true }]}
                              onPick={() => setAsk([w.appid])} />
                   } />
        ))}
      </ItemList>

      {ask && (
        <Confirm title={t("wishlist.remove_title")} text={t("wishlist.remove_confirm", { n: ask.length })}
                 action={t("wishlist.remove")} danger
                 onCancel={() => setAsk(null)} onConfirm={() => { const list = ask; setAsk(null); void remove(list); }} />
      )}
    </>
  );
}
