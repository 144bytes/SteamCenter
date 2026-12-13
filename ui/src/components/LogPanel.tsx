import { useState } from "react";
import { useLogs, useStore } from "../state/store";
import { ActionButton, SectionHead, Select, Switch } from "./ui";
import { useAutoScroll } from "../hooks/useAutoScroll";
import { useRise } from "../hooks/useRise";

const LEVELS = ["ALL", "INFO", "WARNING", "ERROR"] as const;

export function LogPanel({ modules = false }: { modules?: boolean }) {
  const { t } = useStore();
  const { logs, clearLogs } = useLogs();
  const [level, setLevel] = useState<(typeof LEVELS)[number]>("ALL");
  const [autoscroll, setAutoscroll] = useState(true);

  const [module, choose] = useState("");
  const names = modules ? [...new Set(logs.map(line => line.module).filter(Boolean))].sort() : [];
  const selected = modules && names.includes(module) ? module : "";
  // A level shows its own lines; "WARNING" shows errors too.
  const visible = logs.filter(line =>
    (!selected || line.module === selected) &&
    (level === "ALL" || line.level === level || (level === "WARNING" && line.level === "ERROR"))
  );
  // The last line, not the count: once the log is full the count stays the same.
  const ref = useAutoScroll<HTMLDivElement>(visible[visible.length - 1], autoscroll);
  const lines = useRise("log", level + selected, visible.length > 0);

  return (
    <>
      <SectionHead title={t("diag.logs")} />
      <div className="filters">
        {modules && <Select value={selected} title={t("diag.module")} onChange={choose}
          options={[{ value: "", label: t("diag.module") }, ...names.map(value => ({ value, label: value }))]} />}
        <Select value={level} title={t("diag.level")} onChange={setLevel}
                options={LEVELS.map((l) => ({ value: l, label: `${t("diag.level")}: ${t(`diag.level.${l}`)}` }))} />
        <Switch checked={autoscroll} onChange={setAutoscroll} label={t("diag.autoscroll")} />
        <span className="spacer" />
        <ActionButton onClick={() => { choose(""); clearLogs(); }}>{t("diag.clear")}</ActionButton>
      </div>
      <div className="log-view" ref={ref}>
        <div className={lines.rise} key={lines.key}>
          {visible.map((line) => (
            <div className={`log-line ${line.level}`} key={line.id}>
              <span className="log-ts">{line.ts} </span>
              {line.module && <span className="log-mod">[{line.module}] </span>}
              {line.message}
            </div>
          ))}
        </div>
        {!visible.length && <div className="faint">-</div>}
      </div>
    </>
  );
}
