import { EmptyState } from "../components/EmptyState";
import { shortTitle } from "../components/IncidentRow";
import { SignalStrip } from "../components/SignalStrip";
import { alertStats, featureSetLabel } from "../format";
import type { Incident } from "../types";

export function AssetsPage({ incidents, selectIncident }: { incidents: Incident[]; selectIncident: (id: string) => void }) {
  const assets = [...new Map(incidents.map((incident) => [alertStats(incident).equipment ?? incident.id, incident])).entries()];
  return (
    <>
      <section className="page-heading">
        <div>
          <h1>設備清冊</h1>
          <p>有分析紀錄的 {assets.length} 台設備。點設備代號查看事件。</p>
        </div>
      </section>
      <section className="panel">
        {assets.length === 0 ? <EmptyState title="尚無設備" text="完成一次分析後，設備會列在這裡。" /> : (
          <div className="table-wrap" tabIndex={0}>
            <table className="data-table">
              <thead><tr><th>設備</th><th>最近事件</th><th>視窗告警</th><th>取樣率</th><th>特徵集</th><th>狀態</th></tr></thead>
              <tbody>
                {assets.map(([id, incident]) => {
                  const evidence = incident.investigation_report?.analysis_evidence;
                  return (
                    <tr key={id}>
                      <td><button className="btn-link mono" onClick={() => selectIncident(incident.id)}>{id}</button></td>
                      <td>{shortTitle(incident)}</td>
                      <td className="strip-cell"><SignalStrip incident={incident} /></td>
                      <td className="mono">{evidence?.sample_rate_hz?.toLocaleString() ?? "—"} Hz</td>
                      <td>{evidence?.feature_set ? featureSetLabel(evidence.feature_set) : "—"}</td>
                      <td><span className={`status-badge ${incident.status === "open" ? "open" : "reviewed"}`}>{incident.status === "open" ? "待審核" : "已審核"}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
