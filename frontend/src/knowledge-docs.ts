import { KNOWLEDGE_LIBRARY } from "./demo-cases";
import type { KnowledgeLibraryDoc } from "./demo-cases";
import generatedFabDocs from "./fab-knowledge-generated.json";

export const ALL_KNOWLEDGE_DOCS: Array<KnowledgeLibraryDoc & { domain: string }> = [
  ...KNOWLEDGE_LIBRARY.map((doc) => ({ ...doc, domain: "Core & Sub-fab 基礎核心" })),
  ...(generatedFabDocs as Array<KnowledgeLibraryDoc & { domain: string }>),
];
export const KNOWLEDGE_DOMAINS = ["全部領域", ...Array.from(new Set(ALL_KNOWLEDGE_DOCS.map((d) => d.domain)))];
