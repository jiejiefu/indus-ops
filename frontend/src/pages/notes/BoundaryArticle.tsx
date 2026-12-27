import data from "../../boundary-notes.json";
import { Table } from "./charts";

const span = data.high - data.low;
const size = data.models[0].rows.length;
const px = (v: number) => ((v - data.low) / span) * 300;
const py = (v: number) => 300 - px(v);

function Boundary({ model }: { model: (typeof data.models)[number] }) {
  const cell = 300 / size;
  return (
    <figure className="note-chart">
      <figcaption>{model.name}</figcaption>
      <svg viewBox="0 0 300 300" role="img" aria-label={`${model.name}的正常區域與訓練資料`}>
        {model.rows.map((row, y) => [...row].map((flag, x) => flag === "0" && (
          <rect key={`${x}-${y}`} className="normal-area" x={x * cell} y={300 - (y + 1) * cell} width={cell + 0.3} height={cell + 0.3} />
        )))}
        {data.points.map(([x, y], i) => <circle key={i} className="train-point" cx={px(x)} cy={py(y)} r={1.6} />)}
        {data.probes.map((probe, i) => (
          <g key={probe.name} className="probe">
            <circle cx={px(probe.x)} cy={py(probe.y)} r={9} />
            <text x={px(probe.x)} y={py(probe.y) + 4} textAnchor="middle">{i + 1}</text>
          </g>
        ))}
      </svg>
    </figure>
  );
}

export function BoundaryArticle() {
  return (
    <>
      <p className="note-callout">兩個特徵和兩種工況都是合成的：左下是緊密的低負載，右上是鬆散的高負載。結果只代表這組資料和參數。</p>

      <h2>正常區域長什麼樣子</h2>
      <p>三個模型只看健康資料訓練，門檻都取另一批健康資料分數的 P98。色塊是判為正常的範圍，小點是訓練資料，圓圈編號是四個測試位置。</p>
      <div className="boundary-grid">{data.models.map((model) => <Boundary key={model.name} model={model} />)}</div>

      <h2>四個測試點的判定</h2>
      <Table
        head={["測試點", ...data.models.map((model) => model.name)]}
        rows={data.probes.map((probe, i) => [`${i + 1}. ${probe.name}`, ...data.models.map((model) => (model.probes[i] ? "告警" : "正常"))])}
      />
      <Table head={["指標", ...data.models.map((model) => model.name)]} rows={[["新健康資料的誤報率", ...data.models.map((model) => `${(model.false_rate * 100).toFixed(1)}%`)]]} />

      <h2>怎麼讀</h2>
      <ul>
        <li>三者的誤報率都低，但對「兩群中間」的判定不同。只看誤報率看不出漏掉哪些地方。</li>
        <li>單類 SVM 在這組參數下，把中間和密集群外緣都算成正常。它用單一的寬度參數，很難同時貼合緊密和鬆散的兩群。</li>
        <li>孤立森林和局部離群因子在這四點判定一致，但邊界形狀仍然不同。</li>
        <li>孤立森林的正常區域沿座標軸伸出長條。它每次只用一個特徵切分，資料沒有出現過的地方也可能被算成正常。</li>
        <li>局部離群因子看的是相對鄰居的密度，所以兩群可以有不同大小的正常範圍。</li>
      </ul>

      <h2>實務上的意思</h2>
      <p>工況不只一種時，先分工況建基線，通常比換模型有效。選模型前也可以挑兩個重要特徵畫出邊界，確認「正常」的範圍符合現場認知。實際模型使用更多特徵，二維圖只能幫助理解。</p>
    </>
  );
}
