import { CookieJar } from "../http/cookieJar";
import { HttpClient } from "../http/client";
import { DwrClient } from "../http/dwr";
import type { CollectRequest, CollectorOptions, TripOffer, TripSnapshot } from "../types";
import { combineDateAndTime, nowIsoTimestamp } from "../utils/date";
import { parseDecimal } from "../utils/number";
import { slugify } from "../utils/text";

const BASE_URL = "https://venta.renfe.com";
const SEARCH_PAGE = `${BASE_URL}/vol/buscarTren.do`;
const RESULTS_PATH = "/vol/buscarTrenEnlaces.do";

const DEFAULT_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";

export class RenfeCollector {
  constructor(private readonly options: CollectorOptions = {}) {}

  async collect(request: CollectRequest): Promise<TripSnapshot> {
    const jar = new CookieJar();
    const http = new HttpClient(jar, {
      userAgent: this.options.userAgent ?? DEFAULT_USER_AGENT,
      maxRetries: this.options.maxRetries,
      retryBackoffMs: this.options.retryBackoffMs,
    });
    const dwr = new DwrClient(http, jar);

    await this.bootstrapSession(http, request);
    await this.maybeDelay();

    const filter = buildFilterPayload(request);
    const dwrResponse = await dwr.call<DwrGetTrainsListResponse>(RESULTS_PATH, "trainEnlacesManager", "getTrainsList", [filter]);

    const offers = normalizeOffers(dwrResponse, request.travelDate);
    const runId = `${slugify(request.origin.name)}-${slugify(request.destination.name)}-${request.travelDate}-${Date.now()}`;

    const snapshot: TripSnapshot = {
      generatedAt: nowIsoTimestamp(),
      runId,
      origin: request.origin,
      destination: request.destination,
      travelDate: request.travelDate,
      offers,
      metadata: {
        source: "renfe.com",
        passengers: request.passengers,
        requestFilter: filter,
      },
      raw: {
        dwr: dwrResponse,
      },
    };

    try {
      const calendar = await fetchPriceCalendar(http, request);
      if (calendar) {
        snapshot.metadata.priceCalendar = calendar;
      }
    } catch (error) {
      snapshot.metadata.priceCalendarError = (error as Error).message;
    }

    return snapshot;
  }

  private async bootstrapSession(http: HttpClient, request: CollectRequest) {
    await http.get(`${SEARCH_PAGE}?Idioma=es&Pais=ES`, {
      headers: {
        referer: "https://www.renfe.com/",
      },
    });
    await this.maybeDelay();

    const form = buildSearchForm(request);
    await http.postForm(SEARCH_PAGE, form, {
      headers: {
        referer: "https://www.renfe.com/",
      },
    });
    await this.maybeDelay();

    await http.get(`${BASE_URL}${RESULTS_PATH}`, {
      headers: {
        referer: SEARCH_PAGE,
      },
    });
  }

  private async maybeDelay() {
    if (!this.options.requestPacingMs) return;
    await new Promise((resolve) => setTimeout(resolve, this.options.requestPacingMs));
  }
}

function buildSearchForm(request: CollectRequest): Record<string, string> {
  const travelDate = toSpanishDate(request.travelDate);
  return {
    Idioma: "es",
    Pais: "ES",
    tipoBusqueda: "autocomplete",
    currenLocation: "menuBusqueda",
    vengoderenfecom: "SI",
    desOrigen: request.origin.raw.desgEstacionPlano,
    desDestino: request.destination.raw.desgEstacionPlano,
    cdgoOrigen: request.origin.raw.clave,
    cdgoDestino: request.destination.raw.clave,
    idiomaBusqueda: "ES",
    _fechaIdaVisual: travelDate,
    _fechaVueltaVisual: "",
    FechaIdaSel: travelDate,
    FechaVueltaSel: "",
    minPriceDeparture: "false",
    minPriceReturn: "false",
    adultos_: String(request.passengers.adults),
    ninos_: String(request.passengers.children),
    ninosMenores: String(request.passengers.babies),
    codPromocional: "",
    plazaH: "false",
    sinEnlace: "false",
    conMascota: "false",
    conBicicleta: "false",
    asistencia: "false",
    franjaHoraI: "",
    franjaHoraV: "",
  };
}

function buildFilterPayload(request: CollectRequest) {
  return {
    atendo: request.filter?.atendo ?? false,
    sinEnlace: request.filter?.sinEnlace ?? false,
    plazaH: request.filter?.plazaH ?? false,
    tipoFranjaI: "",
    tipoFranjaV: "",
    horaFranjaIda: "",
    horaFranjaVuelta: "",
    fechaSalida: toSpanishDate(request.travelDate),
    fechaVuelta: "",
    adultos: request.passengers.adults,
    ninos: request.passengers.children,
    ninosMenores: request.passengers.babies,
    trayecto: "I",
    idaVuelta: false,
    conMascota: false,
    conBicicleta: false,
  };
}

async function fetchPriceCalendar(http: HttpClient, request: CollectRequest) {
  try {
    const response = await http.post("https://wsrestcorp.renfe.es/api/wsrviajeros/vhi_priceCalendar", {
      headers: {
        "content-type": "application/json",
        origin: "https://www.renfe.com",
        referer: "https://www.renfe.com/",
      },
      body: JSON.stringify({
        originId: request.origin.raw.cdgoEstacion,
        destinyId: request.destination.raw.cdgoEstacion,
        initDate: request.travelDate,
        endDate: request.travelDate,
        salesChannel: { codApp: "VLP" },
      }),
    });
    if (!response.ok) {
      return null;
    }
    return await response.json();
  } catch (error) {
    throw new Error((error as Error).message);
  }
}

export function normalizeOffers(response: DwrGetTrainsListResponse, travelDate: string): TripOffer[] {
  if (!response || !response.listadoTrenes || response.listadoTrenes.length === 0) {
    return [];
  }

  const offers: TripOffer[] = [];
  for (const bucket of response.listadoTrenes) {
    const trips = bucket.listviajeViewEnlaceBean ?? [];
    for (const trip of trips) {
      offers.push(normalizeTrip(trip, travelDate));
    }
  }
  return offers;
}

function normalizeTrip(trip: DwrTrip, travelDate: string): TripOffer {
  const departureDateTime = combineDateAndTime(trip.fecha ?? travelDate, trip.horaSalida.substring(0, 5));
  const arrivalDateTime = combineDateAndTime(trip.fecha ?? travelDate, trip.horaLlegada.substring(0, 5));

  return {
    tripId: `${trip.tipoTrayecto}-${trip.id}`,
    departureDateTime,
    arrivalDateTime,
    travelDate,
    durationMinutes: trip.duracionViajeTotalEnMinutos ?? null,
    direct: Boolean(trip.directo),
    fastest: Boolean(trip.fastest),
    cheapest: Boolean(trip.cheapest),
    status: {
      reason: trip.razonNoDisponible ?? null,
      complete: Boolean(trip.completo),
      requiresPlazaH: Boolean(trip.plazaHRequerida),
    },
    priceSummary: {
      minimumFare: parseDecimal(trip.tarifaMinima) ?? null,
      currency: "EUR",
    },
    segments: normalizeSegments(trip, travelDate),
    fares: normalizeFares(trip.tarifasDisponibles ?? []),
    raw: trip as unknown as Record<string, unknown>,
  };
}

function normalizeSegments(trip: DwrTrip, fallbackDate: string) {
  const segments: TripOffer["segments"] = [];
  const trayectos = trip.trayectos ?? [];
  trayectos.forEach((seg, index) => {
    const date = seg.fecha ?? fallbackDate;
    const departure = combineDateAndTime(date, seg.horaSalida.substring(0, 5));
    const arrival = combineDateAndTime(date, seg.horaLlegada.substring(0, 5));
    segments.push({
      departureStationCode: seg.cdgoEstacionOrigenTrayecto,
      departureStationName: seg.descripcionEstacionOrigen,
      departureDateTime: departure,
      arrivalStationCode: seg.cdgoEstacionDestinoTrayecto,
      arrivalStationName: seg.descripcionEstacionDestino,
      arrivalDateTime: arrival,
      trainNumber: seg.cdgoTren,
      operatorCode: seg.codOperador ?? null,
      productCode: seg.cdgoProducto ?? null,
      serviceType: seg.tipoTren ?? null,
      durationMinutes: trip.segmentDurations?.[index] ?? null,
      incidentCodes: (seg.lstIncidencias ?? []).map((inc) => inc.cdgoInc),
    });
  });
  return segments;
}

function normalizeFares(fares: DwrFare[]): TripOffer["fares"] {
  return fares.map((fare) => ({
    code: fare.codigoTarifa,
    title: fare.titulo,
    price: parseDecimal(fare.precioTarifa) ?? 0,
    currency: "EUR",
    classCode: fare.cdgoClase ?? null,
    commercialClassCode: fare.codigoClaseComercial ?? null,
    isPromo: fare.oferta?.tipo === "O" || fare.oferta?.tipo === "P",
    availability: {
      plazaH: fare.plazaH ?? undefined,
    },
    features: (fare.prestaciones ?? []).filter(Boolean),
    notices: (fare.avisoEnlaceViewBean ?? []).map((n) => n.textoAviso ?? ""),
  }));
}

function toSpanishDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-");
  return `${day}/${month}/${year}`;
}

// ---- Types for DWR payload (partial) ----

interface DwrGetTrainsListResponse {
  listadoTrenes: Array<{
    listviajeViewEnlaceBean?: DwrTrip[];
  }>;
}

interface DwrTrip {
  id: number;
  tipoTrayecto: string;
  fecha?: string;
  horaSalida: string;
  horaLlegada: string;
  directo: boolean;
  fastest: boolean;
  cheapest: boolean;
  duracionViajeTotalEnMinutos?: number;
  tarifaMinima?: string;
  razonNoDisponible?: string;
  completo?: boolean;
  plazaHRequerida?: boolean;
  trayectos?: DwrSegment[];
  tarifasDisponibles?: DwrFare[];
  segmentDurations?: number[];
}

interface DwrSegment {
  cdgoEstacionOrigenTrayecto: string;
  cdgoEstacionDestinoTrayecto: string;
  descripcionEstacionOrigen: string;
  descripcionEstacionDestino: string;
  horaSalida: string;
  horaLlegada: string;
  cdgoTren: string;
  codOperador?: string;
  cdgoProducto?: string;
  tipoTren?: string;
  fecha?: string;
  lstIncidencias?: Array<{ cdgoInc: string }>;
}

interface DwrFare {
  codigoTarifa: string;
  titulo: string;
  precioTarifa: string;
  cdgoClase?: string;
  codigoClaseComercial?: string;
  plazaH?: boolean;
  prestaciones?: string[];
  avisoEnlaceViewBean?: Array<{ textoAviso?: string }>;
  oferta?: {
    tipo?: string;
  };
}

