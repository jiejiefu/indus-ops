import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "./api";
import demoSnapshot from "./demo-data.json";
import type { Citation, Incident, KnowledgeResult } from "./types";

type Tab = "overview" | "incidents" | "knowledge";
type Connection = "checking" | "online" | "demo";
type Theme = "light" | "dark";

const tabs: Array<{ id: Tab; label: string }> = [
  { id: "overview", label: "工作台" },
  { id: "incidents", label: "事件紀錄" },
  { id: "knowledge", label: "維護文件" },
];

function dateLabel(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? value : date.toLocaleString("zh-TW", { dateStyle: "medium", timeStyle: "short" });
}

function shortHash(value?: string): string {
  return value ? `${value.slice(0, 10)}…${value.slice(-6)}` : "—";
}

function downloadFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function incidentToMarkdown(incident: Incident): string {
  const report = incident.investigation_report;
  const evidence = report?.analysis_evidence;
  const findings = report?.signal_findings;
  const alerts = Object.entries(findings?.model_alerts ?? {})
    .map(([name, detail]) => `- \`${name}\`: windows [${detail.window_indexes.join(", ")}]`)
    .join("\n");
  const citations = incident.knowledge_citations
    .map(
      (c) =>
        `- **${c.title}** (\`${c.source_name}\`, rev ${c.revision}, chars ${c.start_char}–${c.end_char}, SHA-256 \`${c.source_sha256}\`)\n  > ${c.excerpt.replaceAll("\n", " ")}`,
    )
    .join("\n");
  return [
    `# ${incident.title}`,
    "",
    `- **Incident ID:** \`${incident.id}\``,
    `- **Status:** ${incident.status}`,
    `- **Created At:** ${incident.created_at}`,
    `- **Root Cause Status:** ${report?.root_cause_status ?? "not_determined"}`,
    "",
    "## Summary",
    incident.summary,
    "",
    "## Analysis Evidence",
    evidence
      ? `- Equipment: \`${evidence.equipment_id ?? "—"}\`\n- Source: \`${evidence.source_filename ?? "—"}\` (\`${evidence.source_sha256 ?? "—"}\`)\n- Sample Rate: ${evidence.sample_rate_hz ?? "—"} Hz (Nyquist ${evidence.nyquist_hz ?? "—"} Hz)\n- Signal Unit: \`${evidence.signal_unit ?? "unspecified"}\``
      : "_No structured analysis evidence._",
    "",
    "## Signal Findings",
    `- Change-point windows: [${(findings?.change_point_window_indexes ?? []).join(", ")}]`,
    alerts || "- _No model threshold alerts._",
    "",
    "## Knowledge Citations",
    citations || "_No citations._",
    "",
  ].join("\n");
}

function CitationCard({ citation, score, scoreLabel = "BM25" }: { citation: Citation; score?: number; scoreLabel?: string }) {
  return (
    <article className="citation-card">
      <div className="citation-meta">
        <span className="source-type">{citation.source_type.replaceAll("_", " ")}</span>
        <span>修訂版 {citation.revision}</span>
        {typeof score === "number" && <span className="match-score">{scoreLabel} {score.toFixed(3)}</span>}
      </div>
      <h4>{citation.title}</h4>
      <p className="citation-source">{citation.source_name}，字元 {citation.start_char}–{citation.end_char}</p>
      <blockquote>{citation.excerpt}</blockquote>
      <div className="citation-hash">SHA-256 <code>{shortHash(citation.source_sha256)}</code></div>
    </article>
  );
}

function App() {
  const [tab, setTab] = useState<Tab>("overview");
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      return localStorage.getItem("indus-ops-theme") === "dark" ? "dark" : "light";
    } catch {
      return "light";
    }
  });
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
  const [statusFilter, setStatusFilter] = useState<"all" | "open" | "reviewed">("all");
  const [incidentQuery, setIncidentQuery] = useState("");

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
    document.documentElement.dataset.theme = theme;
    const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (themeColor) themeColor.content = theme === "dark" ? "#1c201c" : "#f2f0e9";
    try {
      localStorage.setItem("indus-ops-theme", theme);
    } catch {
      // 偏好儲存失敗時仍保留本次頁面選擇。 / Keep the in-page choice when storage is unavailable.
    }
  }, [theme]);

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
  const filteredIncidents = useMemo(() => {
    const keyword = incidentQuery.trim().toLocaleLowerCase();
    return incidents.filter((incident) => {
      if (statusFilter !== "all" && incident.status !== statusFilter) return false;
      if (!keyword) return true;
      return `${incident.title} ${incident.summary} ${incident.id}`.toLocaleLowerCase().includes(keyword);
    });
  }, [incidents, statusFilter, incidentQuery]);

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
          <span className="brand-name">Indus Ops</span>
          <span className="brand-subtitle">設備調查紀錄</span>
        </a>
        <nav aria-label="主要導覽">
          {tabs.map((item) => (
            <button key={item.id} className={`nav-item ${tab === item.id ? "active" : ""}`} onClick={() => setTab(item.id)}>
              <span>{item.label}</span>
              {item.id === "incidents" && openCount > 0 && <b className="nav-count">{openCount}</b>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <p>模型提供線索，判讀由工程師負責。</p>
        </div>
      </aside>

      <main className="main-area" id="top">
        <header className="topbar">
          <div className="breadcrumb">{tabs.find((item) => item.id === tab)?.label}</div>
          <div className="topbar-actions"><div className={`api-status ${connection}`} aria-live="polite">{connection === "checking" ? "正在連線" : connection === "online" ? "本機 API 已連線" : "合成資料，唯讀"}</div><button className="theme-toggle" onClick={() => setTheme(theme === "light" ? "dark" : "light")} aria-label={`切換為${theme === "light" ? "深色" : "淺色"}模式`}>{theme === "light" ? "深色模式" : "淺色模式"}</button></div>
        </header>
        <div className="page-content">
          {error && <div className="notice error-notice"><div><b>操作未完成</b><small>{error}</small></div><button onClick={() => setError("")}>關閉</button></div>}
          {connection === "demo" && (
            <div className="demo-note"><span>{demoSnapshot.notice}</span><button onClick={() => void refresh()}>重新連線</button></div>
          )}

          {tab === "overview" && (
            <>
              <section className="page-heading">
                <div><h1>設備調查工作台</h1><p>追蹤異常線索、檢視來源，並記錄工程師判讀。</p></div>
                <button className="quiet-button" onClick={() => void refresh()}>重新整理</button>
              </section>
              <section className="stats-strip" aria-label="工作台摘要">
                <div><span>待審事件</span><b>{openCount}</b></div>
                <div><span>已完成審核</span><b>{reviewedCount}</b></div>
                <div><span>知識來源</span><b>{documents.length}</b></div>
                <div><span>預設取樣率</span><b>2,000 <small>Hz</small></b></div>
              </section>

              <div className="overview-grid">
                <section className="featured-case">
                  <div className="section-heading"><h2>最新調查</h2><button className="text-button" onClick={() => setTab("incidents")}>所有事件</button></div>
                  {incidents.length === 0 ? <EmptyState title="目前沒有事件" text="完成一次訊號分析後，調查紀錄會列在這裡。" /> : (
                    <>
                      <IncidentRow incident={incidents[0]} summary={connection === "demo" ? "30 秒合成軸承訊號，含變動轉速、負載與運轉／待機週期。" : undefined} onClick={() => selectIncident(incidents[0].id)} />
                      {connection === "demo" && <p className="model-recap">合成案例逐窗指標（P/R/F1；門檻由獨立健康校準集估計）：{(incidents[0] as Incident & { model_recap?: string }).model_recap}</p>}
                      {connection === "demo" && <figure className="signal-preview"><img src={`${import.meta.env.BASE_URL}demo-analysis.png`} alt="合成軸承振動訊號與四種模型相對 P95 門檻的分析圖" /><figcaption>合成軸承案例 · 30 秒 · 2 kHz · 模型分數以各自留出門檻為基準</figcaption></figure>}
                      {incidents.length > 1 && <div className="incident-list">{incidents.slice(1, 5).map((incident) => <IncidentRow key={incident.id} incident={incident} onClick={() => selectIncident(incident.id)} />)}</div>}
                    </>
                  )}
                </section>
                <section className="knowledge-quick">
                  <div className="section-heading"><h2>查詢維護文件</h2><button className="text-button" onClick={() => setTab("knowledge")}>瀏覽文件</button></div>
                  <p>搜尋已索引的檢查指引與維護紀錄，結果保留原文位置。</p>
                  <form className="search-form" onSubmit={runSearch}><input value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder="輸入設備現象或檢查方式" aria-label="知識搜尋" /><button disabled={searching || connection === "checking"}>{searching ? "搜尋中" : "搜尋"}</button></form>
                  <div className="source-count">目前有 <b>{documents.length}</b> 份參考文件</div>
                  {searchResults.length > 0 && <div className="compact-results">{searchResults.slice(0, 3).map((result) => <button key={result.citation.chunk_id} onClick={() => setTab("knowledge")}><span>{result.citation.title}</span><small>{result.citation.source_name}，修訂版 {result.citation.revision}</small></button>)}</div>}
                </section>
              </div>
              <p className="illustrative-note">合成訊號與模型分數僅供流程展示，不代表經驗證的設備診斷或維護建議。</p>

              <section className="evidence-tiers" aria-label="已驗證之評估層級">
                <div className="section-heading"><h2>評估層級與實測摘要</h2><span className="tier-note">皆附可重現腳本，未混淆合成與公開基準</span></div>
                <div className="tier-grid">
                  <article className="tier-card">
                    <div className="tier-kind">合成 seed 敏感度（示意）</div>
                    <h3>10-seed 軸承與多情境消融</h3>
                    <p>預設 <code>core_bp_env</code>（9 項，含 300–900 Hz 帶通包絡）於 <code>bearing_fault</code> 將 LOF F1 由 0.570 提升至 <b>0.751</b>。</p>
                    <small>2,000 Hz · Nyquist 1,000 Hz</small>
                  </article>
                  <article className="tier-card">
                    <div className="tier-kind">公開基準 · 跨負載泛化</div>
                    <h3>CWRU Leave-One-RPM-Out</h3>
                    <p><code>isolation_forest</code> 搭配 <code>median + 5.0×MAD</code> 將 48 kHz 跨負載 specificity 由 0.838 提至 <b>0.932</b>（F1 <b>0.992</b>）。</p>
                    <small>48 kHz vs 抗混疊降取樣 2 kHz</small>
                  </article>
                  <article className="tier-card">
                    <div className="tier-kind">公開基準 · Run-to-Failure</div>
                    <h3>NASA IMS <code>2nd_test</code></h3>
                    <p>原生 20.48 kHz 提前 <b>74–75 小時</b>偵測 B1 退化；<code>core_bp_env</code> 將 B2 健康早期誤報壓低至 <b>0.067–0.107</b>。</p>
                    <small>984 筆快照 · 每 10 分鐘 1 筆</small>
                  </article>
                  <article className="tier-card">
                    <div className="tier-kind">知識檢索 · 雙語基準</div>
                    <h3>Hybrid BM25 + <code>bge-m3</code> RRF</h3>
                    <p>12 題雙語查詢中，整體 R@3/R@5 由 0.917 提升至 <b>1.000</b>（MRR <b>0.944</b>），跨語/改寫查詢 R@3 達 <b>1.000</b>。</p>
                    <small>Ollama 不可用時自動退回 BM25</small>
                  </article>
                </div>
              </section>
            </>
          )}

          {tab === "incidents" && (
            <>
              <section className="page-heading"><div><h1>事件紀錄</h1><p>檢視分析證據、文件引用，並記下工程師判讀。</p></div><button className="quiet-button" onClick={() => void refresh()}>重新整理</button></section>
              <div className="incidents-layout">
                <section className="queue-panel"><div className="section-heading"><h2>全部紀錄 <small>{filteredIncidents.length}</small></h2><div className="filter-group" role="group" aria-label="事件狀態篩選">{([["all", "全部"], ["open", "待審"], ["reviewed", "已審"]] as const).map(([key, label]) => <button key={key} className={`text-button ${statusFilter === key ? "active" : ""}`} onClick={() => setStatusFilter(key)}>{label}</button>)}</div></div>
                  <input className="queue-search" value={incidentQuery} onChange={(event) => setIncidentQuery(event.target.value)} placeholder="篩選標題、摘要或 ID" aria-label="篩選事件" />
                  {filteredIncidents.length === 0 ? <EmptyState title="沒有符合條件的事件" text="切換狀態篩選、清除關鍵字或完成一次訊號分析。" /> : filteredIncidents.map((incident) => <IncidentRow key={incident.id} incident={incident} onClick={() => setSelectedId(incident.id)} selected={incident.id === selectedId} />)}
                </section>
                <section className="detail-panel">
                  {!selected ? <EmptyState title={selectedId ? "載入事件資料…" : "選擇一筆事件"} text="事件詳情會顯示訊號證據、模型告警和來源引用。" /> : <IncidentDetail incident={selected} connection={connection} reviewNote={reviewNote} setReviewNote={setReviewNote} reviewing={reviewing} submitReview={submitReview} />}
                </section>
              </div>
            </>
          )}

          {tab === "knowledge" && (
            <>
              <section className="page-heading"><div><h1>維護文件</h1><p>搜尋結果連回文件版本、來源雜湊與原文位置。</p></div><span className="source-total">{documents.length} 份文件</span></section>
              <section className="knowledge-search-panel"><form className="large-search" onSubmit={runSearch}><input value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder="搜尋振動特徵、檢查方式或設備現象" aria-label="知識來源搜尋" /><button disabled={searching || connection === "checking"}>{searching ? "搜尋中" : "搜尋"}</button></form><div className="quick-queries" aria-label="範例查詢">{["bearing repeated impact", "軸承潤滑 包絡峰度", "baseplate anchor bolts shaking"].map((sample) => <button key={sample} type="button" className="query-chip" onClick={() => setSearchText(sample)}>{sample}</button>)}</div><p className="search-hint">{connection === "demo" ? "這是靜態快照的示例關鍵字比對；連接 API 後使用 BM25 或 Ollama bge-m3 Hybrid RRF 檢索。" : "英文詞與繁體中文字元 n-gram；結果附原文引用。"}</p></section>
              {searchResults.length > 0 && <section className="results-section"><div className="section-heading"><h2>搜尋結果 <small>{searchResults.length}</small></h2></div><div className="citation-grid">{searchResults.map((result) => <CitationCard key={result.citation.chunk_id} citation={{ ...result.citation, excerpt: result.excerpt }} score={result.score} scoreLabel={connection === "demo" ? "比對" : "BM25"} />)}</div></section>}
              <section className="results-section"><div className="section-heading"><h2>已索引文件</h2></div>{documents.length === 0 ? <EmptyState title="尚未索引文件" text="啟動 API 後，使用 indus-ops-index-knowledge 索引合成維護指引。" /> : <div className="document-list">{documents.map((document) => <article className="document-card" key={document.id}><h3>{document.title}</h3><p>{document.source_name}，修訂版 {document.revision}</p><span>{document.chunk_count} 個文字區段</span></article>)}</div>}</section>
            </>
          )}
        </div>
      </main>
    </div>
  );
}

function IncidentRow({ incident, onClick, selected = false, summary }: { incident: Incident; onClick: () => void; selected?: boolean; summary?: string }) {
  const isOpen = incident.status === "open";
  const report = incident.investigation_report;
  const alerts = Object.values(report?.signal_findings?.model_alerts ?? {}).reduce((total, item) => total + item.window_indexes.length, 0);
  return (
    <button className={`incident-row ${selected ? "selected" : ""}`} onClick={onClick}>
      <span className="incident-copy"><b>{incident.title}</b><small>{summary ?? incident.summary}</small><span className="incident-id">{incident.id.slice(0, 8)}　{dateLabel(incident.created_at)}</span></span>
      <span className="incident-row-meta">{alerts > 0 && <small>{alerts} 個告警視窗</small>}<b className={`status-pill ${isOpen ? "open" : "reviewed"}`}>{isOpen ? "待審核" : "已審核"}</b></span>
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
  const [activeWindow, setActiveWindow] = useState<number | null>(null);
  const windowCount = Math.max(
    1,
    Math.ceil((evidence?.sample_count ?? 0) / Math.max(1, (evidence?.sample_rate_hz ?? 1) * (evidence?.window_seconds ?? 1))),
    ...((findings?.change_point_window_indexes ?? []).map((i) => i + 1)),
    ...modelAlerts.flatMap(([, d]) => d.window_indexes.map((i) => i + 1)),
  );
  const cpSet = new Set(findings?.change_point_window_indexes ?? []);
  const activeModels = activeWindow === null ? [] : modelAlerts.filter(([, d]) => d.window_indexes.includes(activeWindow)).map(([name]) => name);
  return (
    <div className="detail-content">
      <div className="detail-heading"><div><h2>{incident.title}</h2><div className="detail-subline"><span className={`status-pill ${incident.status === "open" ? "open" : "reviewed"}`}>{incident.status === "open" ? "待審核" : "已審核"}</span><span>{incident.id}</span></div></div><div className="detail-actions"><span className="detail-date">建立於<br /><b>{dateLabel(incident.created_at)}</b></span><div className="export-actions"><button className="quiet-button" onClick={() => downloadFile(`incident-${incident.id.slice(0, 8)}.json`, JSON.stringify(incident, null, 2), "application/json")}>匯出 JSON</button><button className="quiet-button" onClick={() => downloadFile(`incident-${incident.id.slice(0, 8)}.md`, incidentToMarkdown(incident), "text/markdown;charset=utf-8")}>匯出 MD</button></div></div></div>
      <p className="incident-summary">{incident.summary}</p>
      <p className="review-required"><b>工程師判讀</b><span>模型告警與文件檢索只提供線索，根因尚未確認。</span></p>

      <section className="detail-section"><div className="section-title"><h3>分析證據</h3></div>
        {!evidence ? <p className="muted">此事件沒有結構化調查報告。</p> : <div className="evidence-grid"><Evidence label="設備" value={evidence.equipment_id ?? "—"} /><Evidence label="取樣率" value={`${evidence.sample_rate_hz?.toLocaleString() ?? "—"} Hz`} /><Evidence label="Nyquist 上限" value={`${evidence.nyquist_hz?.toLocaleString() ?? "—"} Hz`} /><Evidence label="訊號單位" value={evidence.signal_unit ?? "未指定"} /><Evidence label="資料點數" value={evidence.sample_count?.toLocaleString() ?? "—"} /><Evidence label="特徵視窗" value={`${evidence.window_seconds ?? "—"} s`} /><Evidence label="特徵集" value={evidence.feature_set ?? "core"} mono /><Evidence label="來源檔案" value={evidence.source_filename ?? "—"} /><Evidence label="來源 SHA-256" value={shortHash(evidence.source_sha256)} mono /></div>}
      </section>

      <section className="detail-section"><div className="section-title"><h3>訊號模型結果</h3></div>
        <div className="finding-strip"><div><span>變點視窗</span><b>{findings?.change_point_window_indexes?.length ? findings.change_point_window_indexes.join(", ") : "未偵測到"}</b></div><div><span>觸發模型</span><b>{modelAlerts.length || "0"}</b></div></div>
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
                    aria-label={`視窗 ${index}${hitCount ? `，${hitCount} 個模型告警` : ""}${isCp ? "，PELT 變點" : ""}`}
                    onClick={() => setActiveWindow(activeWindow === index ? null : index)}
                  >
                    {index}
                  </button>
                );
              })}
            </div>
            <p className="timeline-caption">
              {activeWindow === null
                ? "點選視窗編號檢視該窗觸發模型與變點標記（虛線框為 PELT 變點，底色為模型告警）。"
                : `視窗 ${activeWindow}：${cpSet.has(activeWindow) ? "PELT 變點" : "非變點"}；${activeModels.length ? `觸發 ${activeModels.map((n) => n.replaceAll("_", " ")).join(", ")}` : "無模型告警"}`}
            </p>
          </div>
        )}
        {modelAlerts.length > 0 && <div className="model-list">{modelAlerts.map(([name, detail]) => <div className="model-row" key={name}><span className="model-name">{name.replaceAll("_", " ")}</span><span>告警視窗 {detail.window_indexes.join(", ")}</span><b>{detail.window_indexes.length}</b></div>)}</div>}
      </section>

      <section className="detail-section"><div className="section-title"><h3>知識引用</h3><span className="section-count">{incident.knowledge_citations.length} 份</span></div>
        {incident.knowledge_citations.length > 0 ? <div className="detail-citations">{incident.knowledge_citations.map((citation) => <CitationCard key={citation.chunk_id} citation={citation} />)}</div> : <p className="muted">此調查沒有擷取到相關知識來源。</p>}
      </section>

      {report?.grounded_summary?.claims && report.grounded_summary.claims.length > 0 && (
        <section className="detail-section">
          <div className="section-title"><h3>受約束引用摘要</h3><span className="section-count">{report.grounded_summary.generator ?? "deterministic"}</span></div>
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

      {incident.status === "open" ? <section className="review-form"><div className="section-title"><h3>記錄審核結果</h3></div><label htmlFor="review-note">審核備註</label><textarea id="review-note" value={reviewNote} onChange={(event) => setReviewNote(event.target.value)} placeholder="記錄觀察、補充證據或需要追查的項目" rows={3} disabled={connection !== "online"} /><div className="review-actions"><button className="review-button confirmed" disabled={reviewing || connection !== "online"} onClick={() => submitReview("confirmed")}>確認異常</button><button className="review-button false-positive" disabled={reviewing || connection !== "online"} onClick={() => submitReview("false_positive")}>標記誤報</button><button className="review-button more-data" disabled={reviewing || connection !== "online"} onClick={() => submitReview("needs_more_data")}>需要更多資料</button></div>{connection === "demo" && <small className="readonly-note">展示資料為唯讀；連接 API 後可記錄審核。</small>}</section> : <section className="reviewed-banner"><b>此事件已完成審核</b><small>{incident.reviewed_at ? dateLabel(incident.reviewed_at) : "審核記錄已保存"}</small></section>}
      {report?.tool_trace && <details className="trace-details"><summary>檢視工具執行紀錄</summary><div>{report.tool_trace.map((tool, index) => <div className="trace-row" key={`${tool.tool}-${index}`}><code>{String(index + 1).padStart(2, "0")}</code><b>{tool.tool}</b><span>{tool.result ?? `${tool.result_count ?? 0} 筆結果`}</span></div>)}</div></details>}
    </div>
  );
}

function Evidence({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return <div className="evidence-item"><span>{label}</span><b className={mono ? "mono" : ""}>{value}</b></div>;
}

function EmptyState({ title, text }: { title: string; text: string }) {
  return <div className="empty-state"><b>{title}</b><p>{text}</p></div>;
}

export default App;
