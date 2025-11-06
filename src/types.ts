export interface StationCatalogueRecord {
  cdgoEstacion: string;
  cdgoAdmon: string;
  desgEstacionPlano: string;
  clave: string;
  [key: string]: unknown;
}

export interface Station {
  code: string;
  adminCode: string;
  name: string;
  raw: StationCatalogueRecord;
}

export interface TripSegment {
  departureStationCode: string;
  departureStationName: string;
  departureDateTime: string;
  arrivalStationCode: string;
  arrivalStationName: string;
  arrivalDateTime: string;
  trainNumber: string;
  operatorCode: string | null;
  productCode: string | null;
  serviceType: string | null;
  durationMinutes: number | null;
  incidentCodes: string[];
}

export interface FareOption {
  code: string;
  title: string;
  price: number;
  currency: string;
  classCode: string | null;
  commercialClassCode: string | null;
  isPromo: boolean;
  availability: {
    seatsRemaining?: number;
    plazaH?: boolean;
  };
  features: string[];
  notices: string[];
}

export interface TripOffer {
  tripId: string;
  departureDateTime: string;
  arrivalDateTime: string;
  travelDate: string;
  durationMinutes: number | null;
  direct: boolean;
  fastest: boolean;
  cheapest: boolean;
  status: {
    reason?: string | null;
    complete?: boolean;
    requiresPlazaH?: boolean;
  };
  priceSummary: {
    minimumFare?: number | null;
    currency: string;
  };
  segments: TripSegment[];
  fares: FareOption[];
  raw?: Record<string, unknown>;
}

export interface TripSnapshot {
  generatedAt: string;
  runId: string;
  origin: Station;
  destination: Station;
  travelDate: string;
  offers: TripOffer[];
  metadata: Record<string, unknown>;
  raw?: Record<string, unknown>;
}

export interface CollectRequest {
  origin: Station;
  destination: Station;
  travelDate: string; // ISO (YYYY-MM-DD)
  passengers: {
    adults: number;
    children: number;
    babies: number;
  };
  filter?: {
    sinEnlace?: boolean;
    plazaH?: boolean;
    atendo?: boolean;
  };
}

export interface CollectorOptions {
  userAgent?: string;
  maxRetries?: number;
  retryBackoffMs?: number;
  requestPacingMs?: number;
  proxyUrl?: string | null;
}

export interface SnapshotStorage {
  write(snapshot: TripSnapshot): Promise<string>;
}

