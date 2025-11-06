# Automated Renfe Trip Collector

TypeScript tooling (built for [Bun](https://bun.sh/)) that performs end-to-end trip searches against `venta.renfe.com` and stores the returned offers as structured JSON snapshots. The collector:

1. Downloads the public station catalogue and resolves human-readable station names to Renfe codes.
2. Replays the browser flow (`buscarTren.do` → `buscarTrenEnlaces.do`) maintaining the cookie jar Renfe expects.
3. Invokes the DWR endpoint `trainEnlacesManager.getTrainsList` to retrieve detailed trains, fares and availability.
4. (Best-effort) calls the `vhi_priceCalendar` REST service to capture aggregate pricing metadata.
5. Writes the normalised result to `data/<origin>-<destination>/<YYYY-MM-DD>/<timestamp>.json` for downstream processing.

## Prerequisites

- Bun ≥ 1.1 available on your PATH.
- No additional npm dependencies are required; everything relies on the Bun runtime.

## Quick start

```bash
# Collect Cádiz → Granada offers for a single day
bun run src/index.ts \
  --origin "Cádiz" \
  --destination "Granada" \
  --start-date 2025-11-07 \
  --end-date 2025-11-07

# Inspect generated snapshot (path printed at the end of the run)
cat data/cadiz-granada/2025-11-07/*.json
```

### CLI options

All flags have environment variable counterparts (`RENFE_*`). Key options:

| Flag | Description |
| --- | --- |
| `--origin`, `--destination` | Station names (diacritics supported). |
| `--start-date`, `--end-date` | Inclusive range in `YYYY-MM-DD`. Omit `--end-date` to collect a single day or use `RENFE_DAYS` to specify a window length. |
| `--output-dir` | Destination directory for snapshots (default `data`). |
| `--max-retries`, `--retry-backoff-ms` | HTTP retry tuning. |
| `--request-pacing-ms` | Optional delay between sequential Renfe calls to stay polite. |
| Passenger counts | `RENFE_ADULTS`, `RENFE_CHILDREN`, `RENFE_BABIES` (defaults: 1/0/0). |

Example with a 3-day window and custom pacing:

```bash
RENFE_REQUEST_PACING_MS=750 \
RENFE_DAYS=3 \
bun run src/index.ts --origin "Madrid" --destination "Barcelona" --start-date 2025-12-01
```

## Data format

Each snapshot is a JSON document containing:

- `generatedAt`, `runId`, `origin`, `destination`, `travelDate` metadata.
- A normalised `offers[]` array with trip segments, fare options and status flags (fastest/cheapest, seat availability, incidents, etc.).
- The raw DWR payload (for auditing) under `raw.dwr`.
- Optional `metadata.priceCalendar` with the REST calendar response when available.

## Testing

Fixture-backed unit tests validate the DWR parser and the normalisation pipeline:

```bash
bun test
```

## Implementation notes

- `src/http/` contains a minimal fetch wrapper with cookie management and DWR request serialization.
- `src/services/stations.ts` handles station catalogue resolution.
- `src/services/search.ts` orchestrates the Renfe flow and shapes the final snapshot.
- Storage is abstracted behind `src/storage/` (current implementation writes to the local filesystem).

## Troubleshooting

- Ensure outgoing HTTPS requests to `venta.renfe.com` are allowed from your environment.
- Renfe occasionally tweaks their front-end. If station lookup breaks, adjust the regex inside `fetchStationCatalogue`.
- The collector retries transient errors, but persistent `4xx` responses usually indicate route/date combinations not open for sale.
