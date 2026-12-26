const DEMO_ASSETS = [
  { id: "DEMO-PUMP-001", name: "軸承故障示意泵浦", domain: "Rotating Equipment", fs: "2,000 Hz", nyquist: "1,000 Hz", featureSet: "core_bp_env", status: "告警待審" },
  { id: "DRY-PUMP-04", name: "Sub-fab 乾式真空幫浦", domain: "Sub-fab 真空尾氣", fs: "2,000 Hz", nyquist: "1,000 Hz", featureSet: "core_bp_env", status: "告警待審" },
  { id: "CHILLER-P02", name: "蝕刻機台冷卻水循環幫浦", domain: "Facility 廠務公用", fs: "2,000 Hz", nyquist: "1,000 Hz", featureSet: "core_bp_env", status: "告警待審" },
  { id: "FFU-BAY3-12", name: "無塵室風扇濾網機組", domain: "Cleanroom FFU", fs: "2,000 Hz", nyquist: "1,000 Hz", featureSet: "extended", status: "已審核" },
];

export function AssetsPage() {
  return (
    <>
      <section className="page-heading">
        <div>
          <h1>設備清冊與感測規格</h1>
          <p>檢視已登錄機台之取樣率、Nyquist 上限、預設特徵集與當前事件狀態（示意清冊）。</p>
        </div>
        <span className="status-badge neutral">{DEMO_ASSETS.length} 台展示設備</span>
      </section>
      <section className="panel">
        <div className="panel-header"><h2>設備清單</h2></div>
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>設備 ID</th><th>名稱</th><th>領域</th><th>取樣率</th><th>Nyquist 上限</th><th>特徵集</th><th>狀態</th></tr></thead>
            <tbody>
              {DEMO_ASSETS.map((a) => (
                <tr key={a.id}>
                  <td className="mono"><strong>{a.id}</strong></td>
                  <td>{a.name}</td>
                  <td>{a.domain}</td>
                  <td className="mono">{a.fs}</td>
                  <td className="mono">{a.nyquist}</td>
                  <td className="mono">{a.featureSet}</td>
                  <td><span className={`status-badge ${a.status === "告警待審" ? "open" : "reviewed"}`}>{a.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
