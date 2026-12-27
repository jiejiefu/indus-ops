import { useState } from "react";
import report from "../../drift-report.json";
import { BarChart, LineChart, Table } from "./charts";

const TYPE_NAMES: Record<string, string> = {
  stable: "穩定",
  transient: "瞬時異常",
  condition_change: "工況改變",
  sensor_bias: "感測器偏壓",
  high_frequency_change: "高頻衝擊變化",
  low_frequency_change: "低頻振動變化",
  proportional_scaling: "整體等比例變化",
};

const EVIDENCE = [["bias", "直流偏壓"], ["frequency", "主頻"], ["high_up", "高頻佔比上升"], ["impulsive", "衝擊性"], ["high_down", "高頻佔比下降"], ["amplitude", "整體振幅"], ["peak_score", "短暫尖峰"]] as const;

const READING: Record<string, string> = {
  healthy: "四條曲線都在固定範圍內跳動，沒有方向性。這是判斷其他情境時的參照。",
  shock: "分數只在兩個時間點衝高，之後立刻回到原狀。持續性的指標（中位數偏移）幾乎不動，所以判為瞬時異常。",
  speed: "第 20 秒轉速提高後，振幅和分數整段墊高。主頻跟著改變是關鍵線索，要先排除。",
  bias: "只有直流偏壓那張圖一路爬升。機械振動不會讓平均值長期偏移，這通常是感測器、接線或放大器的問題。",
  gain: "振幅緩慢上升，但高頻佔比沒有跟著變。所有頻帶一起放大，像是感測器靈敏度或負載改變。",
  imbalance: "振幅上升，高頻佔比反而下降：只有低頻（轉頻）在長大。",
  bearing: "整體振幅幾乎看不出來，但高頻佔比明顯上升。只看 RMS 會漏掉這種故障。",
};

export function DriftArticle() {
  const [active, setActive] = useState("gain");
  const scenario = report.scenarios.find((item) => item.id === active) ?? report.scenarios[0];
  const before = report.first_attempt as Record<string, number>;
  const stats = scenario.example.statistics as Record<string, number>;
  const limits = report.limits as Record<string, number>;
  const seconds = scenario.example.rms.map((_, i) => i);
  return (
    <>
      <h2>先講結論</h2>
      <p>單看一條振動訊號，無法完全分開「異常」和「漂移」。可以做到的是依序排除外在原因，再用「哪個頻帶在變、變了多久」縮小範圍，最後由現場資訊確認。</p>
      <p>「漂移」本身也要分兩種：感測器或工況造成的<strong>資料漂移</strong>，以及設備真的在變壞的<strong>劣化</strong>。兩者在趨勢圖上都是緩慢上升，但處置完全不同。</p>

      <h2>四種情況各長什麼樣</h2>
      <Table head={["類型", "訊號上的樣子", "需要哪些資訊確認"]} rows={[
        ["瞬時異常", "少數幾個視窗突出，之後回到原狀", "事件紀錄、人員作業、啟停"],
        ["工況改變", "主頻改變，和轉速或配方切換同時發生", "變頻器、PLC、製程配方紀錄"],
        ["感測器漂移", "直流偏壓移動，或所有頻帶等比例放大", "校正紀錄、同機台另一顆感測器、換線時間"],
        ["機械劣化", "特定頻帶持續成長且不會自己恢復", "現場檢查、拆檢、同型機台比較"],
      ]} />

      <h2>判斷順序</h2>
      <p>順序代表先排除外在原因，再懷疑機械。任何一步成立就停下來。</p>
      <ol className="flow-list">
        <li><strong>主頻變了嗎？</strong>是：工況改變。</li>
        <li><strong>直流偏壓移動了嗎？</strong>是：懷疑感測器。</li>
        <li><strong>高頻佔比或衝擊性上升了嗎？</strong>是：高頻衝擊變化。</li>
        <li><strong>整體振幅變了嗎？</strong>高頻佔比下降代表只有低頻成長；不變代表各頻帶等比例縮放。</li>
        <li><strong>只有短暫尖峰嗎？</strong>是：瞬時異常；否則視為穩定。</li>
      </ol>
      <p>「高頻佔比」是 300–900 Hz 包絡解調後的振幅除以整體振幅。感測器增益改變時分子分母一起放大，比值不變，所以能把增益漂移和機械衝擊分開。</p>

      <h2>逐一看七種情境</h2>
      <p>合成訊號，每段 {report.seconds} 秒。選一個情境：</p>
      <div className="segmented" role="group" aria-label="選擇情境">
        {report.scenarios.map((item) => (
          <button key={item.id} type="button" className={item.id === active ? "active" : ""} aria-pressed={item.id === active} onClick={() => setActive(item.id)}>{item.label}</button>
        ))}
      </div>
      <p className="note-callout">{READING[scenario.id]}</p>
      <div className="note-grid">
        <LineChart title="整體振幅（RMS）" x={seconds} xLabel="秒" yLabel="振幅" series={[{ name: "RMS", values: scenario.example.rms, color: 1 }]} />
        <LineChart title="高頻佔比" x={seconds} xLabel="秒" yLabel="比值" series={[{ name: "高頻佔比", values: scenario.example.ratio, color: 1 }]} />
        <LineChart title="直流偏壓（視窗平均值）" x={seconds} xLabel="秒" yLabel="平均值" series={[{ name: "平均值", values: scenario.example.mean, color: 1 }]} />
        <LineChart title="偏離基線分數" x={seconds} xLabel="秒" yLabel="分數" series={[{ name: "分數", values: scenario.example.score, color: 1 }, { name: "尖峰門檻", values: seconds.map(() => report.limits.peak_score), color: 2, dashed: true }]} />
      </div>
      <BarChart
        title="這個情境的各項證據，是門檻的幾倍"
        caption="超過 1 倍代表該項成立。主頻的門檻為 0（健康資料從不改變），有變化一律記為超過；超過 4 倍以 4 顯示。"
        max={4}
        unit=" 倍"
        groups={EVIDENCE.map(([, name]) => name)}
        series={[{ name: "倍數", color: 1, values: EVIDENCE.map(([key]) => Math.round(100 * Math.min(4, limits[key] > 0 ? stats[key] / limits[key] : stats[key] > 0 ? 4 : 0)) / 100) }]}
      />

      <h2>實驗結果</h2>
      <p>門檻只用 {report.calibration_runs} 組健康資料決定，再用另外 {report.test_runs} 組沒看過的資料評估。</p>
      <BarChart
        title="判斷正確率：第一版與改版後"
        max={100}
        unit="%"
        groups={report.scenarios.map((item) => item.label)}
        series={[
          { name: "第一版", color: 2, values: report.scenarios.map((item) => Math.round(before[item.id] * 100)) },
          { name: "改版後", color: 1, values: report.scenarios.map((item) => Math.round(item.accuracy * 100)) },
        ]}
      />
      <p>第一版只看振幅和波形形狀：不平衡全部誤認為衝擊故障，軸承故障大多被當成振幅偏移，原因是沒有區分「哪個頻帶在變」。改版規則是看過這些失敗後設計的，所以改用另一批資料重新評估，否則分數會偏樂觀。</p>
      <Table head={["情境", "應判為", "改版後正確率", "ADWIN 回報「有變化」"]} rows={report.scenarios.map((item) => [item.label, TYPE_NAMES[item.expected], `${Math.round(item.accuracy * 100)}%`, `${Math.round(item.adwin_rate * 100)}%`])} />
      <p>通用漂移偵測器 ADWIN 對轉速、感測器和故障幾乎一律回報有變化。它能回答「有沒有變」，不能回答「為什麼變」。</p>

      <h2>換到半導體製程怎麼用</h2>
      <p>同一套思路可以套用，但以下是依原理推論，本專案沒有用製程資料驗證：</p>
      <Table head={["振動的線索", "製程上的對應"]} rows={[
        ["轉速、主頻", "配方（recipe）、產品切換：先依配方分組再比較"],
        ["直流偏壓", "感測器零點、MFC 或壓力計校正"],
        ["所有頻帶等比例", "量測增益、機台間匹配（matching）差異"],
        ["特定頻帶成長", "特定參數單獨偏移，例如只有某段步驟的電漿阻抗改變"],
        ["是否自己恢復", "保養（PM）前後是否跳回、腔體季化（seasoning）效應"],
      ]} />

      <h2>現場檢查清單</h2>
      <ul>
        <li>告警時間前後有沒有換配方、換產品、保養或校正？</li>
        <li>同機台另一顆感測器、同型機台是否也看到？</li>
        <li>停機再啟動後數值有沒有回到原狀？</li>
        <li>基線是什麼時候、在什麼工況下錄的？</li>
      </ul>

      <h2>限制與延伸閱讀</h2>
      <ul>
        <li>全部是合成訊號，規則也是針對這些情境設計的，不代表現場準確率。</li>
        <li>分類名稱描述「訊號怎麼變」，不是根因。低頻成長可能是不平衡，也可能是負載變大。</li>
        <li>兩件事同時發生時，只回報順序在前的那一項。</li>
        <li>健康資料要夠多；只用 8 組訂門檻時部分門檻接近零，增益漂移常被誤判。</li>
        <li><a href="https://doi.org/10.1145/2523813" target="_blank" rel="noreferrer">Gama 等，A Survey on Concept Drift Adaptation（2014）</a></li>
        <li><a href="https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11294200/" target="_blank" rel="noreferrer">概念漂移的定位與解釋（綜述）</a></li>
        <li>重現：<code>PYTHONPATH=src python scripts/evaluate_drift_triage.py</code></li>
      </ul>
    </>
  );
}
