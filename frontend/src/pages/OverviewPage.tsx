import { EmptyState } from "../components/EmptyState";
import { IncidentRow } from "../components/IncidentRow";
import { StripLegend } from "../components/SignalStrip";
import { alertStats } from "../format";
import type { Connection, Incident, Tab } from "../types";

export function OverviewPage({ incidents, documentCount, connection, setTab, selectIncident }: {
  incidents: Incident[];
  documentCount: number;
  connection: Connection;
  setTab: (tab: Tab) => void;
  selectIncident: (id: string) => void;
}) {
  // 待審優先，再依多模型同意的視窗數排序。
  const ranked = [...incidents].sort((a, b) =>
    Number(b.status === "open") - Number(a.status === "open") || alertStats(b).agreed - alertStats(a).agreed);
  const open = ranked.filter((incident) => incident.status === "open");
  return (
    <>
      <section className="hero">
        <div>
          <h1>{open.length > 0 ? `${open.length} 起設備事件，等工程師確認` : "目前沒有待審事件"}</h1>
          <p>模型只負責指出哪一段振動訊號不尋常。原因由工程師判定，每一步都留下可追溯的證據。</p>
          <div className="heading-actions">
            {open[0] && <button className="btn-primary" onClick={() => selectIncident(open[0].id)}>查看最需要確認的事件</button>}
            <button className="btn-secondary" onClick={() => setTab("upload")}>上傳 CSV 分析</button>
          </div>
        </div>
        <ol className="flow" aria-label="處理流程">
          <li><b>訊號分析</b><span>切成視窗，比對正常基線</span></li>
          <li><b>模型告警</b><span>多個異常偵測模型各自判斷</span></li>
          <li><b>文件引用</b><span>{documentCount} 份{connection === "demo" ? "示意" : ""}維護文件，附版本與雜湊</span></li>
          <li><b>工程師審核</b><span>根因一律由人判定</span></li>
        </ol>
      </section>

      <section className="panel fleet" aria-label="設備看板">
        <div className="panel-header">
          <h2>設備看板</h2>
          <StripLegend />
        </div>
        {ranked.length === 0 ? (
          <EmptyState title="目前沒有事件" text="上傳一份振動 CSV，分析結果會列在這裡。" />
        ) : (
          <div className="fleet-list">
            {ranked.map((incident) => <IncidentRow key={incident.id} incident={incident} onClick={() => selectIncident(incident.id)} />)}
          </div>
        )}
      </section>

      <section className="evidence-band">
        <div className="panel-header">
          <h2>公開資料集驗證</h2>
          <button className="btn-link" onClick={() => setTab("benchmarks")}>看完整報告</button>
        </div>
        <dl>
          <div><dd>0.992</dd><dt>CWRU 軸承故障 F1（Specificity 0.932；門檻待獨立驗證）</dt></div>
          <div><dd>74 小時</dd><dt>NASA IMS：失效前最早告警的提前量</dt></div>
          <div><dd>0.833</dd><dt>維護文件檢索 Recall@3（BM25，50 份）</dt></div>
        </dl>
      </section>
    </>
  );
}
