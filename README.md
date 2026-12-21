# Indus Ops

**Industrial AI Operations Platform** — an evidence-driven workspace for investigating equipment health events.

Indus Ops connects vibration analysis, maintenance knowledge, edge model operations, and incident investigation in one workflow. The first release focuses on a practical path: import sample sensor data, analyze it with deterministic tools, open an incident with traceable evidence, and help an engineer find relevant maintenance guidance.

> This project is an independent, open-source implementation using synthetic or public data. It is a portfolio project and does not provide certified safety or maintenance decisions. AI-generated findings require review by a qualified engineer.

## Product workflow

1. Ingest a sample vibration recording for a piece of equipment.
2. Calculate signal features and an anomaly result with reproducible Python code.
3. Create an incident that records the input window, analysis parameters, result, and model version.
4. Retrieve relevant synthetic maintenance records and manuals with source references.
5. Present an investigation summary for engineer review and capture the final disposition.

The LLM coordinates tools and explains their outputs. It does not calculate signal features or independently claim a root cause.

## PHM engine starter

The first code slice lives in `src/ai_engine/`. Its default vibration sample rate is **2,000 Hz**, so the Nyquist frequency is **1,000 Hz**: 1 kHz is the upper representable frequency boundary, not a guarantee that every sensor or analysis setup has a useful flat response all the way to that limit. Generated example signals are dimensionless and illustrative.

The generator includes healthy, imbalance, misalignment, looseness, bearing fault, rubbing, and speed-ramp scenarios. Windowed features include RMS, peak, crest factor, dominant frequency, and PSD band power. `ruptures` PELT is exposed as an optional change-point utility.

Available in the starter code:

- Classical anomaly detectors: Isolation Forest, One-Class SVM, and Local Outlier Factor.
- Deep baseline: a small PyTorch dense autoencoder trained on presumed-normal window features.
- Common deep architectures identified for follow-up comparisons: VAE, Conv1D autoencoder, LSTM autoencoder, Deep SVDD, and USAD. These are model directions, not implemented or benchmarked claims yet.

Activate a Python virtual environment with the project dependencies before running these commands. The examples use the environment's `python` executable, so they do not depend on a particular machine path:

```bash
PYTHONPATH=src python -m ai_engine.demo \
  --condition bearing_fault --out-dir artifacts/demo
```

The command writes the raw synthetic samples to `signal.csv`, window features and model scores to `analysis.csv`, and a plot to `analysis.png`. Eight seeded healthy recordings form the reference baseline. The example uses 1-second features, marks windows containing any injected fault sample, and runs PELT on standardized features. This is a reproducible demo, not a validated detector benchmark.

![Synthetic bearing fault demo showing the signal and anomaly scores](artifacts/demo/analysis.png)

### Analyze a sensor CSV

```bash
PYTHONPATH=src python -m ai_engine.csv_analysis \
  artifacts/demo/signal.csv --out-dir artifacts/csv-analysis
```

Accepted signal column names are `signal`, `value`, `acceleration`, or `sensor_value`; pass `--signal-column` for another name. An optional numeric seconds column can be named `time_s`, `time`, or `timestamp_s`; ISO timestamps can be selected with `--time-column`. If there is no time column, the loader uses 2,000 Hz by default or `--sample-rate`. With timestamps, the sample rate is inferred and checked against any explicit rate. Irregular intervals over 1% of median spacing are rejected instead of silently interpolated.

The CSV analysis command writes `analysis.csv`, `summary.json`, and `analysis.png`. It computes deterministic features and PELT change points. To score against an explicit normal baseline, add `--baseline-csv path/to/known-normal.csv`; an optional `--baseline-signal-column` can name its signal column. This runs Isolation Forest, One-Class SVM, LOF, and (when PyTorch is available) the dense autoencoder. The normal baseline must contain at least 30 windows; the first 70% train models, while the last 30% calibrate a P95 score threshold. This holdout is still a small, exploratory calibration and needs representative operating-condition data before operational use. The synthetic training baseline from the demo is deliberately not reused for another sensor's data.

![CSV analysis output showing the fault onset as a PELT change point](artifacts/csv-analysis/analysis.png)

For a fully synthetic example with a separate healthy baseline:

```bash
PYTHONPATH=src python -m ai_engine.csv_analysis \
  artifacts/demo/signal.csv --baseline-csv artifacts/demo/healthy-baseline.csv \
  --out-dir artifacts/csv-analysis-with-baseline
```

![Synthetic CSV analysis with anomaly scores and baseline thresholds](artifacts/csv-analysis-with-baseline/analysis.png)

## Local evidence and incident API

The FastAPI backend persists equipment records, analysis runs, incident links, and human review history in SQLite. It stores feature windows and model evidence without storing raw sensor files. The API records the caller's source SHA-256 for traceability, but does not validate it against an uploaded file.

The `indus-ops-register` adapter maps CSV analysis artifacts into equipment, analysis-run, and optional incident records. The local API workflow and payload shape are documented in [docs/api/local-workflow.md](docs/api/local-workflow.md). The current environment already has FastAPI; the optional `server` extra adds uvicorn for serving the API. This is a local single-user slice and does not yet include authentication or multi-tenant access controls.

The Knowledge domain now has a BM25 lexical baseline for English terms and Traditional Chinese character n-grams. It returns source-grounded excerpts with document revision, SHA-256, and text offsets; an incident can snapshot those citations by chunk ID. `/v1/investigations` coordinates a saved PHM run with this search and creates a structured report plus an open incident. It does not yet use an LLM or infer root cause. Synthetic bearing, alignment, and looseness references are in `data/synthetic/knowledge/` and can be indexed through the API using `indus-ops-index-knowledge`.

## Web showcase

The React + Vite showcase is in `frontend/` and uses pnpm. GitHub Pages builds the static demo snapshot, so visitors can inspect synthetic incident evidence and citations without a running backend. Static mode is read-only and labels its keyword search as a demo; it does not claim to run PHM analysis or BM25.

```bash
pnpm --dir frontend install
pnpm --dir frontend dev
```

To connect the local interface to the API, set `VITE_API_BASE_URL` before starting Vite (the default is `http://127.0.0.1:8000`). Pushes to `main` that change `frontend/` or the Pages workflow trigger the deployment workflow. The production asset base is `/indus-ops/`.

## Domains

| Domain | Responsibility | Initial milestone |
| --- | --- | --- |
| PHM | Signal features, anomaly analysis, equipment health events | CSV analysis with time and frequency features |
| Knowledge | Manuals, SOPs, and maintenance history | BM25 search over versioned synthetic guidance with source citations |
| ModelOps | Model evaluation, packaging, deployment metadata | Reproducible baseline and model artifact metadata |
| Incidents | Investigation workflow, evidence, review, feedback | One traceable incident joining analysis and retrieved knowledge |

Shared infrastructure should support these domains without hiding their responsibilities: API, persistence, event records, agent orchestration, and observability.

## Architecture direction

```mermaid
flowchart LR
    Engineer --> UI[Investigation UI]
    UI --> API[Backend API]
    API --> PHM[PHM analysis]
    API --> KB[Knowledge retrieval]
    API --> INC[Incident workflow]
    MOD[Model artifact and evaluation] --> PHM
    PHM --> INC
    KB --> INC
    INC --> Review[Engineer review and feedback]
```

See [Architecture Decision Records](docs/architecture/README.md) for initial boundaries and trade-offs.

## Build plan

### Milestone 1 — trustworthy PHM slice

- Implemented: seeded multi-condition signal generation, deterministic window features, CSV analysis, PELT change points, baseline score models, and reviewable plots/CSVs.
- Still needed: benchmark-quality precision/recall and latency evaluation on a documented split, plus richer signal-validation evidence.

### Milestone 2 — investigation workflow

- Implemented in code: SQLite persistence, PHM/Knowledge workflow orchestration, structured evidence/citations, and one-time engineer review API.
- Implemented: a read-only operator UI and a static synthetic snapshot for GitHub Pages.
- Still needed: run the API workflow end to end and define authentication before connecting a shared backend.

### Milestone 3 — model and edge lifecycle

- Export a baseline model to ONNX where supported.
- Record accuracy, precision/recall, latency, throughput, and artifact size.
- Demonstrate local inference and compare it with the reference implementation.

### Milestone 4 — operational hardening

- Add database-backed persistence, streaming ingestion, deployment packaging, and service monitoring when the core workflow is stable.

## Repository layout (target)

```text
frontend/              # React + Vite showcase, pnpm-managed
src/ai_engine/         # deterministic signal and model code
src/indus_ops/         # local API, schemas, and SQLite evidence workflow
data/synthetic/        # generated, non-sensitive fixtures
docs/architecture/     # decisions, diagrams, and system boundaries
docs/api/              # local API workflow and payloads
.github/workflows/     # GitHub Pages build and deployment
```

The layout can evolve with the implementation. New infrastructure should be introduced when a workflow needs it, not just to fill out folders.

## Safety and data

- Use generated or clearly licensed public datasets only.
- Keep private employer code, equipment data, documents, and architecture out of this repository.
- Label synthetic measurements and demo findings clearly.
- Preserve evidence and tool outputs so an engineer can review how a finding was produced.
- Treat suggested causes and actions as investigation aids, not automatic work orders.

## Status

The repository is an early MVP. The PHM CSV CLI has generated artifacts; Knowledge has authored synthetic source files and an indexing/search implementation. FastAPI, SQLite, evidence registration, investigation orchestration, and review endpoints are implemented but have not yet been run end to end. The frontend has a static GitHub Pages showcase and a local API mode. There is no semantic RAG/LLM integration, ONNX deployment, or validated model benchmark yet.

## License

MIT. See [LICENSE](LICENSE).
