import { alertStats, modelLabel } from "../format";
import type { Incident } from "../types";

/** 一窗一格：高度＝該設備內的相對 RMS，顏色＝同時告警的模型數。沒有視窗資料時高度一致。 */
export function SignalStrip({ incident, size = "row", selected, onSelect }: {
  incident: Incident;
  size?: "row" | "large";
  selected?: number | null;
  /** 提供時每一格可點選，並顯示變點標記。 */
  onSelect?: (index: number) => void;
}) {
  const stats = alertStats(incident);
  if (!stats.total) return null;
  const counts = new Array<number>(stats.total).fill(0);
  for (const model of Object.values(incident.investigation_report?.signal_findings?.model_alerts ?? {})) {
    for (const index of model.window_indexes) if (index < counts.length) counts[index] += 1;
  }
  const rms = incident.analysis_run?.windows.map((w) => w.features.rms ?? 0) ?? (incident.window_rms?.length ? incident.window_rms : undefined);
  // 長訊號的視窗很多，拿掉格距才排得下。
  const dense = stats.total > 60 ? " dense" : "";
  const min = rms ? Math.min(...rms) : 0;
  const span = rms ? Math.max(...rms) - min || 1 : 1;
  const models = Object.entries(incident.investigation_report?.signal_findings?.model_alerts ?? {});
  const changes = new Set(incident.investigation_report?.signal_findings?.change_point_window_indexes ?? []);
  const describe = (index: number) => {
    const hit = models.filter(([, d]) => d.window_indexes.includes(index)).map(([name]) => modelLabel(name));
    return `第 ${index} 窗：${hit.length ? `${hit.join("、")}告警` : "未告警"}${changes.has(index) ? "；訊號在此改變" : ""}`;
  };
  const height = (index: number) => (rms ? `${25 + (75 * ((rms[index] ?? min) - min)) / span}%` : "55%");
  const tone = (count: number) => (count > 1 ? "multi" : count ? "one" : "");
  const label = `${stats.total} 個視窗中 ${stats.alerted} 個告警，${stats.agreed} 個有多模型同意`;
  if (!onSelect) {
    return (
      <span className={`signal-strip ${size}${rms ? "" : " flat"}${dense}`} role="img" aria-label={label}>
        {counts.map((count, index) => <i key={index} className={tone(count)} style={{ height: height(index) }} title={describe(index)} />)}
      </span>
    );
  }
  return (
    <div className="strip-interactive">
      <div className={`signal-strip ${size}${dense}`} role="group" aria-label={label}>
        {counts.map((count, index) => (
          <button
            key={index}
            type="button"
            className={`${selected === index ? "selected" : ""} ${changes.has(index) ? "change" : ""}`}
            aria-pressed={selected === index}
            aria-label={describe(index)}
            title={describe(index)}
            onClick={() => onSelect(index)}
          >
            <i className={tone(count)} style={{ height: height(index) }} />
          </button>
        ))}
      </div>
      <p className="strip-readout" aria-live="polite">{selected == null ? "點任一格，查看那一秒的模型判斷與圖表位置。▲＝訊號改變點。" : describe(selected)}</p>
    </div>
  );
}

export function StripLegend() {
  return (
    <p className="strip-legend">
      <span><i className="multi" />2 個以上模型告警</span>
      <span><i className="one" />1 個模型告警</span>
      <span><i />未告警</span>
      <span>高度＝振幅 (RMS)；等高＝人工示意，無波形資料</span>
    </p>
  );
}
