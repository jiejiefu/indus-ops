# 乾式真空幫浦（Dry Vacuum Pump）異常排查參考（示意）

Source type: synthetic maintenance guide
Revision: 1.0
Equipment type: dry_vacuum_pump

## 適用範圍

本文件為半導體 Sub-fab 乾式真空幫浦之**合成示意參考**，非原廠維修手冊或停機指令。任何處置須依設備原廠規範與製程安全隔離（LOTO / 氣體吹掃）程序辦理。

## 常見潛在機構件異常原因

1. **軸承滾道/保持架退化（Bearing Degradation）**：常見於高溫與連續運轉工況，特徵為高頻寬頻能量緩升、重複性衝擊脈衝（BPFO/BPFI 類特徵，須於足夠取樣率下觀察）及帶通包絡峰度上升。
2. **副產物沉積導致轉子微摩擦（Byproduct Buildup / Rotor Rub）**：製程副產物於腔體堆積，可能引發間歇性低頻負載脈動、馬達電流波動與非對稱波形尖峰。
3. **排氣背壓異常或逆止閥卡滯（Exhaust Back-pressure）**：可能導致整體振動 RMS 上升與溫度異常，易與機構件磨耗混淆。

## 建議蒐集證據

記錄幫浦編號、製程段（Etch / CVD / Implant）、N2 purge 流量、排氣背壓、馬達電流、殼體溫度、感測器安裝方向與取樣率（若目標為早期軸承衝擊，建議 ≥ 20 kHz；預設 2,000 Hz 僅能覆蓋 ≤ 1,000 Hz 低頻特徵）。
