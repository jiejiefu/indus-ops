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

// fetch 無法回報上傳進度，這裡改用 XHR。onSent 為已傳送比例 0–1。
function postWithProgress<T>(path: string, body: unknown, onSent: (ratio: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_BASE}${path}`);
    xhr.setRequestHeader("Content-Type", "application/json");
    xhr.upload.onprogress = (event) => event.lengthComputable && onSent(event.loaded / event.total);
    xhr.upload.onload = () => onSent(1);
    xhr.onerror = () => reject(new Error("無法連線到本機 API"));
    xhr.onload = () => {
      let data: { detail?: unknown } = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        // 非 JSON 回應時改用狀態碼。
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data as T);
      else {
        const detail = Array.isArray(data.detail)
          ? data.detail.map((item: { loc?: unknown[]; msg?: string }) => `${item.loc?.slice(1).join(".")}：${item.msg}`).join("；")
          : data.detail;
        reject(new Error(typeof detail === "string" && detail ? detail : `HTTP ${xhr.status}`));
      }
    };
    xhr.send(JSON.stringify(body));
  });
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
    equipment_type?: string;
  }, onSent: (ratio: number) => void) => postWithProgress<{ incident_id: string }>("/v1/uploads/analyze", body, onSent),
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
