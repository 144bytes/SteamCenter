import { useState } from "react";
import type { ReactNode } from "react";
import { ipc } from "../api/ipc";
import { useStore } from "../state/store";
import { ActionButton, Busy, SectionHead } from "./ui";
import { LoadError } from "./LoadError";
import type { Loaded } from "../hooks/useLoad";
import { TokenModal } from "./modals";

/** "Sign in with Steam" and "Paste a token": the two ways in, wherever the app asks for a sign-in. The primary one
 *  is last in a row and first in a column (`column`). */
export function SignInButtons({ column }: { column?: boolean }) {
  const { snapshot, t, act } = useStore();
  const [token, setToken] = useState(false);
  const waiting = snapshot?.signing_in ?? false;
  const primary = (
    <ActionButton variant="primary" className="wide" disabled={waiting} onClick={() => void act(() => ipc.signIn())}>
      {waiting ? t("account.waiting") : t("account.sign_in")}
    </ActionButton>
  );
  const paste = <ActionButton onClick={() => setToken(true)}>{t("account.paste_token")}</ActionButton>;
  return (
    <>
      {column ? primary : paste}
      {column ? paste : primary}
      {token && <TokenModal onClose={() => setToken(false)} />}
    </>
  );
}

/** Steam data being read for the first time (`label`), or why it could not be read - with the way in when Steam no
 *  longer takes the sign-in. Nothing once it is there and the last read went well. */
export function SteamLoad({ of, label }: { of: Omit<Loaded<unknown>, "set">; label?: string }) {
  const { t } = useStore();
  if (!of.data && !of.error) return <Busy label={label ?? t("common.loading")} />;
  return <LoadError of={of}>{of.errorCode === "err.session_expired" && <SignInButtons />}</LoadError>;
}

/** The card that asks for a sign-in: the first one, or again for the account named under the title. */
export function SignInCard() {
  const { snapshot, t } = useStore();
  const account = snapshot?.account;
  return (
    <div className="card">
      <SectionHead title={account ? t("account.expired_title") : t("account.sign_in_title")} sub={account?.name} />
      <div className="card-actions"><SignInButtons /></div>
    </div>
  );
}

/** A page about the account shows its content only while the account is signed in; otherwise - the way to sign in. */
export function SignedIn({ children }: { children: ReactNode }) {
  const { snapshot } = useStore();
  return snapshot?.account?.expires ? <>{children}</> : <SignInCard />;
}
