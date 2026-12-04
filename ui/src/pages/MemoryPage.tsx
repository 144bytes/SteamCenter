import { useEffect, useState } from "react";
import { useStore } from "../state/store";
import { ipc } from "../api/ipc";
import { ActionButton, PageHead, SectionHead, Select, TextInput } from "../components/ui";
import type { MemScan, ProcessInfo } from "../api/types";

/** A whole number as typed ("1 500" and "1500" alike); null - not one. */
function whole(text: string): number | null {
  const s = text.replace(/\s/g, "");
  return /^-?\d+$/.test(s) ? Number(s) : null;
}

/** An address the way memory tools write it. */
function hex(address: number): string {
  return `0x${address.toString(16).toUpperCase().padStart(12, "0")}`;
}

/** Find a whole number in a running game, narrow the finds down after it changes there, write a new one. */
export function MemoryPage() {
  const { t, act } = useStore();
  const [processes, setProcesses] = useState<ProcessInfo[]>([]);
  const [pid, setPid] = useState("");
  const [value, setValue] = useState("");
  const [newValue, setNewValue] = useState("");
  const [scan, setScan] = useState<MemScan | null>(null);
  const [busy, setBusy] = useState(false);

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
    setBusy(true);
    const r = await act(fn, okText);
    setBusy(false);
    if (r) setScan(r);
  };
  const pick = (v: string) => {
    setPid(v);
    setScan(null);
  };

  const searched = whole(value);
  const written = whole(newValue);
  const current = scan !== null && String(scan.pid) === pid ? scan : null;
  const find = (next: boolean) => {
    if (searched !== null && pid) void run(() => ipc.memScan(Number(pid), searched, next));
  };

  return (
    <>
      <PageHead title={t("memory.title")} sub={t("memory.sub")} />

      <div className="filters">
        <Select value={pid} onChange={pick} title={t("memory.process")}
                options={[{ value: "", label: t("memory.pick") },
                          ...processes.map((p) => ({ value: String(p.pid), label: `${p.name} · ${p.pid}` }))]} />
        <ActionButton disabled={busy} onClick={loadProcesses}>{t("memory.refresh")}</ActionButton>
      </div>
      <div className="filters">
        <TextInput className="pick" value={value} onChange={setValue} placeholder={t("memory.value")}
                   inputMode="numeric" spellCheck={false}
                   onKeyDown={(e) => { if (e.key === "Enter") find(current !== null); }} />
        <ActionButton variant="primary" disabled={busy || !pid || searched === null} onClick={() => find(false)}>
          {t("memory.find")}
        </ActionButton>
        <ActionButton disabled={busy || !current || searched === null} onClick={() => find(true)}>
          {t("memory.next")}
        </ActionButton>
        {busy && <span className="spinner" title={t("common.loading")} />}
      </div>

      {current && <>
        <SectionHead title={t("memory.found", { n: current.found })} />
        {current.finds.length > 0 && (
          <div className="filters">
            <TextInput className="pick" value={newValue} onChange={setNewValue} placeholder={t("memory.new_value")}
                       inputMode="numeric" spellCheck={false} />
          </div>
        )}
        <div className="card">
          {current.found === 0 ? <p className="faint backup-empty">{t("memory.none")}</p>
            : current.finds.length === 0 ? <p className="faint backup-empty">{t("memory.narrow")}</p>
            : current.finds.map((f) => (
              <div key={f.address} className="mem-row">
                <span className="mono">{hex(f.address)}</span>
                <span>{f.value ?? "-"}</span>
                <ActionButton variant="ghost" disabled={busy || written === null}
                              onClick={() => void run(() => ipc.memWrite(current.pid, f.address, written!), t("memory.written"))}>
                  {t("memory.write")}
                </ActionButton>
              </div>
            ))}
        </div>
      </>}
    </>
  );
}
