import { useCallback, useEffect, useMemo, useState, Suspense, lazy } from "react";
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
import { formatRoute, parseRoute } from "./route";
import type { Connection, Incident, KnowledgeResult, Tab } from "./types";

type Theme = "light" | "dark";

// 筆記頁帶有較多圖表資料，切到該分頁時才載入。
const AgentPage = lazy(() => import("./pages/AgentPage").then((module) => ({ default: module.AgentPage })));
const NotesPage = lazy(() => import("./pages/NotesPage").then((module) => ({ default: module.NotesPage })));

const NAV: Array<{ id: Tab; label: string }> = [
  { id: "overview", label: "總覽" },
  { id: "incidents", label: "事件調查" },
  { id: "agent", label: "AI Agent" },
  { id: "upload", label: "上傳分析" },
  { id: "assets", label: "設備清冊" },
  { id: "knowledge", label: "維護知識庫" },
  { id: "benchmarks", label: "模型與基準" },
  { id: "notes", label: "分析筆記" },
  { id: "governance", label: "系統與治理" },
];

function App() {
  const [tab, setTab] = useState<Tab>(() => parseRoute(window.location.hash).tab);
  const [noteId, setNoteId] = useState<string | undefined>(() => parseRoute(window.location.hash).noteId);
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
  const [selectedId, setSelectedId] = useState<string | null>(() => parseRoute(window.location.hash).incidentId);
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
    if (themeColor) themeColor.content = theme === "dark" ? "#0a1a2a" : "#10273d";
    try {
      localStorage.setItem("indus-ops-theme", theme);
    } catch {
      // 偏好儲存失敗時仍保留本次頁面選擇。
    }
  }, [theme]);

  // 網址與畫面同步：重新整理停在原頁、事件可分享連結、上一頁可返回。
  useEffect(() => {
    const next = formatRoute({ tab, incidentId: selectedId, noteId });
    if (window.location.hash === next) return;
    const current = parseRoute(window.location.hash);
    // 自動補上預設事件時取代紀錄，避免「上一頁」卡住。
    const replace = !window.location.hash || (tab === "incidents" && current.tab === tab && !current.incidentId);
    window.history[replace ? "replaceState" : "pushState"](null, "", next);
  }, [tab, selectedId, noteId]);

  useEffect(() => {
    const onPop = () => {
      const route = parseRoute(window.location.hash);
      setTab(route.tab);
      setNoteId(route.noteId);
      if (route.incidentId) setSelectedId(route.incidentId);
    };
    // popstate 同時涵蓋上一頁與手動改 hash；再聽 hashchange 會重複觸發。
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
    };
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
    document.title = `${NAV.find((item) => item.id === tab)?.label}｜Indus Ops`;
  }, [tab, noteId]);

  // 連結指到不存在的事件時，改選第一筆。
  useEffect(() => {
    if (incidents.length > 0 && selectedId && !incidents.some((incident) => incident.id === selectedId)) {
      setSelectedId(incidents[0].id);
    }
  }, [incidents, selectedId]);

  // 審核備註只屬於目前事件，換事件就清空。
  useEffect(() => {
    setReviewNote("");
  }, [selectedId]);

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
        const localResults = ALL_KNOWLEDGE_DOCS.flatMap((doc) => doc.chunks.flatMap((chunk, index) => {
          const searchable = `${doc.title} ${doc.failure_modes.join(" ")} ${chunk.content}`.toLocaleLowerCase();
          const score = terms.filter((term) => searchable.includes(term)).length / terms.length;
          if (!score) return [];
          const citation = {
            document_id: doc.id, chunk_id: chunk.chunk_id, chunk_index: index, title: `${doc.title}：${chunk.heading}`,
            source_name: doc.source_name, source_type: "synthetic_maintenance_guide", revision: doc.revision,
          };
          return [{ citation, score, excerpt: chunk.content }];
        })).sort((a, b) => b.score - a.score).slice(0, 6);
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
      <header className="topbar">
        <a className="brand" href="#/overview">
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width="30" height="30" />
          <span className="brand-name">Indus Ops</span>
        </a>
        <nav aria-label="主要導覽">
          {NAV.map((item) => (
            <button key={item.id} className={`nav-item ${tab === item.id ? "active" : ""}`} aria-current={tab === item.id ? "page" : undefined} onClick={() => { setTab(item.id); setNoteId(undefined); }}>
              {item.label}
              {item.id === "incidents" && openCount > 0 && <b className="nav-count">{openCount}</b>}
            </button>
          ))}
        </nav>
        <div className="topbar-actions">
          <span className={`status-badge ${connection}`} aria-live="polite">
            {connection === "checking" ? "連線檢查中" : connection === "online" ? "本機 API 已連線" : "唯讀展示・合成資料"}
          </span>
          <button className="btn-theme" onClick={() => setTheme(theme === "light" ? "dark" : "light")}>
            {theme === "light" ? "深色" : "淺色"}
          </button>
        </div>
      </header>

      <main className="main-area">
        <div className="page-content">
          {error && (
            <div className="banner banner-error">
              <div><strong>操作未完成</strong><span>{error}</span></div>
              <button className="btn-link" onClick={() => setError("")}>關閉</button>
            </div>
          )}
          {tab === "overview" && (
            <OverviewPage incidents={incidents} documentCount={documents.length} connection={connection} setTab={setTab} selectIncident={selectIncident} />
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

          {tab === "assets" && <AssetsPage incidents={incidents} selectIncident={selectIncident} />}

          {tab === "governance" && <GovernancePage />}
          {tab === "agent" && <Suspense fallback={<p>載入中…</p>}><AgentPage /></Suspense>}
          {tab === "notes" && <Suspense fallback={<p>載入中…</p>}><NotesPage articleId={noteId ?? null} /></Suspense>}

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
        {connection === "demo" && (
          <footer className="demo-note">
            <span>{demoSnapshot.notice}</span>
            <button className="btn-link" onClick={() => void refresh()}>重新連線 API</button>
          </footer>
        )}
      </main>
    </div>
  );
}

export default App;
