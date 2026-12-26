# Indus Ops

**An evidence-driven workspace for industrial equipment health investigations.** Indus Ops combines vibration analysis, maintenance knowledge retrieval, and engineer-reviewed incident records.

> **Showcase:** [jiejiefu.github.io/indus-ops](https://jiejiefu.github.io/indus-ops/) — static, read-only synthetic data. It does not connect to a live backend.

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

啟動後可於本機瀏覽器開啟終端機顯示的網址（預設 `http://localhost:5173`），包含「總覽」、「事件調查」、「模型與基準」（內嵌 CWRU / NASA IMS / 檢索實測圖表）與「維護知識庫」（連線 API 後可切換 `Hybrid RAG (bge-m3)`）。

「上傳分析」分頁可直接上傳振動 CSV 建立待審事件，需要本機 API；公開展示站不提供分析。

Set `VITE_API_BASE_URL` to use a reachable API. Without one, the interface falls back to the read-only static snapshot. GitHub Pages deploys from `main` through [the Pages workflow](.github/workflows/deploy-pages.yml).

After regenerating the PHM demo, refresh the checked-in showcase snapshot with `python scripts/refresh_static_demo.py`.

## Regression checks

Run the standard-library regression suite without installing a test framework:

```bash
PYTHONPATH=src python -m unittest discover -s tests -v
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

This is an early local MVP. The HTTP workflow has been exercised end to end with synthetic data and temporary SQLite, including evidence registration, knowledge retrieval, incident creation, and engineer review. See [the phased development roadmap](docs/roadmap.md) for current baseline metrics, prioritized next steps, and non-goals. Authentication, multi-user access, semantic retrieval, LLM orchestration, ONNX deployment, and field-data validation remain future work. TimesFM is documented as a possible evaluation candidate but is not a dependency.

Use generated or clearly licensed public data only. Do not add private employer code, machine records, manuals, or architecture. See [LICENSE](LICENSE).
