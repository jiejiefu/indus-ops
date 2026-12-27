import { useState } from "react";
import data from "../../notes-data.json";
import { BarChart, LineChart, Table } from "./charts";

const WHAT: Record<string, string> = {
  healthy: "轉頻 30 Hz 和它的倍頻，加上寬頻雜訊。偶爾有小衝擊是刻意放的干擾。",
  imbalance: "轉子重心偏離轉軸，每轉一圈推一次：頻譜上 30 Hz 那根變高，其他大致不變。",
  misalignment: "兩軸沒對準，一圈受力兩次以上：60 Hz、90 Hz 的倍頻變明顯。",
  looseness: "固定不牢造成間歇撞擊：出現半倍頻（15 Hz）和隨機的高頻衝擊。",
  bearing_fault: "滾動體每次經過缺陷就敲一下，激起高頻共振。波形上只多了小尖刺，要看包絡頻譜才清楚。",
};

export function SignalArticle() {
  const [active, setActive] = useState("imbalance");
  const healthy = data.gallery[0];
  const item = data.gallery.find((entry) => entry.id === active) ?? healthy;
  const time = item.waveform.map((_, i) => i / 2);
  const compare = <T extends number[]>(values: T, reference: T) =>
    item.id === "healthy"
      ? [{ name: item.label, values, color: 1 as const }]
      : [{ name: "健康", values: reference, color: 2 as const }, { name: item.label, values, color: 1 as const }];
  return (
    <>
      <h2>三種看訊號的方式</h2>
      <p>同一段振動，看的角度不同，能發現的問題也不同。</p>
      <Table head={["看法", "做什麼", "適合發現"]} rows={[
        ["波形（時域）", "直接看振幅隨時間變化", "大衝擊、整體變大"],
        ["頻譜（頻域）", "拆成各個頻率的強度", "不平衡、不對中等和轉速同步的問題"],
        ["包絡頻譜", "先取高頻帶，再看它的「外框」多久起伏一次", "軸承、齒輪等週期性撞擊"],
      ]} />

      <h2>五種機況比一比</h2>
      <p>這裡刻意把合成訊號的量測雜訊調得很低，才看得清各故障的特徵。雜訊接近現場程度時，同樣的峰值可能完全被蓋住。</p>
      <div className="segmented" role="group" aria-label="選擇機況">
        {data.gallery.map((entry) => (
          <button key={entry.id} type="button" className={entry.id === active ? "active" : ""} aria-pressed={entry.id === active} onClick={() => setActive(entry.id)}>{entry.label}</button>
        ))}
      </div>
      <p className="note-callout">{WHAT[item.id]}</p>
      <LineChart title="波形（0.3 秒）" x={time} xLabel="毫秒" yLabel="加速度（無單位）" series={compare(item.waveform, healthy.waveform)} />
      <LineChart title="頻譜（0–1000 Hz）" x={item.spectrum.hz} xLabel="Hz" yLabel="強度" series={compare(item.spectrum.value, healthy.spectrum.value)} />
      <LineChart title="包絡頻譜（300–900 Hz 解調後）" x={item.envelope.hz} xLabel="Hz" yLabel="強度" caption="軸承故障時，衝擊的重複頻率（約 142 Hz，轉頻的 4.72 倍）會在這裡冒出來。其他機況沒有這個峰。" series={compare(item.envelope.value, healthy.envelope.value)} />

      <h2>壓縮成幾個數字</h2>
      <p>模型吃的不是波形，而是每秒算出的特徵。下面是同樣五種機況的平均值：</p>
      <div className="note-grid">
        {([["rms", "RMS：整體能量"], ["crest_factor", "波峰因數：最大值是 RMS 的幾倍"], ["kurtosis", "峰度：尖刺有多明顯"], ["bp_envelope_rms", "高頻包絡 RMS：撞擊能量"]] as const).map(([key, title]) => {
          const values = data.gallery.map((entry) => entry.features[key]);
          const floor = Math.min(0, ...values);
          return floor < 0 ? (
            <figure key={key} className="note-chart">
              <figcaption>{title}</figcaption>
              <Table head={["機況", "數值"]} rows={data.gallery.map((entry) => [entry.label, String(entry.features[key])])} />
            </figure>
          ) : (
            <BarChart key={key} title={title} max={Math.max(...values)} groups={data.gallery.map((entry) => entry.label)} series={[{ name: title, values, color: 1 }]} />
          );
        })}
      </div>
      <p>可以看到：故障剛發生時，單一特徵的差距很小。這就是為什麼要同時看多個特徵，也是為什麼需要模型。</p>

      <h2>取樣率決定看得到什麼</h2>
      <p>取樣率的一半（Nyquist 頻率）是能分辨的上限。本專案預設 2,000 Hz，只能看到 1,000 Hz 以下，而真實軸承的早期衝擊常激起好幾千赫茲的共振。公開資料的實測見「取樣率與早期偵測」那篇。</p>
      <p className="note-callout">以上全部是合成訊號，用來理解原理。真實機台的頻譜會複雜得多，例如皮帶頻率、電源頻率和鄰近設備的傳導。</p>
    </>
  );
}
