import { BarChart, Table } from "./charts";

const SOURCE = "https://github.com/jiejiefu/indus-ops/blob/main/docs/modelops/";
const MODELS = ["孤立森林", "單類 SVM", "局部離群因子"];

export function SamplingArticle() {
  return (
    <>
      <h2>為什麼取樣率重要</h2>
      <p>能分辨的最高頻率是取樣率的一半。降到 2,000 Hz，1,000 Hz 以上的內容會被濾掉，而軸承早期缺陷的衝擊常常就在那裡。這篇用兩個公開資料集看影響有多大。</p>

      <h2>CWRU：人工加工的軸承缺陷</h2>
      <p>四種負載輪流留一種當測試，特徵為基本＋頻帶與包絡，門檻取 P95。</p>
      <div className="note-grid">
        <BarChart title="故障抓到率（Recall）" max={1} groups={MODELS} series={[
          { name: "48,000 Hz", color: 1, values: [0.986, 1.0, 1.0] },
          { name: "2,000 Hz", color: 2, values: [0.79, 0.758, 0.829] },
        ]} />
        <BarChart title="健康資料不誤報比例（Specificity）" max={1} groups={MODELS} series={[
          { name: "48,000 Hz", color: 1, values: [0.838, 0.554, 0.554] },
          { name: "2,000 Hz", color: 2, values: [0.905, 0.635, 0.811] },
        ]} />
      </div>
      <p>低取樣率下抓到率掉兩成左右。不誤報比例反而高一些，因為模型看得到的東西少了，不代表比較好。</p>

      <h2>NASA IMS：跑到壞為止的自然退化</h2>
      <p>約 7 天的實驗，每 10 分鐘一筆。指標是「首次連續 3 筆超過門檻」距離實驗結束還有幾小時，越早越好。</p>
      <BarChart title="失效軸承：距實驗結束多久首次告警" max={80} unit=" 小時" groups={MODELS} series={[
        { name: "20,480 Hz", color: 1, values: [74.17, 75.17, 75.17] },
        { name: "2,048 Hz", color: 2, values: [46.33, 41.83, 41.0] },
      ]} />
      <p>高取樣率大約早一天以上發現。這是距實驗結束的時間，官方沒有提供故障真正開始的時間點。</p>
      <BarChart title="健康對照軸承：早期告警率（越低越好）" max={0.4} groups={["基本特徵", "基本＋頻帶與包絡"]} series={[
        { name: "孤立森林", color: 1, values: [0.37, 0.097] },
        { name: "單類 SVM", color: 2, values: [0.227, 0.107] },
        { name: "局部離群因子", color: 3, values: [0.27, 0.067] },
      ]} caption="20,480 Hz。加入包絡特徵後，對照軸承的誤報大幅下降。" />

      <h2>選取樣率的起點</h2>
      <Table head={["想抓的問題", "主要頻率範圍", "建議"]} rows={[
        ["不平衡、不對中、鬆動", "轉頻和前幾個倍頻", "數百到數千 Hz 通常足夠"],
        ["軸承早期缺陷", "缺陷衝擊激起的高頻共振", "20 kHz 以上，並用包絡解調"],
      ]} />
      <p className="note-callout">這是起點，不是規格。實際要看轉速、軸承型號、感測器頻率響應和安裝方式；磁吸座本身就會限制高頻。</p>

      <h2>出處</h2>
      <ul>
        <li><a href={`${SOURCE}cwru-cross-load-evaluation.md`} target="_blank" rel="noreferrer">CWRU 跨負載評估（完整表格與重現指令）</a></li>
        <li><a href={`${SOURCE}ims-2nd-test-evaluation.md`} target="_blank" rel="noreferrer">NASA IMS 退化評估</a></li>
      </ul>
    </>
  );
}
