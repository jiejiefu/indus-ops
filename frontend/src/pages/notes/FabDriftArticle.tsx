import data from "../../fab-drift-notes.json";
import { LineChart, Table } from "./charts";

export function FabDriftArticle() {
  return (
    <>
      <p className="note-callout">以下數值全部是合成的（某個量測目標值 100），只用來說明方法。可接受差異 ±{data.margin} 是虛構的，實務上要由製程規格決定。</p>

      <h2>兩台機台「一樣」嗎？</h2>
      <p>常見做法是做 t 檢定，p 值小就說不匹配。問題是 p 值回答的是「有沒有任何差異」，不是「差異大到需要處理嗎」。資料夠多時，再小的差異都會顯著。</p>
      <p>等效性檢定反過來問：差異的 90% 信賴區間，是不是整段落在可接受範圍內？</p>
      <Table
        head={["情境", "每台批數", "平均差（90% 區間）", "t 檢定 p 值", "平均是否等效", "標準差比"]}
        rows={data.matching.map((row) => [row.name, String(row.n), `${row.diff}（${row.low} 到 ${row.high}）`, String(row.p), row.equivalent ? "是" : "無法認定", `${row.std_ratio} 倍`])}
      />
      <ul>
        <li>大量資料那列：p 值極小，但差異遠低於可接受範圍，不需要為它停機。</li>
        <li>同一分布那列：兩台其實一樣，這次抽樣卻出現明顯差異。各 6 批時，單靠運氣讓平均差超過 {data.margin} 的機率約 {Math.round(data.small_sample_chance * 100)}%。</li>
        <li>變異較大那列：平均通過了，但第二台的波動接近兩倍。只比平均會漏掉它。</li>
      </ul>

      <h2>緩慢漂移：單點管制圖反應慢</h2>
      <p>EWMA 管制圖把最近的量測加權平均，越新的權重越高。小而持續的偏移會累積起來。</p>
      <LineChart
        title="160 批量測值與 EWMA"
        xLabel="批次"
        yLabel="量測值"
        height={300}
        series={[
          { name: "量測值", values: data.values, color: 1 },
          { name: "EWMA", values: data.ewma, color: 2 },
          { name: "EWMA 上限", values: data.values.map(() => data.upper), color: 3, dashed: true },
          { name: "EWMA 下限", values: data.values.map(() => data.lower), color: 3, dashed: true },
        ]}
        marks={[{ at: data.drift_start, label: "開始漂移" }, { at: data.pm, label: "保養" }]}
      />
      <p>漂移從第 {data.drift_start} 批開始。EWMA 在第 {data.first_ewma} 批第一次超限，單點 3 倍標準差要到第 {data.first_shewhart} 批。這是單一次模擬，實際差距會隨漂移速度和參數改變。</p>

      <h2>保養之後，不一定回到原點</h2>
      <p>保養（PM）後和漂移前比較，平均差 {data.after_pm.diff}（90% 區間 {data.after_pm.low} 到 {data.after_pm.high}），無法認定等效。此時有兩個選擇：</p>
      <ul>
        <li>視為保養沒做到位，回頭檢查。</li>
        <li>確認新水準在製程上可接受，重新建立基線，並記錄原因和時間。</li>
      </ul>
      <p>不要讓系統自動把新水準當成正常，否則連續幾次小偏移會累積成大偏移而沒人發現。</p>

      <h2>檢查順序</h2>
      <ul>
        <li>先確認量測系統本身沒有漂移。</li>
        <li>分開看平均和變異。</li>
        <li>事先訂好可接受差異，不要看到資料後才決定。</li>
        <li>保養、換件、改配方都要記時間，否則事後分不出漂移和人為變更。</li>
      </ul>
    </>
  );
}
