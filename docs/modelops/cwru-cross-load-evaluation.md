# CWRU 跨負載（Leave-One-RPM-Out）評估報告

**資料性質：** 公開基準資料集評估（非特定客戶機台之現場驗證）。原始資料僅暫存於本機忽略目錄 `data/external/cwru-bearing-numpy/`，不提交至 Git。

## 來源與重現指令 | Sources & Reproduce

- 原始資料：https://engineering.case.edu/bearingdatacenter
- NumPy 重打包來源：https://github.com/srigas/CWRU_Bearing_NumPy （Rigas et al., *Sensors* 2024, `doi:10.3390/s24165310`）
- 評估腳本：[evaluate_cwru_cross_load.py](../../scripts/evaluate_cwru_cross_load.py)
- 切分協定：**leave-one-RPM-out**（4 組負載：1797 / 1772 / 1750 / 1730 RPM；每次以 3 組的 `Normal` 訓練並切出 25% 校準 P95 門檻，測試未見過的第 4 組 `Normal` 與所有 `DE48` 故障檔）。視窗長度 `0.5s`、`DE` 通道。

```bash
PYTHONPATH=src python scripts/evaluate_cwru_cross_load.py \
  --target-sample-rate <48000|2000> \
  --feature-set <core|core_bp_env|extended|full> \
  --output /tmp/cwru-<rate>-<feature-set>.json
```

## 結果對照 | Results（Pooled 4-Fold）

### 1. 原生 48,000 Hz（Nyquist 上限 24,000 Hz）

| 特徵集 | 模型 | Precision | Recall | F1 | Specificity | PR-AUC | ROC-AUC |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| `core` | `isolation_forest` | 0.987 | 0.997 | 0.992 | 0.838 | 0.997 | 0.977 |
| `core` | `one_class_svm` | 0.965 | 1.000 | 0.982 | **0.541** | 1.000 | 1.000 |
| `core` | `lof` | 0.966 | 1.000 | 0.983 | **0.554** | 1.000 | 1.000 |
| `core_bp_env` | `isolation_forest` | 0.987 | 0.986 | 0.987 | 0.838 | 0.998 | 0.980 |
| `core_bp_env` | `one_class_svm` | 0.966 | 1.000 | 0.983 | **0.554** | 1.000 | 1.000 |
| `core_bp_env` | `lof` | 0.966 | 1.000 | 0.983 | **0.554** | 1.000 | 1.000 |
| `extended` | `isolation_forest` | 0.987 | 0.999 | **0.993** | 0.838 | 0.999 | 0.987 |
| `extended` | `one_class_svm` | 0.966 | 1.000 | 0.983 | **0.554** | 1.000 | 1.000 |
| `extended` | `lof` | 0.967 | 1.000 | 0.983 | **0.568** | 1.000 | 1.000 |
| `full` | `isolation_forest` | 0.987 | 0.983 | 0.985 | 0.838 | 0.999 | 0.984 |
| `full` | `one_class_svm` | 0.966 | 1.000 | 0.983 | **0.554** | 1.000 | 1.000 |
| `full` | `lof` | 0.967 | 1.000 | 0.983 | **0.568** | 1.000 | 1.000 |

### 2. 抗混疊降取樣 2,000 Hz（Nyquist 上限 1,000 Hz，`scipy.signal.resample_poly`）

| 特徵集 | 模型 | Precision | Recall | F1 | Specificity | PR-AUC | ROC-AUC |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| `core` | `isolation_forest` | 0.993 | 0.775 | 0.871 | 0.932 | 0.994 | 0.938 |
| `core` | `one_class_svm` | 0.969 | 0.772 | 0.859 | 0.689 | 0.983 | 0.854 |
| `core` | `lof` | 0.982 | 0.842 | **0.907** | 0.811 | 0.981 | 0.892 |
| `core_bp_env` | `isolation_forest` | 0.991 | 0.790 | 0.879 | 0.905 | **0.996** | **0.954** |
| `core_bp_env` | `one_class_svm` | 0.963 | 0.758 | 0.848 | 0.635 | 0.983 | 0.856 |
| `core_bp_env` | `lof` | 0.982 | 0.829 | 0.899 | 0.811 | 0.980 | 0.893 |
| `extended` | `isolation_forest` | 0.983 | 0.665 | 0.793 | 0.851 | 0.994 | 0.942 |
| `extended` | `one_class_svm` | 0.982 | 0.656 | 0.786 | 0.851 | 0.983 | 0.851 |
| `extended` | `lof` | 0.983 | 0.692 | 0.812 | 0.851 | 0.982 | 0.892 |
| `full` | `isolation_forest` | 0.981 | 0.626 | 0.765 | 0.851 | 0.994 | 0.941 |
| `full` | `one_class_svm` | 0.981 | 0.682 | 0.805 | 0.838 | 0.983 | 0.851 |
| `full` | `lof` | 0.981 | 0.714 | 0.826 | 0.824 | 0.980 | 0.887 |

## 主要研究發現 | Key Findings

1. **取樣率 / 頻寬對軸承故障偵測影響顯著**：在原生 48 kHz 下，`one_class_svm` 與 `lof` 的 PR-AUC / ROC-AUC 皆為 **1.000**；經抗混疊降取樣至 2 kHz（1 kHz Nyquist 上限）後，高頻共振衝擊被濾除，Recall 降至 **0.626–0.842**。這以實測數據印證：不能把 2,000 Hz 系統預設值的 Nyquist 上限視為軸承感測器的有效頻寬。
2. **跨負載門檻漂移（Threshold Shift）是主要誤報來源**：在 48 kHz 下，即使 `one_class_svm` 與 `lof` 的排序能力達到 **ROC-AUC = 1.000**，直接套用其他負載的 **P95 門檻** 仍使 `specificity` 掉至 **0.541–0.568**（約 43–46% 健康視窗誤報）；相較之下 `isolation_forest` 在跨負載下穩定許多（specificity **0.838**）。
3. **低取樣率下的特徵選擇差異**：在 2 kHz 時，`core_bp_env` 對 `isolation_forest` 有小幅增益（PR-AUC 0.994 → **0.996**、ROC-AUC 0.938 → **0.954**），但堆疊全域高階統計的 `extended` / `full` 在跨負載下反而使 Recall 下降。

## 跨負載門檻校準研究 | Threshold Calibration Study（48 kHz, `core_bp_env`）

重現腳本：[plot_public_dataset_research.py](../../scripts/plot_public_dataset_research.py)（摘要存於 [threshold-calibration-summary.json](../../artifacts/model-evaluation/threshold-calibration-summary.json)）。

| 模型 | ROC-AUC | `p95` (F1 / Spec) | `p99` (F1 / Spec) | `mad_3.5` (F1 / Spec) | `mad_5.0` (F1 / Spec) |
| :--- | ---: | :---: | :---: | :---: | :---: |
| `isolation_forest` | 0.980 | 0.987 / 0.838 | 0.977 / 0.838 | 0.991 / 0.770 | **0.992 / 0.932** |
| `one_class_svm` | 1.000 | 0.983 / 0.554 | 0.983 / 0.554 | 0.982 / 0.541 | 0.983 / 0.554 |
| `lof` | 1.000 | 0.983 / 0.554 | 0.983 / 0.554 | 0.980 / 0.500 | 0.980 / 0.500 |

- **`isolation_forest` + `median + 5.0 × MAD`** 將跨負載 specificity 從 **0.838 提升至 0.932**（誤報減半以上），同時維持 **Recall 0.990 / Precision 0.995 / F1 0.992**。
- **`one_class_svm` 與 `lof`** 即使拉高到 `p99` 或 `mad_5.0`，specificity 仍卡在 **0.500–0.554**：代表密度型模型對未見過負載的分數分佈直接偏移，**單純調門檻無法根治**，必須改採分層工況校準或選擇樹狀隔離模型。

![CWRU Cross-Load Threshold Calibration](figures/cwru-threshold-calibration.png)

![Sampling Rate Bandwidth Impact](figures/sampling-rate-bandwidth-impact.png)

## 限制與後續方向

- CWRU 為人工單點加工（EDM）故障，且測試檔皆已達明顯異常程度，**不代表早期漸進退化**。
- 下一步建議使用本機暫存的 **NASA IMS (`2nd_test.rar`, 20,480 Hz)** 進行 run-to-failure 早期退化偵測與門檻校準研究。
