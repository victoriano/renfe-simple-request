import { readFileSync } from "fs";
import { join } from "path";
import { expect, test } from "bun:test";
import { parseDwrResponse } from "../src/http/dwr";
import { normalizeOffers } from "../src/services/search";

const FIXTURE_DIR = join(import.meta.dir, "../fixtures/dwr");

function loadFixture(name: string) {
  return readFileSync(join(FIXTURE_DIR, name), "utf8");
}

test("parseDwrResponse extracts payload", () => {
  const json = loadFixture("getTrainsList.json");
  const script = wrapAsDwrScript(json);
  const payload = parseDwrResponse<{ listadoTrenes: unknown[] }>(script);
  expect(Array.isArray(payload.listadoTrenes)).toBe(true);
  expect(payload.listadoTrenes.length).toBeGreaterThan(0);
});

test("normalizeOffers maps trips to domain model", () => {
  const json = loadFixture("getTrainsList.json");
  const data = JSON.parse(json);
  const offers = normalizeOffers(data, "2025-11-07");
  expect(offers.length).toBeGreaterThan(0);
  const first = offers[0];
  expect(first.departureDateTime.startsWith("2025-11-07T")).toBe(true);
  expect(first.segments.length).toBeGreaterThan(0);
  expect(first.fares.length).toBeGreaterThan(0);
});

function wrapAsDwrScript(payload: string): string {
  return [
    "throw 'allowScriptTagRemoting is false.';",
    "(function(){",
    "var r=window.dwr._[0];",
    "//#DWR-INSERT",
    "//#DWR-REPLY",
    `r.handleCallback("1","0",${payload});`,
    "})();",
  ].join("\n");
}

