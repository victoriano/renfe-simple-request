# Renfe Train Search Bootstrap

TypeScript script (designed to run with [Bun](https://bun.sh/)) that reproduces the first steps of a manual ticket search on venta.renfe.com using plain HTTP requests:

1. Download the public station catalogue and resolve textual station names to their Renfe codes.
2. Bootstrap a session against `buscarTren.do`, handling the cookies that Renfe expects for subsequent requests.
3. Submit the search form for a Cádiz → Granada one–way trip scheduled for "tomorrow" (relative to execution time) and download the resulting HTML payload for further processing.
4. Attempt to call the public `vhi_priceCalendar` REST endpoint to obtain price summaries (Renfe replies with an error for this particular origin/destination pair, but the request structure is in place).

The raw HTML response and the embedded `digitalData` JSON payload are written to the `output/` directory to ease manual inspection or the next automation steps (e.g. crafting DWR calls).

## Prerequisites

- Bun ≥ 1.1 installed and available on the PATH.

_No external npm dependencies are required._

## Running the script

```bash
cd ~/Desktop/renfe-simple-request
bun run src/renfe.ts
```

During execution the script logs the major steps and saves:

- `output/buscarTren_<yyyy-mm-dd>.html` – HTML returned by `buscarTren.do` with all hidden fields and templates Renfe uses in the SPA phase.
- `output/digitalData_<yyyy-mm-dd>.json` – Adobe Launch / digitalData payload embedded in the page (useful to confirm the search parameters Renfe recognised).

## Customising the run

The script currently targets Cádiz → Granada with one adult traveller. To adjust:

- Change the `findStation("CADIZ", ...)` / `findStation("GRANADA", ...)` calls in `src/renfe.ts`.
- Update the traveller counts in the `URLSearchParams` block (`adultos_`, `ninos_`, etc.).

## Known gaps / next steps

- The result page loads train options via DWR calls (`trainEnlacesManager.getTrainsList`). Those calls are not yet implemented here. They can be crafted using the cookies gathered by this script together with the hidden filter fields stored in the HTML response.
- The `vhi_priceCalendar` endpoint responds with error code `08` (“Origen-destino no disponible en calendario de precios”) for Cádiz → Granada. The request body is nevertheless logged and can be reused for routes supported by that service.
- No automatic parsing of trains/tariffs is performed; the saved HTML should be processed in a follow-up step (e.g. with a DOM parser or by mimicking the DWR payloads).

## Troubleshooting

- If the script fails early, ensure Bun is updated and that outgoing HTTPS requests to `venta.renfe.com` are allowed from the host machine.
- Renfe changes their front-end frequently; if the station catalogue structure changes, adjust the regex that extracts `estacionesEstatico` inside `fetchStations()`.

Please review and extend `src/renfe.ts` if you need to automate additional steps (e.g. DWR calls, tariff selection, purchase confirmation).
