# 公開資料集驗證規劃與來源紀錄 | Public Dataset Validation Plan & Provenance

**狀態：** 已於本機 `data/external/` 完成暫存（已加入 `.gitignore`，不會提交至 Git）。未來刪除本地原始檔後，可依下列來源重新取得。

## 來源紀錄 | Dataset Sources & Provenance

| 資料集 | 本機忽略路徑 | 官方 / 鏡像來源 | 取樣率 / 格式 | 備註 |
| :--- | :--- | :--- | :--- | :--- |
| **NASA Ames IMS Bearing Dataset** | `data/external/ims-bearings/` | https://data.nasa.gov/dataset/ims-bearings | 20,480 Hz（`.rar` 壓縮檔：`1st_test.rar`、`2nd_test.rar`、`3rd_test.rar` 與 `Readme Document for IMS Bearing Data.pdf`） | 美國聯邦政府公開資料；macOS `bsdtar` 可直接讀取 `.rar` 內容 |
| **CWRU Bearing Dataset (NumPy `.npz`)** | `data/external/cwru-bearing-numpy/` | https://github.com/srigas/CWRU_Bearing_NumPy （原始資料：https://engineering.case.edu/bearingdatacenter ） | `Normal` 與 `DE48` 為 **48,000 Hz**、`DE12` / `FE` 為 **12,000 Hz**（`.npz`，含 `DE` / `FE` / 選用 `BA` 欄位） | 涵蓋 4 組負載/轉速（1797 / 1772 / 1750 / 1730 RPM）；若引用該重打包版本，可參考 Rigas et al., *Sensors* 2024 (`doi:10.3390/s24165310`) |

> **取樣率檢查備忘**：在 `CWRU_Bearing_NumPy` 中，各 RPM 的 `*_Normal.npz` 樣本數（243,938 / 483,903 / 485,063 / 485,643）與對應 `*_DE48.npz` 一致，因此本評估使用 `Normal` 與 `DE48`（同為 **48,000 Hz**）做同取樣率對照，避免誤把 48 kHz 基線當成 12 kHz。

## 目的 | Purpose

目前的 `core` / `core_bp_env` / `extended` / `full` 消融結果僅來自同一合成器，只能反映對隨機 seed 的敏感度。要驗證特徵與異常模型在真實振動訊號上的泛化能力（domain shift），需要導入至少一組授權明確的公開旋轉機械 / 軸承資料集。

## 導入規則（對齊 `AGENTS.md`）

1. **不提交大型原始資料到 Git**：原始波形僅放 `data/external/`（已於 `.gitignore` 排除 `/data/external/`、`/IMS/`、`/CWRU_Bearing_NumPy/`），僅提交可重現的評估腳本與精簡 JSON 摘要。
2. **明確記錄重取樣與頻寬**：若降取樣至 2,000 Hz（Nyquist 上限 1,000 Hz），必須先做 anti-aliasing 低通濾波（`scipy.signal.resample_poly`）並明確說明高於 1,000 Hz 的高頻軸承衝擊共振會被濾除；或直接以原始 48,000 Hz 執行 `extract_features()` 並記錄 24,000 Hz Nyquist 上限。
3. **跨工況 / 跨負載切分**：採用 **leave-one-load-out**（以 3 組 RPM 的 `Normal` 訓練與校準門檻，測試未見過的第 4 組 RPM 的 `Normal` + `DE48` 故障檔），避免同段波形相鄰視窗的資料洩漏。
