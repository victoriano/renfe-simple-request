import { addDays, formatIsoDate, parseIsoDate } from "./utils/date";

export interface RuntimeConfig {
  origin: string;
  destination: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  passengers: {
    adults: number;
    children: number;
    babies: number;
  };
  outputDir: string;
  maxRetries: number;
  retryBackoffMs: number;
  requestPacingMs: number;
}

const DEFAULTS = {
  outputDir: "data",
  adults: 1,
  children: 0,
  babies: 0,
  maxRetries: 3,
  retryBackoffMs: 1_000,
  requestPacingMs: 250,
};

export function loadConfig(argv: string[]): RuntimeConfig {
  const args = parseArgs(argv);
  const origin = args.origin ?? process.env.RENFE_ORIGIN;
  const destination = args.destination ?? process.env.RENFE_DESTINATION;

  if (!origin) {
    throw new Error("Missing origin. Provide --origin or RENFE_ORIGIN env var.");
  }
  if (!destination) {
    throw new Error("Missing destination. Provide --destination or RENFE_DESTINATION env var.");
  }

  const todayIso = formatIsoDate(new Date());
  const startDate = args.startDate ?? process.env.RENFE_START_DATE ?? todayIso;
  const resolvedStart = formatIsoDate(parseIsoDate(startDate));

  let endDate = args.endDate ?? process.env.RENFE_END_DATE ?? resolvedStart;
  const daysValue = args.days ?? process.env.RENFE_DAYS;
  const days = daysValue ? Number.parseInt(daysValue, 10) : undefined;
  if (days !== undefined && Number.isNaN(days)) {
    throw new Error(`Invalid days value: ${daysValue}`);
  }

  if (!endDate && days) {
    const end = addDays(parseIsoDate(resolvedStart), days - 1);
    endDate = formatIsoDate(end);
  }

  if (!endDate) {
    endDate = resolvedStart;
  }

  const resolvedEnd = formatIsoDate(parseIsoDate(endDate));
  if (resolvedEnd < resolvedStart) {
    throw new Error(`endDate ${resolvedEnd} cannot be before startDate ${resolvedStart}`);
  }

  const passengers = {
    adults: valueOrDefault(args.adults ?? process.env.RENFE_ADULTS, DEFAULTS.adults),
    children: valueOrDefault(args.children ?? process.env.RENFE_CHILDREN, DEFAULTS.children),
    babies: valueOrDefault(args.babies ?? process.env.RENFE_BABIES, DEFAULTS.babies),
  };

  return {
    origin,
    destination,
    startDate: resolvedStart,
    endDate: resolvedEnd,
    passengers,
    outputDir: args.outputDir ?? process.env.RENFE_OUTPUT_DIR ?? DEFAULTS.outputDir,
    maxRetries: valueOrDefault(args.maxRetries ?? process.env.RENFE_MAX_RETRIES, DEFAULTS.maxRetries),
    retryBackoffMs: valueOrDefault(args.retryBackoffMs ?? process.env.RENFE_RETRY_BACKOFF_MS, DEFAULTS.retryBackoffMs),
    requestPacingMs: valueOrDefault(args.requestPacingMs ?? process.env.RENFE_REQUEST_PACING_MS, DEFAULTS.requestPacingMs),
  };
}

type ArgValue = string | undefined;

function valueOrDefault(input: ArgValue, fallback: number): number {
  if (input === undefined) return fallback;
  const parsed = Number.parseInt(input, 10);
  if (Number.isNaN(parsed)) return fallback;
  return parsed;
}

interface ArgMap {
  [key: string]: string | undefined;
  origin?: string;
  destination?: string;
  startDate?: string;
  endDate?: string;
  days?: string;
  adults?: string;
  children?: string;
  babies?: string;
  outputDir?: string;
  maxRetries?: string;
  retryBackoffMs?: string;
  requestPacingMs?: string;
}

function parseArgs(argv: string[]): ArgMap {
  const map: ArgMap = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith("--")) continue;
    const key = toCamelCase(arg.slice(2));
    const next = argv[i + 1];
    if (next && !next.startsWith("--")) {
      map[key] = next;
      i += 1;
    } else {
      map[key] = "true"; // flag style
    }
  }

  return map;
}

function toCamelCase(value: string): string {
  return value.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
}

