# TimesFM 評估 | TimesFM Evaluation

**狀態：** 建議列為選擇性 forecasting baseline；目前尚未加入執行依賴或下載權重。

**Status:** Recommended as an optional forecasting baseline; no runtime dependency or checkpoint is added yet.

## 適合的用途 | Where it fits

TimesFM 是時間序列預測 foundation model。它可以作為未來「預測特徵趨勢，再觀察預測殘差」的研究基線，例如對每秒 RMS 或頻帶能量做預測，將殘差提供給 PHM 事件流程比較。它本身不是振動異常偵測器，也不應取代目前的訊號特徵、變點偵測或傳統異常模型。

TimesFM is a time-series forecasting foundation model. It could be evaluated as a research baseline for forecasting aggregated features such as per-second RMS or band energy, then passing forecast residuals into the PHM event workflow. It is not itself a vibration anomaly detector and should not replace signal features, change-point detection, or classical anomaly models.

不建議直接把 2 kHz 原始振動波形交給 TimesFM 做即時異常判斷：10 秒資料就有 20,000 點，接近或超過不同版本的 context 上限；高頻細節也不是一般 forecast benchmark 的目標。先將原始訊號轉成有明確時間解析度的特徵序列，再與簡單基線比較。

Do not feed raw 2 kHz vibration directly into TimesFM as a real-time anomaly decision path: a 10-second sample has 20,000 points, near or above context limits depending on the version, and high-frequency detail is not the intended target of generic forecasting benchmarks. Aggregate into a feature series with a defined time resolution and compare against simple baselines first.

## 檔案與資源估算 | Size and resource estimate

| 選項 | 權重 / checkpoint | 初步資源解讀 |
| --- | ---: | --- |
| TimesFM 2.5 200M PyTorch | Hugging Face 檔案約 925 MB，F32、約 200M 參數 | 權重載入後至少需要約 1 GB 級別的額外記憶體空間；框架、context、輸出及載入副本會再增加。實際 RAM/VRAM 與延遲須在目標機器量測。 |
| TimesFM 2.0 500M PyTorch | Hugging Face checkpoint 顯示約 2 GB | 對本機 portfolio MVP 較重，先不選。 |
| TimesFM 3.0 | 官方 repo 目前標示為最新版本；程式碼與權重授權不同 | repo 說明其預訓練權重採非商用授權，不適合把下載權重納入可能商業化的 repo。先不採用。 |

The 925 MB and 2 GB figures are checkpoint file sizes, not peak memory measurements. The RAM/VRAM note is a conservative planning estimate, not an official hardware requirement; benchmark on the target computer before deciding. The upstream repository lists a 16k context for 2.5 and 2,048 for 2.0.

## 建議整合方式 | Suggested integration

1. 放在 `packages/` 或 `src/ai_engine/` 下獨立的可選 adapter，核心安裝不依賴 `timesfm`。
2. 固定版本並記錄模型 ID、checkpoint hash、預處理與 forecast context/horizon。
3. 在合成正常與注入異常的特徵序列上，與季節性 naive、移動平均及現有 Isolation Forest/AE 比較殘差偵測效果、CPU latency、RAM 與 cold-start time。
4. 只有結果證明它有增益後，才保留 adapter；不以「foundation model」身分預設它更準。

1. Keep it behind an optional adapter; the core installation must not depend on `timesfm`.
2. Pin the package and record model ID, checkpoint hash, preprocessing, context, and horizon.
3. Compare residual-based detection on synthetic normal/fault feature series against seasonal-naive, moving-average, and existing Isolation Forest/AE baselines. Record detection metrics, CPU latency, RAM, and cold-start time.
4. Keep the adapter only if measured results add value; do not assume a foundation model is more accurate by default.

## 參考 | References

- [Google Research TimesFM repository](https://github.com/google-research/timesfm)
- [TimesFM 2.5 200M PyTorch checkpoint](https://huggingface.co/google/timesfm-2.5-200m-pytorch)
- [TimesFM 2.0 500M PyTorch checkpoint](https://huggingface.co/google/timesfm-2.0-500m-pytorch)
