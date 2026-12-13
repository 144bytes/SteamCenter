import { RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useStore } from "../state/store";
import { ipc } from "../api/ipc";
import { ActionButton, IconButton, Busy, DataTable, Field, FormFooter, Modal, PageHead, SectionHead, Select, SettingRow, SettingsGroup, TextInput } from "../components/ui";
import type { MemFind, MemScan, ProcessInfo } from "../api/types";

/** A number as typed ("1 500", "2,5" and "2.5" alike); null - not one. */
function number(text: string): string | null {
  const s = text.replace(/\s/g, "");
  return /^-?\d+([.,]\d+)?$/.test(s) ? s : null;
}

/** The kinds a search can look for; "all" - every one but 2-byte numbers at once. */
const KINDS = ["all", "i16", "i32", "i64", "f32", "f64"] as const;
type KindChoice = (typeof KINDS)[number];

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
  const [newValue, setNewValue] = useState("");
  // The find whose value is being changed (its window is open).
  const [editing, setEditing] = useState<MemFind | null>(null);
  const [scan, setScan] = useState<MemScan | null>(null);
  const [busy, setBusy] = useState(false);
  // Every search, write and choice of process bumps it: a reading asked before it is stale.
  const generation = useRef(0);

  const loadProcesses = () => {
    void act(() => ipc.memProcesses()).then((list) => {
      if (!list) return;
      setProcesses(list);
      // The program chosen before may have exited.
      setPid((cur) => (list.some((p) => String(p.pid) === cur) ? cur : ""));
    });
  };
  useEffect(loadProcesses, [act]);

  const run = async (fn: () => Promise<MemScan>, okText?: string) => {
    generation.current++;
    setBusy(true);
    const r = await act(fn, okText);
    setBusy(false);
    if (r) setScan(r);
    return !!r;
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
  const written = number(newValue);
  const current = scan !== null && String(scan.pid) === pid ? scan : null;

  // The shown values follow the game: read again while they are on screen. A failed reading is left to the next
  // search to report (the game has exited).
  const watched = current && current.finds.length > 0 && !busy ? current.pid : null;
  useEffect(() => {
    if (watched === null) return;
    const timer = window.setInterval(() => {
      const asked = generation.current;
      ipc.memValues(watched).then((r) => { if (generation.current === asked) setScan(r); }, () => {});
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [watched]);
  // Every search (a new one, or the next narrowing) brings new finds.
  const find = (next: boolean) => {
    if (searched !== null && pid) void run(() => ipc.memScan(Number(pid), searched, kind === "all" ? null : kind, next));
  };

  const save = () => {
    if (!current || !editing || written === null || busy) return;
    const at = editing;
    void run(() => ipc.memWrite(current.pid, at.address, at.kind, written), t("memory.written"))
      .then((ok) => { if (ok) setEditing(null); });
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
            <IconButton icon={RefreshCw} disabled={busy} onClick={loadProcesses} label={t("memory.refresh")} />
          </SettingRow>
          <SettingRow label={t("memory.kind")}>
            <Select value={kind} onChange={pickKind} title={t("memory.kind")}
                    options={KINDS.map((k) => ({ value: k, label: t.dyn(`memory.kind.${k}`) }))} />
          </SettingRow>
          <SettingRow label={t("memory.value")}>
            <TextInput className="pick" value={value} onChange={setValue} title={t("memory.value")}
                       inputMode="decimal" spellCheck={false}
                       onKeyDown={(e) => { if (e.key === "Enter") find(current !== null); }} />
          </SettingRow>
        </SettingsGroup>
        <div className="card-actions">
          {busy && <Busy quiet label={t("common.loading")} />}
          <ActionButton disabled={busy || !current || searched === null} onClick={() => find(true)}>
            {t("memory.next")}
          </ActionButton>
          <ActionButton variant="primary" disabled={busy || !pid || searched === null} onClick={() => find(false)}>
            {t("memory.find")}
          </ActionButton>
        </div>
      </div>

      {current && <>
        <SectionHead title={t("memory.found", { n: current.found })} />
        <DataTable name="memory" shows={[current.pid, current.found]} rows={current.finds}
                   empty={current.found === 0 ? t("memory.none") : t("memory.narrow")} columns={[
          { key: "address", label: t("memory.col_address"), className: "mono", render: (f) => hex(f.address) },
          { key: "kind", label: t("memory.col_kind"), width: 120, render: (f) => t.dyn(`memory.kind.${f.kind}`) },
          { key: "value", label: t("memory.col_value"), align: "right", width: 200, render: (f) => f.value ?? "-" },
        ]} rowKey={(f) => `${f.address}:${f.kind}`} actions={(f) => ({ main: {
          label: t("memory.write"), disabled: busy,
          onClick: () => { setEditing(f); setNewValue(f.value ?? ""); },
        } })} />
      </>}

      {current && editing && (
        <Modal title={t("memory.write_title")} onClose={() => setEditing(null)} footer={
          <FormFooter onCancel={() => setEditing(null)} onConfirm={save} busy={busy} disabled={written === null}
                      label={t("memory.write")} />
        }>
          <Field label={t("memory.new_value")} hint={`${hex(editing.address)} · ${t.dyn(`memory.kind.${editing.kind}`)}`}>
            <TextInput value={newValue} onChange={setNewValue} inputMode="decimal" spellCheck={false} autoFocus
                       onKeyDown={(e) => { if (e.key === "Enter") save(); }} />
          </Field>
        </Modal>
      )}
    </>
  );
}
