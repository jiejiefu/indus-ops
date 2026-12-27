import { useEffect, useState } from "react";
import { api } from "../api";
import { FilePicker } from "../components/FilePicker";
import { ALL_KNOWLEDGE_DOCS } from "../knowledge-docs";
import type { Connection } from "../types";

const MAX_BYTES = 20_000_000;
// 選項取自知識庫，每種設備類型顯示第一份文件的名稱。
const EQUIPMENT_TYPES = [...new Map(
  [...ALL_KNOWLEDGE_DOCS].reverse()
    .filter((doc) => doc.equipment_type !== "rotating_equipment")
    .map((doc) => [doc.equipment_type, doc.title.split("（")[0].replace(/異常排查參考$/, "")]),
)].sort((a, b) => a[1].localeCompare(b[1], "zh-Hant"));
const STEPS = ["讀取檔案", "傳送到本機 API", "分析並建立事件"];

// 伺服器分析是單一請求，沒有細部進度；只顯示實際知道的階段與已等待時間。
function UploadProgress({ step, sent }: { step: number; sent: number }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <div className="upload-progress" role="status">
      <ol>
        {STEPS.map((label, index) => (
          <li key={label} className={index < step ? "done" : index === step ? "current" : ""}>
            {index < step ? "✓ " : ""}{label}{index === step && index === 1 ? ` ${Math.round(sent * 100)}%` : ""}
          </li>
        ))}
      </ol>
      <progress value={step === 1 ? sent : undefined} aria-label={STEPS[step]} />
      <small aria-hidden="true">已等待 {seconds} 秒</small>
    </div>
  );
}

export function UploadPage({ connection, onDone }: { connection: Connection; onDone: (incidentId: string) => Promise<void> }) {
  const [equipmentId, setEquipmentId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [baseline, setBaseline] = useState<File | null>(null);
  const [rate, setRate] = useState("");
  const [unit, setUnit] = useState("");
  const [kind, setKind] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [step, setStep] = useState(0);
  const [sent, setSent] = useState(0);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || !equipmentId.trim()) return;
    if (file.size > MAX_BYTES || (baseline?.size ?? 0) > MAX_BYTES) {
      setMessage("單一檔案上限 20 MB。");
      return;
    }
    setBusy(true);
    setMessage("");
    setStep(0);
    setSent(0);
    try {
      const body = {
        equipment_id: equipmentId.trim(),
        filename: file.name,
        content: await file.text(),
        baseline_filename: baseline?.name,
        baseline_content: baseline ? await baseline.text() : undefined,
        sample_rate_hz: rate ? Number(rate) : undefined,
        signal_unit: unit.trim() || undefined,
        equipment_type: kind || undefined,
      };
      setStep(1);
      const result = await api.analyzeCsv(body, (ratio) => {
        setSent(ratio);
        if (ratio >= 1) setStep(2);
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
      {connection !== "online" && (
        <div className="banner banner-warning">
          <span>此功能需要本機 API；公開展示站無法分析檔案。請在本機執行 <code>pip install -e ".[server]"</code> 後執行 <code>indus-ops-api</code>，再重新連線。</span>
        </div>
      )}
      <form onSubmit={submit}>
        <fieldset className="upload-layout" disabled={busy || connection !== "online"}>
          <section className="panel">
            <div className="panel-header"><h2>1. 選擇檔案</h2></div>
            <FilePicker title="訊號 CSV（必填）" hint="欄名：signal、value、acceleration 或 sensor_value；有轉速或負載切換時可加 condition 欄" file={file} onPick={setFile} />
            <FilePicker title="正常基線 CSV（選填）" hint="至少 30 個視窗，才會計算異常分數" file={baseline} onPick={setBaseline} />
          </section>
          <section className="panel upload-settings">
            <div className="panel-header"><h2>2. 填寫資訊</h2></div>
            <label>設備 ID<input className="queue-search" value={equipmentId} onChange={(e) => setEquipmentId(e.target.value)} required maxLength={100} placeholder="例如 PUMP-001" /></label>
            <label>設備類型
              <select className="queue-search" value={kind} onChange={(e) => setKind(e.target.value)}>
                <option value="">不指定（搜尋全部文件）</option>
                {EQUIPMENT_TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label>取樣率 Hz<input className="queue-search" type="number" min="1" max="100000" step="any" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="有時間欄可省略；否則 2000" /></label>
            <label>訊號單位<input className="queue-search" value={unit} onChange={(e) => setUnit(e.target.value)} maxLength={64} placeholder="選填，例如 g" /></label>
            <button className="btn-primary" disabled={!file || !equipmentId.trim()}>{busy ? "分析中…" : "開始分析"}</button>
            {busy && <UploadProgress step={step} sent={sent} />}
            <p className="panel-note">完成後自動開啟事件，顯示特徵趨勢、異常分數與文件引用。</p>
            {message && <div className="banner banner-error" role="alert">{message}</div>}
          </section>
        </fieldset>
      </form>
    </>
  );
}
