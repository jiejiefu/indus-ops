import type { Incident } from "./types";

export type Hypothesis = {
  rank: "高優先排查" | "次要排查" | "排除檢查";
  component: string;
  mechanism: string;
  evidence: string;
  nextCheck: string;
};

export type KnowledgeLibraryDoc = {
  id: string;
  title: string;
  source_name: string;
  equipment_type: string;
  revision: string;
  chunk_count: number;
  failure_modes: string[];
  chunks: Array<{ chunk_id: string; heading: string; content: string }>;
};

export const EXTRA_DEMO_INCIDENTS: Incident[] = [
  {
    id: "demo-drypump-04",
    analysis_run_id: "run-drypump-04",
    title: "DRY-PUMP-04 乾式真空幫浦：間歇性高頻衝擊與背壓波動（示意）",
    summary: "30 秒合成 Sub-fab 乾式真空幫浦案例，於視窗 14–26 出現重複脈衝與低頻負載漂移；PELT 變點落於 [13, 21]。",
    created_by: "agent-simulator",
    status: "open",
    created_at: "2026-12-23T14:00:00Z",
    reviewed_at: null,
    knowledge_citations: [
      {
        chunk_id: "dry-vacuum-pump-zh:1",
        document_id: "dry-vacuum-pump-zh",
        title: "乾式真空幫浦（Dry Vacuum Pump）異常排查參考（示意）",
        source_name: "dry-vacuum-pump-zh.md",
        source_type: "synthetic_maintenance_guide",
        revision: "1.0",
        source_sha256: "b7c4e91f2a08d3546e1c9a0b4f7d2e8a1c3b5d7f9e0a2c4e6b8d0f1a3c5e7b9d",
        chunk_index: 1,
        start_char: 120,
        end_char: 486,
        score: 0.912,
        excerpt: "軸承滾道/保持架退化：特徵為高頻寬頻能量緩升、重複性衝擊脈衝及帶通包絡峰度上升；副產物沉積導致轉子微摩擦：可能引發間歇性低頻負載脈動、馬達電流波動與非對稱波形尖峰。",
      },
    ],
    investigation_report: {
      root_cause_status: "not_determined",
      review_required: true,
      analysis_evidence: {
        equipment_id: "DRY-PUMP-04",
        source_filename: "drypump_04_synthetic.csv",
        sample_rate_hz: 2000,
        nyquist_hz: 1000,
        signal_unit: "non-dimensional",
        sample_count: 60000,
        window_seconds: 1,
        feature_set: "core_bp_env",
        source_sha256: "f4a8d2c19e7b3056a1c4d8e2f0b9a3c5d7e1f2a4b6c8d0e2f4a6b8c0d2e4f6a8",
      },
      signal_findings: {
        change_point_window_indexes: [13, 21],
        model_alerts: {
          isolation_forest: { window_indexes: [15, 16, 17, 19, 21, 22, 24], thresholds: [0.54] },
          lof: { window_indexes: [14, 15, 16, 18, 19, 20, 21, 22, 23, 24, 25], thresholds: [1.31] },
        },
      },
      tool_trace: [
        { tool: "get_analysis_run", result: "loaded DRY-PUMP-04 (core_bp_env)" },
        { tool: "search_knowledge", result_count: 1 },
        { tool: "build_deterministic_summary", result: "grounded claims verified" },
      ],
    },
  },
  {
    id: "demo-chiller-p02",
    analysis_run_id: "run-chiller-p02",
    title: "CHILLER-P02 冷卻水循環幫浦：寬頻噪聲抬升與波峰因數波動（示意）",
    summary: "30 秒合成廠務冷卻水幫浦案例，視窗 18–29 寬頻噪聲與 crest factor 異常波動，疑似氣蝕或異物節流。",
    created_by: "agent-simulator",
    status: "open",
    created_at: "2026-12-23T13:20:00Z",
    reviewed_at: null,
    knowledge_citations: [
      {
        chunk_id: "chiller-cooling-pump-zh:1",
        document_id: "chiller-cooling-pump-zh",
        title: "冷卻水循環幫浦（Chiller / Cooling Pump）異常排查參考（示意）",
        source_name: "chiller-cooling-pump-zh.md",
        source_type: "synthetic_maintenance_guide",
        revision: "1.0",
        source_sha256: "c1d2e3f4a5b60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90",
        chunk_index: 1,
        start_char: 95,
        end_char: 412,
        score: 0.884,
        excerpt: "氣蝕（Cavitation）：入口壓力不足或濾網堵塞造成氣泡破裂，表現為寬頻高頻噪聲抬升、波峰因數（crest factor）劇烈波動與隨機爆裂異音。",
      },
    ],
    investigation_report: {
      root_cause_status: "not_determined",
      review_required: true,
      analysis_evidence: {
        equipment_id: "CHILLER-P02",
        source_filename: "chiller_p02_synthetic.csv",
        sample_rate_hz: 2000,
        nyquist_hz: 1000,
        signal_unit: "non-dimensional",
        sample_count: 60000,
        window_seconds: 1,
        feature_set: "core_bp_env",
        source_sha256: "1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef",
      },
      signal_findings: {
        change_point_window_indexes: [18, 25],
        model_alerts: {
          one_class_svm: { window_indexes: [18, 19, 20, 22, 24, 25, 26, 27, 28, 29], thresholds: [-1.05] },
        },
      },
      tool_trace: [
        { tool: "get_analysis_run", result: "loaded CHILLER-P02 (core_bp_env)" },
        { tool: "search_knowledge", result_count: 1 },
      ],
    },
  },
  {
    id: "demo-ffu-bay3",
    analysis_run_id: "run-ffu-bay3",
    title: "FFU-BAY3-12 無塵室風機：2×/3× 諧波抬升與基座鬆動候選（示意）",
    summary: "30 秒合成 FFU 機組案例，已由工程師標記為「需要更多資料」，需現場檢查螺栓緊固與皮帶張力。",
    created_by: "agent-simulator",
    status: "reviewed",
    created_at: "2026-12-23T11:10:00Z",
    reviewed_at: "2026-12-23T12:05:00Z",
    knowledge_citations: [
      {
        chunk_id: "fan-filter-unit-ffu-zh:1",
        document_id: "fan-filter-unit-ffu-zh",
        title: "無塵室風扇濾網機組（FFU / Blower）異常排查參考（示意）",
        source_name: "fan-filter-unit-ffu-zh.md",
        source_type: "synthetic_maintenance_guide",
        revision: "1.0",
        source_sha256: "99aa88bb77cc66dd55ee44ff3322110099aa88bb77cc66dd55ee44ff33221100",
        chunk_index: 1,
        start_char: 88,
        end_char: 390,
        score: 0.901,
        excerpt: "聯軸器或皮帶對心不良／磨耗：常見 2×、3× 諧波能量抬升與偏態/峰度變化。結構基座鬆動或隔振墊老化：多階諧波、次諧波或整體低頻共振放大。",
      },
    ],
    investigation_report: {
      root_cause_status: "not_determined",
      review_required: true,
      analysis_evidence: {
        equipment_id: "FFU-BAY3-12",
        source_filename: "ffu_bay3_12_synthetic.csv",
        sample_rate_hz: 2000,
        nyquist_hz: 1000,
        signal_unit: "non-dimensional",
        sample_count: 60000,
        window_seconds: 1,
        feature_set: "extended",
        source_sha256: "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789",
      },
      signal_findings: {
        change_point_window_indexes: [16],
        model_alerts: {
          lof: { window_indexes: [16, 17, 18, 19, 20, 21, 22], thresholds: [1.35] },
        },
      },
      tool_trace: [
        { tool: "get_analysis_run", result: "loaded FFU-BAY3-12 (extended)" },
        { tool: "search_knowledge", result_count: 1 },
        { tool: "review_incident", result: "needs_more_data" },
      ],
    },
  },
];

export const AGENT_HYPOTHESES_BY_INCIDENT: Record<string, Hypothesis[]> = {
  "demo-drypump-04": [
    {
      rank: "高優先排查",
      component: "乾式幫浦軸承 / 保持架",
      mechanism: "滾道疲勞剝離引發高頻重複衝擊",
      evidence: "LOF 於視窗 14–25 持續告警；300–900 Hz 帶通包絡峰度抬升（仍受限 1 kHz Nyquist）。",
      nextCheck: "搭配 20 kHz 以上高頻感測器與殼體溫度趨勢交叉驗證。",
    },
    {
      rank: "次要排查",
      component: "轉子腔體 / 副產物沉積",
      mechanism: "Etch/CVD 副產物堆積導致間歇性微摩擦",
      evidence: "PELT 變點出現於 [13, 21]，與製程負載切換高度重疊。",
      nextCheck: "比對馬達驅動電流波動與 N2 purge 流量紀錄。",
    },
    {
      rank: "排除檢查",
      component: "排氣管路 / 逆止閥",
      mechanism: "排氣背壓脈動放大整體振動",
      evidence: "低頻 RMS 上升但無法單獨證明機構件損傷。",
      nextCheck: "檢查排氣背壓錶與管路阻塞壓差。",
    },
  ],
  "demo-chiller-p02": [
    {
      rank: "高優先排查",
      component: "泵浦葉輪 / 入口段",
      mechanism: "入口壓降引發氣蝕（Cavitation）氣泡破裂",
      evidence: "寬頻噪聲能量與波峰因數（crest factor）於視窗 18–29 波動劇烈。",
      nextCheck: "量測入口/出口壓差、流量計與濾網堵塞狀態。",
    },
    {
      rank: "次要排查",
      component: "機械軸封 / 軸承座",
      mechanism: "軸封早期磨耗或潤滑冷卻不足",
      evidence: "One-Class SVM 持續超標，特徵與對心異常部分重疊。",
      nextCheck: "巡檢軸封處有無滲漏與異常溫升。",
    },
  ],
  "demo-ffu-bay3": [
    {
      rank: "高優先排查",
      component: "聯軸器 / 皮帶傳動",
      mechanism: "對心不良或皮帶張力異常造成 2×/3× 諧波上升",
      evidence: "extended 特徵集下 LOF 於視窗 16–22 穩定告警。",
      nextCheck: "停機依 LOTO 程序檢查皮帶磨耗與雷射對心。",
    },
    {
      rank: "次要排查",
      component: "機組基座 / 隔振墊",
      mechanism: "結構固定螺栓鬆動或隔振老化",
      evidence: "變點 16 之後整體幅值與偏態變化。",
      nextCheck: "以扭力扳手複核固定螺栓與支架剛性。",
    },
  ],
};

export const DEFAULT_BEARING_HYPOTHESES: Hypothesis[] = [
  {
    rank: "高優先排查",
    component: "滾動軸承（外圈 / 內圈）",
    mechanism: "重複性局部接觸衝擊引發共振衰減波形",
    evidence: "core_bp_env 特徵下 4 種模型均在視窗 15–29 集中告警；PELT 變點落於 [15, 20]。",
    nextCheck: "保留原始波形並補做 ≥ 20 kHz 量測，以確認是否超過 1 kHz Nyquist 限制。",
  },
  {
    rank: "次要排查",
    component: "潤滑系統 / 油脂",
    mechanism: "潤滑不良或異物污染導致寬頻噪聲抬升",
    evidence: "部分健康暫態亦可能產生類似短脈衝，不能單憑單一窗口判定。",
    nextCheck: "檢查潤滑油位、溫度與鐵屑/污染狀況。",
  },
  {
    rank: "排除檢查",
    component: "感測器安裝剛性",
    mechanism: "磁座鬆脫引發假性高頻雜訊",
    evidence: "跨工況與待機切換期間常出現分數漂移。",
    nextCheck: "確認加速規安裝方式與鎖附位置是否一致。",
  },
];

export const KNOWLEDGE_LIBRARY: KnowledgeLibraryDoc[] = [
  {
    id: "dry-vacuum-pump-zh",
    title: "乾式真空幫浦（Dry Vacuum Pump）異常排查參考（示意）",
    source_name: "dry-vacuum-pump-zh.md",
    equipment_type: "dry_vacuum_pump",
    revision: "1.0",
    chunk_count: 3,
    failure_modes: ["軸承滾道/保持架退化", "副產物沉積微摩擦", "排氣背壓異常"],
    chunks: [
      { chunk_id: "dry-vacuum-pump-zh:0", heading: "適用範圍", content: "半導體 Sub-fab 乾式真空幫浦合成示意參考；實際處置須依原廠規範與 LOTO/氣體吹掃程序。" },
      { chunk_id: "dry-vacuum-pump-zh:1", heading: "常見潛在機構件異常原因", content: "軸承退化（高頻能量與包絡峰度上升）、副產物沉積轉子微摩擦（低頻負載脈動、馬達電流波動）、排氣背壓異常。" },
      { chunk_id: "dry-vacuum-pump-zh:2", heading: "建議蒐集證據", content: "記錄製程段、N2 purge 流量、排氣背壓、馬達電流、殼體溫度與取樣率（早期軸承建議 ≥ 20 kHz）。" },
    ],
  },
  {
    id: "turbo-molecular-pump-zh",
    title: "渦輪分子幫浦（Turbo Molecular Pump, TMP）異常排查參考（示意）",
    source_name: "turbo-molecular-pump-zh.md",
    equipment_type: "turbo_molecular_pump",
    revision: "1.0",
    chunk_count: 3,
    failure_modes: ["動平衡偏移", "陶瓷球軸承退化", "異物衝擊/葉片損傷"],
    chunks: [
      { chunk_id: "turbo-molecular-pump-zh:0", heading: "適用範圍", content: "高轉速渦輪分子幫浦之合成示意參考，非正式診斷標準。" },
      { chunk_id: "turbo-molecular-pump-zh:1", heading: "常見潛在機構件異常原因", content: "動平衡偏移（1× 主頻上升）、混合陶瓷球軸承退化（高頻衝擊與溫升）、異物衝擊或葉片損傷（突發變點）。" },
      { chunk_id: "turbo-molecular-pump-zh:2", heading: "建議蒐集證據", content: "保留轉速曲線、前級壓力、驅動電流、軸承溫度與多軸振動波形。" },
    ],
  },
  {
    id: "chiller-cooling-pump-zh",
    title: "冷卻水循環幫浦（Chiller / Cooling Pump）異常排查參考（示意）",
    source_name: "chiller-cooling-pump-zh.md",
    equipment_type: "chiller_pump",
    revision: "1.0",
    chunk_count: 3,
    failure_modes: ["氣蝕 (Cavitation)", "機械軸封磨耗", "葉輪偏心/堵塞"],
    chunks: [
      { chunk_id: "chiller-cooling-pump-zh:0", heading: "適用範圍", content: "廠務與製程冷卻水循環幫浦之合成示意參考。" },
      { chunk_id: "chiller-cooling-pump-zh:1", heading: "常見潛在機構件異常原因", content: "氣蝕（寬頻噪聲抬升、crest factor 波動）、機械軸封磨耗洩漏、葉輪偏心或異物堵塞。" },
      { chunk_id: "chiller-cooling-pump-zh:2", heading: "建議蒐集證據", content: "同步記錄入口/出口壓力、流量、冷卻液溫度、濾網壓差與徑向/軸向振動。" },
    ],
  },
  {
    id: "fan-filter-unit-ffu-zh",
    title: "無塵室風扇濾網機組（FFU / Blower）異常排查參考（示意）",
    source_name: "fan-filter-unit-ffu-zh.md",
    equipment_type: "ffu_blower",
    revision: "1.0",
    chunk_count: 3,
    failure_modes: ["扇葉積塵不平衡", "皮帶/對心不良", "結構基座鬆動"],
    chunks: [
      { chunk_id: "fan-filter-unit-ffu-zh:0", heading: "適用範圍", content: "無塵室循環風機與 FFU 機組之合成示意參考。" },
      { chunk_id: "fan-filter-unit-ffu-zh:1", heading: "常見潛在機構件異常原因", content: "扇葉積塵不平衡（1× 增加）、聯軸器或皮帶對心不良（2×/3× 諧波）、基座鬆動或隔振墊老化。" },
      { chunk_id: "fan-filter-unit-ffu-zh:2", heading: "建議蒐集證據", content: "確認風速設定、濾網壓差、螺栓狀態、鄰近機台相位與感測器剛性。" },
    ],
  },
  {
    id: "bearing-lubrication-zh",
    title: "軸承與潤滑異常調查參考（示意）",
    source_name: "bearing-lubrication-zh.md",
    equipment_type: "rotating_equipment",
    revision: "1.0",
    chunk_count: 2,
    failure_modes: ["高頻寬頻能量上升", "重複脈衝衝擊", "潤滑油污染"],
    chunks: [
      { chunk_id: "bearing-lubrication-zh:0", heading: "建議蒐集證據", content: "記錄設備編號、運轉狀態、轉速、負載、感測器位置與取樣率（如 2,000 Hz，Nyquist 1,000 Hz）。" },
      { chunk_id: "bearing-lubrication-zh:1", heading: "常見觀察指標", content: "高頻寬頻能量上升、重複脈衝衝擊、包絡峰度增加、潤滑油污染或異常異音。" },
    ],
  },
  {
    id: "alignment-check-zh",
    title: "聯軸器與轉軸對心調查參考（示意）",
    source_name: "alignment-check-zh.md",
    equipment_type: "rotating_equipment",
    revision: "1.0",
    chunk_count: 2,
    failure_modes: ["轉頻 2×/3× 諧波", "熱態對心偏移"],
    chunks: [
      { chunk_id: "alignment-check-zh:0", heading: "建議蒐集證據", content: "記錄轉速、負載、熱態/冷態條件、聯軸器型式、軸向與徑向位置及儀器校準資訊。" },
      { chunk_id: "alignment-check-zh:1", heading: "常見觀察指標", content: "轉頻及其 2x/3x 諧波能量變化可能與轉軸不對中相關，但也可能由鬆動或負載波動引起。" },
    ],
  },
  {
    id: "looseness-check-zh",
    title: "機械鬆動與基礎固定調查參考（示意）",
    source_name: "looseness-check-zh.md",
    equipment_type: "rotating_equipment",
    revision: "1.0",
    chunk_count: 2,
    failure_modes: ["多階諧波/次諧波", "基礎螺栓鬆動"],
    chunks: [
      { chunk_id: "looseness-check-zh:0", heading: "建議蒐集證據", content: "記錄機台狀態、轉速、負載、螺栓與基礎結構位置及感測器固定方式。" },
      { chunk_id: "looseness-check-zh:1", heading: "常見觀察指標", content: "多階諧波、次諧波、週期性衝擊或整體振動幅值變大；證據不足時應記錄為需要更多資料。" },
    ],
  },
];
