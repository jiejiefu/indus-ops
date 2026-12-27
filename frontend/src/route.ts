import type { Tab } from "./types";

const TABS: readonly Tab[] = ["overview", "incidents", "agent", "upload", "assets", "knowledge", "benchmarks", "notes", "governance"];

export type Route = { tab: Tab; incidentId: string | null; noteId?: string };

export function parseRoute(hash: string): Route {
  const [name, id] = hash.replace(/^#\/?/, "").split("/");
  const tab = TABS.find((item) => item === name) ?? "overview";
  if (tab === "notes" && id && /^[\w-]+$/.test(id)) return { tab, incidentId: null, noteId: id };
  if (tab !== "incidents" || !id) return { tab, incidentId: null };
  try {
    return { tab, incidentId: decodeURIComponent(id) };
  } catch {
    return { tab, incidentId: null };
  }
}

export function formatRoute({ tab, incidentId, noteId }: Route): string {
  if (tab === "notes" && noteId) return `#/notes/${noteId}`;
  return tab === "incidents" && incidentId ? `#/incidents/${encodeURIComponent(incidentId)}` : `#/${tab}`;
}
