import { dateLabel } from "../format";
import type { Incident } from "../types";

export function IncidentRow({ incident, onClick, selected = false }: { incident: Incident; onClick: () => void; selected?: boolean }) {
  const isOpen = incident.status === "open";
  const report = incident.investigation_report;
  const alerts = Object.values(report?.signal_findings?.model_alerts ?? {}).reduce((total, item) => total + item.window_indexes.length, 0);
  return (
    <button className={`incident-row ${selected ? "selected" : ""}`} onClick={onClick}>
      <div className="incident-copy">
        <strong>{incident.title}</strong>
        <p>{incident.summary}</p>
        <span className="incident-meta">{incident.id.slice(0, 8)} · {dateLabel(incident.created_at)}{alerts > 0 ? ` · ${alerts} 個告警視窗` : ""}</span>
      </div>
      <span className={`status-badge ${isOpen ? "open" : "reviewed"}`}>{isOpen ? "待審核" : "已審核"}</span>
    </button>
  );
}
