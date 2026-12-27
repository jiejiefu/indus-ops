import type { ComponentType } from "react";
import { BaselineArticle } from "./notes/BaselineArticle";
import { FabDriftArticle } from "./notes/FabDriftArticle";
import { BoundaryArticle } from "./notes/BoundaryArticle";
import { DriftArticle } from "./notes/DriftArticle";
import { RulArticle } from "./notes/RulArticle";
import { SamplingArticle } from "./notes/SamplingArticle";
import { SignalArticle } from "./notes/SignalArticle";
import { ThresholdArticle } from "./notes/ThresholdArticle";

// 新增文章：寫一個元件，在這裡加一行。
const ARTICLES: Array<{ id: string; title: string; summary: string; topic: string; Body: ComponentType }> = [
  { id: "drift", title: "異常還是漂移？", summary: "告警響了，先分清楚是設備、感測器，還是操作條件變了。", topic: "設備診斷", Body: DriftArticle },
  { id: "signals", title: "從波形看出故障", summary: "波形、頻譜、包絡頻譜分別能看到什麼。", topic: "訊號分析", Body: SignalArticle },
  { id: "baselines", title: "依工況分開建基線", summary: "轉速和負載會變的設備，怎麼定義「正常」。", topic: "模型設計", Body: BaselineArticle },
  { id: "thresholds", title: "告警門檻怎麼訂", summary: "誤報和漏報的取捨，以及常見的評估錯誤。", topic: "模型評估", Body: ThresholdArticle },
  { id: "sampling", title: "取樣率與早期偵測", summary: "兩個公開軸承資料集：取樣太低會晚多久發現。", topic: "資料擷取", Body: SamplingArticle },
  { id: "rul", title: "設備還能撐多久？", summary: "剩餘壽命預測：三種估法，以及什麼時候不該給答案。", topic: "壽命預測", Body: RulArticle },
  { id: "matching", title: "兩台機台一樣嗎？", summary: "機台匹配、緩慢漂移，以及保養前後怎麼比較。", topic: "半導體製程", Body: FabDriftArticle },
  { id: "boundaries", title: "三種模型眼中的「正常」", summary: "孤立森林、單類 SVM、局部離群因子的決策邊界。", topic: "模型比較", Body: BoundaryArticle },
];

export function NotesPage({ articleId }: { articleId: string | null }) {
  const article = ARTICLES.find((item) => item.id === articleId);
  if (!article) {
    return (
      <div className="notes-page">
        <section className="page-heading">
          <div>
            <h1>工程分析筆記</h1>
            <p>設備診斷常遇到的問題，用可重現的實驗和圖表回答。</p>
          </div>
        </section>
        <ul className="note-index">
          {ARTICLES.map((item) => (
            <li key={item.id}>
              <a href={`#/notes/${item.id}`}>
                <strong>{item.title}</strong>
                <span>{item.summary}</span>
                <small>{item.topic}</small>
              </a>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  const next = ARTICLES[(ARTICLES.indexOf(article) + 1) % ARTICLES.length];
  return (
    <article className="notes-page note-article">
      <a className="note-back" href="#/notes">所有筆記</a>
      <h1>{article.title}</h1>
      <p className="note-summary">{article.summary}</p>
      <article.Body key={article.id} />
      <p className="note-next">下一篇：<a href={`#/notes/${next.id}`}>{next.title}</a></p>
    </article>
  );
}
