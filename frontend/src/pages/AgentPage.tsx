import { useEffect, useState } from "react";
import demoSim from "../demo-sim.json";
import { modelLabel, shortHash } from "../format";
import type { Incident } from "../types";

type Status = "done" | "standalone" | "planned";
const STATUS: Record<Status, string> = { done: "已實作", standalone: "已實作，尚未接入", planned: "規劃中" };

type Node = { id: string; name: string; status: Status; input: string; output: string; code: string; note: string };

// 每一層是流程的一個階段，由上往下。
const STAGES: Array<{ title: string; nodes: Node[] }> = [
  { title: "資料來源", nodes: [
    { id: "signal", name: "振動訊號", status: "done", input: "CSV 上傳（含正常基線）", output: "逐點訊號", code: "ai_engine/csv_io.py", note: "原始波形分析完就刪，只留雜湊。" },
    { id: "condition", name: "運轉工況", status: "done", input: "CSV 的 condition 欄", output: "每個視窗的工況", code: "ai_engine/conditions.py", note: "選填。有提供時依工況分開建基線。" },
    { id: "docs", name: "維護文件", status: "done", input: "Markdown 文件", output: "可檢索的切塊", code: "indus_ops/knowledge.py", note: "目前是合成的示意文件。" },
  ] },
  { title: "PHM 分析工具（數值只在這裡算）", nodes: [
    { id: "features", name: "特徵擷取", status: "done", input: "每秒一個視窗", output: "時域、頻域、包絡特徵", code: "ai_engine/features.py", note: "固定公式，可重現。" },
    { id: "change", name: "改變點偵測", status: "done", input: "特徵序列", output: "改變點視窗", code: "ai_engine/change_points.py", note: "PELT 演算法。" },
    { id: "anomaly", name: "異常模型", status: "done", input: "特徵與基線", output: "分數、門檻、告警", code: "ai_engine/anomaly.py", note: "孤立森林、單類 SVM、局部離群因子。" },
    { id: "drift", name: "漂移初判", status: "standalone", input: "特徵與基線", output: "疑似類型", code: "ai_engine/drift.py", note: "只在合成資料做過實驗，還沒進事件流程。" },
  ] },
  { title: "Agent 編排（決定呼叫什麼、整理證據）", nodes: [
    { id: "load", name: "讀取分析證據", status: "done", input: "分析編號", output: "視窗、告警、雜湊", code: "get_analysis_run", note: "只讀取，不重算。" },
    { id: "search", name: "檢索維護文件", status: "done", input: "查詢字串、設備類型", output: "引用段落", code: "search_knowledge", note: "預設 BM25；可選本機語意搜尋。" },
    { id: "verify", name: "摘要與引用檢查", status: "done", input: "告警與段落", output: "每句附出處的摘要", code: "indus_ops/summary_contract.py", note: "固定規則產生，只能檢查引用編號存在。" },
    { id: "create", name: "建立事件", status: "done", input: "調查報告", output: "待審事件", code: "create_incident", note: "狀態一律是待審核。" },
    { id: "llm", name: "語言模型規劃與說明", status: "planned", input: "工程師的提問", output: "選擇工具、用白話解釋", code: "尚未實作", note: "即使接上，也不讓它計算數值或判定根因。" },
  ] },
  { title: "人", nodes: [
    { id: "review", name: "工程師審核", status: "done", input: "事件與證據", output: "確認、誤報、需要更多資料", code: "POST /v1/incidents/{id}/reviews", note: "判定權在人。" },
    { id: "feedback", name: "回饋改善", status: "planned", input: "審核結果", output: "調整基線與門檻", code: "尚未實作", note: "累積誤報標記後才有意義。" },
  ] },
];

const LIFECYCLE = [
  ["偵測", "有沒有不對勁？", "呼叫異常模型與改變點偵測，整理哪些視窗告警", "已實作"],
  ["診斷", "可能是什麼？", "找出相關維護文件，列出可檢查的方向；不下根因結論", "部分實作"],
  ["預後", "還能撐多久？", "估計健康指標趨勢與剩餘壽命", "規劃中"],
  ["決策", "該做什麼？", "提出檢查清單，由工程師決定是否停機或派工", "規劃中"],
];

function Diagram() {
  const [selected, setSelected] = useState("load");
  const [moving, setMoving] = useState(true);
  const node = STAGES.flatMap((stage) => stage.nodes).find((item) => item.id === selected)!;
  return (
    <>
      <div className="agent-toolbar">
        <ul className="agent-key">
          {(Object.keys(STATUS) as Status[]).map((status) => <li key={status}><i className={`key-${status}`} />{STATUS[status]}</li>)}
        </ul>
        <button type="button" className="btn-secondary" onClick={() => setMoving(!moving)}>{moving ? "暫停動畫" : "播放動畫"}</button>
      </div>
      <div className={`agent-flow${moving ? " moving" : ""}`}>
        {STAGES.map((stage, i) => (
          <div key={stage.title}>
            {i > 0 && <div className="flow-link" aria-hidden="true" />}
            <section className="flow-stage">
              <h3>{stage.title}</h3>
              <div className="flow-nodes">
                {stage.nodes.map((item) => (
                  <button key={item.id} type="button" className={`flow-node ${item.status}${item.id === selected ? " selected" : ""}`} aria-pressed={item.id === selected} onClick={() => setSelected(item.id)}>
                    {item.name}
                  </button>
                ))}
              </div>
            </section>
          </div>
        ))}
      </div>
      <dl className="node-detail" aria-live="polite">
        <div className="node-title"><dt>{node.name}</dt><dd>{STATUS[node.status]}</dd></div>
        <div><dt>輸入</dt><dd>{node.input}</dd></div>
        <div><dt>輸出</dt><dd>{node.output}</dd></div>
        <div><dt>程式位置</dt><dd><code>{node.code}</code></dd></div>
        <div><dt>說明</dt><dd>{node.note}</dd></div>
      </dl>
    </>
  );
}

const incidents = demoSim as unknown as Incident[];

function trace(incident: Incident) {
  const report = incident.investigation_report;
  const windows = incident.analysis_run?.windows.length ?? 0;
  const findings = report.signal_findings;
  const call = (tool: string) => report.tool_trace?.find((item) => item.tool === tool);
  const search = call("search_knowledge");
  const claims = report.grounded_summary?.claims ?? [];
  return [
    { title: "讀取分析證據", tool: "get_analysis_run", facts: [`分析編號 ${shortHash(incident.analysis_run_id)}`, `${windows} 個視窗`, `改變點視窗：${findings?.change_point_window_indexes?.join("、") || "無"}`] },
    { title: "彙整告警", tool: "程式規則", facts: Object.entries(findings?.model_alerts ?? {}).map(([model, alert]) => `${modelLabel(model)}：${alert.window_indexes.length} 窗超過門檻`) },
    { title: "檢索維護文件", tool: "search_knowledge", facts: [`查詢「${String(search?.input?.query ?? report.user_query ?? "")}」`, `找到 ${incident.knowledge_citations.length} 段`, ...incident.knowledge_citations.map((c) => c.title)] },
    { title: "產生摘要並檢查引用", tool: "summary_contract", facts: [`${claims.length} 句陳述，每句附視窗或文件編號`, "根因狀態固定為「未判定」"] },
    { title: "建立事件", tool: "create_incident", facts: [incident.title, "狀態：待審核"] },
    { title: "停下來，等工程師", tool: "人工審核", facts: ["Agent 到此結束", "是否異常、要不要處置，由工程師決定"] },
  ];
}

function Replay() {
  const [id, setId] = useState(incidents[0].id);
  const [shown, setShown] = useState(0);
  const [playing, setPlaying] = useState(false);
  const incident = incidents.find((item) => item.id === id)!;
  const steps = trace(incident);

  useEffect(() => {
    if (!playing) return;
    if (shown >= steps.length) { setPlaying(false); return; }
    const timer = window.setTimeout(() => setShown(shown + 1), shown === 0 ? 100 : 900);
    return () => window.clearTimeout(timer);
  }, [playing, shown, steps.length]);

  return (
    <>
      <div className="agent-toolbar">
        <label className="replay-pick">示範事件
          <select value={id} onChange={(event) => { setId(event.target.value); setShown(0); setPlaying(false); }}>
            {incidents.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select>
        </label>
        <div className="replay-buttons">
          <button type="button" className="btn-primary" onClick={() => { setShown(0); setPlaying(true); }} disabled={playing}>{playing ? "執行中…" : "播放執行過程"}</button>
          <button type="button" className="btn-secondary" onClick={() => { setPlaying(false); setShown(steps.length); }}>全部顯示</button>
        </div>
      </div>
      <ol className="trace" aria-live="polite">
        {steps.map((step, i) => (
          <li key={step.title} className={i < shown ? "ran" : ""}>
            <div><strong>{step.title}</strong><code>{step.tool}</code></div>
            {i < shown && <ul>{step.facts.map((fact) => <li key={fact}>{fact}</li>)}</ul>}
          </li>
        ))}
      </ol>
      {shown >= steps.length && <p><a href={`#/incidents/${encodeURIComponent(incident.id)}`}>打開這個事件，檢查它引用的證據</a></p>}
    </>
  );
}

export function AgentPage() {
  return (
    <div className="notes-page note-article">
      <h1>Agent 在設備健康管理裡做什麼</h1>
      <p className="note-summary">把分析工具、維護文件和工程師串起來：找證據、整理好、交給人判斷。</p>
      <p className="note-callout">目前的 Agent 是固定步驟的編排器，<strong>沒有接大型語言模型</strong>。它依序呼叫工具並留下紀錄，不會自己改變計畫。</p>

      <h2>整體架構</h2>
      <p>點任一方塊看它的輸入、輸出和程式位置。</p>
      <Diagram />

      <h2>看它實際跑一次</h2>
      <p>以下內容取自示範事件的執行紀錄（合成資料，事先跑好），播放只是逐步顯示，不是即時執行。</p>
      <Replay />

      <h2>PHM 的四個階段</h2>
      <div className="table-wrap" tabIndex={0}>
        <table className="data-table">
          <thead><tr><th>階段</th><th>要回答的問題</th><th>Agent 做的事</th><th>現況</th></tr></thead>
          <tbody>{LIFECYCLE.map((row) => <tr key={row[0]}>{row.map((cell) => <td key={cell}>{cell}</td>)}</tr>)}</tbody>
        </table>
      </div>

      <h2>護欄</h2>
      <div className="guard-grid">
        <section><h3>可以自己做</h3><ul><li>呼叫分析工具、讀取結果</li><li>檢索維護文件</li><li>建立待審事件</li></ul></section>
        <section><h3>要工程師決定</h3><ul><li>判定異常或誤報</li><li>停機、拆檢、派工</li><li>修改基線與門檻</li></ul></section>
        <section><h3>不准做</h3><ul><li>自行編造或重算量測值</li><li>把告警說成根因</li><li>引用不存在的文件</li></ul></section>
      </div>

      <h2>下一步</h2>
      <ol>
        <li>把漂移初判接進事件流程，讓事件多一欄「疑似類型」。</li>
        <li>接本機語言模型（Ollama），只負責選工具和用白話說明，輸出仍要通過引用檢查。</li>
        <li>建立評估題組：工具選得對不對、引用是否支持句子。沒有評估就不上線。</li>
      </ol>
    </div>
  );
}
