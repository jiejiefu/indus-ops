import { shortHash } from "../format";
import type { Citation } from "../types";

export function CitationCard({ citation, score, scoreLabel = "BM25" }: { citation: Citation; score?: number; scoreLabel?: string }) {
  return (
    <article className="citation-card">
      <div className="citation-meta">
        <span className="source-type">{citation.source_type.replaceAll("_", " ")}</span>
        <span>修訂版 {citation.revision}</span>
        {typeof score === "number" && <span className="match-score">{scoreLabel} {score.toFixed(3)}</span>}
      </div>
      <h4>{citation.title}</h4>
      <p className="citation-source">{citation.source_name}{citation.start_char != null && `（字元 ${citation.start_char}–${citation.end_char}）`}</p>
      <blockquote>{citation.excerpt}</blockquote>
      {citation.source_sha256 && <div className="citation-hash">SHA-256 <code>{shortHash(citation.source_sha256)}</code></div>}
    </article>
  );
}
