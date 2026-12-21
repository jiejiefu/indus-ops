# Local API workflow | 本機 API 流程

The API stores traceable analysis metadata and incident reviews in SQLite. It does not accept or retain raw sensor files. The caller supplies the source SHA-256 digest; this API records it but does not independently verify it.

API 使用 SQLite 保存分析中繼資料與事件審核，不上傳或保留原始感測器檔案。呼叫端提供來源檔案 SHA-256；API 會記錄該值，但不會自行驗證檔案內容。

## Start the API | 啟動

Activate a Python virtual environment first. When ready to serve the API, install the optional server extra into that environment, then launch it:

```bash
python -m pip install -e '.[server]'
INDUS_OPS_DB=artifacts/indus-ops.sqlite3 indus-ops-api
```

The service binds to `127.0.0.1:8000`. Interactive schema documentation is available at `/docs`.

## Workflow | 操作流程

1. `POST /v1/equipment` registers an equipment identifier and expected sample rate.
2. `POST /v1/analysis-runs` records the source file name and digest, sampling metadata, algorithm versions, change-point indexes, and window-level features/scores/alerts. The API checks that the registered equipment rate agrees within 1%.
3. Index reference documents with `POST /v1/knowledge/documents`, then search them with `POST /v1/knowledge/search`.
4. `POST /v1/investigations` loads one analysis run, searches Knowledge, assembles a structured evidence report, and creates an open incident. The report does not determine root cause. For lower-level control, `POST /v1/incidents` can instead accept up to 20 `knowledge_chunk_ids`; their exact excerpts and source metadata are snapshotted into the incident.
5. `POST /v1/incidents/{id}/reviews` records `confirmed`, `false_positive`, or `needs_more_data`, plus reviewer and note. The incident moves to `reviewed`; a second review returns conflict instead of silently overwriting history.
6. `GET /v1/incidents/{id}` returns the incident, complete linked analysis evidence, captured knowledge citations, structured investigation report when created through `/v1/investigations`, and review history.

The `indus-ops-register` command connects the existing CSV analysis output to this API. It hashes the raw input CSV, maps each analysis row into a window evidence record, and creates the equipment record if it is absent. `--investigate` coordinates the PHM evidence and Knowledge search, creates a report and open incident, and snapshots the returned citations.

```bash
indus-ops-register \
  artifacts/csv-analysis-with-baseline/analysis.csv \
  artifacts/csv-analysis-with-baseline/summary.json \
  artifacts/demo/signal.csv \
  --equipment-id DEMO-PUMP-001 --equipment-name "Synthetic pump rig" \
  --investigate --query "bearing repeated impact high frequency vibration" \
  --incident-title "Synthetic bearing investigation"
```

The registered analysis includes the normal baseline file name and SHA-256 when baseline scoring was used. It never uploads either raw file. The deterministic investigation report explicitly says the root cause is undetermined and human review is required.

## Knowledge source indexing and retrieval | 知識來源索引與檢索

Index the synthetic maintenance references supplied in this repository:

```bash
for file in data/synthetic/knowledge/*.md; do
  indus-ops-index-knowledge "$file"
done
```

Search returns ranked excerpts with document ID, revision, content hash, chunk number, and character offsets. The baseline uses BM25 lexical retrieval; it does not generate a diagnosis or rewrite the cited text. Duplicate content with the same revision returns HTTP 409 instead of replacing the earlier record.

```bash
curl -s http://127.0.0.1:8000/v1/knowledge/search \
  -H 'Content-Type: application/json' \
  -d '{"query":"bearing high frequency impact contamination","equipment_type":"rotating_equipment","top_k":3}'
```

## Minimal payloads | 最小請求資料

Register an illustrative device:

```json
{
  "equipment_id": "DEMO-PUMP-001",
  "name": "Synthetic pump rig",
  "equipment_type": "rotating_equipment",
  "site": "synthetic-demo",
  "sample_rate_hz": 2000
}
```

An analysis run includes one record per feature window. `source_sha256` must be the 64-character digest calculated from the input file by the caller.

## Limits | 範圍限制

- Local single-user development slice; there is no authentication, authorization, or tenant isolation yet.
- The API records summaries and derived evidence, not raw waveform samples.
- Model scores and review dispositions are evidence for investigation, not automatic maintenance instructions.
- SQLite and the one-review transition are suitable for a local MVP. Database migration and concurrent multi-user behavior remain future production work.
