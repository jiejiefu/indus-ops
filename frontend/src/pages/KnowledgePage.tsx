import { ALL_KNOWLEDGE_DOCS, KNOWLEDGE_DOMAINS } from "../knowledge-docs";
import { CitationCard } from "../components/CitationCard";
import type { Connection, KnowledgeResult } from "../types";

export function KnowledgePage({
  documentCount,
  useHybrid,
  setUseHybrid,
  retrievalMethod,
  filteredDocs,
  selectedDocId,
  setSelectedDocId,
  kbDomain,
  setKbDomain,
  kbFilter,
  setKbFilter,
  searchText,
  setSearchText,
  searchResults,
  searching,
  connection,
  runSearch,
}: {
  documentCount: number;
  useHybrid: boolean;
  setUseHybrid: (value: boolean) => void;
  retrievalMethod: string;
  filteredDocs: typeof ALL_KNOWLEDGE_DOCS;
  selectedDocId: string;
  setSelectedDocId: (id: string) => void;
  kbDomain: string;
  setKbDomain: (value: string) => void;
  kbFilter: string;
  setKbFilter: (value: string) => void;
  searchText: string;
  setSearchText: (value: string) => void;
  searchResults: KnowledgeResult[];
  searching: boolean;
  connection: Connection;
  runSearch: (event: React.FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <>
      <section className="page-heading">
        <div>
          <h1>維護知識庫</h1>
          <p>檢索結果保留文件版本、來源雜湊與原文位移，支援離線 BM25 與本機 Ollama `bge-m3` Hybrid RAG。</p>
        </div>
        <span className="status-badge neutral">{documentCount} 份已索引文件</span>
      </section>

      <section className="panel">
        <form className="search-row" onSubmit={runSearch}>
          <input value={searchText} onChange={(e) => setSearchText(e.target.value)} placeholder="搜尋振動特徵、檢查方式或設備現象" aria-label="知識來源搜尋" />
          <label className="toggle-check">
            <input type="checkbox" checked={useHybrid} onChange={(e) => setUseHybrid(e.target.checked)} disabled={connection !== "online"} />
            <span>Hybrid RAG (bge-m3)</span>
          </label>
          <button className="btn-primary" disabled={searching || connection === "checking"}>{searching ? "搜尋中" : "搜尋"}</button>
        </form>
        <div className="quick-chips">
          {["bearing repeated impact", "軸承潤滑 包絡峰度", "baseplate anchor bolts shaking", "shaft offset thermal growth 2x"].map((q) => (
            <button key={q} type="button" className="chip" onClick={() => setSearchText(q)}>{q}</button>
          ))}
        </div>
        <p className="panel-note">
          {connection === "demo"
            ? "目前為唯讀靜態快照，僅執行示例關鍵字比對；啟動本機 API 後可切換 BM25 與 Ollama bge-m3 Hybrid RRF。"
            : `目前檢索模式：${retrievalMethod}（若 Ollama 未啟動會自動平滑退回 BM25）。`}
        </p>
      </section>

      {searchResults.length > 0 && (
        <section className="panel mt-24">
          <div className="panel-header"><h2>搜尋結果（{searchResults.length}）</h2></div>
          <div className="citation-grid">
            {searchResults.map((result) => (
              <CitationCard key={result.citation.chunk_id} citation={{ ...result.citation, excerpt: result.excerpt }} score={result.score} scoreLabel={connection === "demo" ? "比對" : retrievalMethod} />
            ))}
          </div>
        </section>
      )}

      <section className="panel mt-24">
        <div className="panel-header">
          <h2>已索引文件與向量切塊檢視（{filteredDocs.length} / {ALL_KNOWLEDGE_DOCS.length} 份示意參考）</h2>
        </div>
        <div className="quick-chips">
          {KNOWLEDGE_DOMAINS.map((domain) => (
            <button
              key={domain}
              type="button"
              className={`chip ${kbDomain === domain ? "chip-active" : ""}`}
              onClick={() => setKbDomain(domain)}
            >
              {domain}
            </button>
          ))}
        </div>
        <input
          className="queue-search mt-12"
          value={kbFilter}
          onChange={(e) => setKbFilter(e.target.value)}
          placeholder="篩選設備名稱、製程領域或潛在異常模式（如：氣蝕、TMP、EUV、OHT）"
          aria-label="篩選知識文件"
        />
        <div className="kb-layout">
          <div className="kb-list queue-scroll">
            {filteredDocs.map((doc) => (
              <button
                key={doc.id}
                type="button"
                className={`kb-item ${selectedDocId === doc.id ? "active" : ""}`}
                onClick={() => setSelectedDocId(doc.id)}
              >
                <strong>{doc.title}</strong>
                <span>{doc.domain} · {doc.chunk_count} chunks</span>
              </button>
            ))}
          </div>
          <div className="kb-detail">
            {(() => {
              const doc = filteredDocs.find((d) => d.id === selectedDocId) ?? filteredDocs[0] ?? ALL_KNOWLEDGE_DOCS[0];
              return (
                <>
                  <h3>{doc.title}</h3>
                  <p className="muted mono">{doc.source_name} · {doc.domain} · equipment_type={doc.equipment_type}</p>
                  <div className="quick-chips">
                    {doc.failure_modes.map((fm) => (
                      <span key={fm} className="status-badge neutral">{fm}</span>
                    ))}
                  </div>
                  <div className="chunk-list">
                    {doc.chunks.map((chunk) => (
                      <article key={chunk.chunk_id} className="citation-card">
                        <div className="citation-meta">
                          <span className="source-type">{chunk.heading}</span>
                          <span className="mono">{chunk.chunk_id}</span>
                        </div>
                        <p className="chunk-text">{chunk.content}</p>
                      </article>
                    ))}
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      </section>
    </>
  );
}
