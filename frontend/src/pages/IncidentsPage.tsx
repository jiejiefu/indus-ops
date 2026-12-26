import { IncidentRow } from "../components/IncidentRow";
import { IncidentDetail } from "../components/IncidentDetail";
import { EmptyState } from "../components/EmptyState";
import type { Connection, Incident } from "../types";

export function IncidentsPage({
  refresh,
  filteredIncidents,
  statusFilter,
  setStatusFilter,
  incidentQuery,
  setIncidentQuery,
  selectedId,
  setSelectedId,
  selected,
  connection,
  reviewNote,
  setReviewNote,
  reviewing,
  submitReview,
}: {
  refresh: () => Promise<void>;
  filteredIncidents: Incident[];
  statusFilter: "all" | "open" | "reviewed";
  setStatusFilter: (value: "all" | "open" | "reviewed") => void;
  incidentQuery: string;
  setIncidentQuery: (value: string) => void;
  selectedId: string | null;
  setSelectedId: (id: string) => void;
  selected: Incident | null;
  connection: Connection;
  reviewNote: string;
  setReviewNote: (value: string) => void;
  reviewing: boolean;
  submitReview: (disposition: "confirmed" | "false_positive" | "needs_more_data") => void;
}) {
  // 窄螢幕時詳情在清單下方，點選後直接捲過去。
  function open(id: string) {
    setSelectedId(id);
    if (window.matchMedia("(max-width: 1100px)").matches) document.querySelector(".detail-panel")?.scrollIntoView();
  }

  return (
    <>
      <section className="page-heading">
        <div>
          <h1>事件調查紀錄</h1>
          <p>挑一個事件，看哪一段訊號異常、依據什麼文件，然後做出判定。</p>
        </div>
        <button className="btn-secondary" onClick={() => void refresh()}>重新整理</button>
      </section>
      <div className="incidents-layout">
        <section className="panel queue-panel">
          <div className="panel-header">
            <h2>事件清單（{filteredIncidents.length}）</h2>
            <div className="segmented" role="group" aria-label="事件狀態篩選">
              {([["all", "全部"], ["open", "待審"], ["reviewed", "已審"]] as const).map(([key, label]) => (
                <button key={key} className={statusFilter === key ? "active" : ""} onClick={() => setStatusFilter(key)}>{label}</button>
              ))}
            </div>
          </div>
          <input className="queue-search" value={incidentQuery} onChange={(e) => setIncidentQuery(e.target.value)} placeholder="搜尋標題、摘要或 ID" aria-label="篩選事件" />
          <div className="queue-scroll">
            {filteredIncidents.length === 0 ? (
              <EmptyState title="沒有符合條件的事件" text="切換狀態篩選或清除關鍵字。" />
            ) : (
              filteredIncidents.map((incident) => (
                <IncidentRow key={incident.id} incident={incident} onClick={() => open(incident.id)} selected={incident.id === selectedId} />
              ))
            )}
          </div>
        </section>

        <section className="panel detail-panel">
          {!selected ? (
            <EmptyState title={selectedId ? "載入事件資料…" : "選擇一筆事件"} text="左側點選事件即可檢視完整分析證據與審核紀錄。" />
          ) : (
            <IncidentDetail key={selected.id} incident={selected} connection={connection} reviewNote={reviewNote} setReviewNote={setReviewNote} reviewing={reviewing} submitReview={submitReview} />
          )}
        </section>
      </div>
    </>
  );
}
