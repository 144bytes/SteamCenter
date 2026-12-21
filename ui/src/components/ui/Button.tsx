import { useLayoutEffect, useRef } from "react";
import type { ButtonHTMLAttributes, RefObject } from "react";
import type { LucideIcon } from "lucide-react";
import { ICON } from "./icons";

/** `ghost` and `ghost-danger`: text actions without a frame. The rest are framed buttons. */
export type ButtonVariant =
  | "primary" | "secondary" | "outline" | "ghost" | "ghost-danger" | "danger" | "icon";

type ButtonLook = {
  variant?: ButtonVariant;
  /** Each size has one height; the width follows the label. */
  size?: "md" | "sm";
  /** For `icon`: no frame and a faint colour, like the × of a window. */
  quiet?: boolean;
  /** A Lucide icon before the label. */
  icon?: LucideIcon;
  /** A Lucide icon after the label (an arrow on the way forward). */
  iconEnd?: LucideIcon;
};

export function ActionButton({ variant = "secondary", size = "md", quiet, icon: Icon, iconEnd: IconEnd, className,
                               children, title, ...rest }: ButtonLook & ButtonHTMLAttributes<HTMLButtonElement>) {
  // The label is also the tooltip: in a build a label that doesn't fit is cut with an ellipsis.
  const label = typeof children === "string" ? children : undefined;
  const cls = ["ab", variant, size === "sm" && "sm", quiet && "ghost", className].filter(Boolean).join(" ");
  const ref = useRef<HTMLButtonElement>(null);
  useLabelFits(ref, label);
  return (
    <button ref={ref} type="button" className={cls} data-tip={title ?? label}
            aria-label={label === undefined ? title : undefined} {...rest}>
      {Icon && <Icon {...ICON} />}
      {label !== undefined ? <span>{label}</span> : children}
      {IconEnd && <IconEnd {...ICON} />}
    </button>
  );
}

/** A label that doesn't fit is a mistake in the label: in development and the demo the button gets a red frame and
 *  says so in the console; a build leaves this out. */
function useLabelFits(ref: RefObject<HTMLButtonElement>, label: string | undefined) {
  useLayoutEffect(() => {
    const button = ref.current;
    if (!import.meta.env.DEV || !button) return;
    const check = () => {
      const words = button.querySelector<HTMLElement>(":scope > span");
      const cut = button.scrollWidth > button.clientWidth || (!!words && words.scrollWidth > words.clientWidth);
      if (cut && !("overflow" in button.dataset)) {
        console.error(`ActionButton: the label does not fit: "${label ?? button.textContent ?? ""}"`);
      }
      if (cut) button.dataset.overflow = "";
      else delete button.dataset.overflow;
    };
    check();
    // Measured again once the fonts are in and whenever the button's room changes (a narrow window).
    void document.fonts.ready.then(check);
    const watch = new ResizeObserver(check);
    watch.observe(button);
    return () => watch.disconnect();
  }, [ref, label]);
}
