import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "./api";
import { CWRU_THRESHOLD_ROWS, IMS_SUMMARY_ROWS, RETRIEVAL_ROWS, SYNTHETIC_ABLATION_ROWS } from "./benchmarks";
import { AGENT_HYPOTHESES_BY_INCIDENT, DEFAULT_BEARING_HYPOTHESES, EXTRA_DEMO_INCIDENTS, KNOWLEDGE_LIBRARY } from "./demo-cases";
import type { KnowledgeLibraryDoc } from "./demo-cases";
import demoSnapshot from "./demo-data.json";
import generatedFabDocs from "./fab-knowledge-generated.json";

const ALL_KNOWLEDGE_DOCS: Array<KnowledgeLibraryDoc & { domain: string }> = [
  ...KNOWLEDGE_LIBRARY.map((doc) => ({ ...doc, domain: "Core & Sub-fab 基礎核心" })),
  ...(generatedFabDocs as Array<KnowledgeLibraryDoc & { domain: string }>),
];
const KNOWLEDGE_DOMAINS = ["全部領域", ...Array.from(new Set(ALL_KNOWLEDGE_DOCS.map((d) => d.domain)))];
import type { Citation, Incident, KnowledgeResult } from "./types";

type Tab = "overview" | "incidents" | "assets" | "benchmarks" | "knowledge" | "governance";
type Connection = "checking" | "online" | "demo";
type Theme = "light" | "dark";

const navGroups: Array<{ label: string; items: Array<{ id: Tab; label: string }> }> = [
  {
    label: "監控與調查",
    items: [
      { id: "overview", label: "總覽" },
      { id: "incidents", label: "事件調查" },
    ],
  },
  {
    label: "資產與知識",
    items: [
      { id: "assets", label: "設備清冊" },
      { id: "knowledge", label: "維護知識庫" },
    ],
  },
  {
    label: "模型與治理",
    items: [
      { id: "benchmarks", label: "模型與基準" },
      { id: "governance", label: "系統與治理" },
    ],
  },
];
const allTabs = navGroups.flatMap((g) => g.items);

const DEMO_ASSETS = [
  { id: "DEMO-PUMP-001", name: "軸承故障示意泵浦", domain: "Rotating Equipment", fs: "2,000 Hz", nyquist: "1,000 Hz", featureSet: "core_bp_env", status: "告警待審" },
  { id: "DRY-PUMP-04", name: "Sub-fab 乾式真空幫浦", domain: "Sub-fab 真空尾氣", fs: "2,000 Hz", nyquist: "1,000 Hz", featureSet: "core_bp_env", status: "告警待審" },
  { id: "CHILLER-P02", name: "蝕刻機台冷卻水循環幫浦", domain: "Facility 廠務公用", fs: "2,000 Hz", nyquist: "1,000 Hz", featureSet: "core_bp_env", status: "告警待審" },
  { id: "FFU-BAY3-12", name: "無塵室風扇濾網機組", domain: "Cleanroom FFU", fs: "2,000 Hz", nyquist: "1,000 Hz", featureSet: "extended", status: "已審核" },
];

function dateLabel(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? value
    : date.toLocaleString("zh-TW", { dateStyle: "medium", timeStyle: "short" });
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
        `- **${c.title}** (\`${c.source_name}\`, rev ${c.revision}, chars ${c.start_char}–${c.end_char}, SHA-256 \`${c.source_sha256 ?? "—"}\`)\n  > ${c.excerpt.replaceAll("\n", " ")}`,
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
      ? `- Equipment: \`${evidence.equipment_id ?? "—"}\`\n- Source: \`${evidence.source_filename ?? "—"}\` (\`${evidence.source_sha256 ?? "—"}\`)\n- Sample Rate: ${evidence.sample_rate_hz ?? "—"} Hz (Nyquist ${evidence.nyquist_hz ?? "—"} Hz)\n- Signal Unit: \`${evidence.signal_unit ?? "unspecified"}\`\n- Feature Set: \`${evidence.feature_set ?? "unspecified"}\``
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
      <p className="citation-source">{citation.source_name}（字元 {citation.start_char}–{citation.end_char}）</p>
      <blockquote>{citation.excerpt}</blockquote>
      {citation.source_sha256 && <div className="citation-hash">SHA-256 <code>{shortHash(citation.source_sha256)}</code></div>}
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
  const [useHybrid, setUseHybrid] = useState(false);
  const [retrievalMethod, setRetrievalMethod] = useState<string>("bm25");
  const [searchResults, setSearchResults] = useState<KnowledgeResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [reviewNote, setReviewNote] = useState("");
  const [reviewing, setReviewing] = useState(false);
  const [statusFilter, setStatusFilter] = useState<"all" | "open" | "reviewed">("all");
  const [incidentQuery, setIncidentQuery] = useState("");
  const [selectedDocId, setSelectedDocId] = useState<string>(ALL_KNOWLEDGE_DOCS[0].id);
  const [kbDomain, setKbDomain] = useState<string>("全部領域");
  const [kbFilter, setKbFilter] = useState<string>("");

  const filteredDocs = useMemo(() => {
    const q = kbFilter.trim().toLocaleLowerCase();
    return ALL_KNOWLEDGE_DOCS.filter((doc) => {
      if (kbDomain !== "全部領域" && doc.domain !== kbDomain) return false;
      if (!q) return true;
      return `${doc.title} ${doc.equipment_type} ${doc.domain} ${doc.failure_modes.join(" ")}`.toLocaleLowerCase().includes(q);
    });
  }, [kbDomain, kbFilter]);

  const demoIncidents = useMemo(
    () => [...(demoSnapshot.incidents as Incident[]), ...EXTRA_DEMO_INCIDENTS],
    [],
  );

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
      setIncidents(demoIncidents);
      setDocuments(
        ALL_KNOWLEDGE_DOCS.map(({ id, title, source_name, revision, chunk_count }) => ({
          id,
          title,
          source_name,
          revision,
          chunk_count,
        })),
      );
      setError("");
    }
  }, [demoIncidents]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (themeColor) themeColor.content = theme === "dark" ? "#11161d" : "#f4f6f9";
    try {
      localStorage.setItem("indus-ops-theme", theme);
    } catch {
      // 偏好儲存失敗時仍保留本次頁面選擇。
    }
  }, [theme]);

  useEffect(() => {
    let active = true;
    if (!selectedId) {
      if (incidents.length > 0) setSelectedId(incidents[0].id);
      else setSelected(null);
      return () => { active = false; };
    }
    if (connection === "demo") {
      setSelected(demoIncidents.find((incident) => incident.id === selectedId) ?? null);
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
  }, [selectedId, connection, incidents, demoIncidents]);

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
        const examples = demoIncidents.flatMap((incident) => incident.knowledge_citations);
        const localResults = examples.flatMap((citation) => {
          const searchable = `${citation.title} ${citation.source_name} ${citation.excerpt}`.toLocaleLowerCase();
          const matched = terms.filter((term) => searchable.includes(term));
          return matched.length ? [{ citation, score: matched.length / terms.length }] : [];
        });
        setRetrievalMethod("demo-keyword");
        setSearchResults(localResults as KnowledgeResult[]);
      } else {
        const response = await api.search(searchText.trim(), useHybrid);
        setRetrievalMethod(response.retrieval_method ?? (useHybrid ? "hybrid" : "bm25"));
        setSearchResults(response.results);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "搜尋失敗");
    } finally {
      setSearching(false);
    }
  }

  async function submitReview(disposition: "confirmed" | "false_positive" | "needs_more_data") {
    if (!selected || connection !== "online") return;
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
          <span className="brand-mark" aria-hidden="true">IO</span>
          <div>
            <span className="brand-name">Indus Ops</span>
            <span className="brand-subtitle">設備健康與事件平台</span>
          </div>
        </a>
        <nav aria-label="主要導覽">
          {navGroups.map((group) => (
            <div key={group.label} className="nav-group">
              <div className="nav-group-label">{group.label}</div>
              {group.items.map((item) => (
                <button key={item.id} className={`nav-item ${tab === item.id ? "active" : ""}`} onClick={() => setTab(item.id)}>
                  <span>{item.label}</span>
                  {item.id === "incidents" && openCount > 0 && <b className="nav-count">{openCount}</b>}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="env-row"><span>取樣預設</span><strong>2,000 Hz</strong></div>
          <div className="env-row"><span>Nyquist</span><strong>1,000 Hz</strong></div>
          <div className="env-row"><span>特徵集</span><strong>core_bp_env</strong></div>
        </div>
      </aside>

      <main className="main-area" id="top">
        <header className="topbar">
          <div className="breadcrumb">{allTabs.find((item) => item.id === tab)?.label}</div>
          <div className="topbar-actions">
            <span className={`status-badge ${connection}`} aria-live="polite">
              {connection === "checking" ? "連線檢查中" : connection === "online" ? "本機 API 已連線" : "唯讀展示快照"}
            </span>
            <button className="btn-secondary" onClick={() => setTheme(theme === "light" ? "dark" : "light")}>
              {theme === "light" ? "深色模式" : "淺色模式"}
            </button>
          </div>
        </header>

        <div className="page-content">
          {error && (
            <div className="banner banner-error">
              <div><strong>操作未完成</strong><span>{error}</span></div>
              <button className="btn-link" onClick={() => setError("")}>關閉</button>
            </div>
          )}
          {connection === "demo" && (
            <div className="banner banner-info">
              <span>{demoSnapshot.notice}</span>
              <button className="btn-link" onClick={() => void refresh()}>重新連線 API</button>
            </div>
          )}

          {tab === "overview" && (
            <>
              <section className="page-heading">
                <div>
                  <h1>設備健康監控總覽</h1>
                  <p>整合振動訊號特徵、異常偵測基準、維護知識檢索與工程師審核流程。</p>
                </div>
                <div className="heading-actions">
                  <button className="btn-secondary" onClick={() => void refresh()}>重新整理</button>
                  <button className="btn-primary" onClick={() => setTab("benchmarks")}>檢視基準報告</button>
                </div>
              </section>

              <section className="kpi-grid" aria-label="平台摘要指標">
                <div className="kpi-card"><span>待審核事件</span><strong>{openCount}</strong><small>需工程師人工判定</small></div>
                <div className="kpi-card"><span>已完成審核</span><strong>{reviewedCount}</strong><small>單次審核軌跡鎖定</small></div>
                <div className="kpi-card"><span>已索引文件</span><strong>{documents.length}</strong><small>{connection === "demo" ? "示意參考文件" : "含 SHA-256 與字元位置"}</small></div>
                <div className="kpi-card"><span>預設特徵集</span><strong className="mono">core_bp_env</strong><small>9 項（含 300–900 Hz 包絡）</small></div>
              </section>

              <div className="overview-grid">
                <section className="panel">
                  <div className="panel-header">
                    <h2>最新調查事件</h2>
                    <button className="btn-link" onClick={() => setTab("incidents")}>檢視全部事件</button>
                  </div>
                  {incidents.length === 0 ? (
                    <EmptyState title="目前沒有事件" text="完成一次訊號分析後，調查紀錄會列在這裡。" />
                  ) : (
                    <>
                      <IncidentRow incident={incidents[0]} onClick={() => selectIncident(incidents[0].id)} />
                      {connection === "demo" && (
                        <figure className="signal-preview">
                          <img src={`${import.meta.env.BASE_URL}demo-analysis.png`} alt="合成軸承振動訊號與四種模型相對 P95 門檻的分析圖" />
                          <figcaption>合成軸承案例（30 秒、2,000 Hz、core_bp_env）：各模型分數已扣除留出健康校準 P95 門檻</figcaption>
                        </figure>
                      )}
                      {incidents.length > 1 && (
                        <div className="incident-list">
                          {incidents.slice(1, 5).map((incident) => (
                            <IncidentRow key={incident.id} incident={incident} onClick={() => selectIncident(incident.id)} />
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </section>

                <div className="side-stack">
                  <section className="panel">
                    <div className="panel-header">
                      <h2>快速檢索維護文件</h2>
                      <button className="btn-link" onClick={() => setTab("knowledge")}>開啟知識庫</button>
                    </div>
                    <form className="search-row" onSubmit={runSearch}>
                      <input value={searchText} onChange={(e) => setSearchText(e.target.value)} placeholder="輸入現象，如 bearing impact" aria-label="知識搜尋" />
                      <button className="btn-primary" disabled={searching || connection === "checking"}>{searching ? "搜尋中" : "搜尋"}</button>
                    </form>
                    <div className="quick-chips">
                      {["bearing repeated impact", "軸承潤滑 包絡峰度", "baseplate anchor bolts shaking"].map((q) => (
                        <button key={q} type="button" className="chip" onClick={() => setSearchText(q)}>{q}</button>
                      ))}
                    </div>
                    {searchResults.length > 0 && (
                      <div className="compact-results">
                        {searchResults.slice(0, 3).map((res) => (
                          <button key={res.citation.chunk_id} onClick={() => setTab("knowledge")}>
                            <strong>{res.citation.title}</strong>
                            <span>{res.citation.source_name} · 修訂版 {res.citation.revision}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </section>

                  <section className="panel">
                    <div className="panel-header"><h2>最新驗證快照</h2></div>
                    <ul className="metric-list">
                      <li><span>CWRU 48 kHz (`IF + MAD 5.0`)</span><strong>Spec 0.932 / F1 0.992</strong></li>
                      <li><span>NASA IMS 20.48 kHz (B1 提前量)</span><strong>74.2–75.2 小時</strong></li>
                      <li><span>NASA IMS 健康對照誤報 (B2)</span><strong>0.067–0.107</strong></li>
                      <li><span>BM25 檢索 R@3（50 份文件）</span><strong>0.833 (MRR 0.833)</strong></li>
                    </ul>
                  </section>
                </div>
              </div>
            </>
          )}

          {tab === "incidents" && (
            <>
              <section className="page-heading">
                <div>
                  <h1>事件調查紀錄</h1>
                  <p>檢視來源雜湊、視窗時間軸、模型告警與維護引用，並執行工程師審核。</p>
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
                        <IncidentRow key={incident.id} incident={incident} onClick={() => setSelectedId(incident.id)} selected={incident.id === selectedId} />
                      ))
                    )}
                  </div>
                </section>

                <section className="panel detail-panel">
                  {!selected ? (
                    <EmptyState title={selectedId ? "載入事件資料…" : "選擇一筆事件"} text="左側點選事件即可檢視完整分析證據與審核紀錄。" />
                  ) : (
                    <IncidentDetail incident={selected} connection={connection} reviewNote={reviewNote} setReviewNote={setReviewNote} reviewing={reviewing} submitReview={submitReview} />
                  )}
                </section>
              </div>
            </>
          )}

          {tab === "benchmarks" && (
            <>
              <section className="page-heading">
                <div>
                  <h1>模型評估與公開基準</h1>
                  <p>區分合成 seed 敏感度與公開資料集評估，所有數據皆對應 repo 內可重現腳本。</p>
                </div>
              </section>

              <section className="panel mb-24">
                <div className="panel-header"><h2>資料集說明（公開基準 vs 合成示意）</h2></div>
                <div className="dataset-cards">
                  <article className="dataset-card">
                    <span className="status-badge online">公開基準 · 人工單點故障</span>
                    <h3>CWRU Bearing Dataset（Case Western Reserve University）</h3>
                    <p>美國凱斯西儲大學提供的經典馬達軸承振動基準。我們使用 <strong>48,000 Hz（Normal + DE48）</strong>，透過放電加工（EDM）在內圈/外圈/滾珠植入故障，涵蓋 4 組負載轉速（1797 / 1772 / 1750 / 1730 RPM）。適合驗證<strong>跨負載泛化與門檻漂移</strong>，但不代表早期漸進退化。</p>
                    <small className="mono">來源：engineering.case.edu/bearingdatacenter · srigas/CWRU_Bearing_NumPy</small>
                  </article>
                  <article className="dataset-card">
                    <span className="status-badge checking">公開基準 · Run-to-Failure</span>
                    <h3>NASA Ames IMS Bearing Dataset（2nd_test）</h3>
                    <p>美國 NASA 發布的軸承<strong>全壽命自然退化</strong>資料集，每 10 分鐘記錄 1 秒、<strong>20,480 Hz</strong> 波形，共 984 筆快照（約 6.83 天）直到 Bearing 1 外圈失效。我們同時監控同機台健康對照軸承 Bearing 2，用來評估<strong>早期預警提前量與健康誤報抑制</strong>。</p>
                    <small className="mono">來源：data.nasa.gov/dataset/ims-bearings</small>
                  </article>
                  <article className="dataset-card">
                    <span className="status-badge neutral">合成示意 · Seed 可重現</span>
                    <h3>Indus Ops 合成振動資料</h3>
                    <p>本專案預設 <strong>2,000 Hz（Nyquist 上限 1,000 Hz）</strong> 的無單位示意訊號，含轉速/負載漂移、運轉待機週期與良性暫態干擾。僅供端到端流程展示與 seed 敏感度消融，<strong>不可當作真實機台驗證結果</strong>。</p>
                    <small className="mono">產生器：src/ai_engine/signals.py</small>
                  </article>
                </div>
              </section>

              <div className="bench-grid">
                <section className="panel">
                  <div className="panel-header"><h2>CWRU 48 kHz 跨負載門檻校準（Leave-One-RPM-Out）</h2></div>
                  <p className="panel-note">門檻策略於測試資料上比較後選出，尚待獨立驗證集確認。</p>
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr><th>模型</th><th>ROC-AUC</th><th>P95 (F1 / Spec)</th><th>P99 (F1 / Spec)</th><th>Med+3.5·MAD</th><th>Med+5.0·MAD</th></tr>
                      </thead>
                      <tbody>
                        {CWRU_THRESHOLD_ROWS.map((row) => (
                          <tr key={row.model} className={row.highlight ? "row-highlight" : ""}>
                            <td className="mono">{row.model}</td>
                            <td className="mono">{row.rocAuc}</td>
                            <td className="mono">{row.p95}</td>
                            <td className="mono">{row.p99}</td>
                            <td className="mono">{row.mad35}</td>
                            <td className="mono"><strong>{row.mad50}</strong></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <figure className="bench-figure">
                    <img src={`${import.meta.env.BASE_URL}figures/cwru-threshold-calibration.png`} alt="CWRU 跨負載門檻校準比較圖" />
                  </figure>
                </section>

                <section className="panel">
                  <div className="panel-header"><h2>取樣頻寬對軸承偵測影響</h2></div>
                  <p className="panel-note">原生 48 kHz / 20.48 kHz 與抗混疊降取樣至 2 kHz 的實測對比，驗證不能把預設 Nyquist 上限視為保證有效頻寬。</p>
                  <figure className="bench-figure">
                    <img src={`${import.meta.env.BASE_URL}figures/sampling-rate-bandwidth-impact.png`} alt="取樣率頻寬影響比較圖" />
                  </figure>
                  <div className="panel-header sub-header"><h2>雙語知識檢索基準（12 題）</h2></div>
                  <p className="panel-note">兩列的文件數不同，不可直接比較；Hybrid 尚未在 50 份文件上重測。</p>
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr><th>方法</th><th>R@1</th><th>R@3</th><th>MRR</th><th>跨語/改寫 R@3</th></tr>
                      </thead>
                      <tbody>
                        {RETRIEVAL_ROWS.map((row) => (
                          <tr key={row.method}>
                            <td>{row.method}</td>
                            <td className="mono">{row.overallR1}</td>
                            <td className="mono"><strong>{row.overallR3}</strong></td>
                            <td className="mono"><strong>{row.mrr}</strong></td>
                            <td className="mono"><strong>{row.xlingR3}</strong></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>

              <section className="panel mt-24">
                <div className="panel-header"><h2>NASA IMS `2nd_test` Run-to-Failure 早期退化（984 筆快照）</h2></div>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr><th>取樣率</th><th>特徵集</th><th>模型</th><th>B1 首次連續告警（提前量）</th><th>B1 後期告警率</th><th>B2 健康對照早期誤報</th></tr>
                    </thead>
                    <tbody>
                      {IMS_SUMMARY_ROWS.map((row) => (
                        <tr key={`${row.fs}-${row.featureSet}-${row.model}`}>
                          <td className="mono">{row.fs}</td>
                          <td className="mono">{row.featureSet}</td>
                          <td className="mono">{row.model}</td>
                          <td className="mono">{row.b1Lead}</td>
                          <td className="mono">{row.b1Late}</td>
                          <td className="mono"><strong>{row.b2Early}</strong></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <figure className="bench-figure">
                  <img src={`${import.meta.env.BASE_URL}figures/ims-2nd-test-lof-timeline.png`} alt="NASA IMS 2nd_test LOF 時間軸比較圖" />
                </figure>
              </section>

              <section className="panel mt-24">
                <div className="panel-header"><h2>合成資料多情境消融（10 seeds，僅供流程與敏感度參考）</h2></div>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr><th>情境</th><th>模型</th><th>core F1</th><th>core_bp_env F1</th><th>extended F1</th><th>最佳 PR-AUC</th></tr>
                    </thead>
                    <tbody>
                      {SYNTHETIC_ABLATION_ROWS.map((row) => (
                        <tr key={`${row.condition}-${row.model}`}>
                          <td className="mono">{row.condition}</td>
                          <td className="mono">{row.model}</td>
                          <td className="mono">{row.coreF1}</td>
                          <td className="mono"><strong>{row.bpEnvF1}</strong></td>
                          <td className="mono">{row.extendedF1}</td>
                          <td className="mono">{row.prAucBest}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}

          {tab === "assets" && (
            <>
              <section className="page-heading">
                <div>
                  <h1>設備清冊與感測規格</h1>
                  <p>檢視已登錄機台之取樣率、Nyquist 上限、預設特徵集與當前事件狀態（示意清冊）。</p>
                </div>
                <span className="status-badge neutral">{DEMO_ASSETS.length} 台展示設備</span>
              </section>
              <section className="panel">
                <div className="panel-header"><h2>設備清單</h2></div>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead><tr><th>設備 ID</th><th>名稱</th><th>領域</th><th>取樣率</th><th>Nyquist 上限</th><th>特徵集</th><th>狀態</th></tr></thead>
                    <tbody>
                      {DEMO_ASSETS.map((a) => (
                        <tr key={a.id}>
                          <td className="mono"><strong>{a.id}</strong></td>
                          <td>{a.name}</td>
                          <td>{a.domain}</td>
                          <td className="mono">{a.fs}</td>
                          <td className="mono">{a.nyquist}</td>
                          <td className="mono">{a.featureSet}</td>
                          <td><span className={`status-badge ${a.status === "告警待審" ? "open" : "reviewed"}`}>{a.status}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}

          {tab === "governance" && (
            <>
              <section className="page-heading">
                <div>
                  <h1>系統架構與治理規則</h1>
                  <p>確保數值可重現、引用可追溯、模型與人工責任邊界清楚。</p>
                </div>
              </section>
              <div className="bench-grid">
                <section className="panel">
                  <div className="panel-header"><h2>核心設計原則（ADR 0001–0006）</h2></div>
                  <ul className="metric-list">
                    <li><span>數值計算歸屬</span><strong>確定性 Python 負責</strong></li>
                    <li><span>LLM / Agent 邊界</span><strong>禁止重算或判定根因</strong></li>
                    <li><span>預設取樣率 / Nyquist</span><strong>2,000 Hz / 1,000 Hz</strong></li>
                    <li><span>原始波形存放</span><strong>不入 SQLite，僅存 SHA-256</strong></li>
                    <li><span>審核狀態機</span><strong>單次人工鎖定軌跡</strong></li>
                  </ul>
                </section>
                <section className="panel">
                  <div className="panel-header"><h2>本機 AI / RAG 元件狀態</h2></div>
                  <ul className="metric-list">
                    <li><span>稀疏檢索基線</span><strong>BM25 + SQLite FTS5</strong></li>
                    <li><span>語意嵌入模型（可選）</span><strong>Ollama bge-m3 (RRF)</strong></li>
                    <li><span>重排模型（可選）</span><strong>bge-reranker-v2-m3 (自動回退)</strong></li>
                    <li><span>深度學習模型（可選）</span><strong>PyTorch Dense AE</strong></li>
                    <li><span>摘要驗證契約</span><strong>summary_contract.py</strong></li>
                  </ul>
                </section>
              </div>
              <section className="panel mt-24">
                <div className="panel-header"><h2>後續尚未開發項目（Roadmap）</h2></div>
                <p className="panel-note">本專案目前為高完整度的本機 MVP 與作品集展示平台；距離企業生產部署仍待補齊：API 驗證與 RBAC 權限控管、多輪審核與重啟狀態機、PostgreSQL 遷移、Docker Compose 一鍵啟動、ONNX 推論部署，以及真實廠務串流接入。</p>
              </section>
            </>
          )}

          {tab === "knowledge" && (
            <>
              <section className="page-heading">
                <div>
                  <h1>維護知識庫</h1>
                  <p>檢索結果保留文件版本、來源雜湊與原文位移，支援離線 BM25 與本機 Ollama `bge-m3` Hybrid RAG。</p>
                </div>
                <span className="status-badge neutral">{documents.length} 份已索引文件</span>
              </section>

              <section className="panel">
                <form className="search-row" onSubmit={runSearch}>
                  <input value={searchText} onChange={(e) => setSearchText(e.target.value)} placeholder="搜尋振動特徵、檢查方式或設備現象" aria-label="知識來源搜尋" />
                  <label className="toggle-check">
                    <input type="checkbox" checked={useHybrid} onChange={(e) => setUseHybrid(e.target.checked)} disabled={connection !== "online"} />
                    <span>Hybrid RAG (bge-m3)</span>
                  </label>
                  <button className="btn-primary" disabled={searching || connection === "checking"}>{searching ? "搜尋中" : "搜尋"}</button>
                </form>
                <div className="quick-chips">
                  {["bearing repeated impact", "軸承潤滑 包絡峰度", "baseplate anchor bolts shaking", "shaft offset thermal growth 2x"].map((q) => (
                    <button key={q} type="button" className="chip" onClick={() => setSearchText(q)}>{q}</button>
                  ))}
                </div>
                <p className="panel-note">
                  {connection === "demo"
                    ? "目前為唯讀靜態快照，僅執行示例關鍵字比對；啟動本機 API 後可切換 BM25 與 Ollama bge-m3 Hybrid RRF。"
                    : `目前檢索模式：${retrievalMethod}（若 Ollama 未啟動會自動平滑退回 BM25）。`}
                </p>
              </section>

              {searchResults.length > 0 && (
                <section className="panel mt-24">
                  <div className="panel-header"><h2>搜尋結果（{searchResults.length}）</h2></div>
                  <div className="citation-grid">
                    {searchResults.map((result) => (
                      <CitationCard key={result.citation.chunk_id} citation={{ ...result.citation, excerpt: result.excerpt }} score={result.score} scoreLabel={connection === "demo" ? "比對" : retrievalMethod} />
                    ))}
                  </div>
                </section>
              )}

              <section className="panel mt-24">
                <div className="panel-header">
                  <h2>已索引文件與向量切塊檢視（{filteredDocs.length} / {ALL_KNOWLEDGE_DOCS.length} 份示意參考）</h2>
                </div>
                <div className="quick-chips">
                  {KNOWLEDGE_DOMAINS.map((domain) => (
                    <button
                      key={domain}
                      type="button"
                      className={`chip ${kbDomain === domain ? "chip-active" : ""}`}
                      onClick={() => setKbDomain(domain)}
                    >
                      {domain}
                    </button>
                  ))}
                </div>
                <input
                  className="queue-search mt-12"
                  value={kbFilter}
                  onChange={(e) => setKbFilter(e.target.value)}
                  placeholder="篩選設備名稱、製程領域或潛在異常模式（如：氣蝕、TMP、EUV、OHT）"
                  aria-label="篩選知識文件"
                />
                <div className="kb-layout">
                  <div className="kb-list queue-scroll">
                    {filteredDocs.map((doc) => (
                      <button
                        key={doc.id}
                        type="button"
                        className={`kb-item ${selectedDocId === doc.id ? "active" : ""}`}
                        onClick={() => setSelectedDocId(doc.id)}
                      >
                        <strong>{doc.title}</strong>
                        <span>{doc.domain} · {doc.chunk_count} chunks</span>
                      </button>
                    ))}
                  </div>
                  <div className="kb-detail">
                    {(() => {
                      const doc = filteredDocs.find((d) => d.id === selectedDocId) ?? filteredDocs[0] ?? ALL_KNOWLEDGE_DOCS[0];
                      return (
                        <>
                          <h3>{doc.title}</h3>
                          <p className="muted mono">{doc.source_name} · {doc.domain} · equipment_type={doc.equipment_type}</p>
                          <div className="quick-chips">
                            {doc.failure_modes.map((fm) => (
                              <span key={fm} className="status-badge neutral">{fm}</span>
                            ))}
                          </div>
                          <div className="chunk-list">
                            {doc.chunks.map((chunk) => (
                              <article key={chunk.chunk_id} className="citation-card">
                                <div className="citation-meta">
                                  <span className="source-type">{chunk.heading}</span>
                                  <span className="mono">{chunk.chunk_id}</span>
                                </div>
                                <p className="chunk-text">{chunk.content}</p>
                              </article>
                            ))}
                          </div>
                        </>
                      );
                    })()}
                  </div>
                </div>
              </section>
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
      <div className="incident-copy">
        <strong>{incident.title}</strong>
        <p>{incident.summary}</p>
        <span className="incident-meta">{incident.id.slice(0, 8)} · {dateLabel(incident.created_at)}{alerts > 0 ? ` · ${alerts} 個告警視窗` : ""}</span>
      </div>
      <span className={`status-badge ${isOpen ? "open" : "reviewed"}`}>{isOpen ? "待審核" : "已審核"}</span>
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
  // 手寫假設只屬於展示案例；真實事件不得套用。
  const hypotheses =
    AGENT_HYPOTHESES_BY_INCIDENT[incident.id] ??
    (demoSnapshot.incidents.some((demo) => demo.id === incident.id) ? DEFAULT_BEARING_HYPOTHESES : undefined);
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

      <p className="detail-summary">{incident.summary}</p>
      {EXTRA_DEMO_INCIDENTS.some((demo) => demo.id === incident.id) && (
        <div className="banner banner-info">此案例為人工撰寫的介面示意，未經訊號分析流程，沒有來源雜湊與工具執行紀錄。</div>
      )}
      <div className="banner banner-warning"><strong>人工審核要求：</strong>模型告警與檢索引用僅提供調查線索，根因尚未確認。</div>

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
    </div>
  );
}

function Evidence({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return <div className="evidence-item"><span>{label}</span><strong className={mono ? "mono" : ""}>{value}</strong></div>;
}

function EmptyState({ title, text }: { title: string; text: string }) {
  return <div className="empty-state"><strong>{title}</strong><p>{text}</p></div>;
}

export default App;
