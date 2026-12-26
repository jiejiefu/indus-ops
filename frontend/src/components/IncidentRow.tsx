import { alertStats } from "../format";
import type { Incident } from "../types";
import { SignalStrip } from "./SignalStrip";

/** 標題去掉開頭重複的設備代號與結尾的情境註記。 */
export function shortTitle(incident: Incident): string {
  const equipment = alertStats(incident).equipment;
  return incident.title.replace(equipment ? `${equipment} ` : "", "").replace("（合成情境）", "");
}

export function IncidentRow({ incident, selected, onClick }: { incident: Incident; selected?: boolean; onClick: () => void }) {
  const stats = alertStats(incident);
  return (
    <button className={`incident-row ${selected ? "selected" : ""}`} onClick={onClick} aria-current={selected || undefined}>
      <span className="row-id">
        <strong>{stats.equipment ?? incident.id}</strong>
        <span>{shortTitle(incident)}</span>
      </span>
      <SignalStrip incident={incident} />
      <span className="row-end">
        <span className="row-count"><b>{stats.alerted}</b>/{stats.total} 窗</span>
        <span className={`status-badge ${incident.status === "open" ? "open" : "reviewed"}`}>{incident.status === "open" ? "待審核" : "已審核"}</span>
      </span>
    </button>
  );
}
