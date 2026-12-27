# Indus Ops

**工業設備健康調查平台：從振動訊號到工程師審核，每一步都留下可追溯的證據。**
An evidence-driven workspace for industrial equipment health investigations: vibration analysis, maintenance knowledge retrieval, and engineer-reviewed incident records.

> **線上展示 / Showcase:** [jiejiefu.github.io/indus-ops](https://jiejiefu.github.io/indus-ops/)（唯讀靜態快照，全部使用合成資料，不連接後端）

## 解決什麼問題

模型發出異常告警後，工程師還需要知道：依據哪一段訊號、用哪個版本的模型與文件、接下來查什麼。本專案把這些串成一個事件：

1. **分析**：CSV 訊號切成視窗，擷取特徵、偵測變點，與正常基線比較。
2. **引用**：依設備類型檢索維護文件，附上版本、SHA-256 與原文位置。
3. **審核**：根因一律標為未確認，由工程師判定並留下紀錄。

![總覽：每台設備的振動告警訊號條](docs/images/overview.png)

![事件詳情：重點卡片、分頁與告警視窗時間軸](docs/images/incident-detail.png)

<details>
<summary>更多畫面：分析圖表、上傳分析</summary>

![特徵趨勢與各模型異常分數](docs/images/analysis-charts.png)

![上傳分析頁（需在本機啟動 API）](docs/images/upload.png)

</details>

## 資料與限制

- **全部是合成資料。** 訊號由本專案的模擬器產生，維護文件是示意內容，不是原廠手冊，也沒有用現場設備驗證過。
- 展示站有 10 個事件：1 個合成軸承案例與 6 個合成情境實際跑過分析流程；另外 3 個是人工撰寫的介面示意，畫面上有標示。排查假設同樣是人工撰寫。
- 模型會誤報。健康對照情境的 30 個視窗中，仍有 4 個被至少一個模型告警。
- 檢索評估樣本小（12 題）。BM25 的整體 Recall@3 為 0.833，跨語言或改寫查詢只有 0.500。
- 展示站的「分析筆記」分頁有圖文並茂的工程文章（異常與漂移、訊號分析、工況基線、告警門檻、取樣率、剩餘壽命預測、機台匹配、模型決策邊界）。
- 「AI Agent」分頁：可點選的架構流程圖、示範事件的工具執行重播、PHM 各階段現況與護欄。目前是固定步驟的編排器，未接語言模型。
- 設計理由與取捨見 [設計決策文件](docs/design-decisions.md)。
- 轉速或負載會變動的設備，見 [依工況分開建基線](docs/condition-baselines.md)。
- 尚未實作登入與多使用者；CWRU 門檻的獨立驗證仍待完成（見 [roadmap](docs/roadmap.md)）。

## 快速開始（本機完整功能）

### 用 Docker 一鍵啟動

安裝 Docker 後，在專案根目錄執行：

```bash
docker compose up --build
```

打開 `http://localhost:8000`，網頁與 API 在同一個容器。資料存在名為 `indus-ops-db` 的 volume；`docker compose down` 保留資料，`docker compose down -v` 會一併刪除。尚無登入機制，所以只開放本機連線。

### 不用 Docker（開發用）

需要 Python、Node.js 22 以上與 pnpm。開兩個終端機：

```bash
pip install -e ".[server]"
indus-ops-api
```

```bash
pnpm --dir frontend install
pnpm --dir frontend dev
```

打開終端機顯示的網址（預設 `http://localhost:5173`），到「上傳分析」上傳振動 CSV。提供正常基線 CSV 才會計算異常分數。

## What it does

- Generates seeded, non-dimensional rotating-equipment signals at 2,000 Hz (1,000 Hz Nyquist limit; not a guaranteed sensor bandwidth).
- Includes variable speed and load, operation/standby cycles, sensor noise, benign transients, and weak jittered fault impulses.
- Extracts windowed time, frequency, and band-passed Hilbert envelope features (`core`, `core_bp_env` default, `extended`, `full`), detects change points with PELT, and scores deviations with Isolation Forest, One-Class SVM, LOF, and an optional PyTorch dense autoencoder.
- Records analysis evidence, `feature_set`, units, SHA-256 provenance, and single-review human dispositions through a local FastAPI + SQLite workflow.
- Searches versioned bilingual maintenance guidance with BM25, plus a pluggable SQLite FTS5 / Reciprocal Rank Fusion (`RRF`) interface and an optional stdlib Ollama adapter (`bge-m3` / `bge-reranker-v2-m3`) with lexical fallback.
- Enforces citation-grounded investigation summaries (`src/indus_ops/summary_contract.py`) that forbid overriding `root_cause_status="not_determined"`.

Model scores support investigation; they do not establish root cause or prescribe maintenance. Synthetic results are illustrative and are not validated against field equipment.

## Evaluation & benchmarks

- Synthetic multi-seed sensitivity & feature ablation: [synthetic-evaluation.md](docs/modelops/synthetic-evaluation.md) (`scripts/evaluate_synthetic_models.py`)
- CWRU cross-load (leave-one-RPM-out, 48 kHz vs 2 kHz): [cwru-cross-load-evaluation.md](docs/modelops/cwru-cross-load-evaluation.md) (`scripts/evaluate_cwru_cross_load.py`)
- NASA IMS `2nd_test` run-to-failure (20.48 kHz vs 2.048 kHz): [ims-2nd-test-evaluation.md](docs/modelops/ims-2nd-test-evaluation.md) (`scripts/evaluate_ims_run_to_failure.py`)
- Public dataset sources & local-only rules: [public-dataset-plan.md](docs/modelops/public-dataset-plan.md)
- Knowledge retrieval benchmark (EN / 繁中 / cross-lingual): `scripts/evaluate_knowledge_retrieval.py` (`artifacts/knowledge-eval/bm25-baseline.json`)

## Run the signal demo

Activate a Python environment with the project dependencies, then run:

```bash
PYTHONPATH=src python -m ai_engine.demo \
  --condition bearing_fault --out-dir artifacts/demo
```

The command writes the waveform, window analysis, and plot to the output directory. The plot shows each model's score relative to its held-out P95 threshold because raw score scales differ. Skip the optional neural model with `--skip-deep-learning`.

The bearing example is intentionally ambiguous: the fault emerges gradually among changing operating states, and a healthy transient can resemble an isolated fault impulse. The summary includes per-window precision, recall, F1, and specificity for this one seeded synthetic case; it is not a field benchmark or a generalization claim.

For a fixed multi-seed sensitivity report across independent synthetic fault scenarios, run `PYTHONPATH=src python scripts/evaluate_synthetic_models.py`. See [the evaluation protocol](docs/modelops/synthetic-evaluation.md) for the split and limitations.

To analyze a CSV, optionally provide a separate normal baseline:

```bash
PYTHONPATH=src python -m ai_engine.csv_analysis recording.csv \
  --baseline-csv known-normal.csv --out-dir artifacts/csv-analysis
```

Without `--baseline-csv`, the CLI reports deterministic signal features and PELT change points, but does not calculate anomaly scores. See [the local API workflow](docs/api/local-workflow.md) for evidence registration, knowledge indexing, and incident review.

## Web interface

The React + Vite app lives in `frontend/` and uses pnpm:

```bash
pnpm --dir frontend install
pnpm --dir frontend dev
```

啟動後開啟終端機顯示的網址（預設 `http://localhost:5173`）。分頁包含「總覽」、「事件調查」、「上傳分析」、「設備清冊」、「維護知識庫」、「模型與基準」、「系統與治理」。每個分頁與事件都有自己的網址，可重新整理或分享連結。

「上傳分析」需要本機 API，公開展示站不提供分析。「維護知識庫」連線 API 後可勾選語意搜尋（需要本機 Ollama 與 `bge-m3`，沒有時退回 BM25）。

Set `VITE_API_BASE_URL` to use a reachable API. Without one, the interface falls back to the read-only static snapshot. GitHub Pages deploys from `main` through [the Pages workflow](.github/workflows/deploy-pages.yml).

After regenerating the PHM demo, refresh the checked-in showcase snapshot with `PYTHONPATH=src python scripts/refresh_static_demo.py`. The six scenario incidents are rebuilt with `PYTHONPATH=src python scripts/build_demo_cases.py`.

## Regression checks

Run the standard-library regression suite without installing a test framework:

```bash
PYTHONPATH=src python -m unittest discover -s tests -v
pnpm --dir frontend test
```

執行標準庫回歸檢查不需要安裝測試框架；目前涵蓋訊號時間戳、分析證據驗證、SQLite 遷移，以及 API 調查、引用快照與單次工程師審核流程。

## Project structure

```text
frontend/              React + Vite showcase
src/ai_engine/         signal generation, features, and anomaly models
src/indus_ops/         FastAPI, SQLite evidence, and incident workflow
data/synthetic/        illustrative maintenance references
docs/                  architecture, API, and model evaluation notes
artifacts/             reproducible synthetic example outputs
```

## Scope and roadmap

This is an early local MVP. The HTTP workflow has been exercised end to end with synthetic data and temporary SQLite, including evidence registration, knowledge retrieval, incident creation, and engineer review. See [the phased development roadmap](docs/roadmap.md) for current baseline metrics, prioritized next steps, and non-goals. Authentication, multi-user access, semantic retrieval at scale (the optional Ollama adapter is only evaluated on a small set), LLM orchestration, ONNX deployment, and field-data validation remain future work. TimesFM is documented as a possible evaluation candidate but is not a dependency.

Use generated or clearly licensed public data only. Do not add private employer code, machine records, manuals, or architecture. See [LICENSE](LICENSE).
