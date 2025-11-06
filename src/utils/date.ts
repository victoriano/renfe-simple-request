export function parseIsoDate(input: string): Date {
  const date = new Date(input);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid ISO date: ${input}`);
  }
  return date;
}

export function formatIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(date: Date, days: number): Date {
  const copy = new Date(date.getTime());
  copy.setUTCDate(copy.getUTCDate() + days);
  return copy;
}

export function combineDateAndTime(date: string, time: string): string {
  // date expected in YYYY-MM-DD, time in HH:MM or HH:MM:SS
  const safeTime = time.length === 5 ? `${time}:00` : time;
  return `${date}T${safeTime}`;
}

export function nowIsoTimestamp(): string {
  return new Date().toISOString();
}

