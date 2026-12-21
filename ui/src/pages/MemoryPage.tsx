import { useEffect, useRef, useState } from "react";
import { useStore } from "../state/store";
import { ipc } from "../api/ipc";
import { ActionButton, Busy, DataTable, Field, FormError, FormFooter, Modal, NoValue, PageHead, SectionHead, Select, SettingRow, SettingsGroup, TextInput } from "../components/ui";
import { useEnter } from "../hooks/useEnter";
import { useSubmit } from "../hooks/useSubmit";
import type { Msg } from "../i18n";
import type { MemFind, MemScan, ProcessInfo } from "../api/types";

/** A number as typed ("1 500", "2,5" and "2.5" alike); null - not one. */
function number(text: string): string | null {
  const s = text.replace(/\s/g, "");
  return /^-?\d+([.,]\d+)?$/.test(s) ? s : null;
}

/** The kinds a search can look for; "all" - every one but 2-byte numbers at once. */
const KINDS = ["all", "i16", "i32", "i64", "f32", "f64"] as const;
type KindChoice = (typeof KINDS)[number];

const BITS: Partial<Record<KindChoice, number>> = { i16: 16, i32: 32, i64: 64 };

/** Why `kind` can't hold the number, with the range it can; the backend refuses in the same words. */
function misfit(text: string, kind: KindChoice): Msg | null {
  const bits = BITS[kind];
  if (bits) {
    const end = 2n ** BigInt(bits - 1);
    if (/^-?\d+$/.test(text) && BigInt(text) >= -end && BigInt(text) < end) return null;
    return { code: "err.mem_whole", params: { min: -end, max: end - 1n } };
  }
  if (kind !== "f32" || Number.isFinite(Math.fround(Number(text.replace(",", "."))))) return null;
  return { code: "err.mem_range", params: { min: "-3.4e38", max: "3.4e38" } };
}

/** How often the shown finds are read again: the game changes them on its own. */
const REFRESH_MS = 1000;

/** An address the way memory tools write it. */
function hex(address: number): string {
  return `0x${address.toString(16).toUpperCase().padStart(12, "0")}`;
}

/** Find a number in a running game, narrow the finds down after it changes there, write a new one. */
export function MemoryPage() {
  const { t, act } = useStore();
  const [processes, setProcesses] = useState<ProcessInfo[]>([]);
  const [pid, setPid] = useState("");
  const [value, setValue] = useState("");
  const [kind, setKind] = useState<KindChoice>("all");
  // The find whose value is being changed (its window is open).
  const [editing, setEditing] = useState<MemFind | null>(null);
  const [scan, setScan] = useState<MemScan | null>(null);
  const { busy, run: submit } = useSubmit();
  // Every search, write and choice of process bumps it: a reading asked before it is stale.
  const generation = useRef(0);

  // Read on every visit to the page: a game started meanwhile shows up.
  useEffect(() => {
    void act(() => ipc.memProcesses()).then((list) => { if (list) setProcesses(list); });
  }, [act]);

  const run = async (fn: () => Promise<MemScan>, okText?: string) => {
    generation.current++;
    await submit(async () => {
      const r = await act(fn, okText);
      if (r) setScan(r);
    });
  };
  const pick = (v: string) => {
    generation.current++;
    setPid(v);
    setScan(null);
  };
  // Another kind: the next search starts anew.
  const pickKind = (k: KindChoice) => {
    setKind(k);
    setScan(null);
  };

  const searched = number(value);
  const refusal = searched === null ? null : misfit(searched, kind);
  const ready = searched !== null && !refusal;
  const current = scan !== null && String(scan.pid) === pid ? scan : null;

  // The shown values follow the game: read again while they are on screen (not while the window is hidden). A failed
  // reading is left to the next search to report (the game has exited).
  const watched = current && current.finds.length > 0 && !busy ? current.pid : null;
  useEffect(() => {
    if (watched === null) return;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      const asked = generation.current;
      ipc.memValues(watched).then((r) => { if (generation.current === asked) setScan(r); }, () => {});
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [watched]);
  // Every search (a new one, or the next narrowing) brings new finds.
  const find = (next: boolean) => {
    if (ready && pid) void run(() => ipc.memScan(Number(pid), searched, kind === "all" ? null : kind, next));
  };

  return (
    <>
      <PageHead title={t("memory.title")} />

      <div className="card">
        <SettingsGroup>
          <SettingRow label={t("memory.process")}>
            <Select value={pid} onChange={pick} title={t("memory.process")}
                    options={[{ value: "", label: t("memory.pick") },
                              ...processes.map((p) => ({ value: String(p.pid), label: `${p.name} · ${p.pid}` }))]} />
          </SettingRow>
          <SettingRow label={t("memory.kind")}>
            <Select value={kind} onChange={pickKind} title={t("memory.kind")}
                    options={KINDS.map((k) => ({ value: k, label: t.dyn(`memory.kind.${k}`) }))} />
          </SettingRow>
          <SettingRow label={t("memory.value")} hint={refusal && t.msg(refusal)}>
            <TextInput className="pick" value={value} onChange={setValue} aria-label={t("memory.value")}
                       inputMode="decimal" spellCheck={false}
                       onKeyDown={(e) => { if (e.key === "Enter") find(current !== null); }} />
          </SettingRow>
        </SettingsGroup>
        <div className="card-actions">
          {busy && <Busy quiet label={t("common.loading")} />}
          <ActionButton disabled={busy || !current || !ready} onClick={() => find(true)}>
            {t("memory.next")}
          </ActionButton>
          <ActionButton variant="primary" disabled={busy || !pid || !ready} onClick={() => find(false)}>
            {t("memory.find")}
          </ActionButton>
        </div>
      </div>

      {current && (
        <div className="card">
          <SectionHead title={t("memory.found", { n: current.found })} />
          <DataTable name="memory" shows={[current.pid, current.found]} rows={current.finds}
                     empty={current.found === 0 ? t("memory.none") : t("memory.narrow")} columns={[
            { key: "address", label: t("memory.col_address"), className: "mono", render: (f) => hex(f.address) },
            { key: "kind", label: t("memory.col_kind"), width: 120, render: (f) => t.dyn(`memory.kind.${f.kind}`) },
            { key: "value", label: t("memory.col_value"), align: "right", width: 200, render: (f) => f.value ?? <NoValue /> },
          ]} rowKey={(f) => `${f.address}:${f.kind}`} actions={(f) => ({ main: {
            label: t("memory.write"), disabled: busy,
            onClick: () => setEditing(f),
          } })} />
        </div>
      )}

      {current && editing && (
        <WriteModal pid={current.pid} find={editing} onClose={() => setEditing(null)}
                    onWritten={(r) => { generation.current++; setScan(r); }} />
      )}
    </>
  );
}

function WriteModal({ pid, find, onClose, onWritten }: {
  pid: number; find: MemFind; onClose: () => void; onWritten: (scan: MemScan) => void;
}) {
  const { t, notify } = useStore();
  const [value, setValue] = useState(find.value ?? "");
  const { busy, error, run, refuse } = useSubmit();
  const written = number(value);

  const save = async () => {
    if (written === null || busy) return;
    const refusal = misfit(written, find.kind);
    if (refusal) {
      refuse(t.msg(refusal));
      return;
    }
    if (await run(async () => onWritten(await ipc.memWrite(pid, find.address, find.kind, written)))) {
      notify(t("memory.written"), "ok");
      onClose();
    }
  };
  useEnter(() => void save());

  return (
    <Modal title={t("memory.write_title")} onClose={onClose} footer={
      <FormFooter onCancel={onClose} onConfirm={() => void save()} busy={busy} disabled={written === null}
                  label={t("memory.write")} />
    }>
      <Field label={t("memory.new_value")}
             hint={<><span className="mono">{hex(find.address)}</span> · {t.dyn(`memory.kind.${find.kind}`)}</>}>
        <TextInput value={value} onChange={setValue} inputMode="decimal" spellCheck={false} autoFocus />
      </Field>
      <FormError message={error} />
    </Modal>
  );
}
