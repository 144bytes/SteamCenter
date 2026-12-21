import { useStore } from "../state/store";
import { Status } from "./ui";

/** "Errors: N" at the bottom of the sidebar, nothing when all is well. `errors` - where each one is shown, in the menu's
 *  order: "page", or "page/record" for a card, a row or a tab (`useHashFocus`). A click goes to the first, the next click
 *  to the next one, in a circle. */
export function ErrorCount({ errors }: { errors: string[] }) {
  const { t } = useStore();
  if (!errors.length) return null;
  const next = () => {
    const places = [...new Set(errors)];
    const here = places.indexOf(window.location.hash.replace(/^#\/?/, ""));
    const hash = `#/${places[(here + 1) % places.length]}`;
    // The only one again: the address stays, the record still lights up.
    if (window.location.hash === hash) window.dispatchEvent(new HashChangeEvent("hashchange"));
    else window.location.hash = hash;
  };
  return (
    <button type="button" className="nav-foot-link" onClick={next}>
      <Status tone="err" label={t("nav.errors", { n: errors.length })} />
    </button>
  );
}
