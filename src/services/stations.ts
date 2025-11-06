import { HttpClient } from "../http/client";
import type { Station, StationCatalogueRecord } from "../types";

const STATION_CATALOG_URL =
  "https://www.renfe.com/content/dam/renfe/es/General/buscadores/javascript/estacionesEstaticas.js";

export async function fetchStationCatalogue(http: HttpClient): Promise<StationCatalogueRecord[]> {
  const response = await http.get(STATION_CATALOG_URL, {
    headers: {
      accept: "text/javascript,application/javascript",
    },
  });
  const script = await response.text();
  const match = script.match(/estacionesEstatico\s*=\s*(\[[\s\S]*?\]);/);
  if (!match) {
    throw new Error("Unable to parse station catalogue payload");
  }
  const json = match[1];
  return JSON.parse(json) as StationCatalogueRecord[];
}

export function buildStationIndex(records: StationCatalogueRecord[]): Map<string, StationCatalogueRecord> {
  const map = new Map<string, StationCatalogueRecord>();
  for (const record of records) {
    const key = normalizeStationName(record.desgEstacionPlano);
    map.set(key, record);
  }
  return map;
}

export function locateStation(name: string, index: Map<string, StationCatalogueRecord>): Station {
  const normalized = normalizeStationName(name);
  const exact = index.get(normalized);
  if (exact) {
    return toStation(exact);
  }

  const suggestions: string[] = [];
  index.forEach((record, key) => {
    if (key.includes(normalized)) {
      suggestions.push(record.desgEstacionPlano);
    }
  });

  const suggestionText = suggestions.slice(0, 8).join(", ");
  throw new Error(`Station '${name}' not found. Suggestions: ${suggestionText}`);
}

export function toStation(record: StationCatalogueRecord): Station {
  return {
    code: record.clave,
    adminCode: record.cdgoAdmon,
    name: record.desgEstacionPlano,
    raw: record,
  };
}

function normalizeStationName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^A-Za-z0-9]+/g, "")
    .toUpperCase();
}

