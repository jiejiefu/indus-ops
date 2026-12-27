import assert from "node:assert/strict";
import { test } from "node:test";
import { formatRoute, parseRoute } from "../src/route.ts";

test("incident links round-trip, including ids that need escaping", () => {
  const route = { tab: "incidents" as const, incidentId: "demo/a b#1" };
  assert.deepEqual(parseRoute(formatRoute(route)), route);
});

test("unknown or malformed hashes fall back safely", () => {
  assert.deepEqual(parseRoute(""), { tab: "overview", incidentId: null });
  assert.deepEqual(parseRoute("#/nope/1"), { tab: "overview", incidentId: null });
  assert.deepEqual(parseRoute("#/incidents/%E0%A4%A"), { tab: "incidents", incidentId: null });
});

test("article links round-trip", () => {
  assert.deepEqual(parseRoute("#/notes/drift"), { tab: "notes", incidentId: null, noteId: "drift" });
  assert.equal(formatRoute({ tab: "notes", incidentId: "x", noteId: "drift" }), "#/notes/drift");
  assert.equal(formatRoute({ tab: "notes", incidentId: null }), "#/notes");
});
