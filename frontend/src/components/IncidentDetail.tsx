import { AnalysisCharts } from "./AnalysisCharts";
import { useState } from "react";
import { AGENT_HYPOTHESES_BY_INCIDENT, DEFAULT_BEARING_HYPOTHESES, EXTRA_DEMO_INCIDENTS } from "../demo-cases";
import demoSnapshot from "../demo-data.json";
import { alertStats, dateLabel, shortHash, downloadFile, incidentToMarkdown } from "../format";
import { SignalStrip } from "./SignalStrip";
import { CitationCard } from "../components/CitationCard";
import { Evidence } from "../components/Evidence";
import type { Connection, Incident } from "../types";

const PANES = [["signal", "訊號與圖表"], ["evidence", "證據追溯"], ["inquiry", "排查與引用"], ["review", "工程師審核"]] as const;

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
  const windowCount = Math.max(
    1,
    Math.ceil((evidence?.sample_count ?? 0) / Math.max(1, (evidence?.sample_rate_hz ?? 1) * (evidence?.window_seconds ?? 1))),
    ...(findings?.change_point_window_indexes ?? []).map((i) => i + 1),
    ...modelAlerts.flatMap(([, d]) => d.window_indexes.map((i) => i + 1)),
  );
  const cpSet = new Set(findings?.change_point_window_indexes ?? []);
  const activeModels = activeWindow === null ? [] : modelAlerts.filter(([, d]) => d.window_indexes.includes(activeWindow)).map(([name]) => name);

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
          <button className="btn-secondary" onClick={() => downloadFile(`incident-${incident.id.slice(0, 8)}.json`, JSON.stringify(incident, null, 2), "application/json")}>匯出 JSON</button>
          <button className="btn-secondary" onClick={() => downloadFile(`incident-${incident.id.slice(0, 8)}.md`, incidentToMarkdown(incident), "text/markdown;charset=utf-8")}>匯出 Markdown</button>
        </div>
      </div>

      <SignalStrip incident={incident} size="large" />

      <dl className="highlight-cards">
        <div>
          <dt>設備</dt>
          <dd>{stats.equipment ?? "未記錄"}</dd>
        </div>
        <div>
          <dt>告警視窗</dt>
          <dd>{stats.alerted} / {stats.total}</dd>
          <small>其中 {stats.agreed} 窗有兩個以上模型同意</small>
        </div>
        <div>
          <dt>下一步</dt>
          <dd>{incident.status === "open" ? "工程師審核" : "已完成審核"}</dd>
          {incident.status === "open" && incident.knowledge_citations[0] && <small>先參考：{incident.knowledge_citations[0].title}</small>}
        </div>
      </dl>

      <p className="detail-summary">{incident.summary}</p>
      {EXTRA_DEMO_INCIDENTS.some((demo) => demo.id === incident.id) && (
        <div className="banner banner-info">此案例為人工撰寫的介面示意，未經訊號分析流程，沒有來源雜湊與工具執行紀錄。</div>
      )}
      <div className="banner banner-warning"><strong>人工審核要求：</strong>模型告警與檢索引用僅提供調查線索，根因尚未確認。</div>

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
                <Evidence label="特徵集" value={evidence.feature_set ?? "未記錄"} mono />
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
          <section className="detail-section">
            <h3>訊號模型與異常視窗時間軸</h3>
            <div className="finding-strip">
              <div><span>PELT 變點視窗</span><strong>{findings?.change_point_window_indexes?.length ? findings.change_point_window_indexes.join(", ") : "未偵測到"}</strong></div>
              <div><span>觸發告警模型數</span><strong>{modelAlerts.length}</strong></div>
            </div>
            {windowCount > 1 && windowCount <= 60 && (
              <div className="timeline-block">
                <div className="timeline-strip" role="group" aria-label="異常視窗時間軸">
                  {Array.from({ length: windowCount }, (_, index) => {
                    const hitCount = modelAlerts.filter(([, d]) => d.window_indexes.includes(index)).length;
                    const isCp = cpSet.has(index);
                    return (
                      <button
                        key={index}
                        type="button"
                        className={`timeline-cell ${hitCount > 0 ? "alert" : ""} ${isCp ? "cp" : ""} ${activeWindow === index ? "active" : ""}`}
                        onClick={() => setActiveWindow(activeWindow === index ? null : index)}
                      >
                        {index}
                      </button>
                    );
                  })}
                </div>
                <p className="timeline-caption">
                  {activeWindow === null
                    ? "點選視窗編號檢視該窗模型告警與變點標記（橘底＝告警、紅虛框＝PELT 變點）。"
                    : `視窗 ${activeWindow}：${cpSet.has(activeWindow) ? "PELT 變點" : "非變點"}；${activeModels.length ? `觸發 ${activeModels.map((n) => n.replaceAll("_", " ")).join(", ")}` : "無模型告警"}`}
                </p>
              </div>
            )}
            {modelAlerts.length > 0 && (
              <div className="table-wrap mt-12">
                <table className="data-table">
                  <thead><tr><th>模型</th><th>告警視窗索引</th><th>告警數</th></tr></thead>
                  <tbody>
                    {modelAlerts.map(([name, detail]) => (
                      <tr key={name}>
                        <td className="mono">{name}</td>
                        <td className="mono">{detail.window_indexes.join(", ")}</td>
                        <td className="mono"><strong>{detail.window_indexes.length}</strong></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {incident.analysis_run && (
            <AnalysisCharts windows={incident.analysis_run.windows} changePoints={findings?.change_point_window_indexes ?? []} />
          )}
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
                    <small>{[claim.window_indexes.length ? `windows [${claim.window_indexes.join(", ")}]` : "", claim.chunk_ids.length ? `chunks [${claim.chunk_ids.join(", ")}]` : ""].filter(Boolean).join(" · ")}</small>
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
            <div className="banner banner-success"><strong>已完成審核：</strong>{incident.reviewed_at ? dateLabel(incident.reviewed_at) : "審核紀錄已保存"}</div>
          )}
        </>
      )}
    </div>
  );
}
