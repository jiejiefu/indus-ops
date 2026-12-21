import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "./api";
import demoSnapshot from "./demo-data.json";
import type { Citation, Incident, KnowledgeResult } from "./types";

type Tab = "overview" | "incidents" | "knowledge";
type Connection = "checking" | "online" | "demo";

const tabs: Array<{ id: Tab; label: string; en: string; mark: string }> = [
  { id: "overview", label: "總覽", en: "Overview", mark: "◫" },
  { id: "incidents", label: "事件調查", en: "Incidents", mark: "◎" },
  { id: "knowledge", label: "知識來源", en: "Knowledge", mark: "▤" },
];

function dateLabel(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? value : date.toLocaleString("zh-TW", { dateStyle: "medium", timeStyle: "short" });
}

function shortHash(value?: string): string {
  return value ? `${value.slice(0, 10)}…${value.slice(-6)}` : "—";
}

function CitationCard({ citation, score, scoreLabel = "BM25" }: { citation: Citation; score?: number; scoreLabel?: string }) {
  return (
    <article className="citation-card">
      <div className="citation-meta">
        <span className="source-type">{citation.source_type.replaceAll("_", " ")}</span>
        <span>REV {citation.revision}</span>
        {typeof score === "number" && <span className="match-score">{scoreLabel} {score.toFixed(3)}</span>}
      </div>
      <h4>{citation.title}</h4>
      <p className="citation-source">{citation.source_name} · 字元 {citation.start_char}–{citation.end_char}</p>
      <blockquote>{citation.excerpt}</blockquote>
      <div className="citation-hash">SHA-256 <code>{shortHash(citation.source_sha256)}</code></div>
    </article>
  );
}

function App() {
  const [tab, setTab] = useState<Tab>("overview");
  const [connection, setConnection] = useState<Connection>("checking");
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [documents, setDocuments] = useState<Array<{ id: string; title: string; source_name: string; revision: string; chunk_count: number }>>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Incident | null>(null);
  const [error, setError] = useState("");
  const [searchText, setSearchText] = useState("");
  const [searchResults, setSearchResults] = useState<KnowledgeResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [reviewNote, setReviewNote] = useState("");
  const [reviewing, setReviewing] = useState(false);

  const refresh = useCallback(async () => {
    try {
      await api.health();
      const [rows, sources] = await Promise.all([api.incidents(), api.documents()]);
      setIncidents(rows);
      setDocuments(sources);
      setConnection("online");
      setError("");
    } catch {
      setConnection("demo");
      setIncidents(demoSnapshot.incidents as Incident[]);
      setDocuments(demoSnapshot.documents);
      setError("");
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    let active = true;
    if (!selectedId) {
      setSelected(null);
      return () => { active = false; };
    }
    if (connection === "demo") {
      setSelected(demoSnapshot.incidents.find((incident) => incident.id === selectedId) as Incident ?? null);
      return () => { active = false; };
    }
    if (connection !== "online") {
      setSelected(null);
      return () => { active = false; };
    }
    api.incident(selectedId).then((record) => {
      if (active) setSelected(record);
    }).catch((caught: unknown) => {
      if (active) setError(caught instanceof Error ? caught.message : "無法讀取事件");
    });
    return () => { active = false; };
  }, [selectedId, connection, incidents]);

  const openCount = useMemo(() => incidents.filter((incident) => incident.status === "open").length, [incidents]);
  const reviewedCount = incidents.length - openCount;

  async function runSearch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!searchText.trim()) return;
    setSearching(true);
    setError("");
    try {
      if (connection === "demo") {
        const terms = searchText.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
        const examples = demoSnapshot.incidents.flatMap((incident) => incident.knowledge_citations);
        const localResults = examples.flatMap((citation) => {
          const searchable = `${citation.title} ${citation.source_name} ${citation.excerpt}`.toLocaleLowerCase();
          const matched = terms.filter((term) => searchable.includes(term));
          return matched.length ? [{ citation, score: matched.length / terms.length }] : [];
        });
        setSearchResults(localResults as KnowledgeResult[]);
      } else {
        const response = await api.search(searchText.trim());
        setSearchResults(response.results);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "搜尋失敗");
    } finally {
      setSearching(false);
    }
  }

  async function submitReview(disposition: "confirmed" | "false_positive" | "needs_more_data") {
    if (!selected) return;
    if (connection !== "online") return;
    setReviewing(true);
    setError("");
    try {
      await api.review(selected.id, disposition, reviewNote.trim());
      setReviewNote("");
      await refresh();
      setSelected(await api.incident(selected.id));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "審核送出失敗");
    } finally {
      setReviewing(false);
    }
  }

  function selectIncident(id: string) {
    setSelectedId(id);
    setTab("incidents");
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#top" onClick={() => setTab("overview")}>
          <span className="brand-mark"><span /></span>
          <span className="brand-name">indus<span>ops</span><small>INDUSTRIAL INTELLIGENCE</small></span>
        </a>
        <div className="workspace-label">WORKSPACE</div>
        <nav aria-label="主要導覽">
          {tabs.map((item) => (
            <button key={item.id} className={`nav-item ${tab === item.id ? "active" : ""}`} onClick={() => setTab(item.id)}>
              <span className="nav-mark">{item.mark}</span>
              <span>{item.label}<small>{item.en}</small></span>
              {item.id === "incidents" && openCount > 0 && <b className="nav-count">{openCount}</b>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="privacy-badge"><span className="privacy-dot" />LOCAL WORKSPACE</div>
          <p>工程師審核是每次調查流程的一部分。<small>Engineer review is part of every investigation.</small></p>
          <div className="user-chip"><div className="avatar">LE</div><span>Local Engineer<small>Maintenance team</small></span><span className="more">···</span></div>
        </div>
      </aside>

      <main className="main-area" id="top">
        <header className="topbar">
          <div className="breadcrumb">INDUS OPS <span>/</span> {tabs.find((item) => item.id === tab)?.en.toUpperCase()}</div>
          <div className={`api-status ${connection}`}><i />{connection === "checking" ? "連線中" : connection === "online" ? "API 已連線" : "靜態合成展示"}</div>
        </header>
        <div className="page-content">
          {error && <div className="notice error-notice"><span>!</span><div><b>操作未完成</b><small>{error}</small></div><button onClick={() => setError("")}>關閉</button></div>}
          {connection === "demo" && (
            <div className="notice connection-notice"><span className="notice-icon">◇</span><div><b>靜態合成資料展示</b><small>{demoSnapshot.notice} 即時搜尋與審核需連接本機 API。</small></div><button onClick={() => void refresh()}>嘗試連線</button></div>
          )}

          {tab === "overview" && (
            <>
              <section className="page-heading">
                <div><div className="eyebrow">OPERATIONS / 工業維運</div><h1>設備調查工作台</h1><p>從訊號證據、知識來源到工程師審核，掌握每次設備調查。</p></div>
                <button className="quiet-button" onClick={() => void refresh()} aria-label="重新整理資料">↻ <span>重新整理</span></button>
              </section>
              <section className="stats-grid" aria-label="工作台摘要">
                <div className="stat-card"><div className="stat-top"><span>待審事件</span><i className="stat-icon amber">◎</i></div><strong>{openCount.toString().padStart(2, "0")}</strong><small>需要工程師判讀 <span>Awaiting review</span></small></div>
                <div className="stat-card"><div className="stat-top"><span>已完成審核</span><i className="stat-icon green">✓</i></div><strong>{reviewedCount.toString().padStart(2, "0")}</strong><small>已留下處置結果 <span>Reviewed</span></small></div>
                <div className="stat-card"><div className="stat-top"><span>知識來源</span><i className="stat-icon blue">▤</i></div><strong>{documents.length.toString().padStart(2, "0")}</strong><small>已索引參考文件 <span>Indexed sources</span></small></div>
                <div className="stat-card"><div className="stat-top"><span>分析取樣率</span><i className="stat-icon cyan">⌁</i></div><strong>2,000<em>Hz</em></strong><small>Nyquist 上限 1,000 Hz <span>Default signal rate</span></small></div>
              </section>

              <div className="overview-grid">
                <section className="panel incident-panel">
                  <div className="panel-heading"><div><div className="eyebrow">INVESTIGATION QUEUE</div><h2>近期事件</h2></div><button className="text-button" onClick={() => setTab("incidents")}>查看全部 <span>→</span></button></div>
                  {incidents.length === 0 ? <EmptyState title="目前沒有事件" text="完成一次 PHM 調查後，事件會出現在這裡。" /> : (
                    <div className="incident-list">
                      {incidents.slice(0, 6).map((incident) => <IncidentRow key={incident.id} incident={incident} onClick={() => selectIncident(incident.id)} />)}
                    </div>
                  )}
                </section>
                <section className="panel search-panel">
                  <div className="panel-heading"><div><div className="eyebrow">SOURCE-GROUNDED RETRIEVAL</div><h2>查詢維護知識</h2></div><span className="bm25-pill">{connection === "demo" ? "STATIC MATCH" : "BM25"}</span></div>
                  <p className="panel-description">搜尋已索引手冊與維護指引，結果附原文位置與文件版本。</p>
                  <form className="search-form" onSubmit={runSearch}><span>⌕</span><input value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder="輸入設備現象或檢查關鍵字…" aria-label="知識搜尋" /><button disabled={searching || connection === "checking"}>{searching ? "搜尋中" : "搜尋"}</button></form>
                  {searchResults.length > 0 ? <div className="compact-results">{searchResults.slice(0, 3).map((result) => <button key={result.citation.chunk_id} onClick={() => setTab("knowledge")}><span>{result.citation.title}</span><small>{result.citation.source_name} · REV {result.citation.revision}</small></button>)}</div> : <div className="source-count"><span className="source-stack">▤</span><span>目前索引 <b>{documents.length}</b> 份文件</span><button onClick={() => setTab("knowledge")}>瀏覽來源 →</button></div>}
                </section>
              </div>
              <div className="illustrative-note"><span>ⓘ</span> 合成訊號與模型分數僅供展示流程，不代表經驗證的設備診斷或維護建議。</div>
            </>
          )}

          {tab === "incidents" && (
            <>
              <section className="page-heading"><div><div className="eyebrow">INCIDENT MANAGEMENT / 事件管理</div><h1>事件調查</h1><p>檢視分析證據、知識引用和待完成的工程師審核。</p></div><button className="quiet-button" onClick={() => void refresh()}>↻ <span>重新整理</span></button></section>
              <div className="incidents-layout">
                <section className="panel queue-panel"><div className="panel-heading"><div><h2>事件清單</h2><small>{incidents.length} 筆紀錄</small></div><span className="tiny-live"><i />LIVE</span></div>
                  {incidents.length === 0 ? <EmptyState title="沒有事件紀錄" text="透過 PHM + Knowledge 調查流程建立事件。" /> : incidents.map((incident) => <IncidentRow key={incident.id} incident={incident} onClick={() => setSelectedId(incident.id)} selected={incident.id === selectedId} />)}
                </section>
                <section className="panel detail-panel">
                  {!selected ? <EmptyState title={selectedId ? "載入事件資料…" : "選擇一筆事件"} text="事件詳情會顯示訊號證據、模型告警和來源引用。" /> : <IncidentDetail incident={selected} connection={connection} reviewNote={reviewNote} setReviewNote={setReviewNote} reviewing={reviewing} submitReview={submitReview} />}
                </section>
              </div>
            </>
          )}

          {tab === "knowledge" && (
            <>
              <section className="page-heading"><div><div className="eyebrow">KNOWLEDGE / 維護知識</div><h1>知識來源</h1><p>檢索結果連回文件修訂版、來源雜湊和原文位置。</p></div><span className="source-total">{documents.length} SOURCES</span></section>
              <section className="panel knowledge-search-panel"><form className="large-search" onSubmit={runSearch}><div className="search-glyph">⌕</div><input value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder="搜尋振動特徵、檢查方式、設備現象…" aria-label="知識來源搜尋" /><button disabled={searching || connection === "checking"}>{searching ? "搜尋中…" : "搜尋來源"}</button></form><div className="search-hint"><span className="bm25-pill">{connection === "demo" ? "STATIC MATCH DEMO" : "BM25 LEXICAL"}</span><span>{connection === "demo" ? "靜態引用樣例 · 即時 BM25 需要 API" : "英文詞 + 繁體中文字元 n-gram · 結果提供原文引用"}</span></div></section>
              {searchResults.length > 0 && <section className="results-section"><div className="results-heading"><div><div className="eyebrow">RETRIEVAL RESULTS</div><h2>找到 {searchResults.length} 筆相關內容</h2></div><span>{connection === "demo" ? "靜態樣例關鍵字命中" : "按 BM25 分數排序"}</span></div><div className="citation-grid">{searchResults.map((result) => <CitationCard key={result.citation.chunk_id} citation={result.citation} score={result.score} scoreLabel={connection === "demo" ? "MATCH" : "BM25"} />)}</div></section>}
              <section className="results-section"><div className="results-heading"><div><div className="eyebrow">INDEXED DOCUMENTS</div><h2>已索引文件</h2></div></div>{documents.length === 0 ? <div className="panel"><EmptyState title="尚未索引文件" text="啟動 API 後，使用 indus-ops-index-knowledge 索引合成維護指引。" /></div> : <div className="document-grid">{documents.map((document) => <article className="document-card" key={document.id}><div className="doc-icon">▤</div><div><h3>{document.title}</h3><p>{document.source_name}</p><div className="doc-meta">REV {document.revision} <span>·</span> {document.chunk_count} CHUNKS</div></div></article>)}</div>}</section>
            </>
          )}
        </div>
      </main>
    </div>
  );
}

function IncidentRow({ incident, onClick, selected = false }: { incident: Incident; onClick: () => void; selected?: boolean }) {
  const isOpen = incident.status === "open";
  const report = incident.investigation_report;
  const alerts = Object.values(report?.signal_findings?.model_alerts ?? {}).reduce((total, item) => total + item.window_indexes.length, 0);
  return (
    <button className={`incident-row ${selected ? "selected" : ""}`} onClick={onClick}>
      <span className={`incident-symbol ${isOpen ? "warn" : "done"}`}>{isOpen ? "!" : "✓"}</span>
      <span className="incident-copy"><b>{incident.title}</b><small>{incident.summary}</small><span className="incident-id">{incident.id.slice(0, 8)} · {dateLabel(incident.created_at)}</span></span>
      <span className="incident-row-meta">{alerts > 0 && <small>{alerts} ALERT WINDOWS</small>}<b className={`status-pill ${isOpen ? "open" : "reviewed"}`}>{isOpen ? "待審核" : "已審核"}</b></span>
      <span className="row-arrow">›</span>
    </button>
  );
}

function IncidentDetail({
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
  const report = incident.investigation_report;
  const evidence = report?.analysis_evidence;
  const findings = report?.signal_findings;
  const modelAlerts = Object.entries(findings?.model_alerts ?? {});
  return (
    <div className="detail-content">
      <div className="detail-heading"><div><div className="eyebrow">INVESTIGATION / 調查紀錄</div><h2>{incident.title}</h2><div className="detail-subline"><span className={`status-pill ${incident.status === "open" ? "open" : "reviewed"}`}>{incident.status === "open" ? "待審核" : "已審核"}</span><span>{incident.id}</span></div></div><span className="detail-date">建立於<br /><b>{dateLabel(incident.created_at)}</b></span></div>
      <p className="incident-summary">{incident.summary}</p>
      <div className="review-required"><span>◎</span><div><b>工程師審核必要</b><small>模型告警和知識檢索是調查證據，不代表根因已確認。</small></div><span className="review-required-en">HUMAN IN THE LOOP</span></div>

      <section className="detail-section"><div className="section-title"><span className="section-number">01</span><div><h3>分析證據</h3><small>ANALYSIS EVIDENCE</small></div></div>
        {!evidence ? <p className="muted">此事件沒有結構化調查報告。</p> : <div className="evidence-grid"><Evidence label="設備" value={evidence.equipment_id ?? "—"} /><Evidence label="取樣率" value={`${evidence.sample_rate_hz?.toLocaleString() ?? "—"} Hz`} /><Evidence label="Nyquist 上限" value={`${evidence.nyquist_hz?.toLocaleString() ?? "—"} Hz`} /><Evidence label="資料點數" value={evidence.sample_count?.toLocaleString() ?? "—"} /><Evidence label="特徵視窗" value={`${evidence.window_seconds ?? "—"} s`} /><Evidence label="來源檔案" value={evidence.source_filename ?? "—"} /><Evidence label="來源 SHA-256" value={shortHash(evidence.source_sha256)} mono /></div>}
      </section>

      <section className="detail-section"><div className="section-title"><span className="section-number">02</span><div><h3>訊號模型結果</h3><small>SIGNAL & MODEL FINDINGS</small></div></div>
        <div className="finding-strip"><div><span>變點視窗</span><b>{findings?.change_point_window_indexes?.length ? findings.change_point_window_indexes.join(", ") : "未偵測到"}</b></div><div><span>觸發模型</span><b>{modelAlerts.length || "0"}</b></div></div>
        {modelAlerts.length > 0 && <div className="model-list">{modelAlerts.map(([name, detail]) => <div className="model-row" key={name}><span className="model-name">{name.replaceAll("_", " ")}</span><span>告警視窗 {detail.window_indexes.join(", ")}</span><b>{detail.window_indexes.length}</b></div>)}</div>}
      </section>

      <section className="detail-section"><div className="section-title"><span className="section-number">03</span><div><h3>知識引用</h3><small>CITED KNOWLEDGE</small></div><span className="section-count">{incident.knowledge_citations.length} SOURCES</span></div>
        {incident.knowledge_citations.length > 0 ? <div className="detail-citations">{incident.knowledge_citations.map((citation) => <CitationCard key={citation.chunk_id} citation={citation} />)}</div> : <p className="muted">此調查沒有擷取到相關知識來源。</p>}
      </section>

      {incident.status === "open" ? <section className="review-form"><div className="section-title"><span className="section-number">04</span><div><h3>記錄審核結果</h3><small>ENGINEER DISPOSITION</small></div></div><label htmlFor="review-note">審核備註 <span>Review note (optional)</span></label><textarea id="review-note" value={reviewNote} onChange={(event) => setReviewNote(event.target.value)} placeholder="記錄觀察、補充證據或需要追查的項目…" rows={3} disabled={connection !== "online"} /><div className="review-actions"><button className="review-button confirmed" disabled={reviewing || connection !== "online"} onClick={() => submitReview("confirmed")}>✓ 確認異常</button><button className="review-button false-positive" disabled={reviewing || connection !== "online"} onClick={() => submitReview("false_positive")}>× 誤報</button><button className="review-button more-data" disabled={reviewing || connection !== "online"} onClick={() => submitReview("needs_more_data")}>＋ 需要更多資料</button></div>{connection === "demo" && <small className="readonly-note">靜態展示為唯讀；連上 API 後才能送出審核。</small>}</section> : <section className="reviewed-banner"><span>✓</span><div><b>此事件已完成審核</b><small>{incident.reviewed_at ? dateLabel(incident.reviewed_at) : "審核記錄已保存"}</small></div></section>}
      {report?.tool_trace && <details className="trace-details"><summary>檢視工具執行軌跡 <span>TOOL EXECUTION TRACE</span></summary><div>{report.tool_trace.map((tool, index) => <div className="trace-row" key={`${tool.tool}-${index}`}><code>{String(index + 1).padStart(2, "0")}</code><b>{tool.tool}</b><span>{tool.result ?? `${tool.result_count ?? 0} results`}</span></div>)}</div></details>}
    </div>
  );
}

function Evidence({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return <div className="evidence-item"><span>{label}</span><b className={mono ? "mono" : ""}>{value}</b></div>;
}

function EmptyState({ title, text }: { title: string; text: string }) {
  return <div className="empty-state"><span className="empty-mark">⌁</span><b>{title}</b><p>{text}</p></div>;
}

export default App;
