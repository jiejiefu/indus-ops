import { IncidentRow } from "../components/IncidentRow";
import { EmptyState } from "../components/EmptyState";
import type { Connection, Incident, KnowledgeResult, Tab } from "../types";

export function OverviewPage({
  openCount,
  reviewedCount,
  documentCount,
  incidents,
  refresh,
  setTab,
  selectIncident,
  searchText,
  setSearchText,
  searchResults,
  searching,
  connection,
  runSearch,
}: {
  openCount: number;
  reviewedCount: number;
  documentCount: number;
  incidents: Incident[];
  refresh: () => Promise<void>;
  setTab: (tab: Tab) => void;
  selectIncident: (id: string) => void;
  searchText: string;
  setSearchText: (value: string) => void;
  searchResults: KnowledgeResult[];
  searching: boolean;
  connection: Connection;
  runSearch: (event: React.FormEvent<HTMLFormElement>) => void;
}) {
  return (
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
        <div className="kpi-card"><span>已索引文件</span><strong>{documentCount}</strong><small>{connection === "demo" ? "中文示意文件；另 3 份英文文件僅供後端檢索" : "含 SHA-256 與字元位置"}</small></div>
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
  );
}
