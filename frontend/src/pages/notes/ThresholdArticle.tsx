import data from "../../notes-data.json";
import { BarChart, LineChart, Table } from "./charts";

export function ThresholdArticle() {
  const { threshold } = data;
  return (
    <>
      <h2>模型只給分數，告警是人決定的</h2>
      <p>異常偵測模型輸出一個分數，越高代表越不像基線。要變成告警，得畫一條線。線畫在哪裡，決定了誤報和漏報的比例，沒有一條線能同時讓兩者歸零。</p>

      <h2>分數的分布會重疊</h2>
      <LineChart
        title="健康與故障資料的分數分布（局部離群因子，30 組合成資料）"
        x={threshold.bins}
        xLabel="異常分數"
        yLabel="佔比"
        height={300}
        series={[
          { name: "健康", values: threshold.healthy, color: 1 },
          { name: "軸承故障", values: threshold.bearing_fault, color: 2 },
          { name: "不對中", values: threshold.misalignment, color: 3 },
        ]}
        caption="重疊的部分無論線畫在哪裡都分不開。超過 2.4 的分數併入最右邊一格。"
      />
      <p>軸承故障的分布明顯右移；不對中和健康重疊很多，所以比較難抓。</p>

      <h2>只用健康資料訂門檻</h2>
      <p>現場通常沒有故障資料。做法是保留一段沒參與訓練的健康資料，取分數的某個百分位數當門檻。P95 的意思是：健康資料中有 95% 低於這條線。</p>
      <BarChart
        title="不同百分位數的取捨"
        caption="數值為超過門檻的視窗比例。健康那一列就是誤報率。"
        max={1}
        groups={threshold.quantiles.map((row) => (row.q === 1 ? "最大值" : `P${row.q * 100}`))}
        series={[
          { name: "健康（誤報）", color: 1, values: threshold.quantiles.map((row) => row.healthy) },
          { name: "軸承故障（抓到）", color: 2, values: threshold.quantiles.map((row) => row.bearing_fault) },
          { name: "不對中（抓到）", color: 3, values: threshold.quantiles.map((row) => row.misalignment) },
        ]}
      />
      <p>從 P95 提高到 P99，誤報大約少一半，但不對中的抓到率也明顯下降。該選哪個，看漏掉一次故障和多派一次人，哪個代價比較高。</p>

      <h2>降低誤報的另一個方法：要求連續告警</h2>
      <p>單一視窗超過門檻可能只是撞擊。要求連續 3 筆超過才通知，可以濾掉大部分瞬時干擾，代價是晚幾筆才知道。本專案的 IMS 評估就用這個規則。</p>

      <h2>門檻不能在考卷上挑</h2>
      <p>本專案的 CWRU 跨負載實驗比較了幾種門檻策略，孤立森林用「中位數＋5 倍 MAD」時，健康資料不誤報的比例從 0.838 提高到 0.932。</p>
      <Table head={["模型（48 kHz）", "P95", "P99", "中位數＋5×MAD"]} rows={[
        ["孤立森林", "0.838", "0.838", "0.932"],
        ["單類 SVM", "0.554", "0.554", "0.554"],
        ["局部離群因子", "0.554", "0.554", "0.500"],
      ]} />
      <p className="note-callout">但這個策略是直接在測試資料上比較後選出的，0.932 可能偏樂觀。正確做法是另留驗證資料挑門檻，挑完再用測試資料算一次。</p>
      <p>表裡另一個訊息：單類 SVM 和局部離群因子換門檻幾乎沒用，因為它們在沒看過的負載上整個分數分布都移動了。那是工況問題，不是門檻問題。</p>
    </>
  );
}
