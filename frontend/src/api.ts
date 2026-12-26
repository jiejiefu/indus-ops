import type { Citation, Incident, KnowledgeResult } from "./types";

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "");

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const detail = typeof body.detail === "string" ? body.detail : `HTTP ${response.status}`;
    throw new Error(detail);
  }
  return response.json() as Promise<T>;
}

export const api = {
  analyzeCsv: (body: {
    equipment_id: string;
    filename: string;
    content: string;
    baseline_filename?: string;
    baseline_content?: string;
    sample_rate_hz?: number;
    signal_unit?: string;
  }) => request<{ incident_id: string }>("/v1/uploads/analyze", { method: "POST", body: JSON.stringify(body) }),
  health: () => request<{ status: string; storage: string }>("/health"),
  incidents: () => request<Incident[]>("/v1/incidents?limit=100"),
  incident: (id: string) => request<Incident>(`/v1/incidents/${encodeURIComponent(id)}`),
  documents: () => request<Array<{ id: string; title: string; source_name: string; revision: string; chunk_count: number }>>("/v1/knowledge/documents"),
  search: (query: string, useHybrid = false) =>
    request<{ retrieval_method?: string; results: KnowledgeResult[] }>("/v1/knowledge/search", {
      method: "POST",
      body: JSON.stringify({ query, top_k: 6, use_hybrid: useHybrid }),
    }),
  review: (id: string, disposition: "confirmed" | "false_positive" | "needs_more_data", note: string) =>
    request<{ id: string }>(`/v1/incidents/${encodeURIComponent(id)}/reviews`, {
      method: "POST",
      body: JSON.stringify({ reviewer: "local-engineer", disposition, note }),
    }),
};

export function citationKey(citation: Citation): string {
  return `${citation.document_id}:${citation.chunk_index}`;
}
