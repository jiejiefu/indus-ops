import { modelLabel } from "../format";
import type { AnalysisWindow } from "../types";
import { TrendChart, formatValue } from "./TrendChart";

const FEATURES: Array<[string, string]> = [
  ["rms", "整體振幅（RMS）"],
  ["crest_factor", "波峰因數"],
  ["bp_envelope_kurtosis", "衝擊性（包絡峰度）"],
  ["dominant_frequency_hz", "主頻 Hz"],
];

export function AnalysisCharts({ windows, changePoints, marker }: { windows: AnalysisWindow[]; changePoints: number[]; marker?: number | null }) {
  const features = FEATURES.filter(([key]) => windows.every((w) => w.features[key] !== undefined));
  const hasCondition = windows.some((w) => w.condition);
  const models = Object.keys(windows[0]?.anomaly_scores ?? {});
  return (
    <section className="detail-section">
      <h3>視覺化分析</h3>
      <p className="panel-note">紅色虛線＝訊號改變點；橫向虛線＝由正常基線訂出的門檻（依工況分基線時會呈階梯狀）；紅點＝超過門檻；粗線＝上方選取的視窗。</p>
      <div className="chart-grid-layout">
        {features.map(([key, label]) => (
          <TrendChart key={key} title={label} values={windows.map((w) => w.features[key])} changePoints={changePoints} marker={marker} />
        ))}
        {models.map((model) => (
          <TrendChart key={model} marker={marker} title={`${modelLabel(model)}：異常分數`} values={windows.map((w) => w.anomaly_scores[model])} changePoints={changePoints} threshold={windows.map((w) => w.thresholds[model])} />
        ))}
      </div>
      {models.length === 0 && <p className="muted">未提供正常基線，因此沒有異常分數。</p>}
      <details className="trace-details">
        <summary>以表格檢視數值</summary>
        <div className="table-wrap" tabIndex={0}>
          <table className="data-table">
            <thead><tr><th>視窗</th>{hasCondition && <th>工況</th>}{features.map(([key, label]) => <th key={key}>{label}</th>)}{models.map((m) => <th key={m}>{modelLabel(m)}</th>)}</tr></thead>
            <tbody>
              {windows.map((w, i) => (
                <tr key={i}>
                  <td className="mono">{i}</td>
                  {hasCondition && <td>{w.condition}</td>}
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
