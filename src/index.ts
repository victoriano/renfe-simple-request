#!/usr/bin/env bun
import { loadConfig } from "./config";
import { CookieJar } from "./http/cookieJar";
import { HttpClient } from "./http/client";
import { buildStationIndex, fetchStationCatalogue, locateStation } from "./services/stations";
import { RenfeCollector } from "./services/search";
import { createStorage } from "./storage";
import type { CollectRequest } from "./types";
import { addDays, formatIsoDate, parseIsoDate } from "./utils/date";

const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";

async function main() {
  const config = loadConfig(process.argv.slice(2));

  console.log(`→ Loading station catalogue...`);
  const stationJar = new CookieJar();
  const stationHttp = new HttpClient(stationJar, { userAgent: USER_AGENT });
  const catalogue = await fetchStationCatalogue(stationHttp);
  const index = buildStationIndex(catalogue);
  const originStation = locateStation(config.origin, index);
  const destinationStation = locateStation(config.destination, index);

  const collector = new RenfeCollector({
    userAgent: USER_AGENT,
    maxRetries: config.maxRetries,
    retryBackoffMs: config.retryBackoffMs,
    requestPacingMs: config.requestPacingMs,
  });

  const storage = createStorage(config.outputDir);
  const dates = expandDates(config.startDate, config.endDate);

  for (const travelDate of dates) {
    console.log(`→ Collecting ${originStation.name} → ${destinationStation.name} on ${travelDate}`);
    const request: CollectRequest = {
      origin: originStation,
      destination: destinationStation,
      travelDate,
      passengers: config.passengers,
    };
    try {
      const snapshot = await collector.collect(request);
      const filePath = await storage.write(snapshot);
      console.log(`  ✔ Saved snapshot to ${filePath}`);
    } catch (error) {
      console.error(`  ✖ Failed to collect ${travelDate}:`, (error as Error).message);
      process.exitCode = 1;
    }
  }
}

function expandDates(start: string, end: string): string[] {
  const startDate = parseIsoDate(start);
  const endDate = parseIsoDate(end);
  const dates: string[] = [];
  for (let cursor = startDate; cursor <= endDate; cursor = addDays(cursor, 1)) {
    dates.push(formatIsoDate(cursor));
  }
  return dates;
}

main().catch((error) => {
  console.error("Fatal error:", error);
  process.exitCode = 1;
});

