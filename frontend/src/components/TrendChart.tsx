import { useState } from "react";

const W = 600;
const H = 150;
const PAD = { left: 52, right: 10, top: 10, bottom: 20 };

export function formatValue(value: number): string {
  const size = Math.abs(value);
  if (size !== 0 && size < 0.001) return value.toExponential(1);
  return size >= 1000 ? value.toFixed(0) : value.toPrecision(3);
}

// 單一序列的視窗趨勢圖；虛線為 PELT 變點，水平線為門檻。
export function TrendChart({ title, values, changePoints, threshold, marker }: { title: string; values: number[]; changePoints: number[]; threshold?: number[]; marker?: number | null }) {
  const [hover, setHover] = useState<number | null>(null);
  if (values.length === 0) return null;
  const all = threshold === undefined ? values : [...values, ...threshold];
  let low = Math.min(...all);
  let high = Math.max(...all);
  if (low === high) { low -= 1; high += 1; }
  const step = values.length > 1 ? (W - PAD.left - PAD.right) / (values.length - 1) : 0;
  const x = (i: number) => PAD.left + i * step;
  const y = (v: number) => PAD.top + (1 - (v - low) / (high - low)) * (H - PAD.top - PAD.bottom);
  const over = (v: number, i: number) => threshold !== undefined && v > threshold[i];

  function move(event: React.PointerEvent<SVGSVGElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const px = ((event.clientX - box.left) / box.width) * W;
    setHover(Math.max(0, Math.min(values.length - 1, step ? Math.round((px - PAD.left) / step) : 0)));
  }

  return (
    <figure className="trend-chart">
      <figcaption>
        <strong>{title}</strong>
        <span className="mono">{hover === null ? "" : `視窗 ${hover}：${formatValue(values[hover])}${over(values[hover], hover) ? "（超過門檻）" : ""}`}</span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}，各視窗趨勢`} onPointerMove={move} onPointerLeave={() => setHover(null)}>
        {[low, high].map((v) => (
          <g key={v}>
            <line className="chart-grid" x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} />
            <text className="chart-label" x={PAD.left - 6} y={y(v) + 4} textAnchor="end">{formatValue(v)}</text>
          </g>
        ))}
        {changePoints.map((i) => <line key={i} className="chart-change" x1={x(i)} x2={x(i)} y1={PAD.top} y2={H - PAD.bottom} />)}
        {/* 依工況分基線時門檻逐窗不同，畫成階梯線。 */}
        {threshold !== undefined && <polyline className="chart-threshold" fill="none" points={threshold.map((v, i) => `${x(Math.max(0, i - 0.5))},${y(v)} ${x(Math.min(values.length - 1, i + 0.5))},${y(v)}`).join(" ")} />}
        {marker != null && marker < values.length && <line className="chart-marker" x1={x(marker)} x2={x(marker)} y1={PAD.top} y2={H - PAD.bottom} />}
        <polyline className="chart-line" points={values.map((v, i) => `${x(i)},${y(v)}`).join(" ")} />
        {values.map((v, i) => (over(v, i) ? <circle key={i} className="chart-alert" cx={x(i)} cy={y(v)} r={4} /> : null))}
        {hover !== null && <circle className="chart-hover" cx={x(hover)} cy={y(values[hover])} r={5} />}
        <text className="chart-label" x={PAD.left} y={H - 4}>視窗 0</text>
        <text className="chart-label" x={W - PAD.right} y={H - 4} textAnchor="end">{values.length - 1}</text>
      </svg>
    </figure>
  );
}
