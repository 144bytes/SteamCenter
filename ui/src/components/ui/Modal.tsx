import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { X } from "lucide-react";
import { ActionButton } from "./Button";
import { ICON } from "./icons";
import { useStore } from "../../state/store";
import type { ButtonVariant } from "./Button";

// The windows open right now, newest last: Esc closes only the top one.
const openWindows: object[] = [];

/** Never closes on a click beside it (a stray click would lose what was typed): only on Cancel, × and Esc. */
export function Modal({ title, onClose, children, footer, wide, compact }: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  /** Tables (history, console): a window as wide as the app allows. */
  wide?: boolean;
  /** A short question: a small window without ×, so its footer must offer a way out. */
  compact?: boolean;
}) {
  const { t } = useStore();
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const me = {};
    openWindows.push(me);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || openWindows[openWindows.length - 1] !== me) return;
      e.stopPropagation();
      close.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      openWindows.splice(openWindows.indexOf(me), 1);
    };
  }, []);

  return (
    <div className="overlay">
      <div className={`modal${wide ? " wide" : ""}${compact ? " compact" : ""}`} role="dialog" aria-modal="true">
        <div className="modal-head">
          <span className="modal-title" data-tip={title}>{title}</span>
          {!compact && (
            <ActionButton variant="icon" onClick={onClose}
                          aria-label={t("common.close")} title={t("common.close")}>
              <X {...ICON} />
            </ActionButton>
          )}
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function FormFooter({ onCancel, onConfirm, busy, disabled, label, variant = "primary", left }: {
  onCancel: () => void;
  onConfirm: () => void;
  busy?: boolean;
  /** The form is not ready yet (a required field is empty). */
  disabled?: boolean;
  label?: string;
  variant?: ButtonVariant;
  /** At the far left: what changes the window itself ("More settings"), never a command on the record. */
  left?: ReactNode;
}) {
  const { t } = useStore();
  return (
    <>
      {left && <span className="left">{left}</span>}
      <ActionButton variant="outline" onClick={onCancel}>{t("common.cancel")}</ActionButton>
      <ActionButton variant={variant} onClick={onConfirm} disabled={busy || disabled}>
        {label ?? t("common.save")}
      </ActionButton>
    </>
  );
}

/** Without a title and an action - a delete confirmation. `children` - what the question needs beside it. */
export function Confirm({ text, title, action, danger, onCancel, onConfirm, children }: {
  text: string; title?: string; action?: string; danger?: boolean;
  onCancel: () => void; onConfirm: () => void;
  children?: ReactNode;
}) {
  const { t } = useStore();
  return (
    <Modal compact title={title ?? t("common.delete")} onClose={onCancel} footer={
      <FormFooter onCancel={onCancel} onConfirm={onConfirm} label={action ?? t("common.delete")}
                  variant={danger || !action ? "danger" : "primary"} />
    }>
      <p className="field">{text}</p>
      {children}
    </Modal>
  );
}
