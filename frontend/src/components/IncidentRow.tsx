import { alertStats, dateLabel } from "../format";
import type { Incident } from "../types";

export function IncidentRow({ incident, onClick, selected = false }: { incident: Incident; onClick: () => void; selected?: boolean }) {
  const isOpen = incident.status === "open";
  const stats = alertStats(incident);
  return (
    <button className={`incident-row ${selected ? "selected" : ""}`} onClick={onClick}>
      <div className="incident-copy">
        <strong>{incident.title}</strong>
        <p>{incident.summary}</p>
        <span className="incident-meta">{incident.id.slice(0, 8)} · {dateLabel(incident.created_at)}{stats.total > 0 ? ` · 告警 ${stats.alerted}/${stats.total} 窗` : ""}</span>
      </div>
      <span className={`status-badge ${isOpen ? "open" : "reviewed"}`}>{isOpen ? "待審核" : "已審核"}</span>
    </button>
  );
}
