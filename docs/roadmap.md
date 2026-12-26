# 開發路線圖 | Development Roadmap

本文件記錄 Indus Ops 從本機 MVP（v0.1.0）往可驗證、可擴充的工業設備健康調查平台演進的階段規劃。路線圖依循 [AGENTS.md](../AGENTS.md) 與 [架構決策](architecture/README.md) 的原則：數值計算由可重現的 Python 程式負責、合成資料標示為示意用途、大型模型採選擇性依賴。

This document captures the phased evolution plan for Indus Ops from a local MVP (v0.1.0) toward a verifiable, extensible industrial equipment health investigation platform. All phases follow [AGENTS.md](../AGENTS.md) and the [architecture decisions](architecture/README.md): deterministic Python owns numeric calculations, synthetic data is labeled illustrative, and large models remain optional dependencies.

---

## 現況基準（v0.1.0）| Current Baseline

目前已打通本機端到端閉環：**PHM 訊號分析 → Knowledge BM25 檢索 → 確定性調查報告 → 工程師單次審核**。

- **PHM 訊號引擎（`src/ai_engine/`）**：2,000 Hz（Nyquist 上限 1,000 Hz，非感測器保證頻寬）可重現合成訊號、1 秒視窗時頻特徵、PELT 變點偵測、三種傳統異常模型（Isolation Forest、One-Class SVM、LOF）與選擇性 PyTorch dense autoencoder。
- **證據與事件後端（`src/indus_ops/`）**：FastAPI + SQLite 保存分析中繼資料、SHA-256 雜湊、單位標籤（`signal_unit`）、知識切塊引用與單次人工審核紀錄，不儲存原始波形。
- **前端介面（`frontend/`）**：React + Vite + TypeScript，支援連線本機 API 或退回唯讀靜態展示（GitHub Pages）。
- **回歸檢查**：`tests/` 以標準庫 `unittest` 驗證時間戳規則、證據契約、SQLite 遷移與 API 調查流程。

### 關鍵基線數據（合成 `bearing_fault` 10-seed 評估）

來源：[synthetic-multiseed-summary.json](../artifacts/model-evaluation/synthetic-multiseed-summary.json)（詳見 [synthetic-evaluation.md](modelops/synthetic-evaluation.md)；僅代表合成器 seed 敏感度，非現場效能驗證）。

| 模型 | Threshold (P95) | Pooled Precision | Pooled Recall | Pooled F1 | Pooled Specificity |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `one_class_svm` | -1.1272 | 0.884 | 0.436 | 0.584 | 0.950 |
| `lof` | 1.3487 | 0.881 | 0.421 | 0.570 | 0.950 |
| `dense_autoencoder` | 3.0129 | 0.821 | 0.229 | 0.358 | 0.956 |
| `isolation_forest` | 0.5503 | 0.938 | 0.214 | 0.349 | 0.988 |

**主要觀察**：目前高 Precision / Specificity 但早期漸進故障 Recall 偏低（0.21–0.44）；同時評估尚未涵蓋不對中、鬆動與健康暫態干擾案例。

---

## 分階段路線圖 | Phased Roadmap

### Phase 1：工程品質與 PHM 偵測力強化（近期）

**目標**：在不新增大型依賴的前提下，建立自動化 CI 護欄，並強化早期微弱異常的可解釋偵測力。

- [x] 新增 GitHub Actions CI workflow（[ci.yml](../.github/workflows/ci.yml)），自動執行 Python `unittest`、合成評估 smoke check 與前端 build。
- [x] **擴充決定性振動特徵**（`src/ai_engine/features.py`）：新增 Kurtosis（超額峰度）、Skewness（偏態）、正規化頻譜熵（`spectral_entropy`）、Hilbert 包絡 RMS 與包絡峰度（受 1,000 Hz Nyquist 上限約束）；保留 `CORE_FEATURE_NAMES` 供消融比較並維持預設不變。
- [x] **多情境與消融評估（Ablation）**：擴充 `scripts/evaluate_synthetic_models.py` 支援 `--condition`、`--feature-set core|extended` 與門檻無關的 `PR-AUC` / `ROC-AUC`；已完成 `bearing_fault`、`misalignment`、`looseness` 三情境 10-seed 比較（結果見 [synthetic-evaluation.md](modelops/synthetic-evaluation.md)）。
- [x] **微弱軸承衝擊強化**：新增 300–900 Hz 零相位帶通 + Hilbert 包絡特徵（`bp_envelope_rms`、`bp_envelope_kurtosis`）；`core_bp_env`（9 項）在 `bearing_fault` 10-seed 評估全面優於 `core` 與 `full`（`lof` F1 0.570 → **0.751**、`one_class_svm` F1 0.584 → **0.705**）。

**完成條件**：CI 在 PR/push 綠燈通過；新舊特徵在同一組 fixed seeds 下完成可重現比較，並將結果更新至 `docs/modelops/synthetic-evaluation.md`。

---

### Phase 2：Knowledge 檢索升級與受約束 Agent 編排（中期）

**目標**：在導入 LLM 前，先量化檢索品質並維持可追溯引用契約。

- [x] **建立檢索基準集（Retrieval Eval）**：於 `data/synthetic/knowledge/` 新增 3 份繁中示意維護參考與 [eval_queries.json](../data/synthetic/knowledge/eval_queries.json)（12 題，涵蓋英文、繁中與跨語/改寫查詢），並以 [evaluate_knowledge_retrieval.py](../scripts/evaluate_knowledge_retrieval.py) 建立 BM25 基線（`overall` R@1/3/5 = 0.917、MRR = 0.917；`en_exact` / `zh_exact` = 1.000；`cross_lingual_or_paraphrase` = 0.750，結果存於 [bm25-baseline.json](../artifacts/knowledge-eval/bm25-baseline.json)）。以上為 6 份文件時的數據；擴充至 50 份後重跑 BM25：`overall` R@1/3/5 = 0.833、MRR = 0.833、`cross_lingual_or_paraphrase` = 0.500（上述 JSON 已更新）。
- [x] **索引與混合檢索介面**：新增 [retrieval.py](../src/indus_ops/retrieval.py) 提供標準庫 SQLite FTS5 索引（`FTS5ChunkIndex`）、Reciprocal Rank Fusion（`reciprocal_rank_fusion`）、選擇性 `EmbeddingProvider` Protocol 與 `hybrid_search_chunks`（未注入模型時退回 BM25）。FTS5 與純 Python BM25 在 6 份文件時表現一致（R@1/3/5 = 0.917、MRR = 0.917；50 份文件時 FTS5 為 R@1/3 = 0.833、R@5 = 0.917、MRR = 0.850），但詞彙檢索仍無法命中改寫查詢 `baseplate anchor bolts shaking`，證實需待後續選擇性導入語意嵌入模型。
- [x] **受約束調查摘要層（Optional LLM Orchestration）**：新增 [summary_contract.py](../src/indus_ops/summary_contract.py) 強制每項陳述綁定合法 `chunk_id` 或 `window_index`、禁止覆寫 `root_cause_status`，並提供無 LLM 確定性 fallback；同時新增零額外依賴的本機 Ollama adapter（[ollama_adapter.py](../src/indus_ops/ollama_adapter.py)，對齊 `bge-m3` + `bge-reranker-v2-m3` Hybrid RAG 架構）。

**完成條件**：具備可重現的檢索指標報表；摘要層可通過「無引用/越界引用」驗證並支援離線 fallback。

---

### Phase 3：ModelOps 與外部資料集驗證（中長期）

**目標**：從合成 seed 敏感度測試，進一步建立可對外驗證的領域轉移（domain shift）與資源效能評估。

- [x] **公開資料集適配器（Public Dataset Adapter）**：已將本機暫存的 NASA IMS 與 CWRU `.npz` 移至忽略目錄 `data/external/` 並記錄來源（[public-dataset-plan.md](modelops/public-dataset-plan.md)）；完成 CWRU **leave-one-RPM-out** 跨負載評估腳本（[evaluate_cwru_cross_load.py](../scripts/evaluate_cwru_cross_load.py)）與 48 kHz vs 2 kHz 報告（[cwru-cross-load-evaluation.md](modelops/cwru-cross-load-evaluation.md)）。
- [x] **NASA IMS run-to-failure 早期退化評估**：完成 [evaluate_ims_run_to_failure.py](../scripts/evaluate_ims_run_to_failure.py) 與 20,480 Hz vs 2,048 Hz 評估報告（[ims-2nd-test-evaluation.md](modelops/ims-2nd-test-evaluation.md)）。原生 20.48 kHz 提早約 **29–33 小時**偵測 Bearing 1 退化（74–75h 提前量），且 `core_bp_env` 將健康對照軸承 Bearing 2 的早期誤報率從 0.227–0.370 壓低至 **0.067–0.107**。
- [ ] **未來待辦／驗證：CWRU 門檻的獨立驗證**：目前四種門檻策略直接在測試資料上比較後挑選最佳者，specificity 0.932 / F1 0.992 可能偏樂觀；應另留驗證集挑選門檻後再重新評估（需下載 CWRU 公開資料集，暫緩）。
- [ ] **模型版本與資源基準紀錄**：擴充評估輸出紀錄（特徵版本、超參數、PR-AUC、CPU 推論延遲、尖峰 RAM），支援多版本並排比較。
- [ ] **選擇性 TimesFM 2.5 forecasting baseline**：依 [timesfm-evaluation.md](modelops/timesfm-evaluation.md) 規格以獨立 adapter 實作，僅對每秒特徵序列（如 RMS/頻帶能量）進行預測殘差比較，與 seasonal-naive / moving-average 基線對照；不加入核心依賴，也不直接處理 2 kHz 原始波形。
- [ ] **推論部署最佳化評估**：視需求評估 ONNX 匯出（例如 `dense_autoencoder` 或後續時序模型）與本機延遲量測。

**完成條件**：至少完成一組授權明確的公開資料集驗證紀錄，或完成 TimesFM 2.5 與簡易基線的定量取捨報告。

---

### Phase 4：前端調查體驗與生產化邊界（長期）

**目標**：提升人工審核效率，並按實際多使用者需求推進基礎設施升級。

- [x] **事件篩選與可追溯報告匯出（Phase 4 基礎）**：[App.tsx](../frontend/src/App.tsx) 新增事件狀態篩選（全部 / 待審 / 已審）與單筆調查報告匯出（JSON / Markdown，保留 SHA-256、Nyquist 上限、模型告警與引用原文）。
- [x] **跨負載門檻校準與視覺化研究圖表**：完成 [plot_public_dataset_research.py](../scripts/plot_public_dataset_research.py) 與 3 張可重現圖表（`docs/modelops/figures/`），實證 `isolation_forest + median + 5.0×MAD` 將 CWRU 48 kHz 跨負載 specificity 由 **0.838 提升至 0.932**（F1 **0.992**），而 `one_class_svm` / `lof` 仍停留在 **0.500–0.554**。
- [x] **Hybrid RAG 實測（本機 Ollama `bge-m3`）**：於 12 題雙語檢索基準（當時 6 份文件，尚未在 50 份上重測）實測 `BM25 + bge-m3 RRF`，`overall R@3/R@5` 由 **0.917 → 1.000**、`MRR` 由 **0.917 → 0.944**，`cross_lingual_or_paraphrase R@3` 由 **0.750 → 1.000**（[hybrid-bge-m3.json](../artifacts/knowledge-eval/hybrid-bge-m3.json)）；並已接進 `api.py` / `investigation.py`（預設維持離線 BM25，啟用 `use_hybrid` 時不可用自動退回）。
- [x] **互動式異常視窗時間軸**：於 [App.tsx](../frontend/src/App.tsx) 新增可點擊的視窗時間軸（標記 PELT 變點與模型告警），並修正 `.page-heading h1` 之 `text-wrap: balance`。
- [x] **企業級 6 分頁控制台與 50 份半導體知識庫**：擴充為「總覽 / 事件調查 / 設備清冊 / 維護知識庫 / 模型與基準 / 系統與治理」，並於「模型與基準」補齊 CWRU / NASA IMS / 合成資料說明卡片。
- [ ] **生產化能力（企業生產級下一階段，按需啟動）**：
  - Docker Compose 一鍵啟動（FastAPI + Frontend + 可選 Ollama）。
  - 網頁端即時／批次 CSV 上傳分析頁（拖拉 CSV 直接計算特徵、繪圖並建立事件）。
  - API 驗證與授權（Auth / RBAC）與可追溯的多輪審核／重新開啟狀態機。
  - PostgreSQL 遷移路徑、schema migration 工具與 ONNX 推論部署基準。

---

## 優先順序矩陣 | Priority Matrix

| 優先級 | 工作項目 | 理由 |
| :--- | :--- | :--- |
| **P0** | Python CI workflow + 前端建置檢查 | 保護既有證據契約與可重現流程 |
| **P1** | 領域振動特徵（Kurtosis、Envelope 等）+ 多情境與 PR-AUC 評估 | 直接改善早期微弱故障 Recall 偏低問題 |
| **P1** | Knowledge 檢索 Eval 集 + 混合檢索介面 | 在引入 LLM 之前先確保引用召回率可量測 |
| **P2** | 公開授權資料集 adapter + 可選 LLM 摘要層 | 強化外部驗證與技術說服力 |
| **P3** | TimesFM 2.5 adapter、Auth/RBAC、PostgreSQL、ONNX | 避免核心基準完備前過度工程化 |

## 暫緩事項 | Non-goals

- 不將大型 foundation model 權重或私有設備資料提交至 Git。
- 不將合成 demo 評估指標包裝為真實設備驗證結果或自動維護指令。
- 不讓 LLM 或 foundation model 取代 RMS、FFT、PSD、包絡或異常分數等確定性數值計算。
