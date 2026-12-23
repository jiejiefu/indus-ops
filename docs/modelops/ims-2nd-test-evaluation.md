# NASA IMS `2nd_test`（Run-to-Failure）早期退化評估報告

**資料性質：** 公開基準資料集評估（非特定客戶機台之現場驗證）。原始壓縮檔僅暫存於本機忽略目錄 `data/external/ims-bearings/2nd_test.rar`，不提交至 Git。

## 來源與評估協定 | Source & Protocol

- 來源：https://data.nasa.gov/dataset/ims-bearings
- 評估腳本：[evaluate_ims_run_to_failure.py](../../scripts/evaluate_ims_run_to_failure.py)（使用系統 `bsdtar` 解壓至暫存目錄後自動清理）
- 資料規格：984 筆快照（每 10 分鐘 1 筆，`2004.02.12.10.32.39` 至 `2004.02.19.06.22.39`，約 6.83 天），每筆 1 秒、20,480 Hz（Nyquist 上限 10,240 Hz）。
- 通道角色：
  - `bearing_1_failed_outer_race`（channel 0）：Test 2 外圈失效軸承
  - `bearing_2_healthy_peer`（channel 1）：同機台健康對照軸承（後期仍可能受同軸結構振動傳導影響）
- 嚴格時序切分：訓練 `0..149`（前 ~25 小時）→ P95 門檻校準 `150..199` → 監控 `200..983`。
  - **early 誤報區間**：`200..499`；**late 退化區間**：`700..983`。
  - **首次穩定告警**：連續 **3 筆**快照超過 P95 門檻。

```bash
PYTHONPATH=src python scripts/evaluate_ims_run_to_failure.py \
  --target-sample-rate <20480|2048> \
  --output /tmp/ims-2nd-<rate>.json
```

> 官方資料未提供逐筆快照故障起始標籤，本報告僅客觀呈現連續告警提前時間（lead time relative to end-of-test）與各區間告警率。

## 結果對照 | Results

### 1. 原生 20,480 Hz（Nyquist 上限 10,240 Hz）

| 特徵集 | 模型 | Bearing 1 首次連續告警（提前量） | B1 early / late 告警率 | Bearing 2 首次連續告警（提前量） | B2 early / late 告警率 |
| :--- | :--- | :---: | :---: | :---: | :---: |
| `core` | `isolation_forest` | 532（75.17h） | 0.060 / 1.000 | 348（105.83h） | **0.370** / 0.754 |
| `core` | `one_class_svm` | 532（75.17h） | 0.033 / 1.000 | 348（105.83h） | **0.227** / 0.870 |
| `core` | `lof` | 532（75.17h） | 0.067 / 1.000 | 348（105.83h） | **0.270** / 0.845 |
| `core_bp_env` | `isolation_forest` | 538（74.17h） | 0.037 / 1.000 | **882（16.83h）** | **0.097** / 0.440 |
| `core_bp_env` | `one_class_svm` | 532（75.17h） | 0.043 / 1.000 | 499（80.67h） | **0.107** / 0.729 |
| `core_bp_env` | `lof` | 532（75.17h） | 0.040 / 1.000 | **821（27.00h）** | **0.067** / 0.634 |
| `extended` | `isolation_forest` | 533（75.00h） | 0.023 / 1.000 | 332（108.50h） | 0.360 / 0.901 |
| `extended` | `one_class_svm` | 532（75.17h） | 0.033 / 1.000 | 347（106.00h） | 0.277 / 0.891 |
| `extended` | `lof` | 532（75.17h） | 0.040 / 1.000 | 346（106.17h） | 0.360 / 0.887 |
| `full` | `isolation_forest` | 538（74.17h） | 0.040 / 1.000 | 332（108.50h） | 0.230 / 0.732 |
| `full` | `one_class_svm` | 532（75.17h） | 0.023 / 1.000 | 499（80.67h） | 0.113 / 0.739 |
| `full` | `lof` | 532（75.17h） | 0.017 / 1.000 | 775（34.67h） | 0.120 / 0.718 |

Bearing 1 在原生 20,480 Hz 下，四組特徵集的 PELT 第一個變點皆穩定落在 **index 540**。

![NASA IMS 2nd_test LOF Timeline](figures/ims-2nd-test-lof-timeline.png)

### 2. 抗混疊降取樣 2,048 Hz（Nyquist 上限 1,024 Hz，`scipy.signal.resample_poly`）

| 特徵集 | 模型 | Bearing 1 首次連續告警（提前量） | B1 early / late 告警率 | Bearing 2 首次連續告警（提前量） | B2 early / late 告警率 |
| :--- | :--- | :---: | :---: | :---: | :---: |
| `core` | `isolation_forest` | 705（46.33h） | 0.053 / 0.908 | 747（39.33h） | 0.090 / 0.866 |
| `core` | `one_class_svm` | 732（41.83h） | 0.040 / 0.933 | 722（43.50h） | 0.117 / 0.926 |
| `core` | `lof` | 732（41.83h） | 0.057 / 0.926 | 722（43.50h） | 0.097 / 0.926 |
| `core_bp_env` | `isolation_forest` | 705（46.33h） | 0.043 / 0.940 | 747（39.33h） | 0.050 / 0.687 |
| `core_bp_env` | `one_class_svm` | 732（41.83h） | 0.040 / 0.923 | 723（43.33h） | 0.047 / 0.923 |
| `core_bp_env` | `lof` | 732（41.83h） | 0.057 / 0.915 | 737（41.00h） | 0.040 / 0.905 |

## 三大核心研究發現 | Key Findings

1. **高頻頻寬決定早期預警能力**：原生 20,480 Hz 在失效前 **74.2–75.2 小時（index 532–538）** 即穩定偵測到 Bearing 1 退化，PELT 變點精準落在 **index 540**；降取樣至 2,048 Hz（濾除 > 1,024 Hz）後，偵測延後約 **29–33 小時**（延至 index 705–732，41.8–46.3h）。
2. **`core_bp_env` 顯著抑制健康對照軸承的早期誤報**：在 20,480 Hz 下，Bearing 2（健康對照）使用 `core` 時早期誤報高達 **0.227–0.370** 且早在 index `348` 觸發；改用 `core_bp_env` 後早期誤報驟降至 **0.067–0.107**（`isolation_forest` 延後至 `882`、`lof` 至 `821`），同時完整保留 Bearing 1 的 **74.2–75.2h** 提前量與 **1.000** 後期告警率。
3. **跨資料集一致結論（合成 → CWRU → NASA IMS）**：
   - `core_bp_env`（核心 7 項 + 300–900 Hz 帶通 Hilbert 包絡 2 項）是目前在「早期衝擊靈敏度」與「低誤報穩定度」之間最均衡的特徵組合。
   - **取樣率必須與目標故障頻寬匹配**；預設 2,000 Hz（Nyquist 1,000 Hz）適合系統 MVP 展示與低頻機械特徵（如不對中/鬆動），但軸承早期故障需要更高頻寬（如 20 kHz 以上）。
