const ROLES = [
  { who: "程式計算", does: ["切視窗、算特徵、偵測改變點", "用正常基線訂門檻並評分", "記錄檔案雜湊與模型版本"], never: "不解讀原因" },
  { who: "引用摘要（固定規則）", does: ["整理告警視窗與引用段落", "每句話必須對得到視窗或文件"], never: "不能重算數值，不能判定根因" },
  { who: "工程師", does: ["現場確認", "判定：確認異常、誤報、或需要更多資料"], never: "判定送出後鎖定，保留紀錄" },
];
const STACK = [
  ["文件檢索", "BM25；可選 bge-m3 語意搜尋與重排"],
  ["異常偵測", "孤立森林、單類 SVM、局部離群因子；可選自編碼器"],
  ["資料保存", "SQLite；不保存原始波形，只存 SHA-256"],
  ["取樣預設", "2,000 Hz（可分析到 1,000 Hz）"],
];

export function GovernancePage() {
  return (
    <>
      <section className="page-heading">
        <div>
          <h1>誰負責什麼</h1>
          <p>數值由程式算，根因由人判。摘要只能引用有出處的內容。</p>
        </div>
      </section>
      <ol className="roles">
        {ROLES.map((role) => (
          <li key={role.who}>
            <h2>{role.who}</h2>
            <ul>{role.does.map((item) => <li key={item}>{item}</li>)}</ul>
            <p>{role.never}</p>
          </li>
        ))}
      </ol>
      <section className="panel mt-24">
        <div className="panel-header"><h2>使用的元件</h2></div>
        <ul className="metric-list">
          {STACK.map(([name, value]) => <li key={name}><span>{name}</span><strong>{value}</strong></li>)}
        </ul>
      </section>
      <section className="panel mt-24">
        <div className="panel-header"><h2>尚未完成</h2></div>
        <p className="panel-note">登入與權限、多輪審核、PostgreSQL、Docker 一鍵啟動、ONNX 部署、真實廠務資料串接。</p>
      </section>
    </>
  );
}
