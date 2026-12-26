import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "./api";
import { EXTRA_DEMO_INCIDENTS } from "./demo-cases";
import demoSnapshot from "./demo-data.json";
import demoSim from "./demo-sim.json";
import { ALL_KNOWLEDGE_DOCS } from "./knowledge-docs";
import { AssetsPage } from "./pages/AssetsPage";
import { BenchmarksPage } from "./pages/BenchmarksPage";
import { GovernancePage } from "./pages/GovernancePage";
import { IncidentsPage } from "./pages/IncidentsPage";
import { KnowledgePage } from "./pages/KnowledgePage";
import { OverviewPage } from "./pages/OverviewPage";
import { UploadPage } from "./pages/UploadPage";
import type { Connection, Incident, KnowledgeResult, Tab } from "./types";

type Theme = "light" | "dark";

const navGroups: Array<{ label: string; items: Array<{ id: Tab; label: string }> }> = [
  {
    label: "監控與調查",
    items: [
      { id: "overview", label: "總覽" },
      { id: "incidents", label: "事件調查" },
      { id: "upload", label: "上傳分析" },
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
    () => [...(demoSnapshot.incidents as Incident[]), ...(demoSim as unknown as Incident[]), ...EXTRA_DEMO_INCIDENTS],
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
            <OverviewPage
              openCount={openCount}
              reviewedCount={reviewedCount}
              documentCount={documents.length}
              incidents={incidents}
              refresh={refresh}
              setTab={setTab}
              selectIncident={selectIncident}
              searchText={searchText}
              setSearchText={setSearchText}
              searchResults={searchResults}
              searching={searching}
              connection={connection}
              runSearch={runSearch}
            />
          )}

          {tab === "upload" && (
            <UploadPage
              connection={connection}
              onDone={async (incidentId) => {
                await refresh();
                selectIncident(incidentId);
              }}
            />
          )}

          {tab === "incidents" && (
            <IncidentsPage
              refresh={refresh}
              filteredIncidents={filteredIncidents}
              statusFilter={statusFilter}
              setStatusFilter={setStatusFilter}
              incidentQuery={incidentQuery}
              setIncidentQuery={setIncidentQuery}
              selectedId={selectedId}
              setSelectedId={setSelectedId}
              selected={selected}
              connection={connection}
              reviewNote={reviewNote}
              setReviewNote={setReviewNote}
              reviewing={reviewing}
              submitReview={submitReview}
            />
          )}

          {tab === "benchmarks" && <BenchmarksPage />}

          {tab === "assets" && <AssetsPage />}

          {tab === "governance" && <GovernancePage />}

          {tab === "knowledge" && (
            <KnowledgePage
              documentCount={documents.length}
              useHybrid={useHybrid}
              setUseHybrid={setUseHybrid}
              retrievalMethod={retrievalMethod}
              filteredDocs={filteredDocs}
              selectedDocId={selectedDocId}
              setSelectedDocId={setSelectedDocId}
              kbDomain={kbDomain}
              setKbDomain={setKbDomain}
              kbFilter={kbFilter}
              setKbFilter={setKbFilter}
              searchText={searchText}
              setSearchText={setSearchText}
              searchResults={searchResults}
              searching={searching}
              connection={connection}
              runSearch={runSearch}
            />
          )}
        </div>
      </main>
    </div>
  );
}

export default App;
