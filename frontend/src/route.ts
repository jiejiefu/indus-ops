import type { Tab } from "./types";

const TABS: readonly Tab[] = ["overview", "incidents", "upload", "assets", "knowledge", "benchmarks", "notes", "governance"];

export type Route = { tab: Tab; incidentId: string | null };

export function parseRoute(hash: string): Route {
  const [name, id] = hash.replace(/^#\/?/, "").split("/");
  const tab = TABS.find((item) => item === name) ?? "overview";
  if (tab !== "incidents" || !id) return { tab, incidentId: null };
  try {
    return { tab, incidentId: decodeURIComponent(id) };
  } catch {
    return { tab, incidentId: null };
  }
}

export function formatRoute({ tab, incidentId }: Route): string {
  return tab === "incidents" && incidentId ? `#/incidents/${encodeURIComponent(incidentId)}` : `#/${tab}`;
}
