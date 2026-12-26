import type { Incident } from "./types";

export function dateLabel(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? value
    : date.toLocaleString("zh-TW", { dateStyle: "medium", timeStyle: "short" });
}

export function shortHash(value?: string): string {
  return value ? `${value.slice(0, 10)}…${value.slice(-6)}` : "—";
}

export function downloadFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export const DISPOSITION_NAMES = { confirmed: "確認異常", false_positive: "誤報", needs_more_data: "需要更多資料" } as const;

export function incidentToMarkdown(incident: Incident): string {
  const report = incident.investigation_report;
  const evidence = report?.analysis_evidence;
  const findings = report?.signal_findings;
  const alerts = Object.entries(findings?.model_alerts ?? {})
    .map(([name, detail]) => `- \`${name}\`: windows [${detail.window_indexes.join(", ")}]`)
    .join("\n");
  const citations = incident.knowledge_citations
    .map(
      (c) =>
        `- **${c.title}** (\`${c.source_name}\`, rev ${c.revision}, chars ${c.start_char}–${c.end_char}, SHA-256 \`${c.source_sha256 ?? "—"}\`)\n  > ${c.excerpt.replaceAll("\n", " ")}`,
    )
    .join("\n");
  return [
    `# ${incident.title}`,
    "",
    `- **Incident ID:** \`${incident.id}\``,
    `- **Status:** ${incident.status}`,
    `- **Created At:** ${incident.created_at}`,
    `- **Root Cause Status:** ${report?.root_cause_status ?? "not_determined"}`,
    "",
    ...(incident.reviews?.length
      ? ["## Engineer Review", ...incident.reviews.map((r) => `- ${DISPOSITION_NAMES[r.disposition]}（${r.reviewer}，${r.created_at}）${r.note ? `：${r.note.replaceAll("\n", " ")}` : ""}`), ""]
      : []),
    "## Summary",
    incident.summary,
    "",
    "## Analysis Evidence",
    evidence
      ? `- Equipment: \`${evidence.equipment_id ?? "—"}\`\n- Source: \`${evidence.source_filename ?? "—"}\` (\`${evidence.source_sha256 ?? "—"}\`)\n- Sample Rate: ${evidence.sample_rate_hz ?? "—"} Hz (Nyquist ${evidence.nyquist_hz ?? "—"} Hz)\n- Signal Unit: \`${evidence.signal_unit ?? "unspecified"}\`\n- Feature Set: \`${evidence.feature_set ?? "unspecified"}\``
      : "_No structured analysis evidence._",
    "",
    "## Signal Findings",
    `- Change-point windows: [${(findings?.change_point_window_indexes ?? []).join(", ")}]`,
    alerts || "- _No model threshold alerts._",
    "",
    "## Knowledge Citations",
    citations || "_No citations._",
    "",
  ].join("\n");
}

/** 從報告計算告警視窗數；「多數同意」指兩個以上模型同時告警。 */
export function alertStats(incident: Incident) {
  const report = incident.investigation_report;
  const evidence = report?.analysis_evidence;
  const counts = new Map<number, number>();
  for (const model of Object.values(report?.signal_findings?.model_alerts ?? {})) {
    for (const index of model.window_indexes) counts.set(index, (counts.get(index) ?? 0) + 1);
  }
  const perWindow = (evidence?.sample_rate_hz ?? 0) * (evidence?.window_seconds ?? 0);
  const recorded = incident.analysis_run?.windows.length || incident.window_rms?.length;
  const total = recorded || (perWindow > 0 ? Math.ceil((evidence?.sample_count ?? 0) / perWindow) : 0);
  return { equipment: evidence?.equipment_id, alerted: counts.size, agreed: [...counts.values()].filter((n) => n > 1).length, total };
}

const MODEL_NAMES: Record<string, string> = {
  isolation_forest: "孤立森林",
  one_class_svm: "單類 SVM",
  lof: "局部離群因子",
  dense_autoencoder: "自編碼器",
};
const FEATURE_SET_NAMES: Record<string, string> = {
  core: "基本特徵",
  core_bp_env: "基本＋頻帶與包絡",
  extended: "擴充特徵",
};
export const featureSetLabel = (name: string): string => FEATURE_SET_NAMES[name] ?? name;
export const modelLabel = (name: string): string => MODEL_NAMES[name] ?? name;
