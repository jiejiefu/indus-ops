// 由本 repo 可重現評估腳本實測產出之基準數據，未混淆合成與公開資料集。
// Verified benchmark summaries derived from reproducible scripts in this repository.

export const CWRU_THRESHOLD_ROWS = [
  { model: "isolation_forest", rocAuc: "0.980", p95: "0.987 / 0.838", p99: "0.977 / 0.838", mad35: "0.991 / 0.770", mad50: "0.992 / 0.932", highlight: true },
  { model: "one_class_svm", rocAuc: "1.000", p95: "0.983 / 0.554", p99: "0.983 / 0.554", mad35: "0.982 / 0.541", mad50: "0.983 / 0.554", highlight: false },
  { model: "lof", rocAuc: "1.000", p95: "0.983 / 0.554", p99: "0.983 / 0.554", mad35: "0.980 / 0.500", mad50: "0.980 / 0.500", highlight: false },
] as const;

export const IMS_SUMMARY_ROWS = [
  { fs: "20,480 Hz", featureSet: "core", model: "isolation_forest", b1Lead: "532 (75.2 h)", b1Late: "1.000", b2Early: "0.370" },
  { fs: "20,480 Hz", featureSet: "core", model: "lof", b1Lead: "532 (75.2 h)", b1Late: "1.000", b2Early: "0.270" },
  { fs: "20,480 Hz", featureSet: "core_bp_env", model: "isolation_forest", b1Lead: "538 (74.2 h)", b1Late: "1.000", b2Early: "0.097" },
  { fs: "20,480 Hz", featureSet: "core_bp_env", model: "lof", b1Lead: "532 (75.2 h)", b1Late: "1.000", b2Early: "0.067" },
  { fs: "2,048 Hz", featureSet: "core_bp_env", model: "lof", b1Lead: "732 (41.8 h)", b1Late: "0.915", b2Early: "0.040" },
] as const;

export const RETRIEVAL_ROWS = [
  { method: "BM25 (lexical + zh 2-gram) · 50 份文件", overallR1: "0.833", overallR3: "0.833", overallR5: "0.833", mrr: "0.833", xlingR3: "0.500" },
  { method: "Hybrid BM25 + Ollama bge-m3 (RRF) · 舊測 6 份文件", overallR1: "0.917", overallR3: "1.000", overallR5: "1.000", mrr: "0.944", xlingR3: "1.000" },
] as const;

export const SYNTHETIC_ABLATION_ROWS = [
  { condition: "bearing_fault", model: "isolation_forest", coreF1: "0.349", bpEnvF1: "0.503", extendedF1: "0.279", prAucBest: "0.852 (core_bp_env)" },
  { condition: "bearing_fault", model: "one_class_svm", coreF1: "0.584", bpEnvF1: "0.705", extendedF1: "0.485", prAucBest: "0.880 (core_bp_env)" },
  { condition: "bearing_fault", model: "lof", coreF1: "0.570", bpEnvF1: "0.751", extendedF1: "0.577", prAucBest: "0.864 (core_bp_env)" },
  { condition: "misalignment", model: "lof", coreF1: "0.289", bpEnvF1: "—", extendedF1: "0.792", prAucBest: "0.883 (extended)" },
  { condition: "looseness", model: "lof", coreF1: "0.495", bpEnvF1: "—", extendedF1: "0.699", prAucBest: "0.819 (extended)" },
] as const;
