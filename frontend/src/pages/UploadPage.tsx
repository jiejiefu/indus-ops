import { useState } from "react";
import { api } from "../api";
import type { Connection } from "../types";

const MAX_BYTES = 20_000_000;

export function UploadPage({ connection, onDone }: { connection: Connection; onDone: (incidentId: string) => Promise<void> }) {
  const [equipmentId, setEquipmentId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [baseline, setBaseline] = useState<File | null>(null);
  const [rate, setRate] = useState("");
  const [unit, setUnit] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || !equipmentId.trim()) return;
    if (file.size > MAX_BYTES || (baseline?.size ?? 0) > MAX_BYTES) {
      setMessage("單一檔案上限 20 MB。");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const result = await api.analyzeCsv({
        equipment_id: equipmentId.trim(),
        filename: file.name,
        content: await file.text(),
        baseline_filename: baseline?.name,
        baseline_content: baseline ? await baseline.text() : undefined,
        sample_rate_hz: rate ? Number(rate) : undefined,
        signal_unit: unit.trim() || undefined,
      });
      await onDone(result.incident_id);
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : "分析失敗");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section className="page-heading">
        <div>
          <h1>上傳 CSV 分析</h1>
          <p>計算視窗特徵與變點，建立待工程師審核的事件。原始波形不會保存。</p>
        </div>
      </section>
      <section className="panel">
        {connection !== "online" && (
          <p className="panel-note">此功能需要本機 API；公開展示站無法分析檔案。請在本機執行 <code>pip install -e ".[server]"</code> 後執行 <code>indus-ops-api</code>，再重新連線。</p>
        )}
        <form className="upload-form" onSubmit={submit}>
          <fieldset disabled={busy || connection !== "online"}>
            <label>設備 ID<input className="queue-search" value={equipmentId} onChange={(e) => setEquipmentId(e.target.value)} required maxLength={100} /></label>
            <label>訊號 CSV（欄名 signal、value、acceleration 或 sensor_value）<input type="file" accept=".csv" required onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
            <label>正常基線 CSV（選填；至少 30 個視窗，才會計算異常分數）<input type="file" accept=".csv" onChange={(e) => setBaseline(e.target.files?.[0] ?? null)} /></label>
            <label>取樣率 Hz（有時間欄可省略；都沒有時視為 2,000）<input className="queue-search" type="number" min="1" max="100000" step="any" value={rate} onChange={(e) => setRate(e.target.value)} /></label>
            <label>訊號單位（選填）<input className="queue-search" value={unit} onChange={(e) => setUnit(e.target.value)} maxLength={64} /></label>
            <button className="btn-primary">{busy ? "分析中…" : "開始分析"}</button>
          </fieldset>
        </form>
        {message && <div className="banner banner-error" role="alert">{message}</div>}
      </section>
    </>
  );
}
