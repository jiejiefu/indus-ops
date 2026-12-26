import { useEffect, useState } from "react";

const SIGNAL_COLUMNS = ["signal", "value", "acceleration", "sensor_value"];
const BUCKETS = 600;

type Preview = { count: number; bars: Array<[number, number]>; peak: number } | { error: string };

// 只供上傳前目視確認；正式解析與檢核由後端完成。
function preview(text: string): Preview {
  const lines = text.split(/\r?\n/).filter(Boolean);
  const header = (lines[0] ?? "").split(",").map((name) => name.trim().replace(/^"|"$/g, ""));
  const column = SIGNAL_COLUMNS.map((name) => header.indexOf(name)).find((index) => index >= 0);
  if (column === undefined) return { error: `找不到訊號欄。目前欄位：${header.join(", ")}` };
  const values = lines.slice(1).map((line) => Number(line.split(",")[column])).filter(Number.isFinite);
  if (values.length === 0) return { error: "沒有可讀取的數值。" };
  const size = Math.max(1, Math.ceil(values.length / BUCKETS));
  const bars: Array<[number, number]> = [];
  let peak = 0;
  for (let start = 0; start < values.length; start += size) {
    let low = Infinity;
    let high = -Infinity;
    for (let i = start; i < Math.min(start + size, values.length); i += 1) {
      low = Math.min(low, values[i]);
      high = Math.max(high, values[i]);
    }
    peak = Math.max(peak, Math.abs(low), Math.abs(high));
    bars.push([low, high]);
  }
  return { count: values.length, bars, peak: peak || 1 };
}

export function FilePicker({ title, hint, file, onPick }: { title: string; hint: string; file: File | null; onPick: (file: File | null) => void }) {
  const [data, setData] = useState<Preview | null>(null);
  const [over, setOver] = useState(false);

  useEffect(() => {
    let active = true;
    setData(null);
    if (file && file.size <= 20_000_000) void file.text().then((text) => active && setData(preview(text)));
    return () => { active = false; };
  }, [file]);

  return (
    <div className="file-picker">
      <label
        className={`dropzone ${over ? "over" : ""} ${file ? "filled" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); onPick(e.dataTransfer.files[0] ?? null); }}
      >
        <strong>{title}</strong>
        <span>{file ? `${file.name}（${(file.size / 1_000_000).toFixed(2)} MB）` : "拖曳 CSV 到這裡，或點擊選擇"}</span>
        <small>{hint}</small>
        <input type="file" accept=".csv" aria-label={title} onChange={(e) => onPick(e.target.files?.[0] ?? null)} />
      </label>
      {data && "error" in data && <p className="preview-error">{data.error}</p>}
      {data && "bars" in data && (
        <figure className="trend-chart">
          <figcaption><strong>波形預覽</strong><span className="mono">{data.count.toLocaleString()} 點，峰值 {data.peak.toPrecision(3)}</span></figcaption>
          <svg viewBox={`0 0 ${BUCKETS} 100`} preserveAspectRatio="none" role="img" aria-label={`${title}波形預覽`}>
            {data.bars.map(([low, high], i) => {
              const x = ((i + 0.5) / data.bars.length) * BUCKETS;
              return <line key={i} className="chart-wave" x1={x} x2={x} y1={50 - (high / data.peak) * 46} y2={50.5 - (low / data.peak) * 46} />;
            })}
          </svg>
        </figure>
      )}
    </div>
  );
}
