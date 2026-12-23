# 製程排氣風管風門（Exhaust Duct Damper）異常排查參考（示意）

Source type: synthetic maintenance guide
Revision: 1.0
Process domain: Sub-fab 真空尾氣
Equipment type: subfab_damper

## 適用範圍

本文件為半導體製程設備之**合成示意維護參考**，非原廠維修手冊或停機指令。任何現場處置須依設備原廠程序與安全隔離規範（LOTO）辦理。

## 常見潛在機構件異常原因

1. **風門軸套磨耗**：長期承受風壓與腐蝕使軸套鬆動，於風速上升時出現低頻顫振（flutter）。
2. **流體渦流振動**：特定開度下產生週期性卡門渦街（vortex shedding），頻率隨風速線性移動。
3. **執行器齒輪鬆動**：風門定位時出現回程衝擊與角度過衝（overshoot），穩態則不明顯。

## 訊號觀察重點

風管低頻共振在風速變化時尤為明顯。（註：本平台預設取樣率 2,000 Hz 對應 Nyquist 上限 1,000 Hz，不得視為感測器保證有效頻寬；早期高頻衝擊建議 ≥ 20 kHz 量測。）

## 建議蒐集證據

紀錄風管負壓、風門角度、風速與鄰近風機轉速。
