import data from "../../rul-notes.json";
import { LineChart, Table } from "./charts";

const cell = (row: { answered: number; median_abs_error: number | null }) =>
  row.median_abs_error === null ? "無法預測" : `${row.median_abs_error}（${row.answered} 台）`;

export function RulArticle() {
  const percent = (value: number) => `${Math.round(value * 100)}%`;
  return (
    <>
      <p className="note-callout">以下是合成的退化曲線，只用來比較方法。本平台目前<strong>沒有</strong>剩餘壽命預測功能。</p>

      <h2>偵測之後的下一個問題</h2>
      <p>異常偵測回答「有沒有不對勁」，剩餘壽命（RUL）回答「還能撐多久」。後者難得多，因為它要預測未來，而不只是描述現在。</p>

      <h2>一台設備的一生</h2>
      <LineChart
        title="健康指標從運轉到失效（其中一台）"
        xLabel="運轉時間（單位）"
        yLabel="健康指標"
        height={280}
        series={[
          { name: "量測值", values: data.example, color: 1 },
          { name: "移動中位數", values: data.example_smooth, color: 2 },
        ]}
        caption={`健康指標到 ${data.fail} 視為失效。前面很長一段幾乎是平的。`}
      />
      <p>平的那一段沒有任何關於失效時間的資訊。退化開始之前，只能依同型設備的經驗估計。</p>

      <h2>三種估法</h2>
      <ul>
        <li><strong>平均壽命</strong>：{data.train_units} 台歷史設備平均活 {data.mean_life} 個單位，扣掉已運轉時間。</li>
        <li><strong>直線外推</strong>：用最近 30 點畫直線，看何時碰到失效線。</li>
        <li><strong>指數外推</strong>：假設退化量呈指數成長，取對數後再畫直線。</li>
      </ul>
      <p>兩種外推要等指標明顯上升才給答案，否則回報「無法預測」。</p>

      <h2>結果：{data.units} 台測試設備的誤差中位數</h2>
      <p>橫列是在壽命走到幾成時做預測。單位與運轉時間相同，括號是給得出答案的台數。</p>
      <Table
        head={["已走壽命", "平均壽命", "直線外推", "指數外推"]}
        rows={data.rows.map((row) => [percent(row.point), cell(row.average), cell(row.linear), cell(row.exponential)])}
      />
      <ul>
        <li>走到一半時，兩種外推都給不出答案，只有平均壽命可用。</li>
        <li>直線外推每一台都估得太晚。退化在加速，直線跟不上，這個方向的錯誤最危險。</li>
        <li>指數外推越接近失效越準。</li>
      </ul>
      <p className="note-callout">指數外推表現好，有一部分是因為合成資料本來就用指數曲線產生，等於事先知道正確的模型。真實軸承常有平台期、突然惡化或指標回落，誤差會大得多。各欄的台數不同，跨欄比較時也要留意。</p>

      <h2>只看誤差大小不夠</h2>
      <p>估得太晚代表設備比預期早壞；估得太早只是提早保養。兩者代價不同。下表是預測值晚於實際失效時間的比例。</p>
      <Table
        head={["已走壽命", "平均壽命", "指數外推"]}
        rows={data.rows.filter((row) => row.exponential.late_share !== null).map((row) => [percent(row.point), percent(row.average.late_share ?? 0), percent(row.exponential.late_share ?? 0)])}
      />

      <h2>實務上怎麼用</h2>
      <ul>
        <li>退化訊號出現前，不要給單台設備的剩餘時間。</li>
        <li>回報範圍，不只一個數字，並隨新資料更新。</li>
        <li>先確認健康指標本身單調且不受工況影響，再談外推。</li>
        <li>要有多台跑到失效的紀錄才能驗證。定期預防保養的工廠通常很缺這種資料。</li>
      </ul>
    </>
  );
}
