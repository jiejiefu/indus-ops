# Architecture decisions

These initial decisions keep the project focused on one coherent engineering workflow. They are proposals that should be revisited as implementation evidence accumulates.

## ADR 0001: One platform, four domain boundaries

**Status:** Accepted for the initial design

**Decision:** Build one product around PHM, Knowledge, ModelOps, and Incidents. Keep each domain's responsibilities and interfaces explicit, while sharing infrastructure where it is useful.

**Reasoning:** The portfolio value comes from showing how an equipment event becomes an investigated and reviewed incident. Four disconnected demos would not prove that integration.

**Consequence:** Start with a narrow end-to-end slice. Do not build full versions of all four domains before connecting them.

## ADR 0002: Deterministic analysis owns numeric results

**Status:** Accepted for the initial design

**Decision:** Signal processing, feature extraction, and anomaly scoring run in deterministic code. The agent may call those tools and explain returned results, but must not invent or recalculate measurements in prose.

**Reasoning:** Numeric outputs need reproducibility, explicit units, and testable behavior. LLM output is useful for coordinating evidence and communicating uncertainty, not as the calculation source.

**Consequence:** Tool responses should include input window, sampling rate, parameters, units, and version information where applicable.

## ADR 0003: Every investigation finding carries evidence

**Status:** Accepted for the initial design

**Decision:** Record the sensor analysis, retrieved source references, tool execution metadata, timestamps, and model version associated with an incident summary.

**Reasoning:** Engineers need to inspect why a suggestion appeared and distinguish measured facts from generated interpretation.

**Consequence:** The first incident schema should model evidence explicitly. Missing evidence must be shown as missing rather than silently inferred.

## ADR 0004: Synthetic data is the public demo default

**Status:** Accepted for the initial design

**Decision:** Use generated signals and authored sample maintenance documents unless a public dataset has clear licensing and suitable provenance.

**Reasoning:** This makes the demo reproducible while avoiding disclosure of employer information.

**Consequence:** Mark all generated records and measurements as illustrative. Do not present demo thresholds as operational recommendations.

## ADR 0005: SQLite stores the local evidence workflow

**Status:** Accepted for the local MVP

**Decision:** Use SQLite for equipment, analysis-run metadata, incidents, and one-time human review records. Keep raw sensor files outside the database; store a caller-provided SHA-256 digest and compact derived window evidence.

**Reasoning:** The current project needs a restart-persistent local workflow before adding infrastructure services. SQLite is available in Python's standard library and keeps the first end-to-end slice self-contained.

**Consequence:** This is a single-process local MVP, not a multi-tenant production database. The API currently has no authentication or role enforcement. The server binds to localhost by default. When analysis runs are registered directly, the file hash is supplied by the client and not verified. The later CSV upload endpoint computes the hash itself and discards the raw file after analysis.

## ADR 0006: Start Knowledge retrieval with cited BM25 chunks

**Status:** Accepted for the first Knowledge slice

**Decision:** Index source revisions as overlapping text chunks and retrieve them with BM25. Each result includes the source hash, revision, chunk ID, and character offsets.

**Reasoning:** The platform needs a reliable source-grounded retrieval contract before introducing an LLM. A lexical baseline works offline, is inspectable, and makes citation behavior explicit.

**Consequence:** This is not semantic retrieval and will miss some paraphrases. Traditional Chinese is indexed with character n-grams rather than a language-specific word segmenter. The current local implementation loads all indexed chunks for each search and is intended for a small MVP corpus. Retrieval returns excerpts only; an incident agent can use these tool results and preserve their citations.

## First end-to-end acceptance scenario

Given a generated vibration CSV and a sample equipment record, a user can run an analysis and register its feature windows, model outputs, source digest, sample rate, and algorithm versions. The user can retrieve versioned knowledge excerpts, create an incident linked to the analysis and selected citations, then record one engineer disposition. The incident response contains the linked evidence, citation snapshots, and review history.
