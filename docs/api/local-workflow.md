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

在第二個終端機從 repo 根目錄啟動前端。預設 API 位址已是 `http://127.0.0.1:8000`；若 API 使用其他位址，再設定 `VITE_API_BASE_URL`：

```bash
pnpm --dir frontend dev
```

Start the frontend from the repository root in a second terminal. It defaults to `http://127.0.0.1:8000`; set `VITE_API_BASE_URL` only when the API uses another address.

```bash
VITE_API_BASE_URL=http://127.0.0.1:8001 pnpm --dir frontend dev
```

前端會先檢查 API 健康狀態；連線成功時載入 API 事件與文件，否則退回唯讀靜態快照。GitHub Pages 展示固定使用靜態快照。

The frontend checks API health first. It loads API incidents and documents when reachable, or falls back to the read-only static snapshot. The GitHub Pages showcase always uses the static snapshot.

## Workflow | 操作流程

1. `POST /v1/equipment` registers an equipment identifier and expected sample rate.
2. `POST /v1/analysis-runs` records the source file name and digest, sampling metadata, signal-unit label, algorithm versions, change-point indexes, and window-level features/scores/alerts. The API checks that the registered equipment rate agrees within 1%.
3. Index reference documents with `POST /v1/knowledge/documents`, then search them with `POST /v1/knowledge/search`.
4. `POST /v1/investigations` loads one analysis run, searches Knowledge, assembles a structured evidence report, and creates an open incident. The report does not determine root cause. For lower-level control, `POST /v1/incidents` can instead accept up to 20 `knowledge_chunk_ids`; their exact excerpts and source metadata are snapshotted into the incident.
5. `POST /v1/incidents/{id}/reviews` records `confirmed`, `false_positive`, or `needs_more_data`, plus reviewer and note. The incident moves to `reviewed`; a second review returns conflict instead of silently overwriting history.
6. `GET /v1/incidents/{id}` returns the incident, complete linked analysis evidence, captured knowledge citations, structured investigation report when created through `/v1/investigations`, and review history.

`indus-ops-register` 會把 CSV 分析結果送入 API，並先驗證分析來源 CSV 與輸出分析 CSV 的 SHA-256；來源不一致或摘要缺少任一雜湊時會停止，避免把不同檔案錯綁到分析紀錄。若摘要記載明確基線，必須透過 `--baseline-csv` 提供並驗證該檔雜湊。它也會核對樣本數、取樣率、視窗長度與每列樣本／時間邊界；不吻合時在任何 API 寫入前停止。設備尚未登錄時才會建立設備資料。若 CSV 已含告警欄位便直接保存，否則依分數是否超過 P95 門檻計算告警。`--investigate` 會協調 PHM 證據與 Knowledge 搜尋，建立待審事件並保存引用快照。

The `indus-ops-register` command connects CSV analysis output to the API and first checks the SHA-256 digests of both the source CSV and generated analysis CSV. It stops if either file differs or the summary lacks a digest. When the summary names an explicit baseline, pass it with `--baseline-csv`; its digest is checked too. It also verifies sample count, rate, window length, and each row's sample and time boundaries before any API write. The command then maps each row to window evidence and creates the equipment record when absent. It uses stored alert columns when present, or derives alert flags by comparing each score with its P95 threshold. `--investigate` coordinates PHM evidence and Knowledge search, creates an open incident, and snapshots the returned citations.

建立調查前，先索引 repo 內的合成維護參考文件；Knowledge 資料庫若為空，事件仍會建立，但不會有引用：

Index the included synthetic maintenance references before creating the investigation; an empty Knowledge library produces an incident without citations:

```bash
for file in data/synthetic/knowledge/*.md; do
  indus-ops-index-knowledge "$file"
done
```

```bash
indus-ops-register \
  artifacts/csv-analysis-with-baseline/analysis.csv \
  artifacts/csv-analysis-with-baseline/summary.json \
  artifacts/demo/signal.csv \
  --equipment-id DEMO-PUMP-001 --equipment-name "Synthetic pump rig" \
  --baseline-csv artifacts/demo/healthy-baseline.csv \
  --investigate --query "bearing repeated impact high frequency vibration" \
  --incident-title "Synthetic bearing investigation"
```

若使用明確的正常基線 CSV，登錄的分析會包含基線檔名與 SHA-256。可重現 demo 會在記憶體中生成健康訓練與校準視窗，因此只記錄視窗數量，不虛構基線檔案雜湊。原始訊號和基線 CSV 都不會上傳。確定性調查報告會明確標示根因尚未判定，並要求工程師審核。

The registered analysis includes the normal baseline file name and SHA-256 when an explicit baseline CSV was used. The seeded demo generates healthy training and calibration windows in memory, so it records their counts without inventing a baseline file hash. Neither the raw signal nor baseline CSV is uploaded. The deterministic investigation report explicitly says the root cause is undetermined and human review is required.

含時間欄的訊號 CSV 會依時間推定取樣率；自動辨識的數值時間欄（`time_s`、`time`、`timestamp_s`）單位必須是秒，也接受可解析的 datetime 字串。未提供時間欄時，使用 `--sample-rate` 指定頻率，否則採用預設 2,000 Hz。非等間隔資料必須先在分析器外重取樣；載入器最多容忍 0.01% 的間隔變化作為時間戳精度誤差，不會把容差內的抖動重取樣。若同時指定標稱取樣率，則另外用 1% 容差交叉檢查。

When a signal CSV includes a time column, the analyzer infers the sample rate from it. Automatically detected numeric time columns (`time_s`, `time`, `timestamp_s`) must be in seconds; parseable datetime strings are also accepted. Without a time column, use `--sample-rate` or the 2,000 Hz default. Resample uneven data before analysis; the loader only tolerates up to 0.01% interval variation as timestamp precision noise and does not resample it. A separately supplied nominal rate is cross-checked with a 1% tolerance.

振幅單位請用 `--signal-unit` 明確標示（例如 `m/s^2`、`g` 或 `mm/s`）；未指定時記為 `unspecified`。此欄位只保留使用者提供的標籤，不會換算單位。分析 CSV 若使用正常基線，兩者必須使用相同標籤；標籤一致不代表系統驗證了實際感測器單位。

Set `--signal-unit` to label the signal amplitude (for example, `m/s^2`, `g`, or `mm/s`); it defaults to `unspecified`. The value is metadata only and does not convert measurements. A CSV baseline must use the same label as the source. Matching labels do not validate the sensor's physical unit.

## Knowledge source indexing and retrieval | 知識來源索引與檢索

The indexing loop above submits each source once. Search returns ranked excerpts with document ID, revision, content hash, chunk number, and character offsets. The baseline uses BM25 lexical retrieval; it does not generate a diagnosis or rewrite the cited text. Duplicate content with the same revision returns HTTP 409 instead of replacing the earlier record.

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
