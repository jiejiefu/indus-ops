"""產生 40 份半導體製程設備合成示意維護參考文件與前端檢索 JSON。

Generate 40 illustrative semiconductor fab equipment knowledge documents
(Markdown in `data/synthetic/knowledge/`) and a synced JSON catalog
(`frontend/src/fab-knowledge-generated.json`) for the frontend chunk browser.
All records are synthetic and illustrative; not real fab manuals or diagnoses.
"""

from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
KNOWLEDGE_DIR = ROOT / "data/synthetic/knowledge"
FRONTEND_JSON = ROOT / "frontend/src/fab-knowledge-generated.json"

# (slug, domain, title_zh, title_en, equipment_type, failure_modes, signal_notes, evidence)
EQUIPMENT_CATALOG: list[tuple[str, str, str, str, str, list[str], str, str]] = [
    # Lithography 微影 (5)
    ("litho-euv-stage", "Lithography 微影", "EUV 微影曝光機晶圓平台", "EUV Scanner Wafer Stage", "litho_stage",
     ["線性馬達導軌微震", "氣浮軸承壓力波動", "干涉儀支架低頻共振"],
     "高精密低幅值振動下關注 1×/次諧波與位置追蹤誤差相關頻譜漂移。",
     "同步紀錄平台加速度、氣浮壓力、冷卻水流量與曝光對位誤差。"),
    ("litho-arfi-immersion", "Lithography 微影", "ArFi 浸潤式微影機流道", "ArFi Immersion Scanner", "litho_immersion",
     ["浸潤液噴嘴氣泡微衝擊", "真空吸附環密封老化", "泵浦脈動傳導"],
     "留意寬頻高頻噪聲與週期性壓力脈動引發的包絡波動。",
     "保留超純水流量、溫度、真空吸附壓力與鏡頭區微震量測。"),
    ("litho-track-coater", "Lithography 微影", "光阻塗布顯影機旋轉軸", "Track Coater/Developer Spinner", "litho_track",
     ["主軸軸承早期磨耗", "晶圓吸盤偏心不平衡", "排氣風量振盪"],
     "加減速週期內觀察 1× 主頻幅值與高頻包絡峰度。",
     "紀錄轉速階梯曲線、吸盤真空度、光阻滴注時序與溫濕度。"),
    ("litho-mask-stage", "Lithography 微影", "光罩對位平台驅動機構", "Reticle Stage Drive", "litho_mask_stage",
     ["滾珠螺桿間隙鬆動", "伺服馬達電流高頻紋波", "阻尼墊片疲勞"],
     "加減速瞬態可能出現短暫衝擊，須與健康暫態區分。",
     "比對行程位置、伺服電流、定位收斂時間與加速度波形。"),
    ("litho-reticle-robot", "Lithography 微影", "光罩傳送機械手臂", "Reticle Handler Robot", "automation_robot",
     ["諧波減速機齒面磨耗", "皮帶張力鬆弛", "終端夾爪緩衝退化"],
     "觀察啟停瞬態後的共振衰減（ringdown）與週期性諧波。",
     "紀錄手臂關節電流、重複定位誤差、週期次數與軸向振動。"),

    # Etch 蝕刻 (5)
    ("etch-icp-rf-match", "Etch 蝕刻", "ICP 乾式蝕刻機 RF 匹配器冷卻組", "ICP Dry Etcher RF Match Cooling", "etch_rf",
     ["冷卻風扇葉片不平衡", "可變電容步進馬達卡滯", "電氣風道共振"],
     "關注風扇轉頻 1× 與機櫃結構共振頻帶能量。",
     "紀錄 RF 反射功率、風扇轉速、進排風溫度與振動 RMS。"),
    ("etch-ccp-chuck", "Etch 蝕刻", "CCP 氧化物蝕刻靜電吸盤冷卻", "CCP Oxide Etcher ESC", "etch_esc",
     ["冷卻液微氣蝕", "氦氣背冷壓力不穩", "壓環螺栓鬆動"],
     "高頻寬頻噪聲上升時需交叉比對冷卻迴路壓力。",
     "保留氦氣漏率、冷卻液壓差、RF 功率與腔體外殼振動。"),
    ("etch-plasma-stripper", "Etch 蝕刻", "電漿去光阻機排氣與閥件", "Plasma Stripper Exhaust", "etch_stripper",
     ["節流閥致動器磨耗", "排氣風機積垢不平衡", "法蘭密封鬆動"],
     "切換製程步驟時易出現暫態，應與持續性漂移區隔。",
     "紀錄腔體壓力、閥位回饋、排氣溫升與徑向振動。"),
    ("etch-wet-spin-tank", "Etch 蝕刻", "濕式蝕刻旋轉槽驅動", "Wet Etch Spin Tank", "etch_wet",
     ["耐酸軸承潤滑劣化", "化學液濺射造成不平衡", "驅動皮帶滑移"],
     "留意 1× 主頻上升與帶通包絡衝擊能量變化。",
     "紀錄藥液流量、轉速、槽體溫控與感測器防水安裝狀態。"),
    ("etch-wafer-clamp", "Etch 蝕刻", "蝕刻腔體壓環與升降頂針", "Wafer Clamp & Lift Pin", "etch_clamp",
     ["升降頂針導套偏磨", "波紋管疲勞微漏", "連桿機構間隙增大"],
     "週期性機械接觸產生重複衝擊，建議檢查變點位置。",
     "保留頂針行程時間、氣壓曲線、腔體真空與異音紀錄。"),

    # Thin Film / Deposition 薄膜沉積 (6)
    ("dep-pecvd-gas", "Deposition 薄膜", "PECVD 氣體輸送與加熱管線", "PECVD Gas Delivery", "dep_pecvd",
     ["質量流量計脈動", "加熱夾套固定鬆動", "前級管路共振"],
     "低頻脈動與管路支架剛性相關，常混淆為幫浦異常。",
     "紀錄 MFC 流量波形、管線溫度與支架接觸位置振動。"),
    ("dep-lpcvd-furnace", "Deposition 薄膜", "LPCVD 立式爐管升降機構", "LPCVD Furnace Elevator", "dep_lpcvd",
     ["絲桿軸承潤滑乾涸", "爐門氣密墊老化", "升降馬達煞車異音"],
     "升降啟停瞬間出現低頻高幅值，穩態運轉時監控包絡峰度。",
     "紀錄升降電流、爐管溫度、晶舟負載重量與軸向振動。"),
    ("dep-ald-valve", "Deposition 薄膜", "ALD 高速脈衝閥陣列", "ALD Fast Valve Array", "dep_ald",
     ["壓電/電磁閥瓣磨耗", "閥座微粒卡滯", "進氣壓力波動"],
     "高速開關產生高頻脈衝群，2 kHz 預設僅能觀察低頻包絡趨勢。",
     "紀錄閥開關次數、脈衝寬度、壓力波形與氣源露點。"),
    ("dep-pvd-sputter", "Deposition 薄膜", "PVD 磁控濺鍍旋轉靶座", "PVD Magnetron Sputter", "dep_pvd",
     ["磁流體密封軸承磨耗", "冷卻水轉接頭偏心", "靶材安裝鬆動"],
     "轉速穩定但高頻寬頻能量緩升，留意早期衝擊特徵。",
     "紀錄靶座轉速、冷卻水溫、濺鍍功率與真空壓強。"),
    ("dep-ecd-bath-pump", "Deposition 薄膜", "電鍍機台槽液循環幫浦", "ECD Plating Bath Pump", "dep_ecd",
     ["磁力驅動轉子磨耗", "濾心堵塞引發氣蝕", "軸承座微滲漏"],
     "氣蝕表現為寬頻噪聲抬升與 crest factor 波動。",
     "紀錄流量、濾網壓差、槽液溫度與泵浦前後軸向振動。"),
    ("dep-mocvd-susceptor", "Deposition 薄膜", "MOCVD 高溫承載盤旋轉機構", "MOCVD Susceptor Rotation", "dep_mocvd",
     ["高溫軸承熱膨脹卡滯", "氣浮轉速漂移", "薄膜沉積偏重不平衡"],
     "1× 轉頻能量隨沉積批次累積增加。",
     "紀錄轉速、加熱區溫度、載氣流量與批次厚度均勻度。"),

    # CMP 平坦化 (4)
    ("cmp-platen-drive", "CMP 平坦化", "CMP 研磨平台主驅動軸", "CMP Platen Drive", "cmp_platen",
     ["大型推力軸承疲勞", "減速機齒輪點蝕", "研磨墊貼附不均"],
     "低轉速高扭力工況需關注時域峰度與低頻諧波。",
     "紀錄馬達扭矩電流、下壓力（downforce）、轉速與平台振動。"),
    ("cmp-conditioner-arm", "CMP 平坦化", "CMP 鑽石修整臂", "CMP Conditioning Arm", "cmp_conditioner",
     ["擺臂軸承鬆動", "修整盤偏磨", "氣壓缸壓力抖動"],
     "擺動週期與變點（PELT）可能重疊，須標註工況階段。",
     "紀錄擺動頻率、修整盤壽命、下壓力與異音位置。"),
    ("cmp-slurry-pump", "CMP 平坦化", "CMP 研磨液供應幫浦", "CMP Slurry Supply Pump", "cmp_slurry",
     ["研磨顆粒磨蝕隔膜/葉輪", "管路沉澱堵塞", "脈動阻尼器失效"],
     "顆粒磨耗造成漸進寬頻能量上升與週期脈衝。",
     "紀錄研磨液濃度、出口壓力脈動、流量與更換週期。"),
    ("cmp-megasonic-cleaner", "CMP 平坦化", "CMP 後段超音波清洗機", "Post-CMP Megasonic Cleaner", "cmp_cleaner",
     ["刷輪軸承磨耗", "傳動皮帶打滑", "水槽支架共振"],
     "刷輪接觸壓力變化會造成短暫峰值，需結合多窗統計。",
     "紀錄刷輪轉速、純水流量、清洗電流與機架振動。"),

    # Ion Implant & Thermal 離子佈植與熱製程 (4)
    ("implant-wheel-drive", "Implant & Thermal 佈植熱製程", "離子佈植高速旋轉盤", "Implanter Wheel Drive", "implant_wheel",
     ["高速真空軸承退化", "晶圓載具動態不平衡", "磁耦合器偏心"],
     "高轉速下 1×/2× 諧波與高頻衝擊為關鍵指標（建議 ≥ 20 kHz）。",
     "紀錄旋轉盤轉速、真空度、驅動電流與軸承溫度。"),
    ("thermal-rtp-blower", "Implant & Thermal 佈植熱製程", "RTP 快速熱處理冷卻鼓風機", "RTP Lamp Bank Blower", "thermal_rtp",
     ["風機葉輪積塵不平衡", "軸承潤滑高溫劣化", "風門連桿鬆動"],
     "高溫啟停循環易引發熱膨脹對心偏移。",
     "紀錄燈管功率、風壓、軸承座溫度與徑向振動。"),
    ("thermal-diffusion-loader", "Implant & Thermal 佈植熱製程", "擴散爐自動裝載機構", "Diffusion Furnace Loader", "thermal_loader",
     ["導軌滑塊磨耗", "鏈條/皮帶間隙增大", "感測器支架共振"],
     "低速間歇運動以波形峰值與變點偵測為主。",
     "紀錄裝載行程、伺服扭矩、定位誤差與溫區狀態。"),
    ("thermal-anneal-manifold", "Implant & Thermal 佈植熱製程", "退火冷卻水歧管閥件", "Anneal Cooling Manifold", "thermal_manifold",
     ["水錘衝擊（Water Hammer）", "流量控制閥震盪", "管夾橡膠老化"],
     "突發性短脈衝易觸發誤報，應確認是否伴隨閥門切換。",
     "紀錄冷卻水壓、閥開度、回水溫度與管路振動。"),

    # Sub-fab Vacuum & Abatement 真空與尾氣 (6)
    ("subfab-roots-booster", "Sub-fab 真空尾氣", "魯氏增壓真空幫浦", "Roots Booster Pump", "subfab_roots",
     ["同步齒輪磨耗", "轉子間隙摩擦", "入口異物撞擊"],
     "齒輪嚙合頻率與 2× 轉頻能量變化具參考價值。",
     "紀錄入口壓力、排氣溫度、馬達電流與齒輪箱油況。"),
    ("subfab-screw-pump", "Sub-fab 真空尾氣", "無油螺旋真空幫浦", "Oil-free Screw Vacuum Pump", "subfab_screw",
     ["螺旋轉子塗層剝落", "軸端機械軸封磨耗", "冷卻套結垢溫升"],
     "搭配 core_bp_env 觀察早期軸承衝擊並監控低頻負載漂移。",
     "紀錄 N2 purge、冷卻水流量、電流與殼體溫度。"),
    ("subfab-thermal-oxidizer", "Sub-fab 真空尾氣", "燃燒式尾氣處理機風機", "Thermal Oxidizer Scrubber", "subfab_scrubber",
     ["高溫風機軸承退化", "燃燒室壓差震盪", "膨脹節鬆動"],
     "低頻脈動與燃燒負載相關，須避免誤判為軸承損傷。",
     "紀錄燃燒溫度、進氣流量、壓差與風機振動。"),
    ("subfab-wet-scrubber-pump", "Sub-fab 真空尾氣", "濕式洗滌塔循環泵", "Wet Scrubber Spray Pump", "subfab_wet_scrubber",
     ["藥液結晶堵塞造成氣蝕", "葉輪腐蝕不平衡", "聯軸器橡膠老化"],
     "寬頻噪聲抬升與波峰因數波動常指向流道異常。",
     "紀錄洗滌液 pH、壓差、電流與徑向振動。"),
    ("subfab-exhaust-damper", "Sub-fab 真空尾氣", "製程排氣風管風門", "Exhaust Duct Damper", "subfab_damper",
     ["風門軸套磨耗", "流體渦流振動", "執行器齒輪鬆動"],
     "風管低頻共振在風速變化時尤為明顯。",
     "紀錄風管負壓、風門角度、風速與鄰近風機轉速。"),
    ("subfab-foreline-valve", "Sub-fab 真空尾氣", "前級管路蝶閥機構", "Foreline Butterfly Valve", "subfab_valve",
     ["閥板副產物堆積卡滯", "密封圈老化微漏", "驅動減速箱異音"],
     "閥門動作瞬間出現衝擊，穩態期間監控基線漂移。",
     "紀錄閥動作時間、真空壓力回復曲線與驅動電流。"),

    # Facility & Utility 廠務與公用 (6)
    ("fac-upw-hp-pump", "Facility 廠務公用", "超純水高壓多級泵浦", "UPW High-Pressure Pump", "facility_upw",
     ["多級葉輪汽蝕磨耗", "平衡盤磨損軸向竄動", "軸承潤滑劣化"],
     "軸向振動相對徑向升高時需留意平衡機構狀態。",
     "紀錄入口/出口壓力、流量、電導率與三軸振動。"),
    ("fac-cda-compressor", "Facility 廠務公用", "無油離心式空壓機（CDA）", "CDA Centrifugal Compressor", "facility_cda",
     ["葉輪喘振（Surge）", "高速齒輪軸承磨耗", "冷卻器結垢"],
     "喘振出現劇烈低頻壓力與振動脈動，不可僅依賴單一 RMS。",
     "紀錄供氣壓力、電流、露點、油溫與喘振閥開度。"),
    ("fac-chiller-screw", "Facility 廠務公用", "冰水主機螺旋壓縮機", "Chiller Screw Compressor", "facility_chiller",
     ["螺桿軸承磨耗", "冷媒壓力不穩", "聯軸器對心偏移"],
     "結合 2×/3× 諧波與帶通包絡特徵監控不同季節負載。",
     "紀錄冷凍負載、冷媒高低壓、油位與電流。"),
    ("fac-cooling-tower-fan", "Facility 廠務公用", "冷卻水塔大型風扇", "Cooling Tower Fan", "facility_cooling_tower",
     ["葉片角度偏移不平衡", "直角減速機齒輪磨耗", "傳動軸鬆動"],
     "低轉速大葉片需較長分析視窗（例如 2–4 秒）解析主頻。",
     "紀錄風扇轉速、環境溫濕度、減速機油品與支架振動。"),
    ("fac-chem-diaphragm", "Facility 廠務公用", "化學品供應氣動隔膜泵", "Chemical Supply Diaphragm Pump", "facility_chem_pump",
     ["隔膜疲勞微裂", "止回球閥磨損", "供氣壓力脈動"],
     "脈動波形為正常特徵，應追蹤週期對稱性與異常峰值。",
     "紀錄供應壓力、流量、洩漏偵測與隔膜更換履歷。"),
    ("fac-transformer-fan", "Facility 廠務公用", "變電站變壓器冷卻風扇", "Transformer Cooling Fan", "facility_transformer",
     ["扇葉積垢偏重", "馬達軸承異音", "固定架共振"],
     "連續低負載運轉，留意高頻噪聲與溫度趨勢。",
     "紀錄油溫、線圈溫度、負載電流與風扇轉速。"),

    # Automation & Backend 自動化與封測 (4)
    ("auto-oht-vehicle", "Automation & Backend 自動化封測", "OHT 空中走行搬運車", "OHT Overhead Hoist Vehicle", "automation_oht",
     ["行走輪聚氨酯磨耗", "軌道接縫衝擊", "提升鋼帶張力不均"],
     "行經軌道接縫會產生週期性正常衝擊，應標註區段位置。",
     "紀錄車號、軌道區段、行駛速度、載重與輪軸振動。"),
    ("auto-efem-robot", "Automation & Backend 自動化封測", "EFEM 晶圓搬運機械臂", "EFEM Wafer Handling Robot", "automation_efem",
     ["減速機背隙增大", "真空吸嘴漏氣", "皮帶磨耗粉塵"],
     "重點觀察加減速結束後的微震衰減時間是否拉長。",
     "紀錄手臂關節電流、真空吸附壓力、週期時間與定位誤差。"),
    ("backend-wire-bonder", "Automation & Backend 自動化封測", "打線機焊頭機構", "Wire Bonder Bond Head", "backend_bonder",
     ["線性導軌微振", "超音波換能器鬆動", "音圈馬達溫升漂移"],
     "高頻動作週期短，須確認取樣率是否足以覆蓋目標頻帶。",
     "紀錄焊線拉推力、換能器阻抗、行程波形與良率趨勢。"),
    ("backend-die-saw", "Automation & Backend 自動化封測", "晶圓切割機高速主軸", "Die Saw Air-Bearing Spindle", "backend_diesaw",
     ["空氣軸承供氣波動", "刀片偏擺/崩缺", "切割冷卻水壓不穩"],
     "高轉速切割主軸異常會伴隨 1× 主頻與高頻能量驟升。",
     "紀錄主軸轉速、電流、刀片磨耗量、空氣壓力與切割品質。"),
]


def _render_markdown(item: tuple[str, str, str, str, str, list[str], str, str]) -> str:
    slug, domain, title_zh, title_en, eq_type, modes, sig_notes, evidence = item
    modes_md = "\n".join(f"{idx}. **{mode}**：需結合對應工況、頻譜/包絡特徵與現場檢視確認，不可單憑單一指標下結論。" for idx, mode in enumerate(modes, start=1))
    return f"""# {title_zh}（{title_en}）異常排查參考（示意）

Source type: synthetic maintenance guide
Revision: 1.0
Process domain: {domain}
Equipment type: {eq_type}

## 適用範圍

本文件為半導體製程設備之**合成示意維護參考**，非原廠維修手冊或停機指令。任何現場處置須依設備原廠程序與安全隔離規範（LOTO）辦理。

## 常見潛在機構件異常原因

{modes_md}

## 訊號觀察重點

{sig_notes}（註：本平台預設取樣率 2,000 Hz 對應 Nyquist 上限 1,000 Hz，不得視為感測器保證有效頻寬；早期高頻衝擊建議 ≥ 20 kHz 量測。）

## 建議蒐集證據

{evidence}
"""


def main() -> None:
    KNOWLEDGE_DIR.mkdir(parents=True, exist_ok=True)
    exported: list[dict[str, object]] = []
    for item in EQUIPMENT_CATALOG:
        slug, domain, title_zh, title_en, eq_type, modes, sig_notes, evidence = item
        file_name = f"fab-{slug}-zh.md"
        path = KNOWLEDGE_DIR / file_name
        path.write_text(_render_markdown(item), encoding="utf-8")
        exported.append(
            {
                "id": f"fab-{slug}-zh",
                "title": f"{title_zh}（{title_en}）",
                "source_name": file_name,
                "domain": domain,
                "equipment_type": eq_type,
                "revision": "1.0",
                "chunk_count": 3,
                "failure_modes": modes,
                "chunks": [
                    {
                        "chunk_id": f"fab-{slug}-zh:0",
                        "heading": "常見潛在機構件異常原因",
                        "content": "；".join(modes) + "。均需結合工況與現場檢視確認。",
                    },
                    {
                        "chunk_id": f"fab-{slug}-zh:1",
                        "heading": "訊號觀察重點",
                        "content": sig_notes,
                    },
                    {
                        "chunk_id": f"fab-{slug}-zh:2",
                        "heading": "建議蒐集證據",
                        "content": evidence,
                    },
                ],
            }
        )
    FRONTEND_JSON.parent.mkdir(parents=True, exist_ok=True)
    FRONTEND_JSON.write_text(json.dumps(exported, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Generated {len(exported)} markdown docs in {KNOWLEDGE_DIR} and synced {FRONTEND_JSON}")


if __name__ == "__main__":
    main()
