import type { AnalysisWindow } from "../types";
import { TrendChart, formatValue } from "./TrendChart";

const FEATURES: Array<[string, string]> = [
  ["rms", "RMS（整體振幅）"],
  ["crest_factor", "波峰因數"],
  ["bp_envelope_kurtosis", "帶通包絡峰度（衝擊性）"],
  ["dominant_frequency_hz", "主頻 Hz"],
];

export function AnalysisCharts({ windows, changePoints }: { windows: AnalysisWindow[]; changePoints: number[] }) {
  const features = FEATURES.filter(([key]) => windows.every((w) => w.features[key] !== undefined));
  const models = Object.keys(windows[0]?.anomaly_scores ?? {});
  return (
    <section className="detail-section">
      <h3>視覺化分析</h3>
      <p className="panel-note">紅色虛線＝PELT 變點；橫向虛線＝基線校準的 P95 門檻；紅點＝超過門檻。</p>
      <div className="chart-grid-layout">
        {features.map(([key, label]) => (
          <TrendChart key={key} title={label} values={windows.map((w) => w.features[key])} changePoints={changePoints} />
        ))}
        {models.map((model) => (
          <TrendChart key={model} title={`${model} 異常分數`} values={windows.map((w) => w.anomaly_scores[model])} changePoints={changePoints} threshold={windows[0].thresholds[model]} />
        ))}
      </div>
      {models.length === 0 && <p className="muted">未提供正常基線，因此沒有異常分數。</p>}
      <details className="trace-details">
        <summary>以表格檢視數值</summary>
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>視窗</th>{features.map(([key, label]) => <th key={key}>{label}</th>)}{models.map((m) => <th key={m}>{m}</th>)}</tr></thead>
            <tbody>
              {windows.map((w, i) => (
                <tr key={i}>
                  <td className="mono">{i}</td>
                  {features.map(([key]) => <td key={key} className="mono">{formatValue(w.features[key])}</td>)}
                  {models.map((m) => <td key={m} className="mono">{formatValue(w.anomaly_scores[m])}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
