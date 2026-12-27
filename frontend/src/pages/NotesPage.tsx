import { useState } from "react";
import { TrendChart } from "../components/TrendChart";
import report from "../drift-report.json";

const TYPE_NAMES: Record<string, string> = {
  stable: "穩定",
  transient: "瞬時異常",
  condition_change: "工況改變",
  sensor_bias: "感測器偏壓",
  high_frequency_change: "高頻衝擊變化",
  low_frequency_change: "低頻振動變化",
  proportional_scaling: "整體等比例變化",
};

const FRAMEWORK = [
  ["瞬時異常", "少數幾個視窗突出，之後回到原狀", "事件紀錄、人員作業、啟停"],
  ["工況改變", "主頻改變，且和轉速或配方切換同時發生", "變頻器、PLC、製程配方紀錄"],
  ["感測器漂移", "直流偏壓移動，或所有頻帶等比例放大", "校正紀錄、同機台另一顆感測器、換線時間"],
  ["機械劣化", "特定頻帶持續成長且不會自己恢復", "現場檢查、拆檢、同型機台比較"],
];

const NOTES = [
  { title: "基線要涵蓋所有工況，或分開建", text: "只用中負載當基線時，健康資料有一半以上被告警；分工況後降到約 7%。看到很高的召回率，要同時看誤報率。", source: "本專案合成實驗：依工況分基線" },
  { title: "門檻不能在考卷上挑", text: "本專案的 CWRU 評估直接在測試資料上比較門檻策略，結果可能偏樂觀。正確做法是另留一份驗證資料。", source: "本專案 CWRU 評估的已知缺點" },
  { title: "降取樣會讓早期故障變晚被看到", text: "IMS 自然退化資料中，同一組特徵從 20.48 kHz 降到 2.048 kHz，首次連續告警晚了約一天以上。先確認取樣率，再談模型。", source: "本專案 IMS 評估" },
  { title: "校準段切法會悄悄出錯", text: "多工況資料依序串接時，取最後 30% 當校準段，只會校準到最後一種工況。要在每個工況內分別切。", source: "實作分工況基線時的發現" },
  { title: "告警不等於根因", text: "模型只知道「和基線不同」。轉速、感測器、人員作業都能造成告警，判定前要先排除這些。", source: "本專案的設計原則" },
];

function Report() {
  const [active, setActive] = useState("gain");
  const scenario = report.scenarios.find((item) => item.id === active) ?? report.scenarios[0];
  const before = report.first_attempt as Record<string, number>;
  const percent = (value: number) => `${Math.round(value * 100)}%`;
  return (
    <>
      <section className="detail-section">
        <h2>結論</h2>
        <p>單看一條振動訊號，無法完全分開「異常」和「漂移」。可以做到的是依序排除外在原因，再用「哪個頻帶在變、變了多久」縮小範圍，最後由現場資訊確認。</p>
        <p>「漂移」本身也要分兩種：感測器或工況造成的<strong>資料漂移</strong>，以及設備真的在變壞的<strong>劣化</strong>。兩者在圖上都是緩慢上升。</p>
      </section>

      <section className="detail-section">
        <h2>判斷框架</h2>
        <div className="table-wrap" tabIndex={0}>
          <table className="data-table">
            <thead><tr><th>類型</th><th>訊號上的樣子</th><th>需要哪些資訊確認</th></tr></thead>
            <tbody>{FRAMEWORK.map((row) => <tr key={row[0]}>{row.map((cell) => <td key={cell}>{cell}</td>)}</tr>)}</tbody>
          </table>
        </div>
        <p className="panel-note">程式依序檢查：主頻 → 直流偏壓 → 高頻佔比與衝擊性 → 整體振幅（再分低頻成長或等比例放大）→ 短暫尖峰。高頻佔比是包絡解調頻帶振幅除以整體振幅，感測器增益改變時它不會變。</p>
      </section>

      <section className="detail-section">
        <h2>情境實驗</h2>
        <p>合成訊號，每段 {report.seconds} 秒。門檻只用 {report.calibration_runs} 組健康資料決定，再用另外 {report.test_runs} 組沒看過的資料評估。</p>
        <div className="segmented" role="group" aria-label="選擇情境">
          {report.scenarios.map((item) => (
            <button key={item.id} type="button" className={item.id === active ? "active" : ""} aria-pressed={item.id === active} onClick={() => setActive(item.id)}>{item.label}</button>
          ))}
        </div>
        <p className="panel-note">以下是其中一組樣本，橫軸為秒。</p>
        <div className="chart-grid-layout">
          <TrendChart title="整體振幅（RMS）" values={scenario.example.rms} changePoints={[]} />
          <TrendChart title="高頻佔比" values={scenario.example.ratio} changePoints={[]} />
          <TrendChart title="直流偏壓（平均值）" values={scenario.example.mean} changePoints={[]} />
          <TrendChart title="偏離基線分數" values={scenario.example.score} changePoints={[]} threshold={scenario.example.score.map(() => report.limits.peak_score)} />
        </div>
      </section>

      <section className="detail-section">
        <h2>結果</h2>
        <div className="table-wrap" tabIndex={0}>
          <table className="data-table">
            <thead><tr><th>情境</th><th>應判為</th><th>第一版正確率</th><th>改版後正確率</th><th>ADWIN 回報「有變化」</th></tr></thead>
            <tbody>
              {report.scenarios.map((item) => (
                <tr key={item.id}>
                  <td>{item.label}</td>
                  <td>{TYPE_NAMES[item.expected]}</td>
                  <td className="mono">{percent(before[item.id])}</td>
                  <td className="mono">{percent(item.accuracy)}</td>
                  <td className="mono">{percent(item.adwin_rate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul>
          <li>第一版只看振幅和波形形狀，不平衡全部誤認為衝擊故障，軸承故障大多被當成振幅偏移。原因是沒有區分「哪個頻帶在變」。改版規則是看過這些失敗後設計的，所以改用另一批資料重新評估。</li>
          <li>通用漂移偵測器 ADWIN 對轉速、感測器和故障幾乎一律回報有變化。它能回答「有沒有變」，不能回答「為什麼變」。偶發撞擊它沒有回報。</li>
          <li>剩下的錯誤主要是增益漂移和軸承故障偶爾被判為感測器偏壓。</li>
        </ul>
      </section>

      <section className="detail-section">
        <h2>限制</h2>
        <ul>
          <li>全部是合成訊號，規則也是針對這些情境設計的，不代表現場準確率。</li>
          <li>分類名稱描述的是「訊號怎麼變」，不是根因。低頻成長可能是不平衡，也可能是負載變大。</li>
          <li>兩件事同時發生（例如換轉速時剛好出現故障）只會回報排序在前的那一項。</li>
          <li>需要健康基線；基線本身已經劣化時看不出來。</li>
          <li>健康資料要夠多。只用 8 組健康樣本訂門檻時，部分門檻接近零，增益漂移常被誤判。</li>
        </ul>
      </section>

      <section className="detail-section">
        <h2>延伸閱讀與重現</h2>
        <ul>
          <li><a href="https://doi.org/10.1145/2523813" target="_blank" rel="noreferrer">Gama 等，A Survey on Concept Drift Adaptation（2014）</a></li>
          <li><a href="https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11294200/" target="_blank" rel="noreferrer">概念漂移的定位與解釋（綜述）</a></li>
          <li>使用套件：NumPy、SciPy（Wasserstein 距離、Spearman）、pandas、river（ADWIN）。</li>
          <li>重現：<code>PYTHONPATH=src python scripts/evaluate_drift_triage.py</code></li>
        </ul>
      </section>
    </>
  );
}

export function NotesPage() {
  const [view, setView] = useState<"report" | "notes">("report");
  return (
    <div className="notes-page">
      <section className="page-heading">
        <div>
          <h1>異常還是漂移？</h1>
          <p>告警響了，先分清楚是設備、感測器，還是操作條件變了。</p>
        </div>
      </section>
      <div className="segmented" role="group" aria-label="內容">
        <button type="button" className={view === "report" ? "active" : ""} aria-pressed={view === "report"} onClick={() => setView("report")}>分析報告</button>
        <button type="button" className={view === "notes" ? "active" : ""} aria-pressed={view === "notes"} onClick={() => setView("notes")}>實務筆記</button>
      </div>
      {view === "report" ? <Report /> : (
        <section className="detail-section">
          {NOTES.map((note) => (
            <article key={note.title}>
              <h2>{note.title}</h2>
              <p>{note.text}</p>
              <p className="panel-note">依據：{note.source}</p>
            </article>
          ))}
        </section>
      )}
    </div>
  );
}
