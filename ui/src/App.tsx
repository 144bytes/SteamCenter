import { useEffect, useState } from "react";
import { useStore } from "./state/store";
import { ipc, onQuitRequested } from "./api/ipc";
import { prefetch, steamKey } from "./hooks/useLoad";
import {
  Bookmark, CircleUser, Library, MemoryStick, ScrollText, Settings, ShieldCheck, Trophy, Users, WalletCards,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Busy, Confirm, ICON, Status } from "./components/ui";
import { LibraryPage } from "./pages/LibraryPage";
import { CardsPage } from "./pages/CardsPage";
import { AchievementsPage } from "./pages/AchievementsPage";
import { FriendsPage } from "./pages/FriendsPage";
import { ProfilePage } from "./pages/ProfilePage";
import { WishlistPage } from "./pages/WishlistPage";
import { SecurityPage } from "./pages/SecurityPage";
import { MemoryPage } from "./pages/MemoryPage";
import { SettingsPage } from "./pages/SettingsPage";
import { DiagnosticsPage } from "./pages/DiagnosticsPage";

type Route = "library" | "cards" | "achievements" | "friends" | "profile" | "wishlist" | "security" | "memory" | "settings" | "diagnostics";

const ROUTES: { key: Route; icon: LucideIcon }[] = [
  { key: "library", icon: Library },
  { key: "cards", icon: WalletCards },
  { key: "achievements", icon: Trophy },
  { key: "friends", icon: Users },
  { key: "profile", icon: CircleUser },
  { key: "wishlist", icon: Bookmark },
  { key: "security", icon: ShieldCheck },
  { key: "memory", icon: MemoryStick },
  { key: "settings", icon: Settings },
  { key: "diagnostics", icon: ScrollText },
];

function currentRoute(): Route {
  const raw = window.location.hash.replace(/^#\/?/, "").split("/")[0];
  return (ROUTES.some((r) => r.key === raw) ? raw : ROUTES[0].key) as Route;
}

export function App() {
  const { snapshot, t, toasts } = useStore();
  const [route, setRoute] = useState<Route>(currentRoute);
  const [askQuit, setAskQuit] = useState(false);

  useEffect(() => {
    const onHash = () => setRoute(currentRoute());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  useEffect(() => onQuitRequested(() => setAskQuit(true)), []);

  // The pages' Steam data is read ahead, one after another, once signed in: a page then opens at once.
  const signedIn = snapshot?.account?.expires ? steamKey(snapshot) : "";
  useEffect(() => {
    if (!signedIn) return;
    let alive = true;
    const ahead: [string, () => Promise<unknown>][] = [
      ["library", ipc.library], ["achievement-games", ipc.achievementGames], ["profile", ipc.profile],
      ["friends", ipc.friends], ["wishlist", ipc.wishlist], ["sessions", ipc.sessions],
    ];
    void (async () => {
      for (const [name, load] of ahead) {
        if (!alive) return;
        await prefetch(`${name}/${signedIn}`, load);
        // Spaced out: a few requests now and then, the way a person clicks through pages.
        await new Promise((r) => setTimeout(r, 1500));
      }
    })();
    return () => { alive = false; };
  }, [signedIn]);

  if (!snapshot) {
    return (
      <div className="splash">
        <Busy label={t("common.loading")} />
      </div>
    );
  }

  const account = snapshot.account;

  return (
    <div className="shell">
      <nav className="sidebar">
        <div className="brand">
          <span className="brand-name">{t("app.name")}</span>
        </div>
        <div className="nav" style={{ "--i": ROUTES.findIndex((r) => r.key === route) } as React.CSSProperties}>
          <span className="nav-indicator" aria-hidden="true" />
          {ROUTES.map(({ key, icon: Icon }) => (
            <button key={key} data-route={key} type="button" className={`nav-item${route === key ? " active" : ""}`}
                    aria-current={route === key ? "page" : undefined}
                    onClick={() => { window.location.hash = `#/${key}`; }}>
              <Icon {...ICON} />
              <span>{t(`nav.${key}`)}</span>
            </button>
          ))}
        </div>
        <div className="nav-spacer" />
        <div className="nav-foot">
          {snapshot.signing_in
            ? <Status state="connecting" label={t("account.signing_in")} />
            : !account ? <Status state="idle" label={t("account.signed_out")} />
            : account.expires ? <Status state="connected" label={account.name} />
            : <Status state="error" label={t("account.expired")} />}
        </div>
      </nav>

      <main className="main">
        <div className="page">
          {route === "library" && <LibraryPage />}
          {route === "cards" && <CardsPage />}
          {route === "achievements" && <AchievementsPage />}
          {route === "friends" && <FriendsPage />}
          {route === "profile" && <ProfilePage />}
          {route === "wishlist" && <WishlistPage />}
          {route === "security" && <SecurityPage />}
          {route === "memory" && <MemoryPage />}
          {route === "settings" && <SettingsPage />}
          {route === "diagnostics" && <DiagnosticsPage />}
        </div>
      </main>

      {askQuit && (
        <Confirm title={t("quit.title")} text={t("quit.confirm")} action={t("tray.quit")}
                 onCancel={() => setAskQuit(false)} onConfirm={() => void ipc.quit(true)} />
      )}

      <div className="toasts">
        {toasts.map((toast) => (
          <div key={toast.id} className={`toast ${toast.kind}`}>{toast.text}</div>
        ))}
      </div>
    </div>
  );
}
