export function Evidence({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return <div className="evidence-item"><span>{label}</span><strong className={mono ? "mono" : ""}>{value}</strong></div>;
}
