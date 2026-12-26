import { CWRU_THRESHOLD_ROWS, IMS_SUMMARY_ROWS, RETRIEVAL_ROWS, SYNTHETIC_ABLATION_ROWS } from "../benchmarks";
import { featureSetLabel, modelLabel } from "../format";

const CONDITIONS: Record<string, string> = { bearing_fault: "軸承故障", looseness: "結構鬆動", misalignment: "不對中" };

// 數值取自 docs/modelops 的 CWRU 與 IMS 評估表（core_bp_env）。
const RATE_CHARTS = [
  { title: "失效前多久發現（NASA IMS，局部離群因子）", note: "越長越好", max: 80, rows: [["20,480 Hz", 75.2, "75 小時"], ["2,048 Hz", 41.0, "41 小時"]] },
  { title: "故障抓到率（CWRU，孤立森林 Recall）", note: "越高越好", max: 1, rows: [["48,000 Hz", 0.986, "0.986"], ["2,000 Hz", 0.79, "0.790"]] },
] as const;

function Bars({ title, note, max, rows }: { title: string; note: string; max: number; rows: ReadonlyArray<readonly [string, number, string]> }) {
  return (
    <figure className="bars">
      <figcaption><strong>{title}</strong><span>{note}</span></figcaption>
      {rows.map(([label, value, text]) => (
        <div key={label} className="bar-row">
          <span>{label}</span>
          <div><i style={{ width: `${(value / max) * 100}%` }} /></div>
          <b>{text}</b>
        </div>
      ))}
    </figure>
  );
}

export function BenchmarksPage() {
  const specificity = CWRU_THRESHOLD_ROWS.map((row) => [modelLabel(row.model), Number(row.mad50.split("/")[1]), row.mad50.split("/")[1].trim()] as const);
  return (
    <>
      <section className="page-heading">
        <div>
          <h1>這些模型有多可靠</h1>
          <p>用兩個公開軸承資料集測過。結論很明確：取樣率太低會晚很多才發現故障。</p>
        </div>
      </section>

      <section className="panel mb-24">
        <div className="panel-header"><h2>取樣率的影響</h2></div>
        <div className="bars-grid">
          {RATE_CHARTS.map((chart) => <Bars key={chart.title} {...chart} />)}
          <Bars title="正常訊號沒被誤報的比例（CWRU 48 kHz）" note="越高越好；門檻待獨立驗證" max={1} rows={specificity} />
        </div>
        <p className="panel-note">本平台預設 2,000 Hz，適合展示與低頻問題（不對中、鬆動）；軸承早期故障需要 20 kHz 以上。</p>
      </section>

      <details className="fold">
        <summary>完整數據表與時間軸</summary>
      <div className="bench-grid">
        <section className="panel">
          <div className="panel-header"><h2>CWRU 48 kHz 跨負載門檻校準（Leave-One-RPM-Out）</h2></div>
          <p className="panel-note">門檻策略於測試資料上比較後選出，尚待獨立驗證集確認。</p>
          <div className="table-wrap" tabIndex={0}>
            <table className="data-table">
              <thead>
                <tr><th>模型</th><th>ROC-AUC</th><th>P95 (F1 / Spec)</th><th>P99 (F1 / Spec)</th><th>Med+3.5·MAD</th><th>Med+5.0·MAD</th></tr>
              </thead>
              <tbody>
                {CWRU_THRESHOLD_ROWS.map((row) => (
                  <tr key={row.model} className={row.highlight ? "row-highlight" : ""}>
                    <td>{modelLabel(row.model)}</td>
                    <td className="mono">{row.rocAuc}</td>
                    <td className="mono">{row.p95}</td>
                    <td className="mono">{row.p99}</td>
                    <td className="mono">{row.mad35}</td>
                    <td className="mono"><strong>{row.mad50}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="panel">
          <div className="panel-header"><h2>取樣頻寬對軸承偵測影響</h2></div>
          <p className="panel-note">原生 48 kHz / 20.48 kHz 與抗混疊降取樣至 2 kHz 的實測對比，驗證不能把預設 Nyquist 上限視為保證有效頻寬。</p>
          <div className="panel-header sub-header"><h2>雙語知識檢索基準（12 題）</h2></div>
          <p className="panel-note">兩列的文件數不同，不可直接比較；Hybrid 尚未在 50 份文件上重測。</p>
          <div className="table-wrap" tabIndex={0}>
            <table className="data-table">
              <thead>
                <tr><th>方法</th><th>R@1</th><th>R@3</th><th>MRR</th><th>跨語/改寫 R@3</th></tr>
              </thead>
              <tbody>
                {RETRIEVAL_ROWS.map((row) => (
                  <tr key={row.method}>
                    <td>{row.method}</td>
                    <td className="mono">{row.overallR1}</td>
                    <td className="mono"><strong>{row.overallR3}</strong></td>
                    <td className="mono"><strong>{row.mrr}</strong></td>
                    <td className="mono"><strong>{row.xlingR3}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section className="panel mt-24">
        <div className="panel-header"><h2>NASA IMS `2nd_test` Run-to-Failure 早期退化（984 筆快照）</h2></div>
        <div className="table-wrap" tabIndex={0}>
          <table className="data-table">
            <thead>
              <tr><th>取樣率</th><th>特徵集</th><th>模型</th><th>B1 首次連續告警（提前量）</th><th>B1 後期告警率</th><th>B2 健康對照早期誤報</th></tr>
            </thead>
            <tbody>
              {IMS_SUMMARY_ROWS.map((row) => (
                <tr key={`${row.fs}-${row.featureSet}-${row.model}`}>
                  <td className="mono">{row.fs}</td>
                  <td>{featureSetLabel(row.featureSet)}</td>
                  <td>{modelLabel(row.model)}</td>
                  <td className="mono">{row.b1Lead}</td>
                  <td className="mono">{row.b1Late}</td>
                  <td className="mono"><strong>{row.b2Early}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <figure className="bench-figure">
          <img src={`${import.meta.env.BASE_URL}figures/ims-2nd-test-lof-timeline.png`} alt="NASA IMS 2nd_test LOF 時間軸比較圖" />
        </figure>
      </section>

      <section className="panel mt-24">
        <div className="panel-header"><h2>合成資料多情境消融（10 seeds，僅供流程與敏感度參考）</h2></div>
        <div className="table-wrap" tabIndex={0}>
          <table className="data-table">
            <thead>
              <tr><th>情境</th><th>模型</th><th>基本特徵 F1</th><th>＋頻帶與包絡 F1</th><th>擴充特徵 F1</th><th>最佳 PR-AUC</th></tr>
            </thead>
            <tbody>
              {SYNTHETIC_ABLATION_ROWS.map((row) => (
                <tr key={`${row.condition}-${row.model}`}>
                  <td>{CONDITIONS[row.condition] ?? row.condition}</td>
                  <td>{modelLabel(row.model)}</td>
                  <td className="mono">{row.coreF1}</td>
                  <td className="mono"><strong>{row.bpEnvF1}</strong></td>
                  <td className="mono">{row.extendedF1}</td>
                  <td className="mono">{row.prAucBest}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      </details>

      <details className="fold">
        <summary>資料集從哪來</summary>
      <section className="panel mb-24">
        <div className="panel-header"><h2>資料集說明（公開基準 vs 合成示意）</h2></div>
        <div className="dataset-cards">
          <article className="dataset-card">
            <span className="status-badge online">公開基準 · 人工單點故障</span>
            <h3>CWRU Bearing Dataset（Case Western Reserve University）</h3>
            <p>美國凱斯西儲大學提供的經典馬達軸承振動基準。我們使用 <strong>48,000 Hz（Normal + DE48）</strong>，透過放電加工（EDM）在內圈/外圈/滾珠植入故障，涵蓋 4 組負載轉速（1797 / 1772 / 1750 / 1730 RPM）。適合驗證<strong>跨負載泛化與門檻漂移</strong>，但不代表早期漸進退化。</p>
            <small className="mono">來源：engineering.case.edu/bearingdatacenter · srigas/CWRU_Bearing_NumPy</small>
          </article>
          <article className="dataset-card">
            <span className="status-badge checking">公開基準 · Run-to-Failure</span>
            <h3>NASA Ames IMS Bearing Dataset（2nd_test）</h3>
            <p>美國 NASA 發布的軸承<strong>全壽命自然退化</strong>資料集，每 10 分鐘記錄 1 秒、<strong>20,480 Hz</strong> 波形，共 984 筆快照（約 6.83 天）直到 Bearing 1 外圈失效。我們同時監控同機台健康對照軸承 Bearing 2，用來評估<strong>早期預警提前量與健康誤報抑制</strong>。</p>
            <small className="mono">來源：data.nasa.gov/dataset/ims-bearings</small>
          </article>
          <article className="dataset-card">
            <span className="status-badge neutral">合成示意 · Seed 可重現</span>
            <h3>Indus Ops 合成振動資料</h3>
            <p>本專案預設 <strong>2,000 Hz（Nyquist 上限 1,000 Hz）</strong> 的無單位示意訊號，含轉速/負載漂移、運轉待機週期與良性暫態干擾。僅供端到端流程展示與 seed 敏感度消融，<strong>不可當作真實機台驗證結果</strong>。</p>
            <small className="mono">產生器：src/ai_engine/signals.py</small>
          </article>
        </div>
      </section>

      </details>
    </>
  );
}
