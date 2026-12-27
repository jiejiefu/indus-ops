import { useEffect, useRef, useState } from "react";

export type Series = { name: string; values: number[]; color: 1 | 2 | 3; dashed?: boolean };

const PAD = { left: 76, right: 14, top: 12, bottom: 44 };

/** 以實際寬度繪圖，手機上文字也不會跟著縮小。 */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(260, entry.contentRect.width)));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

const format = (value: number) => {
  const size = Math.abs(value);
  if (size === 0) return "0";
  if (size < 0.001) return Number(value.toFixed(4)).toString();
  return size >= 100 ? value.toFixed(0) : Number(value.toPrecision(3)).toString();
};

export function LineChart({ title, caption, x, series, xLabel, yLabel, height = 240, marks = [] }: {
  title: string;
  caption?: string;
  x?: number[];
  series: Series[];
  xLabel: string;
  yLabel: string;
  height?: number;
  marks?: Array<{ at: number; label: string }>;
}) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const length = series[0].values.length;
  const xs = x ?? series[0].values.map((_, i) => i);
  const all = series.flatMap((s) => s.values);
  let low = Math.min(...all);
  let high = Math.max(...all);
  if (high === low) { high += 1; low -= 1; }
  const x0 = xs[0];
  const x1 = xs[length - 1];
  const px = (value: number) => PAD.left + ((value - x0) / (x1 - x0 || 1)) * (width - PAD.left - PAD.right);
  const py = (value: number) => PAD.top + (1 - (value - low) / (high - low)) * (height - PAD.top - PAD.bottom);
  const at = hover === null ? null : Math.min(hover, length - 1);

  return (
    <figure className="note-chart">
      <figcaption>{title}</figcaption>
      {series.length > 1 && (
        <ul className="chart-legend">
          {series.map((s) => <li key={s.name}><i className={`swatch s${s.color}${s.dashed ? " dashed" : ""}`} />{s.name}</li>)}
        </ul>
      )}
      <div ref={ref}>
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={`${title}。橫軸 ${xLabel}，縱軸 ${yLabel}`}
          onPointerLeave={() => setHover(null)}
          onPointerMove={(event) => {
            const offset = event.clientX - event.currentTarget.getBoundingClientRect().left;
            const value = x0 + ((offset - PAD.left) / (width - PAD.left - PAD.right)) * (x1 - x0);
            let best = 0;
            xs.forEach((item, i) => { if (Math.abs(item - value) < Math.abs(xs[best] - value)) best = i; });
            setHover(best);
          }}
        >
          {[low, (low + high) / 2, high].map((tick) => (
            <g key={tick}>
              <line className="grid" x1={PAD.left} x2={width - PAD.right} y1={py(tick)} y2={py(tick)} />
              <text x={PAD.left - 8} y={py(tick) + 4} textAnchor="end">{format(tick)}</text>
            </g>
          ))}
          {[x0, (x0 + x1) / 2, x1].map((tick, i) => (
            <text key={tick} x={px(tick)} y={height - 24} textAnchor={(["start", "middle", "end"] as const)[i]}>{format(tick)}</text>
          ))}
          <text className="axis-name" x={(PAD.left + width - PAD.right) / 2} y={height - 5} textAnchor="middle">{xLabel}</text>
          <text className="axis-name" transform={`translate(13 ${(height - PAD.bottom) / 2}) rotate(-90)`} textAnchor="middle">{yLabel}</text>
          {marks.map((mark) => (
            <g key={mark.label}>
              <line className="mark" x1={px(mark.at)} x2={px(mark.at)} y1={PAD.top} y2={height - PAD.bottom} />
              <text x={px(mark.at) + 5} y={PAD.top + 11}>{mark.label}</text>
            </g>
          ))}
          {series.map((s) => (
            <polyline key={s.name} className={`line s${s.color}${s.dashed ? " dashed" : ""}`} points={s.values.map((v, i) => `${px(xs[i])},${py(v)}`).join(" ")} />
          ))}
          {at !== null && <line className="cursor" x1={px(xs[at])} x2={px(xs[at])} y1={PAD.top} y2={height - PAD.bottom} />}
        </svg>
      </div>
      <p className="chart-readout">
        {at === null ? (caption ?? "移到圖上可看數值。") : `${xLabel} ${format(xs[at])}：${series.map((s) => `${s.name} ${format(s.values[at])}`).join("，")}`}
      </p>
    </figure>
  );
}

export function BarChart({ title, caption, groups, series, max, unit = "" }: {
  title: string;
  caption?: string;
  groups: string[];
  series: Array<{ name: string; values: number[]; color: 1 | 2 | 3 }>;
  max: number;
  unit?: string;
}) {
  return (
    <figure className="note-chart">
      <figcaption>{title}</figcaption>
      {series.length > 1 && (
        <ul className="chart-legend">{series.map((s) => <li key={s.name}><i className={`swatch s${s.color}`} />{s.name}</li>)}</ul>
      )}
      {groups.map((group, g) => (
        <div key={group} className="bar-group">
          <span>{group}</span>
          <div>
            {series.map((s) => (
              <div key={s.name} className="bar-line" title={`${group}，${s.name}：${format(s.values[g])}${unit}`}>
                <i className={`s${s.color}`} style={{ width: `${(Math.max(0, s.values[g]) / max) * 80}%` }} />
                <b>{format(s.values[g])}{unit}</b>
              </div>
            ))}
          </div>
        </div>
      ))}
      {caption && <p className="chart-readout">{caption}</p>}
    </figure>
  );
}

export function Table({ head, rows }: { head: string[]; rows: string[][] }) {
  return (
    <div className="table-wrap" tabIndex={0}>
      <table className="data-table">
        <thead><tr>{head.map((cell) => <th key={cell}>{cell}</th>)}</tr></thead>
        <tbody>{rows.map((row) => <tr key={row.join("|")}>{row.map((cell, i) => <td key={i}>{cell}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
