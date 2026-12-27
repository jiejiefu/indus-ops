export type Incident = {
  id: string;
  analysis_run_id: string;
  title: string;
  summary: string;
  created_by: string;
  status: "open" | "reviewed";
  created_at: string;
  reviewed_at: string | null;
  reviews?: Array<{ reviewer: string; disposition: "confirmed" | "false_positive" | "needs_more_data"; note: string; created_at: string }>;
  knowledge_citations: Citation[];
  investigation_report: InvestigationReport;
  analysis_run?: { windows: AnalysisWindow[] } | null;
  /** 線上清單回傳的各視窗 RMS。 */
  window_rms?: number[];
};

export type Citation = {
  chunk_id: string;
  document_id: string;
  title: string;
  source_name: string;
  source_type: string;
  revision: string;
  source_sha256?: string;
  chunk_index: number;
  start_char: number;
  end_char: number;
  score?: number;
  excerpt: string;
};

export type InvestigationReport = {
  root_cause_status?: string;
  user_query?: string;
  review_required?: boolean;
  analysis_evidence?: {
    equipment_id?: string;
    source_filename?: string;
    sample_rate_hz?: number;
    signal_unit?: string;
    nyquist_hz?: number;
    sample_count?: number;
    window_seconds?: number;
    feature_set?: string;
    feature_names?: string[];
    source_sha256?: string;
    algorithm_versions?: Record<string, string>;
  };
  retrieval_method?: string;
  grounded_summary?: {
    generator?: string;
    claims?: Array<{ statement: string; chunk_ids: string[]; window_indexes: number[] }>;
  };
  signal_findings?: {
    change_point_window_indexes?: number[];
    drift_triage?: { suspected_type: string; calibration_blocks: number } | null;
    model_alerts?: Record<string, { window_indexes: number[]; thresholds: number[] }>;
  };
  knowledge_results?: Citation[];
  tool_trace?: Array<{ tool: string; input?: Record<string, unknown>; result?: string; result_count?: number }>;
};

export type KnowledgeResult = { score: number; excerpt: string; citation: Citation };

export type Tab = "overview" | "incidents" | "agent" | "upload" | "assets" | "benchmarks" | "notes" | "knowledge" | "governance";
export type Connection = "checking" | "online" | "demo";

export type AnalysisWindow = {
  features: Record<string, number>;
  anomaly_scores: Record<string, number>;
  thresholds: Record<string, number>;
  condition?: string | null;
};
