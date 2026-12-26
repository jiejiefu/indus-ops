import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { alertStats, incidentToMarkdown, shortHash } from "../src/format.ts";
import type { Incident } from "../src/types.ts";

const simulated = JSON.parse(readFileSync(new URL("../src/demo-sim.json", import.meta.url), "utf-8")) as Incident[];

const incident = {
  id: "t-1", title: "測試事件", status: "open", created_at: "2026-01-01T00:00:00Z", summary: "摘要", knowledge_citations: [],
  investigation_report: {
    analysis_evidence: { equipment_id: "P-1", sample_count: 5000, sample_rate_hz: 2000, window_seconds: 1 },
    signal_findings: { model_alerts: { a: { window_indexes: [0, 1], thresholds: [] }, b: { window_indexes: [1], thresholds: [] } } },
  },
} as unknown as Incident;

test("告警視窗去重，並計算多模型同意數", () => {
  assert.deepEqual(alertStats(incident), { equipment: "P-1", alerted: 2, agreed: 1, total: 3 });
});

test("沒有分析證據時不臆造視窗數", () => {
  const empty = { ...incident, investigation_report: {} } as Incident;
  assert.deepEqual(alertStats(empty), { equipment: undefined, alerted: 0, agreed: 0, total: 0 });
});

test("Markdown 匯出保留根因未確認與無引用說明", () => {
  const text = incidentToMarkdown(incident);
  assert.match(text, /not_determined/);
  assert.match(text, /_No citations\._/);
  assert.equal(shortHash(undefined), "—");
});

test("合成展示事件都有圖表資料與引用，且未宣稱根因", () => {
  assert.equal(simulated.length, 6);
  for (const item of simulated) {
    assert.equal(item.analysis_run?.windows.length, alertStats(item).total, item.id);
    assert.ok(item.knowledge_citations.length > 0, item.id);
    assert.equal(item.investigation_report.root_cause_status, "not_determined", item.id);
  }
});

test("markdown export includes the engineer's decision and note", () => {
  const text = incidentToMarkdown({
    id: "x", title: "t", summary: "s", status: "reviewed", created_at: "", reviewed_at: "", knowledge_citations: [],
    reviews: [{ reviewer: "engineer", disposition: "false_positive", note: "啟停\n造成", created_at: "2026-01-01" }],
  } as never);
  assert.match(text, /誤報（engineer，2026-01-01）：啟停 造成/);
});
