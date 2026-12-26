export function GovernancePage() {
  return (
    <>
      <section className="page-heading">
        <div>
          <h1>系統架構與治理規則</h1>
          <p>確保數值可重現、引用可追溯、模型與人工責任邊界清楚。</p>
        </div>
      </section>
      <div className="bench-grid">
        <section className="panel">
          <div className="panel-header"><h2>核心設計原則（ADR 0001–0006）</h2></div>
          <ul className="metric-list">
            <li><span>數值計算歸屬</span><strong>確定性 Python 負責</strong></li>
            <li><span>LLM / Agent 邊界</span><strong>禁止重算或判定根因</strong></li>
            <li><span>預設取樣率 / Nyquist</span><strong>2,000 Hz / 1,000 Hz</strong></li>
            <li><span>原始波形存放</span><strong>不入 SQLite，僅存 SHA-256</strong></li>
            <li><span>審核狀態機</span><strong>單次人工鎖定軌跡</strong></li>
          </ul>
        </section>
        <section className="panel">
          <div className="panel-header"><h2>本機 AI / RAG 元件狀態</h2></div>
          <ul className="metric-list">
            <li><span>稀疏檢索基線</span><strong>BM25 + SQLite FTS5</strong></li>
            <li><span>語意嵌入模型（可選）</span><strong>Ollama bge-m3 (RRF)</strong></li>
            <li><span>重排模型（可選）</span><strong>bge-reranker-v2-m3 (自動回退)</strong></li>
            <li><span>深度學習模型（可選）</span><strong>PyTorch Dense AE</strong></li>
            <li><span>摘要驗證契約</span><strong>summary_contract.py</strong></li>
          </ul>
        </section>
      </div>
      <section className="panel mt-24">
        <div className="panel-header"><h2>後續尚未開發項目（Roadmap）</h2></div>
        <p className="panel-note">本專案目前為高完整度的本機 MVP 與作品集展示平台；距離企業生產部署仍待補齊：API 驗證與 RBAC 權限控管、多輪審核與重啟狀態機、PostgreSQL 遷移、Docker Compose 一鍵啟動、ONNX 推論部署，以及真實廠務串流接入。</p>
      </section>
    </>
  );
}
