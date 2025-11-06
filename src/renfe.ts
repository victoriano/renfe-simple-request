import { mkdir, writeFile } from "fs/promises";

type StationRecord = {
  cdgoEstacion: string;
  cdgoAdmon: string;
  desgEstacionPlano: string;
  clave: string;
  [key: string]: unknown;
};

type StationLookup = Record<string, StationRecord>;

const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";

class CookieJar {
  private readonly jar = new Map<string, string>();

  addFromResponse(response: Response) {
    // Bun exposes getSetCookie(); fall back to parsing manually if unavailable.
    const rawCookies: string[] =
      typeof (response.headers as any).getSetCookie === "function"
        ? (response.headers as any).getSetCookie()
        : this.extractFromHeaders(response.headers);

    for (const raw of rawCookies) {
      const [cookiePair] = raw.split(";");
      if (!cookiePair) continue;
      const [name, ...rest] = cookiePair.split("=");
      if (!name || rest.length === 0) continue;
      const value = rest.join("=");
      this.jar.set(name.trim(), value.trim());
    }
  }

  private extractFromHeaders(headers: Headers): string[] {
    const out: string[] = [];
    const iterator = headers.entries();
    for (const [key, value] of iterator) {
      if (key.toLowerCase() === "set-cookie") {
        out.push(value);
      }
    }
    return out;
  }

  apply(headers: HeadersInit = {}): HeadersInit {
    const cookieHeader = Array.from(this.jar.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
    if (!cookieHeader) return headers;

    if (headers instanceof Headers) {
      headers.set("cookie", cookieHeader);
      return headers;
    }

    return {
      ...headers,
      cookie: cookieHeader,
    };
  }
}

async function fetchStations(): Promise<StationLookup> {
  const stationUrl =
    "https://www.renfe.com/content/dam/renfe/es/General/buscadores/javascript/estacionesEstaticas.js";
  const response = await fetch(stationUrl, {
    headers: {
      "user-agent": USER_AGENT,
      accept: "text/javascript,application/javascript",
    },
  });
  if (!response.ok) {
    throw new Error(`Unable to download station catalogue (${response.status})`);
  }

  const payload = await response.text();
  const match = payload.match(/estacionesEstatico\s*=\s*(\[[\s\S]*?\]);/);
  if (!match) {
    throw new Error("Unable to locate estacionesEstatico array in catalogue script");
  }

  const stationsArray = JSON.parse(match[1]) as StationRecord[];
  const lookup: StationLookup = {};
  for (const record of stationsArray) {
    const key = record.desgEstacionPlano.normalize("NFD").replace(/\p{Diacritic}/gu, "").toUpperCase();
    lookup[key] = record;
  }
  return lookup;
}

function findStation(name: string, stations: StationLookup): StationRecord {
  const normalized = name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toUpperCase();
  const station = stations[normalized];
  if (!station) {
    const available = Object.keys(stations)
      .filter((key) => key.includes(normalized))
      .slice(0, 10)
      .join(", ");
    throw new Error(`Station '${name}' not found. Suggestions: ${available}`);
  }
  return station;
}

interface SearchContext {
  origin: StationRecord;
  destination: StationRecord;
  travelDate: Date;
  travelDateFormatted: string;
  travelDateIso: string;
}

function makeSearchContext(origin: StationRecord, destination: StationRecord): SearchContext {
  const travelDate = new Date();
  travelDate.setDate(travelDate.getDate() + 1);
  const travelDateFormatted = formatDate(travelDate, "es-ES");
  const travelDateIso = travelDate.toISOString().slice(0, 10);
  return { origin, destination, travelDate, travelDateFormatted, travelDateIso };
}

function formatDate(date: Date, locale: string): string {
  const day = date.getDate().toString().padStart(2, "0");
  const month = (date.getMonth() + 1).toString().padStart(2, "0");
  const year = date.getFullYear().toString();
  if (locale === "es-ES") {
    return `${day}/${month}/${year}`;
  }
  return `${year}-${month}-${day}`;
}

async function fetchWithCookies(
  url: string,
  jar: CookieJar,
  options: RequestInit & { logLabel?: string } = {},
): Promise<Response> {
  const headers: HeadersInit = {
    "user-agent": USER_AGENT,
    "accept-language": "es-ES,es;q=0.9,en;q=0.8",
    accept: options.method === "POST" ? "text/html,application/xhtml+xml" : "text/html",
    ...options.headers,
  };
  const finalHeaders = jar.apply(headers);
  const response = await fetch(url, {
    ...options,
    headers: finalHeaders,
  });
  jar.addFromResponse(response);
  if (options.logLabel) {
    console.error(`[${options.logLabel}] ${response.status} ${response.statusText}`);
  }
  return response;
}

async function submitSearchForm(ctx: SearchContext, jar: CookieJar): Promise<string> {
  const params = new URLSearchParams({
    Idioma: "es",
    Pais: "ES",
    tipoBusqueda: "autocomplete",
    currenLocation: "menuBusqueda",
    vengoderenfecom: "SI",
    desOrigen: ctx.origin.desgEstacionPlano,
    desDestino: ctx.destination.desgEstacionPlano,
    cdgoOrigen: ctx.origin.clave,
    cdgoDestino: ctx.destination.clave,
    idiomaBusqueda: "ES",
    _fechaIdaVisual: ctx.travelDateFormatted,
    _fechaVueltaVisual: "",
    FechaIdaSel: ctx.travelDateFormatted,
    FechaVueltaSel: "",
    minPriceDeparture: "false",
    minPriceReturn: "false",
    adultos_: "1",
    ninos_: "0",
    ninosMenores: "0",
    codPromocional: "",
    plazaH: "false",
    sinEnlace: "false",
    conMascota: "false",
    conBicicleta: "false",
    asistencia: "false",
    franjaHoraI: "",
    franjaHoraV: "",
  });

  const response = await fetchWithCookies("https://venta.renfe.com/vol/buscarTren.do", jar, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      origin: "https://www.renfe.com",
      referer: "https://www.renfe.com/",
    },
    body: params.toString(),
    logLabel: "POST buscarTren.do",
  });

  const buffer = await response.arrayBuffer();
  const decoder = new TextDecoder("iso-8859-1");
  return decoder.decode(buffer);
}

function extractDigitalData(html: string): unknown {
  const inputMatch = html.match(/name="adobeLaunch"\s+value='([^']+)'/);
  if (!inputMatch) return null;
  const raw = inputMatch[1]
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&#39;/g, "'");
  try {
    return JSON.parse(raw);
  } catch (error) {
    console.warn("Unable to parse adobeLaunch payload", error);
    return null;
  }
}

async function fetchPriceCalendar(ctx: SearchContext): Promise<unknown> {
  const response = await fetch("https://wsrestcorp.renfe.es/api/wsrviajeros/vhi_priceCalendar", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://www.renfe.com",
      referer: "https://www.renfe.com/",
      "user-agent": USER_AGENT,
    },
    body: JSON.stringify({
      originId: ctx.origin.cdgoEstacion,
      destinyId: ctx.destination.cdgoEstacion,
      initDate: ctx.travelDateIso,
      endDate: ctx.travelDateIso,
      salesChannel: { codApp: "VLP" },
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`Price calendar request failed (${response.status}): ${errorBody}`);
  }

  return response.json();
}

async function main() {
  console.log("Downloading station catalogue...");
  const stations = await fetchStations();
  const origin = findStation("CADIZ", stations);
  const destination = findStation("GRANADA", stations);
  const ctx = makeSearchContext(origin, destination);

  console.log(`Using travel date ${ctx.travelDateFormatted}`);

  const jar = new CookieJar();
  await fetchWithCookies("https://venta.renfe.com/vol/buscarTren.do?Idioma=es&Pais=ES", jar, {
    logLabel: "GET buscarTren.do",
    headers: {
      referer: "https://www.renfe.com/",
    },
  });

  console.log("Submitting search form...");
  const html = await submitSearchForm(ctx, jar);
  console.log(`Result page length: ${html.length} characters`);

  const outputDir = "output";
  await mkdir(outputDir, { recursive: true });
  const htmlPath = `${outputDir}/buscarTren_${ctx.travelDateIso}.html`;
  await writeFile(htmlPath, html, "utf8");
  console.log(`Saved raw HTML response to ${htmlPath}`);

  const digitalData = extractDigitalData(html);
  if (digitalData) {
    console.log("Embedded digitalData/adobeLaunch payload:");
    console.log(JSON.stringify(digitalData, null, 2));
    await writeFile(`${outputDir}/digitalData_${ctx.travelDateIso}.json`, JSON.stringify(digitalData, null, 2));
  } else {
    console.warn("digitalData payload not found in response HTML.");
  }

  console.log("Querying price calendar (availability summary)...");
  try {
    const calendar = await fetchPriceCalendar(ctx);
    console.log(JSON.stringify(calendar, null, 2));
  } catch (error) {
    console.warn("Price calendar request failed", error);
  }

  console.log("Done. The raw HTML response is available for further parsing or DWR calls.");
}

main().catch((error) => {
  console.error("Search script failed:", error);
  process.exitCode = 1;
});
