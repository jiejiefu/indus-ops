import { AnalysisCharts } from "./AnalysisCharts";
import { useState } from "react";
import { AGENT_HYPOTHESES_BY_INCIDENT, DEFAULT_BEARING_HYPOTHESES, EXTRA_DEMO_INCIDENTS } from "../demo-cases";
import demoSnapshot from "../demo-data.json";
import { alertStats, modelLabel, dateLabel, shortHash, downloadFile, incidentToMarkdown, featureSetLabel, DISPOSITION_NAMES } from "../format";
import { SignalStrip } from "./SignalStrip";
import { CitationCard } from "../components/CitationCard";
import { Evidence } from "../components/Evidence";
import type { Connection, Incident } from "../types";

const PANES = [["signal", "訊號與圖表"], ["evidence", "證據追溯"], ["inquiry", "排查與引用"], ["review", "工程師審核"]] as const;

const DRIFT_TYPES: Record<string, string> = {
  stable: "沒有明顯持續偏移",
  half_order_change: "半倍轉頻增加（可檢查鬆動或摩擦）",
  first_order_change: "一倍轉頻增加（可檢查不平衡）",
  second_order_change: "二倍轉頻增加（可檢查不對中）",
  transient: "偶發瞬時事件",
  condition_change: "操作工況改變（主頻移動）",
  sensor_bias: "感測器零點偏移",
  high_frequency_change: "高頻或衝擊成分改變",
  low_frequency_change: "低頻振幅改變",
  proportional_scaling: "整體振幅等比例改變",
};

export function IncidentDetail({
  incident,
  connection,
  reviewNote,
  setReviewNote,
  reviewing,
  submitReview,
}: {
  incident: Incident;
  connection: Connection;
  reviewNote: string;
  setReviewNote: (value: string) => void;
  reviewing: boolean;
  submitReview: (disposition: "confirmed" | "false_positive" | "needs_more_data") => void;
}) {
  const [pane, setPane] = useState<(typeof PANES)[number][0]>("signal");
  const report = incident.investigation_report;
  const stats = alertStats(incident);
  const evidence = report?.analysis_evidence;
  const findings = report?.signal_findings;
  // 手寫假設只屬於展示案例；真實事件不得套用。
  const hypotheses =
    AGENT_HYPOTHESES_BY_INCIDENT[incident.id] ??
    (demoSnapshot.incidents[0]?.id === incident.id ? DEFAULT_BEARING_HYPOTHESES : undefined);
  const modelAlerts = Object.entries(findings?.model_alerts ?? {});
  const [activeWindow, setActiveWindow] = useState<number | null>(null);
  return (
    <div className="detail-content">
      <div className="detail-header">
        <div>
          <h2>{incident.title}</h2>
          <div className="detail-subline">
            <span className={`status-badge ${incident.status === "open" ? "open" : "reviewed"}`}>{incident.status === "open" ? "待審核" : "已審核"}</span>
            <span className="mono">{incident.id}</span>
            <span>{dateLabel(incident.created_at)}</span>
          </div>
        </div>
        <div className="export-actions">
          <button className="btn-link" onClick={() => downloadFile(`incident-${incident.id.slice(0, 8)}.json`, JSON.stringify(incident, null, 2), "application/json")}>匯出 JSON</button>
          <button className="btn-link" onClick={() => downloadFile(`incident-${incident.id.slice(0, 8)}.md`, incidentToMarkdown(incident), "text/markdown;charset=utf-8")}>匯出 Markdown</button>
        </div>
      </div>

      <p className="detail-facts">
        <strong>{stats.total} 個視窗有 {stats.alerted} 個告警</strong>，{stats.agreed} 個有多模型同意。
        {incident.status === "open" ? "下一步：工程師確認，根因尚未判定。" : "已完成工程師審核。"}
      </p>
      <SignalStrip
        incident={incident}
        size="large"
        selected={activeWindow}
        onSelect={(index) => {
          setActiveWindow(activeWindow === index ? null : index);
          setPane("signal");
        }}
      />
      {EXTRA_DEMO_INCIDENTS.some((demo) => demo.id === incident.id) && (
        <div className="banner banner-info">此案例為人工撰寫的介面示意，未經訊號分析流程，沒有來源雜湊與工具執行紀錄。</div>
      )}

      <div className="segmented detail-tabs" role="group" aria-label="事件內容分頁">
        {PANES.map(([key, label]) => (
          <button key={key} type="button" className={pane === key ? "active" : ""} aria-pressed={pane === key} onClick={() => setPane(key)}>{label}</button>
        ))}
      </div>

      {pane === "evidence" && (
        <>
          <section className="detail-section">
            <h3>分析證據與追溯</h3>
            {!evidence ? (
              <p className="muted">此事件沒有結構化調查報告。</p>
            ) : (
              <div className="evidence-grid">
                <Evidence label="設備識別" value={evidence.equipment_id ?? "—"} />
                <Evidence label="取樣率" value={`${evidence.sample_rate_hz?.toLocaleString() ?? "—"} Hz`} />
                <Evidence label="Nyquist 上限" value={`${evidence.nyquist_hz?.toLocaleString() ?? "—"} Hz`} />
                <Evidence label="訊號單位" value={evidence.signal_unit ?? "未指定"} />
                <Evidence label="資料點數" value={evidence.sample_count?.toLocaleString() ?? "—"} />
                <Evidence label="視窗長度" value={`${evidence.window_seconds ?? "—"} s`} />
                <Evidence label="特徵集" value={evidence.feature_set ? featureSetLabel(evidence.feature_set) : "未記錄"} />
                <Evidence label="來源檔案" value={evidence.source_filename ?? "—"} />
                <Evidence label="來源 SHA-256" value={shortHash(evidence.source_sha256)} mono />
              </div>
            )}
          </section>

          {report?.tool_trace && (
            <details className="trace-details">
              <summary>檢視工具執行軌跡（{report.tool_trace.length} 步驟）</summary>
              <div className="trace-list">
                {report.tool_trace.map((tool, index) => (
                  <div className="trace-row" key={`${tool.tool}-${index}`}>
                    <code className="mono">{String(index + 1).padStart(2, "0")}</code>
                    <strong>{tool.tool}</strong>
                    <span>{tool.result ?? `${tool.result_count ?? 0} 筆結果`}</span>
                  </div>
                ))}
              </div>
            </details>
          )}
        </>
      )}

      {pane === "signal" && (
        <>
          {incident.analysis_run && (
            <AnalysisCharts windows={incident.analysis_run.windows} changePoints={findings?.change_point_window_indexes ?? []} marker={activeWindow} />
          )}
          {findings?.drift_triage && (
            <section className="detail-section">
              <h3>疑似類型</h3>
              <p><strong>{DRIFT_TYPES[findings.drift_triage.suspected_type] ?? findings.drift_triage.suspected_type}</strong></p>
              <p className="muted">規則式初判，不是診斷結論。合成資料測試中多數類型認得出來，但軸承衝擊故障常被說成整體振幅改變。這些規則是配合模擬器設計的，真實設備的正確率未知。<a href="#/notes/drift">判斷方法</a></p>
            </section>
          )}

          <section className="detail-section">
            <h3>各模型告警</h3>
            <p className="muted">{incident.summary}</p>
            {modelAlerts.length > 0 && (
              <div className="table-wrap" tabIndex={0}>
                <table className="data-table">
                  <thead><tr><th>模型</th><th>告警視窗</th><th>數量</th></tr></thead>
                  <tbody>
                    {modelAlerts.map(([name, detail]) => (
                      <tr key={name}>
                        <td>{modelLabel(name)}</td>
                        <td className="mono">{detail.window_indexes.join(", ")}</td>
                        <td className="mono"><strong>{detail.window_indexes.length}</strong></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {pane === "inquiry" && (
        <>
          {hypotheses && (
            <section className="detail-section">
              <h3>排查假設（人工預先撰寫的示意，非系統產生、非確認根因）</h3>
              <div className="hypotheses-grid">
                {hypotheses.map((h) => (
                  <article key={h.component} className="hypothesis-card">
                    <div className="citation-meta">
                      <span className={`status-badge ${h.rank === "高優先排查" ? "open" : h.rank === "次要排查" ? "checking" : "neutral"}`}>{h.rank}</span>
                      <strong>{h.component}</strong>
                    </div>
                    <p className="hyp-mechanism"><strong>潛在機制：</strong>{h.mechanism}</p>
                    <p className="hyp-evidence"><strong>對應證據：</strong>{h.evidence}</p>
                    <p className="hyp-next"><strong>建議排查：</strong>{h.nextCheck}</p>
                  </article>
                ))}
              </div>
            </section>
          )}

          <section className="detail-section">
            <h3>維護文件引用（{incident.knowledge_citations.length}）</h3>
            {incident.knowledge_citations.length > 0 ? (
              <div className="citation-grid">
                {incident.knowledge_citations.map((citation) => <CitationCard key={citation.chunk_id} citation={citation} />)}
              </div>
            ) : (
              <p className="muted">此調查沒有擷取到相關知識來源。</p>
            )}
          </section>

          {report?.grounded_summary?.claims && report.grounded_summary.claims.length > 0 && (
            <section className="detail-section">
              <h3>受約束引用摘要（{report.grounded_summary.generator ?? "deterministic"}）</h3>
              <ul className="grounded-claims">
                {report.grounded_summary.claims.map((claim, idx) => (
                  <li key={idx}>
                    <span>{claim.statement}</span>
                    <small>{[claim.window_indexes.length ? `視窗 [${claim.window_indexes.join(", ")}]` : "", claim.chunk_ids.length ? `段落 [${claim.chunk_ids.join(", ")}]` : ""].filter(Boolean).join(" · ")}</small>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {pane === "review" && (
        <>
          {incident.status === "open" ? (
            <section className="review-form">
              <h3>工程師審核處置</h3>
              <textarea value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} placeholder="填寫現場確認結果、補充量測或後續追查事項" rows={3} disabled={connection !== "online"} />
              <div className="review-actions">
                <button className="btn-danger" disabled={reviewing || connection !== "online"} onClick={() => submitReview("confirmed")}>確認異常</button>
                <button className="btn-secondary" disabled={reviewing || connection !== "online"} onClick={() => submitReview("false_positive")}>標記誤報</button>
                <button className="btn-primary" disabled={reviewing || connection !== "online"} onClick={() => submitReview("needs_more_data")}>需要更多資料</button>
              </div>
              {connection === "demo" && <p className="muted">唯讀展示模式不可提交審核；請連接本機 FastAPI 後操作。</p>}
            </section>
          ) : (
            <div className="banner banner-success">
              {incident.reviews?.length ? incident.reviews.map((review) => (
                <div key={review.created_at}>
                  <strong>審核結果：{DISPOSITION_NAMES[review.disposition]}</strong>
                  <span>{review.reviewer}，{dateLabel(review.created_at)}</span>
                  {review.note && <span>備註：{review.note}</span>}
                </div>
              )) : <div><strong>已完成審核</strong><span>{incident.reviewed_at ? dateLabel(incident.reviewed_at) : "審核紀錄已保存"}</span></div>}
            </div>
          )}
        </>
      )}
    </div>
  );
}
