import { useState } from "react";
import data from "../../notes-data.json";
import { BarChart, LineChart, Table } from "./charts";

const STRATEGIES = [["single", "只錄中負載"], ["mixed", "三種工況混在一起"], ["per_condition", "依工況分開"]] as const;
const MODELS = [["isolation_forest", "孤立森林"], ["one_class_svm", "單類 SVM"], ["lof", "局部離群因子"]] as const;

const READING = {
  single: "低負載和高負載整段都超過門檻。它們是健康的，只是沒出現在基線裡。",
  mixed: "誤報少了，但「正常」的範圍變寬，中負載故障的分數要很高才會超過門檻。",
  per_condition: "每段有自己的門檻（階梯狀）。健康段落安靜，故障段落清楚浮出。",
};

export function BaselineArticle() {
  const [active, setActive] = useState<(typeof STRATEGIES)[number][0]>("single");
  const results = data.baseline_summary["180_windows_per_condition"];
  const small = data.baseline_summary["60_windows_per_condition"];
  const example = data.baseline[active];
  const seconds = example.score.map((_, i) => i);
  const flagged = (from: number, to: number) => example.score.slice(from, to).filter((value, i) => value > example.threshold[from + i]).length;
  return (
    <>
      <h2>問題</h2>
      <p>異常偵測學的是「正常長什麼樣」。泵浦在 20 Hz 低負載和 45 Hz 高負載下都可能很健康，但振幅和主頻完全不同。如果基線只錄了中負載，模型會把換檔當成異常。</p>
      <p>「工況」指會改變正常訊號、而且事先知道的運轉條件，例如轉速、負載、製程配方。通常來自變頻器或 PLC 的紀錄。</p>

      <h2>同一段訊號，三種做法</h2>
      <p>前 40 秒低負載、中間 40 秒中負載、最後 40 秒高負載。只有第 60–80 秒（中負載後半）有軸承故障。</p>
      <div className="segmented" role="group" aria-label="選擇基線做法">
        {STRATEGIES.map(([key, label]) => (
          <button key={key} type="button" className={key === active ? "active" : ""} aria-pressed={key === active} onClick={() => setActive(key)}>{label}</button>
        ))}
      </div>
      <p className="note-callout">{READING[active]}</p>
      <LineChart title="振動強度（RMS）" x={seconds} xLabel="秒" yLabel="RMS" height={200} series={[{ name: "RMS", values: data.baseline.rms, color: 1 }]} marks={[{ at: 40, label: "中負載" }, { at: 80, label: "高負載" }]} />
      <LineChart title="局部離群因子分數與門檻" x={seconds} xLabel="秒" yLabel="分數" height={280} series={[{ name: "分數", values: example.score, color: 1 }, { name: "門檻", values: example.threshold, color: 2, dashed: true }]} marks={[{ at: 60, label: "故障開始" }]} />
      <Table head={["時段", "實際狀況", "超過門檻的視窗"]} rows={[
        ["0–39 秒", "低負載，健康", `${flagged(0, 40)} / 40`],
        ["40–59 秒", "中負載，健康", `${flagged(40, 60)} / 20`],
        ["60–79 秒", "中負載，軸承故障", `${flagged(60, 80)} / 20`],
        ["80–119 秒", "高負載，健康", `${flagged(80, 120)} / 40`],
      ]} />

      <h2>重複很多次的結果</h2>
      <p>三種工況、三種故障（軸承、鬆動、不對中）、10 組種子，每種工況 180 個基線視窗。</p>
      <div className="note-grid">
        <BarChart title="誤報率（越低越好）" max={1} groups={MODELS.map(([, label]) => label)} series={STRATEGIES.map(([key, name], i) => ({ name, color: (i + 1) as 1 | 2 | 3, values: MODELS.map(([model]) => results[model][key].false_alarm_rate) }))} />
        <BarChart title="召回率（越高越好）" max={1} groups={MODELS.map(([, label]) => label)} series={STRATEGIES.map(([key, name], i) => ({ name, color: (i + 1) as 1 | 2 | 3, values: MODELS.map(([model]) => results[model][key].recall) }))} />
      </div>
      <p>單一工況的高召回是假象：它對健康資料也有一半以上告警。分工況在誤報幾乎相同時，召回比混合基線高。</p>

      <h2>基線要多長</h2>
      <BarChart title="分工況做法的誤報率" max={0.15} groups={MODELS.map(([, label]) => label)} series={[
        { name: "每工況 60 窗", color: 2, values: MODELS.map(([model]) => small[model].per_condition.false_alarm_rate) },
        { name: "每工況 180 窗", color: 1, values: MODELS.map(([model]) => results[model].per_condition.false_alarm_rate) },
      ]} />
      <p>60 窗時，每個門檻只用 18 個視窗校準，抓得不準，誤報偏高。分工況的代價是每種工況都要收集足夠資料。</p>

      <h2>實作時踩到的坑</h2>
      <p className="note-callout">混合多工況基線時，如果照原本「最後 30% 當校準段」切，而資料是依工況串接的，校準段會只剩最後一種工況。要在每種工況內分別切。</p>

      <h2>限制</h2>
      <ul>
        <li>只在合成資料上驗證，工況差異比真實設備單純。</li>
        <li>工況要事先標註；連續變化的轉速要先分段，或改用把轉速當輸入的模型。</li>
        <li>沒有基線的工況會直接報錯，不借用別的工況猜。</li>
      </ul>
    </>
  );
}
